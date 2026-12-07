import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { makePool, reset, expectCode, signupBody, smallEvent, newPlayer, hours, LEADER, PLAYER } from "./helpers";
import { submitSignup, reviewSignup, withdrawSignup, listSignupsForLeader } from "@/server/signups";
import { updateEvent, getEventForViewer, listPublicEvents, cancelEvent } from "@/server/events";
import {
  startEvent, endEvent, setNoShow, setLeadership, submitReviews, getReviewSheet, publishExpiredReviews,
  getPlayerReputation, listPlayerReviews, setPrivacy, reportReview, moderateReview, moderationQueue,
  reputationSummaries, upsertTag, checkComment, bayes, listReviewTasks, undoStartEvent,
} from "@/server/reputation";

const pool = makePool();
const ADMIN = { id: "00000000-0000-4000-8000-000000000009", isAdmin: true };

beforeAll(async () => {});
beforeEach(async () => {
  await reset(pool);
});
afterAll(async () => {
  await pool.end();
});

/** 一场即将开打的五人本：坦克、治疗、两名 DPS 录取；凯丽丝（创建者）任指挥 */
async function raid(over: Record<string, unknown> = {}) {
  const ev = await smallEvent(pool, {
    gather_at: hours(0.4), start_at: hours(0.5), signup_deadline: hours(0.3), ...over,
  });
  const tank = await newPlayer(pool, { class_id: "warrior", spec_id: "warrior-prot" });
  const heal = await newPlayer(pool, { class_id: "priest", spec_id: "priest-holy" });
  const dps1 = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
  const dps2 = await newPlayer(pool, { class_id: "mage", spec_id: "mage-frost" });
  const ids: Record<string, string> = {};
  for (const [k, p, spec, role] of [
    ["tank", tank, "warrior-prot", "tank"], ["heal", heal, "priest-holy", "healer"],
    ["dps1", dps1, "rogue-combat", "dps"], ["dps2", dps2, "mage-frost", "dps"],
  ] as const) {
    const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, spec, role));
    await reviewSignup(pool, LEADER, s.id, "accept");
    ids[k] = p.userId;
    ids[`${k}_signup`] = s.id;
  }
  return { ev, ...ids } as Record<string, any>;
}
async function finished(over: Record<string, unknown> = {}) {
  const r = await raid(over);
  await startEvent(pool, LEADER, r.ev.id);
  // 让活动「打了一个小时」，避免被标记为过短
  await pool.query("update events set started_at = now() - interval '1 hour' where id=$1", [r.ev.id]);
  await endEvent(pool, LEADER, r.ev.id);
  return r;
}
const rv = (reviewee_id: string, rating: number, tag_ids: string[] = [], comment = "") => ({ reviewee_id, rating, tag_ids, comment });
const status = async (event: string, from: string, to: string) =>
  (await pool.query("select status from raid_reviews where event_id=$1 and reviewer_id=$2 and reviewee_id=$3", [event, from, to])).rows[0]?.status;

describe("取消开始", () => {
  it("开始后可以撤销：清除参团成员快照，可重新开始或取消活动；结束后不能撤销；只有团长能操作", async () => {
    const r = await raid();
    await startEvent(pool, LEADER, r.ev.id);
    expect((await pool.query("select count(*)::int n from raid_members where event_id=$1", [r.ev.id])).rows[0].n).toBeGreaterThan(0);
    await expectCode(undoStartEvent(pool, r.tank, r.ev.id), "FORBIDDEN");
    await undoStartEvent(pool, LEADER, r.ev.id);
    const { rows } = await pool.query("select started_at, status from events where id=$1", [r.ev.id]);
    expect(rows[0]).toEqual({ started_at: null, status: "published" });
    expect((await pool.query("select count(*)::int n from raid_members where event_id=$1", [r.ev.id])).rows[0].n).toBe(0);
    await undoStartEvent(pool, LEADER, r.ev.id); // 幂等
    await startEvent(pool, LEADER, r.ev.id);
    await pool.query("update events set started_at = now() - interval '1 hour' where id=$1", [r.ev.id]);
    await endEvent(pool, LEADER, r.ev.id);
    await expectCode(undoStartEvent(pool, LEADER, r.ev.id), "INVALID_STATE");
  });
});

