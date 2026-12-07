import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, expectCode, signupBody, hours, LEADER, PLAYER } from "./helpers";
import { submitSignup, reviewSignup, withdrawSignup } from "@/server/signups";
import { publishRoster } from "@/server/roster";
import { cancelEvent, getEventForViewer, updateEvent } from "@/server/events";
import { setLeadership } from "@/server/reputation";
import {
  deleteNotifications, emit, getNotifySettings, inQuietHours, listNotifications, markRead, runDueReminders,
  unreadCounts, updateNotifySettings,
} from "@/server/notifications";
import { cancelReadyCheck, getReadyCheck, respondReadyCheck, settleExpiredReadyChecks, startReadyCheck } from "@/server/ready-check";
import { deliverPending, PushSendError, type PushProvider } from "@/server/push";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(async () => { await reset(pool); await pool.query("delete from notifications; delete from notification_reminders"); });

const kinds = async (userId: string) =>
  (await pool.query("select kind from notifications where user_id=$1 order by created_at, id", [userId])).rows.map((r) => r.kind);

async function join(eventId: string, cls: string, spec: string, role: string) {
  const p = await newPlayer(pool, { class_id: cls, spec_id: spec });
  const s = await submitSignup(pool, p.userId, eventId, signupBody(p.characterId, spec, role));
  return { ...p, signupId: s.id as string };
}

/** 开打前 1 小时的小团：坦克、治疗已录取 */
async function soonEvent() {
  const ev = await smallEvent(pool, { gather_at: hours(0.9), start_at: hours(1), signup_deadline: hours(0.5) });
  const tank = await join(ev.id, "warrior", "warrior-prot", "tank");
  const heal = await join(ev.id, "priest", "priest-holy", "healer");
  await reviewSignup(pool, LEADER, tank.signupId, "accept");
  await reviewSignup(pool, LEADER, heal.signupId, "accept");
  return { ev, tank, heal };
}

describe("报名与审核通知", () => {
  it("报名成功通知本人，新申请通知团长；操作者不会收到自己触发的通知", async () => {
    const ev = await smallEvent(pool);
    const p = await join(ev.id, "warrior", "warrior-prot", "tank");
    expect(await kinds(p.userId)).toEqual(["signup_submitted"]);
    expect(await kinds(LEADER)).toEqual(["new_applicant"]);
    const { rows } = await pool.query("select params, action_url, category from notifications where user_id=$1", [LEADER]);
    expect(rows[0].params.name).toMatch(/测试角色/);
    expect(rows[0].action_url).toBe(`/leader/raids/${ev.id}`);
    expect(rows[0].category).toBe("application");

    await reviewSignup(pool, LEADER, p.signupId, "accept");
    expect(await kinds(p.userId)).toEqual(["signup_submitted", "accepted"]);
    expect(await kinds(LEADER)).toEqual(["new_applicant"]); // 团长自己录取，不给自己发
  });

  it("撤回：待审核 / 正式 / 替补分别通知团长；正式退出同时提示空缺", async () => {
    const ev = await smallEvent(pool);
    const a = await join(ev.id, "warrior", "warrior-prot", "tank");
    const b = await join(ev.id, "priest", "priest-holy", "healer");
    const c = await join(ev.id, "mage", "mage-frost", "dps");
    await reviewSignup(pool, LEADER, b.signupId, "accept");
    await reviewSignup(pool, LEADER, c.signupId, "bench");
    await pool.query("delete from notifications");
    await withdrawSignup(pool, a.userId, a.signupId);
    await withdrawSignup(pool, b.userId, b.signupId);
    await withdrawSignup(pool, c.userId, c.signupId);
    expect(await kinds(LEADER)).toEqual(["signup_withdrawn", "member_left", "raid_vacancy", "bench_left"]);
    // 重复撤回幂等，不会重复通知
    await withdrawSignup(pool, b.userId, b.signupId);
    expect((await kinds(LEADER)).length).toBe(4);
  });

  it("副团长也收到团务通知；名单满员时通知（不发给操作的团长）", async () => {
    const ev = await smallEvent(pool, { max_size: 2, quota_tank: 1, quota_healer: 1, quota_dps: 0 });
    const tank = await join(ev.id, "warrior", "warrior-prot", "tank");
    await reviewSignup(pool, LEADER, tank.signupId, "accept");
    await setLeadership(pool, LEADER, ev.id, { position: "assistant", user_id: tank.userId });
    await pool.query("delete from notifications");
    const heal = await join(ev.id, "priest", "priest-holy", "healer");
    expect(await kinds(tank.userId)).toEqual(["new_applicant"]);
    await reviewSignup(pool, LEADER, heal.signupId, "accept");
    expect(await kinds(tank.userId)).toEqual(["new_applicant", "raid_full"]);
    expect(await kinds(LEADER)).toEqual(["new_applicant"]);
  });

  it("名单发布后替补转正；开打前 2 小时内的名单变动为紧急通知", async () => {
    const { ev, tank } = await soonEvent();
    const t2 = await join(ev.id, "warrior", "warrior-fury", "dps");
    await reviewSignup(pool, LEADER, t2.signupId, "bench");
    await publishRoster(pool, LEADER, ev.id);
    expect((await kinds(t2.userId)).at(-1)).toBe("roster_bench");
    await reviewSignup(pool, LEADER, t2.signupId, "accept");
    const { rows } = await pool.query("select kind, priority from notifications where user_id=$1 order by created_at desc limit 1", [t2.userId]);
    expect(rows[0]).toEqual({ kind: "promoted", priority: "urgent" });
    await reviewSignup(pool, LEADER, tank.signupId, "reject", { reason: "换人" });
    const { rows: r2 } = await pool.query("select kind, priority, params from notifications where user_id=$1 order by created_at desc limit 1", [tank.userId]);
    expect(r2[0].kind).toBe("removed");
    expect(r2[0].priority).toBe("urgent");
    expect(r2[0].params.reason).toBe("换人");
  });
});

