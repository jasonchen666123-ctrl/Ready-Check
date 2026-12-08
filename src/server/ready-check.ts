import type { Pool } from "pg";
import { z } from "zod";
import { withTx, type Queryable } from "./db";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import { audit, emit, managersOf } from "./notifications";
import { tt } from "@/lib/i18n";

/**
 * 就绪确认（Ready Check）
 * - 团长、实际指挥、副团长可以在开打前 2 小时内或活动进行中发起，同一时间每场只有一个进行中的确认
 * - 参与者：活动开始前为已录取成员；开始后为在场成员（未离队、未标记未到场）；实际指挥总在其中
 * - 所有人回应后立即结束；超时由定时任务或下次读取时结算
 */
export const READY_CHECK_WINDOW_MIN = 120;
const startInput = z.object({ seconds: z.coerce.number().int().refine((n) => [30, 60, 90, 120].includes(n), "时长无效").default(60) });
const respondInput = z.object({ response: z.enum(["ready", "not_ready"]) });

async function broadcast(c: Queryable, userIds: string[], eventId: string, checkId: string) {
  if (!userIds.length) return;
  await c.query(
    "select pg_notify('rc_notify', json_build_object('u', u, 't', 'ready_check', 'event_id', $2::text, 'check_id', $3::text)::text) from unnest($1::uuid[]) u",
    [[...new Set(userIds)], eventId, checkId],
  );
}

async function participants(c: Queryable, ev: Record<string, any>) {
  const { rows } = ev.started_at
    ? await c.query(
        `select user_id, char_snapshot->>'name' as name, char_snapshot->>'class_id' as class_id
           from raid_members where event_id = $1 and left_at is null and not no_show`,
        [ev.id],
      )
    : await c.query(
        `select user_id, char_snapshot->>'name' as name, char_snapshot->>'class_id' as class_id
           from signups where event_id = $1 and status = 'accepted'`,
        [ev.id],
      );
  if (ev.commander_id && !rows.some((r) => r.user_id === ev.commander_id)) {
    const { rows: ch } = await c.query("select name, class_id from characters where id = $1", [ev.commander_character_id]);
    rows.push({ user_id: ev.commander_id, name: ch[0]?.name ?? "", class_id: ch[0]?.class_id ?? null });
  }
  return rows as { user_id: string; name: string; class_id: string | null }[];
}

/** 结算一个已到期或已全部回应的确认，并通知管理者 */
async function settle(c: Queryable, check: Record<string, any>, ev: any, reason: "expired" | "answered") {
  const { rows } = await c.query(
    "select response, count(*)::int n from ready_check_responses where check_id = $1 group by response",
    [check.id],
  );
  const n = { pending: 0, ready: 0, not_ready: 0 } as Record<string, number>;
  for (const r of rows) n[r.response] = r.n;
  await c.query(
    "update ready_checks set status = $2, closed_at = now() where id = $1 and status = 'open'",
    [check.id, reason === "expired" ? "expired" : "completed"],
  );
  const mgr = managersOf(ev);
  if (n.pending === 0 && n.not_ready === 0)
    await emit(c, { type: "ready_check_complete", to: mgr, eventId: ev.id, params: { ready: n.ready }, dedupe: `rcc:${check.id}` });
  else
    await emit(c, {
      type: "ready_check_incomplete", to: mgr, eventId: ev.id, dedupe: `rci:${check.id}`,
      params: { pending: n.pending, not_ready: n.not_ready, ready: n.ready },
    });
  const { rows: who } = await c.query("select user_id from ready_check_responses where check_id = $1", [check.id]);
  await broadcast(c, [...mgr, ...who.map((w) => w.user_id)], ev.id, check.id);
}

/** 定时任务：结算所有已过期的确认 */
export async function settleExpiredReadyChecks(pool: Pool) {
  const { rows } = await pool.query("select id from ready_checks where status = 'open' and expires_at <= now() limit 200");
  for (const r of rows)
    await withTx(pool, async (c) => {
      const { rows: ck } = await c.query("select * from ready_checks where id = $1 and status = 'open' for update skip locked", [r.id]);
      if (!ck[0]) return;
      const { rows: ev } = await c.query("select * from events where id = $1", [ck[0].event_id]);
      await settle(c, ck[0], ev[0], "expired");
    });
  return rows.length;
}