describe("团队身份与评价开关", () => {
  it("创建者默认就是实际指挥；可以改成已录取成员；列表和详情公开展示创建者与指挥", async () => {
    const r = await raid();
    let { event } = await getEventForViewer(pool, r.ev.id, null);
    expect(event.commander_id).toBe(LEADER);
    expect(event.leader_name).toBeTruthy();
    expect(event.review_enabled).toBe(true);
    await expectCode(setLeadership(pool, LEADER, r.ev.id, { position: "commander", user_id: PLAYER }), "VALIDATION"); // 未录取
    await setLeadership(pool, LEADER, r.ev.id, { position: "commander", user_id: r.tank });
    await setLeadership(pool, LEADER, r.ev.id, { position: "assistant", user_id: r.heal });
    ({ event } = await getEventForViewer(pool, r.ev.id, null));
    expect([event.commander_id, event.assistant_id]).toEqual([r.tank, r.heal]);
    const list = await listPublicEvents(pool, "cn", { q: "测试小队" });
    const card = list.items.find((e: any) => e.id === r.ev.id) as any;
    expect(card.leader_name).toBeTruthy();
    expect(card.commander_id).toBe(r.tank);
    expect(card.leader_rep).toMatchObject({ visibility: "all", is_new: true, avg: null });
    await expectCode(setLeadership(pool, r.tank, r.ev.id, { position: "commander", user_id: r.tank }), "FORBIDDEN");
  });

  it("活动开始后不能关闭评价，也不能取消活动", async () => {
    const r = await raid();
    const { event } = await getEventForViewer(pool, r.ev.id, { id: LEADER });
    const input = { ...event, leader_character_id: event.leader_character_id };
    await updateEvent(pool, LEADER, r.ev.id, { ...input, review_enabled: false }); // 开始前可以改
    await updateEvent(pool, LEADER, r.ev.id, { ...input, review_enabled: true });
    await startEvent(pool, LEADER, r.ev.id);
    await expectCode(updateEvent(pool, LEADER, r.ev.id, { ...input, review_enabled: false }), "INVALID_STATE");
    await expectCode(cancelEvent(pool, LEADER, r.ev.id, "跑了"), "INVALID_STATE");
  });

  it("关闭评价的活动结束后不产生评价任务，也不能提交", async () => {
    const r = await finished({ review_enabled: false });
    expect(await listReviewTasks(pool, r.tank)).toEqual([]);
    await expectCode(submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5)] }), "INVALID_STATE");
  });
});

