import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, expectCode, signupBody, hours, LEADER, PLAYER, PLAYER2, eventAs } from "./helpers";
import { submitSignup, reviewSignup, listSignupsForLeader, withdrawSignup, setGroup, promoteNextFromBench } from "@/server/signups";
import { publishRoster, getDraftRoster, getPublicRoster } from "@/server/roster";
import {
  getEventForViewer, listPublicEvents, updateEvent, cancelEvent, createEvent, getEventForLeader, getAuditLog,
  listReports, reportEvent, resolveReport,
} from "@/server/events";
import { formatRosterForDiscord } from "@/lib/discord";
import { loadDictionary } from "@/server/dictionary";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));

async function eventWithMembers() {
  const ev = await smallEvent(pool);
  const tank = await newPlayer(pool, { class_id: "warrior", spec_id: "warrior-prot" });
  const heal = await newPlayer(pool, { class_id: "priest", spec_id: "priest-holy" });
  const dps = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
  const st = await submitSignup(pool, tank.userId, ev.id, signupBody(tank.characterId, "warrior-prot", "tank", { private_note: "秘密备注-坦克" }));
  const sh = await submitSignup(pool, heal.userId, ev.id, signupBody(heal.characterId, "priest-holy", "healer"));
  const sd = await submitSignup(pool, dps.userId, ev.id, signupBody(dps.characterId, "rogue-combat", "dps"));
  return { ev, tank, heal, dps, st, sh, sd };
}

describe("越权访问", () => {
  it("非团长调用管理接口返回无权限", async () => {
    const { ev, st, dps } = await eventWithMembers();
    await expectCode(reviewSignup(pool, PLAYER, st.id, "accept"), "FORBIDDEN");
    await expectCode(reviewSignup(pool, dps.userId, st.id, "reject"), "FORBIDDEN");
    await expectCode(listSignupsForLeader(pool, PLAYER, ev.id), "FORBIDDEN");
    await expectCode(publishRoster(pool, PLAYER, ev.id), "FORBIDDEN");
    await expectCode(getDraftRoster(pool, PLAYER, ev.id), "FORBIDDEN");
    await expectCode(cancelEvent(pool, PLAYER, ev.id), "FORBIDDEN");
    await expectCode(getEventForLeader(pool, PLAYER, ev.id), "FORBIDDEN");
    await expectCode(getAuditLog(pool, PLAYER, ev.id), "FORBIDDEN");
    await expectCode(setGroup(pool, PLAYER, st.id, 1), "FORBIDDEN");
    await expectCode(promoteNextFromBench(pool, PLAYER, ev.id), "FORBIDDEN");
    const { event } = await getEventForViewer(pool, ev.id, null);
    await expectCode(updateEvent(pool, PLAYER, ev.id, { ...event, title: "被篡改" }), "FORBIDDEN");
    // 撤回别人的报名
    await expectCode(withdrawSignup(pool, PLAYER, st.id), "NOT_FOUND");
  });

  it("未验证邮箱不能建团", async () => {
    await expectCode(createEvent(pool, { id: PLAYER, emailVerified: false }, {}), "FORBIDDEN");
  });

  it("草稿只有团长可见", async () => {
    const draft = await eventAs(pool, LEADER, {
      title: "草稿", instance_id: "ubrs", realm_id: "cn-pvp", faction: "alliance", style_id: "pug", loot_id: "roll",
      gather_at: hours(47), start_at: hours(48), signup_deadline: hours(24), max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3,
    });
    await expectCode(getEventForViewer(pool, draft.id, null), "NOT_FOUND");
    await expectCode(getEventForViewer(pool, draft.id, { id: PLAYER }), "NOT_FOUND");
    expect((await getEventForViewer(pool, draft.id, { id: LEADER })).isLeader).toBe(true);
    const list = await listPublicEvents(pool, "cn", {});
    expect(list.items.find((e: { id: string }) => e.id === draft.id)).toBeUndefined();
  });

  it("游客拿到的公开数据中没有邮箱、私密备注、拒绝理由和未发布名单", async () => {
    const { ev, st, sh, sd } = await eventWithMembers();
    await reviewSignup(pool, LEADER, st.id, "accept");
    await reviewSignup(pool, LEADER, sd.id, "reject", { reason: "秘密拒绝理由" });
    // 未发布：公开详情没有名单
    let pub = await getEventForViewer(pool, ev.id, null);
    expect(pub.roster).toBeNull();
    await publishRoster(pool, LEADER, ev.id);
    await reviewSignup(pool, LEADER, sh.id, "accept"); // 草稿改动
    pub = await getEventForViewer(pool, ev.id, null);
    const list = await listPublicEvents(pool, "cn", {});
    const json = JSON.stringify([pub, list]);
    expect(json).not.toContain("秘密备注");
    expect(json).not.toContain("秘密拒绝理由");
    expect(json).not.toMatch(/@/); // 无邮箱
    expect(json).not.toContain("private_note");
    expect(json).not.toContain("signup_id");
    expect(json).not.toContain("user_id");
    // 公开名单仍是 v1，不包含草稿中新录取的治疗
    expect(pub.roster!.version).toBe(1);
    expect(pub.roster!.snapshot.members.map((m) => m.role)).toEqual(["tank"]);
    const keys = Object.keys(pub.roster!.snapshot.members[0]).sort();
    expect(keys).toEqual(["class_id", "group_no", "name", "role", "spec_id"]);
  });

  it("团长可以看到私密备注（不含邮箱）", async () => {
    const { ev } = await eventWithMembers();
    const rows = await listSignupsForLeader(pool, LEADER, ev.id, { role: "tank" });
    expect(rows).toHaveLength(1);
    expect(rows[0].private_note).toBe("秘密备注-坦克");
    expect(JSON.stringify(rows)).not.toMatch(/@/);
  });
});