/** 活动取消或结束时，进行中的确认作废 */
export async function cancelOpenReadyChecks(c: Queryable, eventId: string) {
  await c.query("update ready_checks set status = 'cancelled', closed_at = now() where event_id = $1 and status = 'open'", [eventId]);
}

export async function startReadyCheck(pool: Pool, userId: string, eventId: string, raw: unknown) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { seconds } = startInput.parse(raw ?? {});
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from events where id = $1 for update", [eventId]);
    const ev = rows[0];
    if (!ev || ev.hidden_at) throw new AppError("NOT_FOUND", tt("活动不存在"));
    if (!managersOf(ev).includes(userId)) throw new AppError("FORBIDDEN", tt("只有团长、实际指挥或副团长可以发起就绪确认"));
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("活动已取消或已结束"));
    if (!ev.started_at && new Date(ev.start_at).getTime() - Date.now() > READY_CHECK_WINDOW_MIN * 60000)
      throw new AppError("INVALID_STATE", tt("开打前 {0} 小时内才能发起就绪确认", READY_CHECK_WINDOW_MIN / 60));
    // 上一个确认若已到期先结算；仍在进行中则不能重复发起
    const { rows: open } = await c.query("select * from ready_checks where event_id = $1 and status = 'open' for update", [eventId]);
    if (open[0]) {
      if (new Date(open[0].expires_at).getTime() > Date.now()) throw new AppError("INVALID_STATE", tt("已有进行中的就绪确认"));
      await settle(c, open[0], ev, "expired");
    }
    const people = await participants(c, ev);
    if (people.length < 2) throw new AppError("INVALID_STATE", tt("正式名单里还没有其他成员"));
    const { rows: ck } = await c.query(
      "insert into ready_checks (event_id, started_by, expires_at) values ($1, $2, now() + make_interval(secs => $3)) returning *",
      [eventId, userId, seconds],
    );
    const check = ck[0];
    await c.query(
      `insert into ready_check_responses (check_id, user_id, char_name, class_id, response, responded_at)
       select $1, u, n, cl, case when u = $5 then 'ready' else 'pending' end, case when u = $5 then now() end
         from unnest($2::uuid[], $3::text[], $4::text[]) as x(u, n, cl)`,
      [check.id, people.map((p) => p.user_id), people.map((p) => p.name), people.map((p) => p.class_id), userId],
    );
    await emit(c, {
      type: "ready_check", to: people.map((p) => p.user_id), exclude: userId, eventId,
      params: { seconds, check_id: check.id, expires_at: new Date(check.expires_at).toISOString() }, dedupe: `rc:${check.id}`,
    });
    await audit(c, userId, eventId, "ready_check.start", { seconds, participants: people.length });
    await broadcast(c, [...managersOf(ev), ...people.map((p) => p.user_id)], eventId, check.id);
    return { id: check.id as string, expires_at: check.expires_at as string };
  });
}

export async function respondReadyCheck(pool: Pool, userId: string, checkId: string, raw: unknown) {
  if (!isUuid(checkId)) throw new AppError("NOT_FOUND", tt("就绪确认不存在"));
  const { response } = respondInput.parse(raw);
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from ready_checks where id = $1 for update", [checkId]);
    const check = rows[0];
    if (!check) throw new AppError("NOT_FOUND", tt("就绪确认不存在"));
    const { rows: me } = await c.query("select * from ready_check_responses where check_id = $1 and user_id = $2 for update", [checkId, userId]);
    if (!me[0]) throw new AppError("FORBIDDEN", tt("你不在这次就绪确认的名单里"));
    const { rows: evr } = await c.query("select * from events where id = $1", [check.event_id]);
    const ev = evr[0];
    if (check.status === "open" && new Date(check.expires_at).getTime() <= Date.now()) {
      await settle(c, check, ev, "expired");
      throw new AppError("INVALID_STATE", tt("就绪确认已超时"));
    }
    if (check.status !== "open") throw new AppError("INVALID_STATE", tt("就绪确认已结束"));
    if (me[0].response === response) return { ok: true, response };
    await c.query("update ready_check_responses set response = $3, responded_at = now() where check_id = $1 and user_id = $2", [checkId, userId, response]);
    if (response === "not_ready")
      await emit(c, {
        type: "ready_check_declined", to: managersOf(ev), exclude: userId, eventId: ev.id,
        params: { name: me[0].char_name }, dedupe: `rcd:${checkId}:${userId}`,
      });
    const { rows: left } = await c.query("select count(*)::int n from ready_check_responses where check_id = $1 and response = 'pending'", [checkId]);
    if (left[0].n === 0) await settle(c, check, ev, "answered");
    else {
      const { rows: who } = await c.query("select user_id from ready_check_responses where check_id = $1", [checkId]);
      await broadcast(c, [...managersOf(ev), ...who.map((w) => w.user_id)], ev.id, checkId);
    }
    return { ok: true, response };
  });
}