describe("团队变更", () => {
  it("改期与信息变更：只列出变了的项目；同样的修改不会重复通知", async () => {
    const ev = await smallEvent(pool);
    const p = await join(ev.id, "warrior", "warrior-prot", "tank");
    const { event } = await getEventForViewer(pool, ev.id, { id: LEADER });
    await pool.query("delete from notifications");
    await updateEvent(pool, LEADER, ev.id, { ...event, loot_note: "橙装团长分配", rules: "不鸽\n准时" });
    const { rows } = await pool.query("select kind, params from notifications where user_id=$1", [p.userId]);
    expect(rows.map((r) => r.kind)).toEqual(["info_changed"]);
    expect(rows[0].params.fields.sort()).toEqual(["loot", "rules"]);
    const start = hours(60);
    const { event: e2 } = await getEventForViewer(pool, ev.id, { id: LEADER });
    await updateEvent(pool, LEADER, ev.id, { ...e2, start_at: start, gather_at: hours(59) });
    expect(await kinds(p.userId)).toEqual(["info_changed", "rescheduled"]);
    const { rows: r } = await pool.query("select params from notifications where user_id=$1 and kind='rescheduled'", [p.userId]);
    expect(Date.parse(r[0].params.start_at)).toBe(Date.parse(start));
  });

  it("取消后：通知所有有效报名者；跳转目标显示「已取消」；定时提醒全部作废", async () => {
    const { ev, tank } = await soonEvent();
    await cancelEvent(pool, LEADER, ev.id, "人不够");
    const list = await listNotifications(pool, tank.userId);
    const top = list.items[0];
    expect(top.kind).toBe("cancelled");
    expect(top.target.state).toBe("cancelled");
    const { rows } = await pool.query("select count(*)::int n from notification_reminders where event_id=$1 and status='pending'", [ev.id]);
    expect(rows[0].n).toBe(0);
  });
});