describe("评价资格", () => {
  it("活动结束前不能评价；结束后生成评价任务和评价页（按职责给标签）", async () => {
    const r = await raid();
    await startEvent(pool, LEADER, r.ev.id);
    await expectCode(submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5)] }), "INVALID_STATE");
    await pool.query("update events set started_at = now() - interval '1 hour' where id=$1", [r.ev.id]);
    await endEvent(pool, LEADER, r.ev.id);
    const tasks = await listReviewTasks(pool, r.tank);
    expect(tasks[0]).toMatchObject({ id: r.ev.id, total: 4, done: 0, pending: 4 });
    const sheet = await getReviewSheet(pool, r.tank, r.ev.id);
    const leader = sheet.targets.find((t: any) => t.user_id === LEADER)!;
    const healer = sheet.targets.find((t: any) => t.user_id === r.heal)!;
    expect(leader.kind).toBe("leader");
    expect(leader.tags.every((t: any) => t.category === "leader")).toBe(true);
    expect(new Set(healer.tags.map((t: any) => t.category))).toEqual(new Set(["general", "healer"]));
    expect(sheet.targets.some((t: any) => t.user_id === r.tank)).toBe(false); // 不含自己
  });

  it("不能评价自己；没参加的人不能评价也不能被评价；标签必须适用于对方身份", async () => {
    const r = await finished();
    const outsider = await newPlayer(pool, { class_id: "hunter", spec_id: "hunter-mm" });
    await expectCode(submitReviews(pool, outsider.userId, r.ev.id, { reviews: [rv(LEADER, 1)] }), "FORBIDDEN");
    const res = await submitReviews(pool, r.tank, r.ev.id, {
      reviews: [rv(r.tank, 5), rv(outsider.userId, 1), rv(r.heal, 5, ["t_wall"]), rv(LEADER, 5, ["h_angel"]), rv(r.dps1, 5, ["d_carry", "g_team"])],
    });
    expect(res.results.map((x) => [x.ok, x.error?.slice(0, 6)])).toEqual([
      [false, "不能评价自己"], [false, "对方没有参加"], [false, "标签不适用于"], [false, "标签不适用于"], [true, undefined],
    ]);
  });

  it("同一活动对同一对象只能评一次：重复提交和并发提交都只保存一条", async () => {
    const r = await finished();
    await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5)] });
    const again = await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 1)] });
    expect(again.results[0]).toMatchObject({ ok: false });
    const dup = await submitReviews(pool, r.heal, r.ev.id, { reviews: [rv(LEADER, 4), rv(LEADER, 1)] });
    expect(dup.results.map((x) => x.ok)).toEqual([true, false]);
    const race = await Promise.allSettled(
      Array.from({ length: 8 }, () => submitReviews(pool, r.dps1, r.ev.id, { reviews: [rv(LEADER, 2)] })),
    );
    const saved = race.filter((x) => x.status === "fulfilled" && x.value.saved === 1).length;
    expect(saved).toBe(1);
    const { rows } = await pool.query("select count(*)::int n from raid_reviews where event_id=$1 and reviewee_id=$2", [r.ev.id, LEADER]);
    expect(rows[0].n).toBe(3);
  });

  it("评价窗口关闭后不能再评", async () => {
    const r = await finished();
    await pool.query("update events set review_deadline = now() - interval '1 second' where id=$1", [r.ev.id]);
    await expectCode(submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5)] }), "INVALID_STATE");
  });

  it("开始后被团长移出或自己退出，仍保留评价资格；团长不能借此躲差评", async () => {
    const r = await raid();
    await startEvent(pool, LEADER, r.ev.id);
    await reviewSignup(pool, LEADER, r.dps1_signup, "reject", { reason: "表现不好" });
    await withdrawSignup(pool, r.dps2, r.dps2_signup);
    const { rows } = await pool.query("select user_id, left_reason from raid_members where event_id=$1 and left_at is not null order by left_reason", [r.ev.id]);
    expect(rows.map((x) => x.left_reason)).toEqual(["left", "removed"]);
    await pool.query("update events set started_at = now() - interval '1 hour' where id=$1", [r.ev.id]);
    await endEvent(pool, LEADER, r.ev.id);
    const res = await submitReviews(pool, r.dps1, r.ev.id, { reviews: [rv(LEADER, 1, ["l_x_unclear"], "指挥不清楚，开荒节奏太乱")] });
    expect(res.saved).toBe(1);
    expect((await submitReviews(pool, r.dps2, r.ev.id, { reviews: [rv(LEADER, 2)] })).saved).toBe(1);
  });

  it("未到场只能在开始后宽限期内标记；被标未到场的人不能评价", async () => {
    const r = await raid();
    await startEvent(pool, LEADER, r.ev.id);
    await expectCode(setNoShow(pool, LEADER, r.ev.id, LEADER, true), "VALIDATION");
    await setNoShow(pool, LEADER, r.ev.id, r.dps2, true);
    await pool.query("update events set started_at = now() - interval '2 hours' where id=$1", [r.ev.id]);
    await expectCode(setNoShow(pool, LEADER, r.ev.id, r.dps1, true), "INVALID_STATE");
    await endEvent(pool, LEADER, r.ev.id);
    await expectCode(submitReviews(pool, r.dps2, r.ev.id, { reviews: [rv(LEADER, 1)] }), "FORBIDDEN");
  });
});

