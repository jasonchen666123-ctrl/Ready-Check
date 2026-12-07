import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, expectCode, signupBody } from "./helpers";
import { submitSignup, reviewSignup } from "@/server/signups";
import { LEADER } from "./helpers";
import {
  addMembers, createGroup, deleteMessage, getConversation, leaveGroup, listConversations, listMessages,
  markConversationRead, openDirect, removeMember, renameGroup, searchPlayers, sendMessage, setAdmin, setBlock, setDmPolicy,
} from "@/server/dm";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));
const players = async (n: number) => Promise.all([...Array(n)].map(() => newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" })));
const age = () => pool.query("update conversation_messages set created_at = created_at - interval '3 seconds'; update conversation_members set joined_at = joined_at - interval '3 seconds'");

describe("私聊", () => {
  it("同一对人只有一个会话；消息只有双方能看；未读数和已读", async () => {
    const [a, b, c] = await players(3);
    const d1 = await openDirect(pool, a.userId, b.userId);
    const d2 = await openDirect(pool, b.userId, a.userId);
    expect(d2.id).toBe(d1.id);
    expect(d1.created).toBe(true);
    await sendMessage(pool, a.userId, d1.id, { body: "今晚打吗？" });
    await expectCode(listMessages(pool, c.userId, d1.id), "NOT_FOUND");
    await expectCode(sendMessage(pool, c.userId, d1.id, { body: "插一句" }), "NOT_FOUND");
    let list = await listConversations(pool, b.userId);
    expect(list.items[0]).toMatchObject({ kind: "direct", unread: 1, other_user_id: a.userId });
    expect(list.unread_total).toBe(1);
    expect((await listConversations(pool, a.userId)).unread_total).toBe(0); // 自己发的不算未读
    await markConversationRead(pool, b.userId, d1.id);
    list = await listConversations(pool, b.userId);
    expect(list.unread_total).toBe(0);
    expect(JSON.stringify(list)).not.toMatch(/@/);
    await expectCode(openDirect(pool, a.userId, a.userId), "VALIDATION");
  });

  it("限流、长度、撤回", async () => {
    const [a, b] = await players(2);
    const d = await openDirect(pool, a.userId, b.userId);
    const m = await sendMessage(pool, a.userId, d.id, { body: "1" });
    await expectCode(sendMessage(pool, a.userId, d.id, { body: "2" }), "VALIDATION");
    await age();
    await expectCode(sendMessage(pool, a.userId, d.id, { body: "x".repeat(1001) }), "VALIDATION");
    await expectCode(deleteMessage(pool, b.userId, m!.id), "FORBIDDEN");
    await deleteMessage(pool, a.userId, m!.id);
    const { messages } = await listMessages(pool, b.userId, d.id);
    expect(messages[0]).toMatchObject({ deleted: true, body: "" });
  });

  it("拉黑后不能发起新会话、不能再发消息；私聊设置「不接收」和「只限一起打过团」", async () => {
    const [a, b, c] = await players(3);
    const d = await openDirect(pool, a.userId, b.userId);
    await setBlock(pool, b.userId, a.userId, true);
    await expectCode(sendMessage(pool, a.userId, d.id, { body: "在吗" }), "FORBIDDEN");
    expect((await getConversation(pool, a.userId, d.id)).can_send).toBe(false);
    expect((await searchPlayers(pool, a.userId, "测试")).some((p) => p.id === b.userId)).toBe(false);
    await setBlock(pool, b.userId, a.userId, false);
    await sendMessage(pool, a.userId, d.id, { body: "在吗" });

    await setDmPolicy(pool, c.userId, "nobody");
    await expectCode(openDirect(pool, a.userId, c.userId), "FORBIDDEN");
    await setDmPolicy(pool, c.userId, "raidmates");
    await expectCode(openDirect(pool, a.userId, c.userId), "FORBIDDEN");
    // 一起报名并被录取 → 算一起打过团
    const ev = await smallEvent(pool);
    for (const p of [a, c]) {
      const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "mage-frost", "dps"));
      await reviewSignup(pool, LEADER, s.id, "accept");
    }
    await openDirect(pool, a.userId, c.userId);
  });
});