describe("开团定时提醒", () => {
  it("默认提前 30 和 5 分钟；改期自动重排；退出自动取消；到点只发一次", async () => {
    const ev = await smallEvent(pool);
    const p = await join(ev.id, "warrior", "warrior-prot", "tank");
    await reviewSignup(pool, LEADER, p.signupId, "accept");
    const pending = async (u: string) =>
      (await pool.query("select audience, offset_min, fire_at from notification_reminders where event_id=$1 and user_id=$2 and status='pending' order by offset_min", [ev.id, u])).rows;
    expect((await pending(p.userId)).map((r) => r.offset_min)).toEqual([5, 30]);
    expect((await pending(LEADER)).map((r) => [r.audience, r.offset_min])).toEqual([["manager", 30]]);

    // 玩家改成提前 24 小时 + 1 小时
    await updateNotifySettings(pool, p.userId, { reminder_offsets: [60, 1440] });
    expect((await pending(p.userId)).map((r) => r.offset_min)).toEqual([60, 1440]);

    // 改期：旧提醒取消，按新时间重排
    const { event } = await getEventForViewer(pool, ev.id, { id: LEADER });
    const newStart = hours(72);
    await updateEvent(pool, LEADER, ev.id, { ...event, start_at: newStart, gather_at: hours(71) });
    const after = await pending(p.userId);
    expect(after.map((r) => new Date(r.fire_at).getTime())).toEqual([Date.parse(newStart) - 3600_000, Date.parse(newStart) - 86400_000]);

    // 到点：模拟时间走到开打前 59 分钟
    await runDueReminders(pool, new Date(Date.parse(newStart) - 59 * 60000));
    await runDueReminders(pool, new Date(Date.parse(newStart) - 58 * 60000));
    const { rows } = await pool.query("select kind, params from notifications where user_id=$1 and kind='starting_soon'", [p.userId]);
    expect(rows).toHaveLength(2); // 24 小时 + 1 小时，各一次
    // 退出：剩下的提醒作废
    await withdrawSignup(pool, p.userId, p.signupId);
    expect(await pending(p.userId)).toEqual([]);
  });

  it("团长的开团提醒带空缺人数", async () => {
    const ev = await smallEvent(pool);
    await runDueReminders(pool, new Date(Date.parse((await getEventForViewer(pool, ev.id, null)).event.start_at) - 29 * 60000));
    const { rows } = await pool.query("select kind, params from notifications where user_id=$1", [LEADER]);
    expect(rows[0].kind).toBe("leader_starting_soon");
    expect(rows[0].params.open).toBe(5);
  });
});

describe("就绪确认", () => {
  it("开打前 2 小时外不能发起；只有管理者能发起", async () => {
    const ev = await smallEvent(pool);
    await expectCode(startReadyCheck(pool, LEADER, ev.id, {}), "INVALID_STATE");
    const { ev: ev2, tank } = await soonEvent();
    await expectCode(startReadyCheck(pool, tank.userId, ev2.id, {}), "FORBIDDEN");
  });

  it("全员就绪 → 通知团长「已完成」；有人未就绪 → 立即提醒并在结束时汇总", async () => {
    const { ev, tank, heal } = await soonEvent();
    const rc = await startReadyCheck(pool, LEADER, ev.id, { seconds: 60 });
    const { rows } = await pool.query("select kind, priority, action_url from notifications where user_id=$1 and kind='ready_check'", [tank.userId]);
    expect(rows[0]).toEqual({ kind: "ready_check", priority: "urgent", action_url: `/raids/${ev.id}/ready-check` });
    await expectCode(startReadyCheck(pool, LEADER, ev.id, {}), "INVALID_STATE"); // 已有进行中的
    const outsider = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
    await expectCode(respondReadyCheck(pool, outsider.userId, rc.id, { response: "ready" }), "FORBIDDEN");
    await expectCode(getReadyCheck(pool, outsider.userId, ev.id), "FORBIDDEN");

    await respondReadyCheck(pool, tank.userId, rc.id, { response: "ready" });
    await respondReadyCheck(pool, heal.userId, rc.id, { response: "ready" });
    const view = await getReadyCheck(pool, LEADER, ev.id);
    expect(view.check?.status).toBe("completed");
    expect(await kinds(LEADER)).toContain("ready_check_complete");

    // 第二轮：治疗未就绪
    await pool.query("delete from notifications");
    const rc2 = await startReadyCheck(pool, LEADER, ev.id, { seconds: 30 });
    await respondReadyCheck(pool, heal.userId, rc2.id, { response: "not_ready" });
    expect(await kinds(LEADER)).toEqual(["ready_check_declined"]);
    // 超时：坦克没回应
    await pool.query("update ready_checks set expires_at = now() - interval '1 second' where id=$1", [rc2.id]);
    await settleExpiredReadyChecks(pool);
    const { rows: s } = await pool.query("select kind, params from notifications where user_id=$1 order by created_at", [LEADER]);
    expect(s.map((r) => r.kind)).toEqual(["ready_check_declined", "ready_check_incomplete"]);
    expect(s[1].params).toMatchObject({ pending: 1, not_ready: 1 });
    await expectCode(respondReadyCheck(pool, tank.userId, rc2.id, { response: "ready" }), "INVALID_STATE");
  });

  it("团长可以取消；取消后成员不能再回应", async () => {
    const { ev, tank } = await soonEvent();
    const rc = await startReadyCheck(pool, LEADER, ev.id, {});
    await expectCode(cancelReadyCheck(pool, tank.userId, rc.id), "FORBIDDEN");
    await cancelReadyCheck(pool, LEADER, rc.id);
    await expectCode(respondReadyCheck(pool, tank.userId, rc.id, { response: "ready" }), "INVALID_STATE");
  });
});