describe("名单发布与重新发布", () => {
  it("修改草稿不影响已发布名单；重新发布版本递增并只通知变动的人", async () => {
    const { ev, st, sh, sd, tank, heal, dps } = await eventWithMembers();
    await reviewSignup(pool, LEADER, st.id, "accept");
    await reviewSignup(pool, LEADER, sh.id, "accept");
    const v1 = await publishRoster(pool, LEADER, ev.id);
    expect(v1.version).toBe(1);
    expect(v1.notified).toBe(3); // 两人正式入选 + 一位待审核的「本次未入选」
    const { rows: k1 } = await pool.query("select user_id, kind from notifications where kind like 'roster_%'");
    expect(new Map(k1.map((r) => [r.user_id, r.kind]))).toEqual(new Map([
      [tank.userId, "roster_selected"], [heal.userId, "roster_selected"], [dps.userId, "roster_not_selected"],
    ]));

    await reviewSignup(pool, LEADER, sd.id, "accept");
    await setGroup(pool, LEADER, sd.id, 1);
    expect((await getPublicRoster(pool, ev.id))!.snapshot.members).toHaveLength(2);
    expect((await getDraftRoster(pool, LEADER, ev.id)).members).toHaveLength(3);

    await pool.query("delete from notifications");
    const v2 = await publishRoster(pool, LEADER, ev.id);
    expect(v2.version).toBe(2);
    const { rows } = await pool.query("select user_id, kind from notifications");
    // 新加入的 DPS 收到「正式入选」；位置没变的成员收到「名单调整」
    expect(new Map(rows.map((r) => [r.user_id, r.kind]))).toEqual(new Map([
      [dps.userId, "roster_selected"], [tank.userId, "roster_changed"], [heal.userId, "roster_changed"],
    ]));
    expect((await getPublicRoster(pool, ev.id))!.snapshot.members).toHaveLength(3);
    // 原样再发布一次：不产生任何通知
    await pool.query("delete from notifications");
    const v3 = await publishRoster(pool, LEADER, ev.id);
    expect(v3.notified).toBe(0);
    expect((await pool.query("select count(*)::int n from notifications")).rows[0].n).toBe(0);
  });

  it("已发布成员撤回后，公开名单标记已退出；团长补位后重新发布", async () => {
    const { ev, st, sh, sd, heal } = await eventWithMembers();
    await reviewSignup(pool, LEADER, st.id, "accept");
    await reviewSignup(pool, LEADER, sh.id, "accept");
    await reviewSignup(pool, LEADER, sd.id, "accept");
    await publishRoster(pool, LEADER, ev.id);
    await withdrawSignup(pool, heal.userId, sh.id);
    const pub = await getPublicRoster(pool, ev.id);
    const healer = pub!.snapshot.members.find((m) => m.role === "healer")!;
    expect(healer.left).toBe(true);

    const dict = await loadDictionary(pool, true);
    const { event } = await getEventForViewer(pool, ev.id, null);
    const text = formatRosterForDiscord(event, pub!, dict, "https://example.com/raids/x");
    expect(text).toContain("（已退出）");
    expect(text).toMatch(/<t:\d+:F>/);
    expect(text).toContain("坦克 1/1");

    const v2 = await publishRoster(pool, LEADER, ev.id);
    expect(v2.snapshot.members).toHaveLength(2);
  });

  it("改期与取消会通知有效申请人，并记录审计日志", async () => {
    const { ev, st, tank } = await eventWithMembers();
    await reviewSignup(pool, LEADER, st.id, "accept");
    const { event } = await getEventForViewer(pool, ev.id, { id: LEADER });
    await updateEvent(pool, LEADER, ev.id, { ...event, start_at: hours(50), gather_at: hours(49) });
    await cancelEvent(pool, LEADER, ev.id, "人数不足");
    const { rows } = await pool.query("select kind from notifications where user_id=$1 order by created_at", [tank.userId]);
    expect(rows.map((r) => r.kind)).toEqual(["signup_submitted", "accepted", "rescheduled", "cancelled"]);
    const log = await getAuditLog(pool, LEADER, ev.id);
    expect(log.map((l: { action: string }) => l.action)).toEqual(
      expect.arrayContaining(["event.reschedule", "event.cancel", "signup.accept"]),
    );
    const pub = await getEventForViewer(pool, ev.id, null);
    expect(pub.event.cancel_reason).toBe("人数不足");
  });

  it("职责配额之和必须等于总容量；截止与集合不得晚于开打", async () => {
    const base = {
      title: "校验", instance_id: "ubrs", realm_id: "cn-pvp", faction: "alliance", style_id: "pug", loot_id: "roll",
      gather_at: hours(47), start_at: hours(48), signup_deadline: hours(24), max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3,
    };
    await expectCode(eventAs(pool, LEADER, { ...base, quota_dps: 2 }), "VALIDATION");
    await expectCode(eventAs(pool, LEADER, { ...base, signup_deadline: hours(49) }), "VALIDATION");
    await expectCode(eventAs(pool, LEADER, { ...base, gather_at: hours(49) }), "VALIDATION");
    await expectCode(eventAs(pool, LEADER, { ...base, max_size: 40, quota_dps: 38 }), "VALIDATION"); // 五人本上限 5
  });
});