export async function cancelReadyCheck(pool: Pool, userId: string, checkId: string) {
  if (!isUuid(checkId)) throw new AppError("NOT_FOUND", tt("就绪确认不存在"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query(
      "select r.*, e.leader_id, e.commander_id, e.assistant_id from ready_checks r join events e on e.id = r.event_id where r.id = $1 for update of r",
      [checkId],
    );
    const ck = rows[0];
    if (!ck) throw new AppError("NOT_FOUND", tt("就绪确认不存在"));
    if (!managersOf(ck).includes(userId)) throw new AppError("FORBIDDEN", tt("只有团长、实际指挥或副团长可以取消"));
    if (ck.status !== "open") return { ok: true };
    await c.query("update ready_checks set status = 'cancelled', closed_at = now() where id = $1", [checkId]);
    const { rows: who } = await c.query("select user_id from ready_check_responses where check_id = $1", [checkId]);
    await broadcast(c, [...managersOf(ck), ...who.map((w) => w.user_id)], ck.event_id, checkId);
    return { ok: true };
  });
}

/** 当前（或最近一次）就绪确认。只有管理者与参与者能看到。 */
export async function getReadyCheck(pool: Pool, userId: string, eventId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await pool.query("select * from events where id = $1", [eventId]);
  const ev = rows[0];
  if (!ev || ev.hidden_at || ev.status === "draft") throw new AppError("NOT_FOUND", tt("活动不存在"));
  const isManager = managersOf(ev).includes(userId);
  let { rows: ck } = await pool.query("select * from ready_checks where event_id = $1 order by started_at desc limit 1", [eventId]);
  if (ck[0]?.status === "open" && new Date(ck[0].expires_at).getTime() <= Date.now()) {
    await withTx(pool, async (c) => {
      const { rows: again } = await c.query("select * from ready_checks where id = $1 and status = 'open' for update", [ck[0].id]);
      if (again[0]) await settle(c, again[0], ev, "expired");
    });
    ({ rows: ck } = await pool.query("select * from ready_checks where id = $1", [ck[0].id]));
  }
  const check = ck[0] ?? null;
  const { rows: resp } = check
    ? await pool.query(
        `select user_id, char_name as name, class_id, response, responded_at from ready_check_responses
          where check_id = $1 order by case response when 'not_ready' then 0 when 'pending' then 1 else 2 end, char_name`,
        [check.id],
      )
    : { rows: [] as any[] };
  const mine = resp.find((r) => r.user_id === userId) ?? null;
  if (!isManager && !mine) {
    // 不是管理者也不在这次名单里：只告诉他有没有资格，不暴露其他人的回应
    const { rows: s } = await pool.query("select 1 from signups where event_id=$1 and user_id=$2 and status='accepted'", [eventId, userId]);
    if (!s[0]) throw new AppError("FORBIDDEN", tt("只有本场正式成员可以查看就绪确认"));
    return { event: pick(ev), check: null, responses: [], me: null, can_start: false, server_now: new Date().toISOString() };
  }
  const canStart =
    isManager && ev.status === "published" &&
    (!!ev.started_at || new Date(ev.start_at).getTime() - Date.now() <= READY_CHECK_WINDOW_MIN * 60000) &&
    check?.status !== "open";
  return {
    event: pick(ev),
    check: check && { id: check.id, status: check.status, started_at: check.started_at, expires_at: check.expires_at },
    responses: resp.map(({ user_id, ...r }) => ({ ...r, is_me: user_id === userId })),
    me: mine ? { response: mine.response } : null,
    is_manager: isManager,
    can_start: canStart,
    server_now: new Date().toISOString(),
  };
}

const pick = (ev: Record<string, any>) => ({
  id: ev.id, title: ev.title, instance_id: ev.instance_id, status: ev.status, start_at: ev.start_at, started_at: ev.started_at,
});