describe("双盲、统计与贝叶斯", () => {
  it("一方评完先不公开；对方也评后两条同时公开；窗口结束后其余评价公开", async () => {
    const r = await finished();
    const a = await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5, ["l_excellent", "l_fair"]), rv(r.heal, 4, ["h_angel"])] });
    expect(a.results.map((x) => x.status)).toEqual(["pending", "pending"]);
    let page = await getPlayerReputation(pool, null, LEADER);
    expect((page.leader as any).count).toBe(0);
    const b = await submitReviews(pool, LEADER, r.ev.id, { reviews: [rv(r.tank, 5, ["t_wall", "g_team"])] });
    expect(b.results[0].status).toBe("published");
    expect(await status(r.ev.id, r.tank, LEADER)).toBe("published");
    expect(await status(r.ev.id, r.tank, r.heal)).toBe("pending");
    page = await getPlayerReputation(pool, null, LEADER);
    expect(page.leader).toMatchObject({ count: 1, avg: 5, raids: 1 });
    await pool.query("update events set review_deadline = now() - interval '1 second' where id=$1", [r.ev.id]);
    expect(await publishExpiredReviews(pool)).toBe(1);
    const heal = await getPlayerReputation(pool, null, r.heal);
    expect(heal.member).toMatchObject({ count: 1, avg: 4 });
    expect((heal.member as any).role_scores.healer).toEqual({ count: 1, avg: 4 });
  });

  it("团长信用与团员信用分开统计；标签按次数排序；公开评价不含评价者身份", async () => {
    const r = await finished();
    await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5, ["l_excellent", "l_fair"])] });
    await submitReviews(pool, r.heal, r.ev.id, { reviews: [rv(LEADER, 3, ["l_excellent"], "整体不错，就是开得有点晚")] });
    await submitReviews(pool, r.dps1, r.ev.id, { reviews: [rv(r.tank, 2, ["t_x_threat"])] });
    await pool.query("update events set review_deadline = now() where id=$1", [r.ev.id]);
    const page = await getPlayerReputation(pool, null, LEADER);
    expect(page.leader).toMatchObject({ count: 2, avg: 4, dist: [0, 0, 1, 0, 1] });
    expect((page.leader as any).tags.slice(0, 2)).toEqual([{ id: "l_excellent", n: 2 }, { id: "l_fair", n: 1 }]);
    expect(page.member).toMatchObject({ count: 0, avg: null }); // 新玩家：暂无评价，不是 0 星
    const recent = (page.leader as any).recent;
    expect(recent).toHaveLength(2);
    for (const x of recent) expect(Object.keys(x)).not.toContain("reviewer_id");
    const tank = await getPlayerReputation(pool, null, r.tank);
    expect(tank.member).toMatchObject({ count: 1, avg: 2 });
    expect(tank.leader).toMatchObject({ count: 0 });
  });

  it("贝叶斯加权：一条五星的新玩家排在大量稳定好评的老玩家之后", () => {
    const m = 10, c = 4.2;
    expect(bayes(1, 5, m, c)).toBeLessThan(bayes(128, 4.9, m, c));
    expect(bayes(0, 0, m, c)).toBe(c);
  });

  it("评价分页游标稳定、不重复", async () => {
    const r = await finished();
    for (const who of [r.tank, r.heal, r.dps1, r.dps2]) await submitReviews(pool, who, r.ev.id, { reviews: [rv(LEADER, 4)] });
    await pool.query("update events set review_deadline = now() where id=$1", [r.ev.id]);
    await publishExpiredReviews(pool);
    const p1 = await listPlayerReviews(pool, null, LEADER, "leader", { limit: 3 });
    const p2 = await listPlayerReviews(pool, null, LEADER, "leader", { limit: 3, cursor: p1.next_cursor });
    expect(p1.items).toHaveLength(3);
    expect(p2.items).toHaveLength(1);
    expect(p2.next_cursor).toBeNull();
    expect(new Set([...p1.items, ...p2.items].map((x: any) => x.id)).size).toBe(4);
  });
});