describe("找团筛选", () => {
  it("中英文副本名搜索、按团队配置筛选职责、已开打活动移除、链接可访问活动不进列表", async () => {
    const zh = await listPublicEvents(pool, "cn", { q: "海加尔" });
    const en = await listPublicEvents(pool, "cn", { q: "hyjal" });
    const alias = await listPublicEvents(pool, "cn", { q: "海山" });
    // 演示数据中国服、美服各有一个海加尔山巅团；在国服搜索只出现国服那个
    expect(zh.items.map((e: { title: string }) => e.title)).toEqual(["周末 海加尔山巅 开荒"]);
    expect(en.items).toHaveLength(1);
    expect(alias.items).toHaveLength(1);
    const usMc = await listPublicEvents(pool, "us", { q: "hyjal" });
    expect(usMc.items.map((e: { title: string }) => e.title)).toEqual(["NA Hyjal Summit Weekly · Normal"]);

    const ev = await smallEvent(pool, { visibility: "unlisted" });
    expect((await listPublicEvents(pool, "cn", {})).items.find((e: { id: string }) => e.id === ev.id)).toBeUndefined();
    expect((await getEventForViewer(pool, ev.id, null)).event.id).toBe(ev.id);

    const t = await newPlayer(pool, { class_id: "warrior", spec_id: "warrior-prot" });
    const open = await smallEvent(pool);
    const s = await submitSignup(pool, t.userId, open.id, signupBody(t.characterId, "warrior-prot", "tank"));
    await reviewSignup(pool, LEADER, s.id, "accept");
    // 按团队配置筛选：坦克名额已录满，团仍然「要坦克」——录取进度不对外，所有人都可以报名
    const needTank = await listPublicEvents(pool, "cn", { roles: ["tank"] });
    expect(needTank.items.find((e: { id: string }) => e.id === open.id)).toBeDefined();
    await pool.query("update events set quota_tank = 0, quota_dps = quota_dps + 1 where id=$1", [open.id]);
    const noTank = await listPublicEvents(pool, "cn", { roles: ["tank"] });
    expect(noTank.items.find((e: { id: string }) => e.id === open.id)).toBeUndefined();
    const needDps = await listPublicEvents(pool, "cn", { roles: ["dps"] });
    expect(needDps.items.find((e: { id: string }) => e.id === open.id)).toBeDefined();

    await pool.query("update events set signup_deadline = now() - interval '2 hours', gather_at = now() - interval '2 hours', start_at = now() - interval '1 hour' where id=$1", [open.id]);
    expect((await listPublicEvents(pool, "cn", {})).items.find((e: { id: string }) => e.id === open.id)).toBeUndefined();
  });

  it("管理员可隐藏被举报活动；普通用户无管理权限", async () => {
    const ev = await smallEvent(pool);
    await reportEvent(pool, PLAYER, ev.id, "标题含广告");
    await expectCode(listReports(pool, { id: PLAYER, emailVerified: true }), "FORBIDDEN");
    const admin = { id: "00000000-0000-4000-8000-000000000009", emailVerified: true, isAdmin: true };
    const [r] = await listReports(pool, admin);
    await resolveReport(pool, admin, r.id, "hide", "广告");
    await expectCode(getEventForViewer(pool, ev.id, null), "NOT_FOUND");
    expect((await listPublicEvents(pool, "cn", {})).items.find((e: { id: string }) => e.id === ev.id)).toBeUndefined();
  });

  it("我已报名状态出现在活动卡上", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps"));
    const list = await listPublicEvents(pool, "cn", {}, p.userId);
    expect(list.items.find((e: { id: string }) => e.id === ev.id)!.my_status).toBe("pending");
  });
});