describe("消息中心", () => {
  it("只能看到、标记、删除自己的通知；删除不影响报名数据", async () => {
    const ev = await smallEvent(pool);
    const p = await join(ev.id, "warrior", "warrior-prot", "tank");
    const mine = await listNotifications(pool, p.userId);
    const leaderList = await listNotifications(pool, LEADER);
    expect(mine.items.map((i) => i.kind)).toEqual(["signup_submitted"]);
    // 别人的 id：标已读、删除都不起作用
    expect((await markRead(pool, PLAYER, { ids: [leaderList.items[0].id] })).updated).toBe(0);
    expect((await deleteNotifications(pool, PLAYER, [leaderList.items[0].id])).deleted).toBe(0);
    // 删除自己的
    expect((await deleteNotifications(pool, p.userId, [mine.items[0].id])).deleted).toBe(1);
    expect((await listNotifications(pool, p.userId)).items).toHaveLength(0);
    const { rows } = await pool.query("select status from signups where id=$1", [p.signupId]);
    expect(rows[0].status).toBe("pending");
  });

  it("分类、未读筛选、单条与全部已读、游标分页", async () => {
    for (let i = 0; i < 25; i++)
      await emit(pool, { type: "system", to: [PLAYER], params: { title: `公告 ${i}`, body: "" }, dedupe: `t:${i}` });
    await emit(pool, { type: "system", to: [PLAYER], params: { title: "重复" }, dedupe: "t:3" }); // 去重
    let counts = await unreadCounts(pool, PLAYER);
    expect(counts.total).toBe(25);
    expect(counts.by_category.system).toBe(25);
    const p1 = await listNotifications(pool, PLAYER, { category: "system", limit: 10 });
    expect(p1.items).toHaveLength(10);
    const p2 = await listNotifications(pool, PLAYER, { category: "system", limit: 10, cursor: p1.next_cursor! });
    const p3 = await listNotifications(pool, PLAYER, { category: "system", limit: 10, cursor: p2.next_cursor! });
    expect(p3.items).toHaveLength(5);
    expect(p3.next_cursor).toBeNull();
    expect(new Set([...p1.items, ...p2.items, ...p3.items].map((i) => i.id)).size).toBe(25);
    expect((await listNotifications(pool, PLAYER, { category: "raid" })).items).toHaveLength(0);

    await markRead(pool, PLAYER, { ids: [p1.items[0].id] });
    expect((await listNotifications(pool, PLAYER, { unread: "true", limit: 50 })).items).toHaveLength(24);
    counts = (await markRead(pool, PLAYER, { all: true })).unread;
    expect(counts.total).toBe(0);
  });

  it("英文渲染；跳转目标：团队被隐藏时不给跳转，非管理者打开团长类通知改去团详情", async () => {
    const ev = await smallEvent(pool);
    const p = await join(ev.id, "warrior", "warrior-prot", "tank");
    const en = await listNotifications(pool, LEADER, { locale: "en" });
    expect(en.items[0].title).toBe("New applicant");
    expect(en.items[0].body).toContain("测试小队");
    await emit(pool, { type: "new_applicant", to: [p.userId], eventId: ev.id, params: { name: "x" } });
    const odd = (await listNotifications(pool, p.userId)).items.find((i) => i.kind === "new_applicant")!;
    expect(odd.target).toEqual({ state: "no_access", url: `/raids/${ev.id}` });
    await pool.query("update events set hidden_at = now() where id=$1", [ev.id]);
    const hidden = await listNotifications(pool, p.userId);
    expect(hidden.items.every((i) => i.target.url === null && i.target.state === "unavailable")).toBe(true);
  });
});