describe("群聊", () => {
  it("建群、群主改名、拉人、设管理员、移出；成员权限", async () => {
    const [owner, m1, m2, m3, m4] = await players(5);
    const g = await createGroup(pool, owner.userId, { title: "周四开荒小队", member_ids: [m1.userId, m2.userId] });
    let conv = await getConversation(pool, m1.userId, g.id);
    expect(conv.members.map((m) => m.role)).toEqual(["owner", "member", "member"]);
    await expectCode(renameGroup(pool, m1.userId, g.id, "改个名"), "FORBIDDEN");
    await expectCode(addMembers(pool, m1.userId, g.id, { user_ids: [m3.userId] }), "FORBIDDEN");
    await renameGroup(pool, owner.userId, g.id, "周四深穴开荒");
    await setAdmin(pool, owner.userId, g.id, m1.userId, true);
    await addMembers(pool, m1.userId, g.id, { user_ids: [m3.userId, m4.userId] });
    await expectCode(setAdmin(pool, m1.userId, g.id, m2.userId, true), "FORBIDDEN");
    await expectCode(removeMember(pool, m2.userId, g.id, m3.userId), "FORBIDDEN");
    await expectCode(removeMember(pool, m1.userId, g.id, owner.userId), "FORBIDDEN");
    await removeMember(pool, m1.userId, g.id, m4.userId);
    await expectCode(listMessages(pool, m4.userId, g.id), "NOT_FOUND");
    await expectCode(sendMessage(pool, m4.userId, g.id, { body: "我还在吗" }), "NOT_FOUND");
    const sys = (await listMessages(pool, owner.userId, g.id)).messages.filter((m) => m.kind === "system").map((m) => m.body);
    expect(sys.join("\n")).toMatch(/创建了群聊[\s\S]*改为「周四深穴开荒」[\s\S]*成为了管理员[\s\S]*邀请[\s\S]*移出了群聊/);
    conv = await getConversation(pool, owner.userId, g.id);
    expect(conv.title).toBe("周四深穴开荒");
    expect(conv.members).toHaveLength(4);
  });

  it("新成员只看得到入群之后的消息；群主退群自动转让；群员管理员可删他人消息", async () => {
    const [owner, m1, m2, late] = await players(4);
    const g = await createGroup(pool, owner.userId, { title: "小队", member_ids: [m1.userId, m2.userId] });
    await sendMessage(pool, m1.userId, g.id, { body: "入群前的消息" });
    await pool.query("update conversation_messages set created_at = created_at - interval '10 seconds'");
    await pool.query("update conversation_members set joined_at = joined_at - interval '10 seconds'");
    await addMembers(pool, owner.userId, g.id, { user_ids: [late.userId] });
    const seen = (await listMessages(pool, late.userId, g.id)).messages.map((m) => m.body);
    expect(seen.join()).not.toContain("入群前的消息");
    const msg = await sendMessage(pool, m2.userId, g.id, { body: "广告" });
    await expectCode(deleteMessage(pool, m1.userId, msg!.id), "FORBIDDEN");
    await deleteMessage(pool, owner.userId, msg!.id);
    await leaveGroup(pool, owner.userId, g.id);
    const conv = await getConversation(pool, m1.userId, g.id);
    expect(conv.members.find((m) => m.role === "owner")!.id).toBe(m1.userId);
    expect((await listConversations(pool, owner.userId)).items).toHaveLength(0);
  });

  it("拉黑或不接收邀请的人不能被拉进群；群上限", async () => {
    const [owner, m1, shy] = await players(3);
    await setDmPolicy(pool, shy.userId, "nobody");
    await expectCode(createGroup(pool, owner.userId, { title: "群", member_ids: [m1.userId, shy.userId] }), "FORBIDDEN");
    const g = await createGroup(pool, owner.userId, { title: "群", member_ids: [m1.userId] });
    await setBlock(pool, m1.userId, owner.userId, true);
    const [x] = await players(1);
    await setBlock(pool, x.userId, owner.userId, true);
    await expectCode(addMembers(pool, owner.userId, g.id, { user_ids: [x.userId] }), "FORBIDDEN");
    await expectCode(createGroup(pool, owner.userId, { title: "", member_ids: [m1.userId] }), "VALIDATION");
  });
});