describe("地区与规则集", () => {
  it("美服/欧服/国服各 4 个规则集，韩服/台服只有普通与 PvP；未开放的组合被数据库拒绝", async () => {
    const dict = await loadDictionary(pool, true);
    const count = (g: string) => dict.realms.filter((r) => r.region_id === g).length;
    expect(dict.regions.map((g) => g.id)).toEqual(["us", "eu", "cn", "kr", "tw"]);
    expect([count("us"), count("eu"), count("cn"), count("kr"), count("tw")]).toEqual([4, 4, 4, 2, 2]);
    expect(dict.realms.filter((r) => r.region_id === "kr").map((r) => r.ruleset_id)).toEqual(["normal", "pvp"]);
    await expect(
      pool.query("insert into realms (id, name_zh, name_en, region_id, ruleset_id) values ('tw-rp','x','x','tw','rp')"),
    ).rejects.toThrow(/realms_region_ruleset_open/);
  });

  it("找团按大区隔离：区服、规则集、清空筛选都不会看到其他大区", async () => {
    const base = {
      instance_id: "ubrs", faction: "alliance", style_id: "pug", loot_id: "roll",
      gather_at: hours(47), start_at: hours(48), signup_deadline: hours(24), max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3,
    };
    const US_LEADER = "00000000-0000-4000-8000-000000000011";
    await pool.query("update profiles set region_id = 'kr' where id = $1", [PLAYER2]);
    const us = await eventAs(pool, US_LEADER, { ...base, title: "美服 RP 团", realm_id: "us-rp" }, { publish: true });
    const kr = await eventAs(pool, PLAYER2, { ...base, title: "韩服 PvP 团", realm_id: "kr-pvp" }, { publish: true });
    type Row = { id: string; realm_id: string };
    const list = async (region: string, f: Record<string, string> = {}) => (await listPublicEvents(pool, region, f)).items as Row[];

    const usAll = await list("us");
    expect(usAll.map((e) => e.id)).toContain(us.id);
    expect(usAll.every((e) => e.realm_id.startsWith("us-"))).toBe(true);
    // 美服用户筛选韩服区服：结果为空而不是泄露
    expect(await list("us", { realm: "kr-pvp" })).toEqual([]);
    // 规则集筛选只在当前大区内生效
    const rp = await list("us", { ruleset: "rp" });
    expect(rp.map((e) => e.id)).toContain(us.id);
    expect(rp.every((e) => e.realm_id === "us-rp")).toBe(true);
    const krPvp = await list("kr", { realm: "kr-pvp" });
    expect(krPvp.map((e) => e.id)).toEqual([kr.id]);
    expect((await list("cn")).every((e) => e.realm_id.startsWith("cn-"))).toBe(true);
    // 没有大区就不能查
    await expectCode(listPublicEvents(pool, null, {}), "REGION_REQUIRED");
  });

});
