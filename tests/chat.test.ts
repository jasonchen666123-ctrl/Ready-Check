import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, eventAs, expectCode, signupBody, hours, LEADER } from "./helpers";
import { submitSignup, reviewSignup } from "@/server/signups";
import { setLeadership } from "@/server/reputation";
import { deleteChat, listChat, pinChat, sendChat, setChatMute, setChatPolicy } from "@/server/chat";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(async () => { await reset(pool); await pool.query("delete from notifications"); });

const me = (id: string) => ({ id, regionId: "cn" });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function join(eventId: string, cls = "warrior", spec = "warrior-prot", role = "tank") {
  const p = await newPlayer(pool, { class_id: cls, spec_id: spec });
  const s = await submitSignup(pool, p.userId, eventId, signupBody(p.characterId, spec, role));
  return { ...p, signupId: s.id as string };
}

describe("团聊天权限", () => {
  it("默认：报名后才能发言；任何人都能看；回传数据不含邮箱", async () => {
    const ev = await smallEvent(pool);
    const outsider = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    await expectCode(sendChat(pool, me(outsider.userId), ev.id, { body: "有位置吗" }), "FORBIDDEN");
    const p = await join(ev.id);
    const m = await sendChat(pool, me(p.userId), ev.id, { body: "坦克报到" });
    expect(m.author_name).toMatch(/测试角色/);
    const anon = await listChat(pool, ev.id, null);
    expect(anon.messages.map((x) => x.body)).toEqual(["坦克报到"]);
    expect(anon.me.can_post).toBe(false);
    expect(JSON.stringify(anon)).not.toMatch(/@/);
  });

  it("公告：只有团长能发，自动置顶并通知报名的人；团员不能发公告", async () => {
    const ev = await smallEvent(pool);
    const p = await join(ev.id);
    await expectCode(sendChat(pool, me(p.userId), ev.id, { body: "我来发公告", announce: true }), "FORBIDDEN");
    await sendChat(pool, me(LEADER), ev.id, { body: "第一条公告", announce: true });
    await wait(2100);
    const a2 = await sendChat(pool, me(LEADER), ev.id, { body: "20:30 集合，带好药水", announce: true });
    const list = await listChat(pool, ev.id, me(p.userId));
    expect(list.pinned.map((x) => x.id)).toEqual([a2.id]); // 新公告替换旧的置顶
    const { rows } = await pool.query("select kind, params from notifications where user_id=$1 and kind='raid_announcement' order by created_at", [p.userId]);
    expect(rows).toHaveLength(2);
    expect(rows[1].params.text).toBe("20:30 集合，带好药水");
  });

  it("团长切换发言权限：仅正式成员 / 仅团长 / 关闭", async () => {
    const ev = await smallEvent(pool);
    const pending = await join(ev.id, "priest", "priest-holy", "healer");
    const acc = await join(ev.id);
    await reviewSignup(pool, LEADER, acc.signupId, "accept");
    await expectCode(setChatPolicy(pool, me(acc.userId), ev.id, "roster"), "FORBIDDEN");
    await setChatPolicy(pool, me(LEADER), ev.id, "roster");
    await expectCode(sendChat(pool, me(pending.userId), ev.id, { body: "hi" }), "FORBIDDEN");
    await sendChat(pool, me(acc.userId), ev.id, { body: "hi" });
    await setChatPolicy(pool, me(LEADER), ev.id, "leaders");
    await expectCode(sendChat(pool, me(acc.userId), ev.id, { body: "hi again" }), "FORBIDDEN");
    await setChatPolicy(pool, me(LEADER), ev.id, "off");
    await sendChat(pool, me(LEADER), ev.id, { body: "团长仍可发言" });
    expect((await listChat(pool, ev.id, me(acc.userId))).me.reason).toBe("off");
    await setChatPolicy(pool, me(LEADER), ev.id, "everyone");
    const other = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    await sendChat(pool, me(other.userId), ev.id, { body: "路人问一句" });
    await expectCode(sendChat(pool, { id: other.userId, regionId: "us" }, ev.id, { body: "外区" }), "FORBIDDEN");
  });

  it("禁言、删除、置顶的权限", async () => {
    const ev = await smallEvent(pool);
    const a = await join(ev.id);
    const b = await join(ev.id, "priest", "priest-holy", "healer");
    await reviewSignup(pool, LEADER, b.signupId, "accept");
    const ma = await sendChat(pool, me(a.userId), ev.id, { body: "a 的消息" });
    const mb = await sendChat(pool, me(b.userId), ev.id, { body: "b 的消息" });
    await expectCode(deleteChat(pool, me(a.userId), mb.id), "FORBIDDEN");
    await deleteChat(pool, me(a.userId), ma.id);
    await expectCode(pinChat(pool, me(a.userId), mb.id, true), "FORBIDDEN");
    await pinChat(pool, me(LEADER), mb.id, true);
    await deleteChat(pool, me(LEADER), mb.id);
    const list = await listChat(pool, ev.id, me(a.userId));
    expect(list.messages.every((m) => m.deleted && m.body === "")).toBe(true);
    expect(list.pinned).toEqual([]);

    await setChatMute(pool, me(LEADER), ev.id, a.userId, true);
    await expectCode(sendChat(pool, me(a.userId), ev.id, { body: "还能说话吗" }), "FORBIDDEN");
    expect((await listChat(pool, ev.id, me(LEADER))).muted_user_ids).toEqual([a.userId]);
    await setChatMute(pool, me(LEADER), ev.id, a.userId, false);
    await pool.query("update raid_chat_messages set created_at = created_at - interval '5 seconds'");
    await sendChat(pool, me(a.userId), ev.id, { body: "解禁了" });
    // 副团长可以管理，但不能禁言团长团队成员
    await setLeadership(pool, LEADER, ev.id, { position: "assistant", user_id: b.userId });
    await expectCode(setChatMute(pool, me(a.userId), ev.id, b.userId, true), "FORBIDDEN");
    await expectCode(setChatMute(pool, me(b.userId), ev.id, LEADER, true), "VALIDATION");
    await setChatMute(pool, me(b.userId), ev.id, a.userId, true);
  });

  it("限流、长度、草稿不可见、翻页", async () => {
    const draft = await eventAs(pool, LEADER, {
      title: "草稿团", instance_id: "ubrs", realm_id: "cn-pvp", faction: "alliance", style_id: "pug", loot_id: "roll",
      timezone: "Asia/Shanghai", gather_at: hours(47), start_at: hours(48), signup_deadline: hours(24),
      max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3,
    });
    await expectCode(listChat(pool, draft.id, null), "NOT_FOUND");
    const ev = await smallEvent(pool);
    await sendChat(pool, me(LEADER), ev.id, { body: "1" });
    await expectCode(sendChat(pool, me(LEADER), ev.id, { body: "2" }), "VALIDATION");
    await expectCode(sendChat(pool, me(LEADER), ev.id, { body: "x".repeat(501) }), "VALIDATION");
    await pool.query(
      `insert into raid_chat_messages (event_id, user_id, author_name, body, created_at)
       select $1, $2, '团长', 'm' || g, now() - (g || ' minutes')::interval from generate_series(1, 30) g`,
      [ev.id, LEADER],
    );
    const p1 = await listChat(pool, ev.id, null, { limit: 20 });
    expect(p1.messages).toHaveLength(20);
    expect(p1.messages.at(-1)!.body).toBe("1"); // 最新的在最后
    const p2 = await listChat(pool, ev.id, null, { limit: 20, before: p1.older_cursor! });
    expect(p2.messages).toHaveLength(11);
    expect(p2.older_cursor).toBeNull();
  });
});