describe("隐私", () => {
  it("隐藏后显示「评分未公开」而不是 0 分；隐藏不删除历史，也不影响别人继续评价；身份仍公开", async () => {
    const r = await finished();
    await setPrivacy(pool, LEADER, { leader_visibility: "hidden", member_visibility: "all" });
    expect((await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 5)] })).saved).toBe(1);
    await pool.query("update events set review_deadline = now() where id=$1", [r.ev.id]);
    const pub = await getPlayerReputation(pool, { id: r.heal }, LEADER);
    expect(pub.leader).toEqual({ visibility: "hidden" });
    expect(pub.organized.length).toBeGreaterThan(0); // 组织过的团仍公开
    const own = await getPlayerReputation(pool, { id: LEADER }, LEADER);
    expect(own.leader).toMatchObject({ count: 1, visibility: "hidden", self_view_of_hidden: true });
    const sum = await reputationSummaries(pool, [LEADER], "leader", r.heal);
    expect(sum[LEADER]).toEqual({ visibility: "hidden" });
    const { event } = await getEventForViewer(pool, r.ev.id, null);
    expect(event.commander_name).toBeTruthy();
    expect(event.leader_rep).toEqual({ visibility: "hidden" });
    expect((await listPlayerReviews(pool, null, LEADER, "leader")).items).toEqual([]);
  });

  it("仅公开星级和标签：文字评价对外隐藏，本人可见", async () => {
    const r = await finished();
    await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 4, ["l_fair"], "分配公平，讲解耐心")] });
    await pool.query("update events set review_deadline = now() where id=$1", [r.ev.id]);
    await publishExpiredReviews(pool);
    await setPrivacy(pool, LEADER, { leader_visibility: "no_text", member_visibility: "all" });
    const other = await listPlayerReviews(pool, null, LEADER, "leader");
    expect(other.items[0]).toMatchObject({ rating: 4, comment: null, tag_ids: ["l_fair"] });
    const self = await listPlayerReviews(pool, { id: LEADER }, LEADER, "leader");
    expect(self.items[0].comment).toBe("分配公平，讲解耐心");
  });

  it("隐藏的团长不参与评分筛选；申请者列表里隐藏者只显示未公开", async () => {
    const r = await raid();
    await setPrivacy(pool, r.tank, { leader_visibility: "all", member_visibility: "hidden" });
    const apps = await listSignupsForLeader(pool, LEADER, r.ev.id);
    const t = apps.find((x: any) => x.user_id === r.tank) as any;
    expect(t.member_rep).toEqual({ visibility: "hidden" });
    const h = apps.find((x: any) => x.user_id === r.heal) as any;
    expect(h.member_rep).toMatchObject({ visibility: "all", is_new: true });
    await setPrivacy(pool, LEADER, { leader_visibility: "hidden", member_visibility: "all" });
    const byScore = await listPublicEvents(pool, "cn", { minLeaderScore: 1 });
    expect(byScore.items.some((e: any) => e.id === r.ev.id)).toBe(false);
    const hiddenOnly = await listPublicEvents(pool, "cn", { leaderPublic: false });
    expect(hiddenOnly.items.every((e: any) => e.leader_rep.visibility === "hidden")).toBe(true);
  });
});