describe("推送", () => {
  async function subscribe(userId: string, platform = "web") {
    const { rows } = await pool.query(
      "insert into push_subscriptions (user_id, platform, endpoint, p256dh, auth) values ($1,$2,$3,'k','a') returning id",
      [userId, platform, `https://push.example.com/${platform}/${userId}/${Math.random()}`],
    );
    return rows[0].id as string;
  }
  const fake = (impl: PushProvider["send"]): Record<string, PushProvider> => ({
    web: { platform: "web", configured: () => true, send: impl },
    ios: { platform: "ios", configured: () => false, send: async () => {} },
    android: { platform: "android", configured: () => false, send: async () => {} },
  });

  it("未开启推送不排队；开启后按类别开关和免打扰决定；没接入的平台记为失败而不是成功", async () => {
    await subscribe(PLAYER);
    await emit(pool, { type: "system", to: [PLAYER], params: { title: "a" } });
    expect((await pool.query("select count(*)::int n from notification_deliveries")).rows[0].n).toBe(0);

    await updateNotifySettings(pool, PLAYER, { push_enabled: true, system: false });
    await emit(pool, { type: "system", to: [PLAYER], params: { title: "b" } });
    expect((await pool.query("select count(*)::int n from notification_deliveries")).rows[0].n).toBe(0);

    await updateNotifySettings(pool, PLAYER, { system: true });
    await subscribe(PLAYER, "ios");
    const [n] = await emit(pool, { type: "system", to: [PLAYER], params: { title: "c" } });
    const sent: string[] = [];
    await deliverPending(pool, { providers: fake(async (_s, p) => { sent.push(p.title); }) });
    expect(sent).toEqual(["c"]);
    const { rows } = await pool.query(
      "select s.platform, d.status, d.last_error from notification_deliveries d join push_subscriptions s on s.id=d.subscription_id where d.notification_id=$1 order by s.platform",
      [n.id],
    );
    expect(rows.map((r) => [r.platform, r.status])).toEqual([["ios", "gave_up"], ["web", "sent"]]);
    expect(rows[0].last_error).toContain("尚未接入");
    const { rows: st } = await pool.query("select delivery_status from notifications where id=$1", [n.id]);
    expect(st[0].delivery_status).toBe("partial");
  });

  it("失败退避重试；订阅失效（410）停用；免打扰时段不推送但站内照常", async () => {
    await updateNotifySettings(pool, PLAYER, { push_enabled: true });
    const sub = await subscribe(PLAYER);
    const [n] = await emit(pool, { type: "system", to: [PLAYER], params: { title: "x" } });
    await deliverPending(pool, { providers: fake(async () => { throw new Error("网络错误"); }) });
    let { rows } = await pool.query("select status, attempts, next_attempt_at > now() later from notification_deliveries where notification_id=$1", [n.id]);
    expect(rows[0]).toMatchObject({ status: "failed", attempts: 1, later: true });
    await pool.query("update notification_deliveries set next_attempt_at = now()");
    // 410：订阅失效，直接停用，不再重试
    await deliverPending(pool, { providers: fake(async () => { throw new PushSendError("订阅已失效（410）", true, false); }) });
    ({ rows } = await pool.query("select status from notification_deliveries where notification_id=$1", [n.id]));
    expect(rows[0].status).toBe("gave_up");
    const { rows: sb } = await pool.query("select disabled_at is not null off from push_subscriptions where id=$1", [sub]);
    expect(sb[0].off).toBe(true);

    const s = await getNotifySettings(pool, PLAYER);
    expect(inQuietHours({ ...s, quiet_enabled: true, quiet_start: "23:00", quiet_end: "08:00", timezone: "UTC" }, new Date("2026-12-07T02:00:00Z"))).toBe(true);
    expect(inQuietHours({ ...s, quiet_enabled: true, quiet_start: "23:00", quiet_end: "08:00", timezone: "UTC" }, new Date("2026-12-07T12:00:00Z"))).toBe(false);
    await pool.query("delete from notification_deliveries");
    await updateNotifySettings(pool, PLAYER, { quiet_enabled: true, quiet_start: "00:00", quiet_end: "23:59", timezone: "UTC" });
    await emit(pool, { type: "system", to: [PLAYER], params: { title: "夜里" } });
    expect((await pool.query("select count(*)::int n from notification_deliveries")).rows[0].n).toBe(0);
    expect((await unreadCounts(pool, PLAYER)).total).toBe(2);
  });
});