describe("风控、举报与审核", () => {
  it("文字评价拦截联系方式和人身攻击", async () => {
    expect(checkComment("加我微信 abc12345")).toMatch(/联系方式/);
    expect(checkComment("打得像个傻逼")).toMatch(/人身攻击/);
    expect(checkComment("you idiot")).toMatch(/人身攻击/);
    expect(checkComment("坦克仇恨可以再稳一点，整体不错")).toBeNull();
    const r = await finished();
    const res = await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 1, [], "QQ: 12345678 私聊")] });
    expect(res.results[0]).toMatchObject({ ok: false });
  });

  it("过短的活动、互刷五星会被标记，供管理员审核", async () => {
    const r = await raid();
    await startEvent(pool, LEADER, r.ev.id);
    await endEvent(pool, LEADER, r.ev.id); // 0 分钟
    await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(r.heal, 5)] });
    const { rows } = await pool.query("select flags from raid_reviews where event_id=$1", [r.ev.id]);
    expect(rows[0].flags).toContain("short_event");
    // 再来两场，坦克和治疗互刷五星
    for (let i = 0; i < 2; i++) {
      const x = await finished();
      await submitReviews(pool, x.tank, x.ev.id, { reviews: [rv(x.heal, 5)] });
      await submitReviews(pool, x.heal, x.ev.id, { reviews: [rv(x.tank, 5)] });
      // 把这两位换成同一对人：直接改数据模拟「同一对玩家」
      await pool.query("update raid_reviews set reviewer_id=$1, reviewee_id=$2 where event_id=$3 and reviewer_id=$4", [r.tank, r.heal, x.ev.id, x.tank]);
      await pool.query("update raid_reviews set reviewer_id=$1, reviewee_id=$2 where event_id=$3 and reviewer_id=$4", [r.heal, r.tank, x.ev.id, x.heal]);
    }
    await submitReviews(pool, r.heal, r.ev.id, { reviews: [rv(r.tank, 5)] });
    const { rows: f } = await pool.query("select flags from raid_reviews where event_id=$1 and reviewer_id=$2", [r.ev.id, r.heal]);
    expect(f[0].flags).toContain("mutual_five_star_repeat");
    const q = await moderationQueue(pool, ADMIN);
    expect(q.flagged.length).toBeGreaterThan(0);
    expect(q.flagged[0]).toHaveProperty("reviewer_name"); // 后台保留评价者身份
    await expectCode(moderationQueue(pool, { isAdmin: false }), "FORBIDDEN");
  });

  it("举报与申诉；管理员判定无效后不计分；团长不能删除差评，普通玩家不能审核", async () => {
    const r = await finished();
    await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 1, ["l_x_chaos"])] });
    await submitReviews(pool, r.heal, r.ev.id, { reviews: [rv(LEADER, 5)] });
    await pool.query("update events set review_deadline = now() where id=$1", [r.ev.id]);
    await publishExpiredReviews(pool);
    const { rows } = await pool.query("select id from raid_reviews where reviewer_id=$1", [r.tank]);
    const id = rows[0].id;
    await expectCode(reportReview(pool, r.heal, id, { kind: "appeal", reason: "不是我" }), "FORBIDDEN"); // 只有本人能申诉
    await expectCode(reportReview(pool, r.tank, id, { kind: "report", reason: "举报自己" }), "VALIDATION");
    await reportReview(pool, LEADER, id, { kind: "appeal", reason: "这场组织得很顺，是恶意差评" });
    await expectCode(reportReview(pool, LEADER, id, { kind: "appeal", reason: "再申诉一次" }), "VALIDATION");
    await reportReview(pool, r.dps1, id, { kind: "report", reason: "与事实不符" });
    await expectCode(moderateReview(pool, { id: LEADER }, id, { action: "invalidate" }), "FORBIDDEN");
    expect((await getPlayerReputation(pool, null, LEADER)).leader).toMatchObject({ count: 2, avg: 3 });
    await moderateReview(pool, ADMIN, id, { action: "invalidate", note: "恶意差评" });
    expect((await getPlayerReputation(pool, null, LEADER)).leader).toMatchObject({ count: 1, avg: 5 });
    const { rows: rep } = await pool.query("select status from review_reports where review_id=$1", [id]);
    expect(rep.map((x) => x.status)).toEqual(["upheld", "upheld"]);
    const { rows: log } = await pool.query("select action from review_moderation_logs where review_id=$1", [id]);
    expect(log.map((x) => x.action)).toEqual(["review.invalidate"]);
    await moderateReview(pool, ADMIN, id, { action: "restore" });
    expect((await getPlayerReputation(pool, null, LEADER)).leader).toMatchObject({ count: 2 });
  });

  it("双盲中的评价对外不存在：不能被举报", async () => {
    const r = await finished();
    await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(LEADER, 1)] });
    const { rows } = await pool.query("select id from raid_reviews where reviewer_id=$1", [r.tank]);
    await expectCode(reportReview(pool, LEADER, rows[0].id, { kind: "appeal", reason: "看不到也想申诉" }), "NOT_FOUND");
  });

  it("管理员可以新增、停用标签；停用的标签不能再用；非管理员不能改", async () => {
    await upsertTag(pool, ADMIN, { id: "g_shotcaller", target: "member", category: "general", polarity: "positive", name_zh: "报点清晰", name_en: "Clear Callouts" });
    await expectCode(upsertTag(pool, { id: LEADER }, { id: "x_y", target: "member", category: "general", polarity: "positive", name_zh: "x", name_en: "x" }), "FORBIDDEN");
    await expectCode(upsertTag(pool, ADMIN, { id: "bad_mix", target: "leader", category: "general", polarity: "positive", name_zh: "x", name_en: "x" }), "VALIDATION");
    const r = await finished();
    expect((await submitReviews(pool, r.tank, r.ev.id, { reviews: [rv(r.heal, 5, ["g_shotcaller"])] })).saved).toBe(1);
    await upsertTag(pool, ADMIN, { active: false }, "g_shotcaller");
    const res = await submitReviews(pool, r.dps1, r.ev.id, { reviews: [rv(r.heal, 5, ["g_shotcaller"])] });
    expect(res.results[0].ok).toBe(false);
  });
});
