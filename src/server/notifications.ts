import type { Pool } from "pg";
import { z } from "zod";
import { withTx, type Queryable } from "./db";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import {
  metaOf, renderNotification, notifyLocaleOf, NOTIFY_LOCALES, NOTIFY_CATEGORIES, REMINDER_OFFSETS, SETTING_KEYS,
  type NotifyCategory, type NotifyLocale, type NotifyParams, type NotifyPriority, type NotifyType, type SettingKey,
} from "@/lib/notify-templates";
import { tt } from "@/lib/i18n";
import { lang } from "@/lib/i18n";

/* ═════════════════════════ 发送 ═════════════════════════ */

export type EmitInput = {
  type: NotifyType;
  to: (string | null | undefined)[];
  eventId?: string | null;
  characterId?: string | null;
  params?: NotifyParams;
  /** 去重键：同一接收者同一键只会收到一次（例如重复发布相同名单） */
  dedupe?: string | ((userId: string) => string | null) | null;
  /** 操作者本人不收自己触发的通知 */
  exclude?: string | null;
  priority?: NotifyPriority;
};

/** 团长、实际指挥、副团长（去重） */
export const managersOf = (ev: { leader_id: string; commander_id?: string | null; assistant_id?: string | null }) =>
  [...new Set([ev.leader_id, ev.commander_id, ev.assistant_id].filter(Boolean) as string[])];

export function actionUrl(kind: string, eventId: string | null, userId: string) {
  const a = metaOf(kind).action;
  if (a === "profile") return `/players/${userId}`;
  if (a === "none" || !eventId) return "";
  return {
    raid: `/raids/${eventId}`,
    roster: `/raids/${eventId}#roster`,
    leader: `/leader/raids/${eventId}`,
    ready_check: `/raids/${eventId}/ready-check`,
    review: `/raids/${eventId}/review`,
    chat: `/raids/${eventId}#chat`,
  }[a];
}

/**
 * 在调用方事务内写入通知（与业务数据同时提交或同时回滚）。
 * 写入后：按个人设置排队系统推送；通过 pg_notify 让在线设备实时刷新（提交后才会送达）。
 */
export async function emit(c: Queryable, input: EmitInput) {
  const to = [...new Set(input.to.filter((u): u is string => !!u && u !== input.exclude))];
  if (!to.length) return [] as { id: string; user_id: string }[];
  const meta = metaOf(input.type);
  let ev: Record<string, any> | null = null;
  if (input.eventId) {
    const { rows } = await c.query("select id, title, instance_id, start_at from events where id = $1", [input.eventId]);
    ev = rows[0] ?? null;
  }
  const params: NotifyParams = { ...(ev ? { raid: ev.title, instance: ev.instance_id } : {}), ...input.params };
  const priority = input.priority ?? meta.priority;
  // 站内消息的回退文案（中文）；消息中心会按接收者的语言和时区重新渲染
  const { title, body } = renderNotification({ kind: input.type, params }, "zh-CN", "Asia/Shanghai");
  const keys = to.map((u) => (typeof input.dedupe === "function" ? input.dedupe(u) : input.dedupe ?? null));
  const urls = to.map((u) => actionUrl(input.type, input.eventId ?? null, u));
  const { rows } = await c.query(
    `insert into notifications (user_id, event_id, kind, title, body, category, priority, params, character_id, action_url, dedupe_key)
     select u, $2, $3, $4, $5, $6, $7, $8, $9, url, k
       from unnest($1::uuid[], $10::text[], $11::text[]) as x(u, url, k)
     on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
     returning id, user_id`,
    [to, input.eventId ?? null, input.type, title, body, meta.category, priority, params, input.characterId ?? null, urls, keys],
  );
  if (!rows.length) return rows;
  await queuePush(c, rows, meta.setting);
  await c.query(
    "select pg_notify('rc_notify', json_build_object('u', u, 't', 'new', 'id', id)::text) from unnest($1::uuid[], $2::uuid[]) as x(u, id)",
    [rows.map((r) => r.user_id), rows.map((r) => r.id)],
  );
  return rows as { id: string; user_id: string }[];
}

/* ═════════════════════════ 个人设置 ═════════════════════════ */

export const DEFAULT_SETTINGS = {
  application: true, roster: true, raid_change: true, new_applicant: true, start_reminder: true, ready_check: true,
  reputation: true, system: true, push_enabled: false, sound: true, quiet_enabled: false,
  quiet_start: "23:00", quiet_end: "08:00", timezone: "UTC", locale: "zh-CN" as NotifyLocale, reminder_offsets: [30, 5],
};
export type NotifySettings = typeof DEFAULT_SETTINGS;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "时间格式应为 HH:MM");
const settingsInput = z.object({
  ...Object.fromEntries(SETTING_KEYS.map((k) => [k, z.boolean()])),
  push_enabled: z.boolean(),
  sound: z.boolean(),
  quiet_enabled: z.boolean(),
  quiet_start: hhmm,
  quiet_end: hhmm,
  timezone: z.string().max(64).refine((tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } }, "时区无效"),
  locale: z.enum(NOTIFY_LOCALES as [NotifyLocale, ...NotifyLocale[]]),
  reminder_offsets: z.array(z.number().int().refine((n) => (REMINDER_OFFSETS as readonly number[]).includes(n), "提醒时间无效")).max(5),
}).partial();

function rowToSettings(r: Record<string, any> | undefined): NotifySettings {
  // 还没保存过设置：通知语言跟随当前界面语言（网站默认英文）
  if (!r) return { ...DEFAULT_SETTINGS, locale: notifyLocaleOf(lang()) };
  return {
    ...DEFAULT_SETTINGS,
    ...Object.fromEntries(Object.keys(DEFAULT_SETTINGS).filter((k) => r[k] !== undefined).map((k) => [k, r[k]])),
    quiet_start: String(r.quiet_start).slice(0, 5),
    quiet_end: String(r.quiet_end).slice(0, 5),
  } as NotifySettings;
}

export async function getNotifySettings(db: Queryable, userId: string) {
  const { rows } = await db.query("select * from notification_settings where user_id = $1", [userId]);
  return rowToSettings(rows[0]);
}

export async function updateNotifySettings(pool: Pool, userId: string, raw: unknown) {
  const patch = settingsInput.parse(raw);
  if (patch.reminder_offsets) patch.reminder_offsets = [...new Set(patch.reminder_offsets)].sort((a, b) => b - a);
  return withTx(pool, async (c) => {
    const cur = await getNotifySettings(c, userId);
    const next = { ...cur, ...patch } as NotifySettings;
    const cols = Object.keys(DEFAULT_SETTINGS);
    await c.query(
      `insert into notification_settings (user_id, ${cols.join(",")}, updated_at)
       values ($1, ${cols.map((_, i) => `$${i + 2}`).join(",")}, now())
       on conflict (user_id) do update set ${cols.map((k) => `${k} = excluded.${k}`).join(",")}, updated_at = now()`,
      [userId, ...cols.map((k) => (next as any)[k])],
    );
    // 提醒时间变了：重排这个人所有未开打活动的提醒
    if (patch.reminder_offsets) await syncRemindersForUser(c, userId);
    return next;
  });
}

/** 免打扰时段（按玩家设置的时区判断，支持跨午夜） */
export function inQuietHours(s: Pick<NotifySettings, "quiet_enabled" | "quiet_start" | "quiet_end" | "timezone">, now = new Date()) {
  if (!s.quiet_enabled) return false;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: s.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const cur = m(parts), a = m(s.quiet_start), b = m(s.quiet_end);
  return a === b ? false : a < b ? cur >= a && cur < b : cur >= a || cur < b;
}

/** 系统推送排队：玩家开启推送、该类通知开启、不在免打扰时段，且设备已授权订阅 */
async function queuePush(c: Queryable, rows: { id: string; user_id: string }[], setting: SettingKey) {
  const users = [...new Set(rows.map((r) => r.user_id))];
  const { rows: st } = await c.query("select * from notification_settings where user_id = any($1::uuid[])", [users]);
  const byUser = new Map(st.map((r) => [r.user_id as string, rowToSettings(r)]));
  const allowed = users.filter((u) => {
    const s = byUser.get(u);
    return s && s.push_enabled && s[setting] && !inQuietHours(s);
  });
  if (!allowed.length) return;
  const ids = rows.filter((r) => allowed.includes(r.user_id)).map((r) => r.id);
  const { rowCount } = await c.query(
    `insert into notification_deliveries (notification_id, subscription_id)
     select n.id, s.id from notifications n join push_subscriptions s on s.user_id = n.user_id and s.disabled_at is null
      where n.id = any($1::uuid[]) on conflict do nothing`,
    [ids],
  );
  if (rowCount) {
    await c.query(
      `update notifications n set delivery_status = 'queued'
        where n.id = any($1::uuid[]) and exists (select 1 from notification_deliveries d where d.notification_id = n.id)`,
      [ids],
    );
  }
}

/* ═════════════════════════ 读取 ═════════════════════════ */

export type TargetState = "ok" | "cancelled" | "completed" | "deleted" | "unavailable" | "no_access" | "closed";

const LIST_SQL = `
  select n.id, n.event_id, n.kind, n.title, n.body, n.category, n.priority, n.params, n.action_url, n.read_at,
         n.created_at, n.character_id,
         e.id as e_id, e.status as e_status, e.hidden_at as e_hidden, e.instance_id as e_instance,
         e.leader_id as e_leader, e.commander_id as e_commander, e.assistant_id as e_assistant,
         e.review_deadline as e_review_deadline
    from notifications n left join events e on e.id = n.event_id`;

function shape(r: Record<string, any>, userId: string, locale?: NotifyLocale, timeZone?: string) {
  const meta = metaOf(r.kind);
  let state: TargetState = "ok";
  let url: string | null = r.action_url || null;
  const hadEvent = !!r.params?.raid;
  if (meta.action !== "none" && meta.action !== "profile") {
    if (!r.e_id) { state = hadEvent ? "deleted" : "ok"; url = hadEvent ? null : url; }
    else if (r.e_hidden) { state = "unavailable"; url = null; }
    else {
      const detail = `/raids/${r.e_id}`;
      if (meta.action === "leader" && ![r.e_leader, r.e_commander, r.e_assistant].includes(userId)) { state = "no_access"; url = detail; }
      else if (r.e_status === "cancelled") { state = "cancelled"; url = detail; }
      else if (meta.action === "review" && r.e_review_deadline && new Date(r.e_review_deadline) < new Date()) { state = "closed"; url = detail; }
      else if (r.e_status === "completed" && meta.action === "ready_check") { state = "completed"; url = detail; }
    }
  }
  const rendered = locale ? renderNotification({ kind: r.kind, params: r.params, title: r.title, body: r.body }, locale, timeZone) : null;
  return {
    id: r.id as string,
    kind: r.kind as string,
    category: r.category as NotifyCategory,
    priority: r.priority as NotifyPriority,
    params: r.params as NotifyParams,
    title: rendered?.title ?? r.title,
    body: rendered?.body ?? r.body,
    event_id: r.e_id ?? null,
    instance_id: r.e_instance ?? r.params?.instance ?? null,
    read: !!r.read_at,
    created_at: r.created_at as string,
    target: { state, url },
  };
}
export type NotificationItem = ReturnType<typeof shape>;

const listQuery = z.object({
  category: z.enum(["all", ...NOTIFY_CATEGORIES] as [string, ...string[]]).default("all"),
  unread: z.coerce.boolean().default(false),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  locale: z.enum(NOTIFY_LOCALES as [NotifyLocale, ...NotifyLocale[]]).optional(),
});

/** 分页：按 (created_at, id) 游标倒序 */
export async function listNotifications(db: Queryable, userId: string, raw: Record<string, unknown> = {}) {
  const q = listQuery.parse(raw);
  const args: unknown[] = [userId];
  let where = "n.user_id = $1 and n.deleted_at is null";
  if (q.category !== "all") { args.push(q.category); where += ` and n.category = $${args.length}`; }
  if (q.unread) where += " and n.read_at is null";
  if (q.cursor) {
    const [ts, id] = q.cursor.split("|");
    if (!ts || !isUuid(id ?? "") || Number.isNaN(Date.parse(ts))) throw new AppError("VALIDATION", tt("游标无效"));
    args.push(ts, id);
    where += ` and (n.created_at, n.id) < ($${args.length - 1}::timestamptz, $${args.length}::uuid)`;
  }
  args.push(q.limit + 1);
  const { rows } = await db.query(
    `${LIST_SQL.replace("n.created_at, n.character_id", "to_char(n.created_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as cur, n.created_at, n.character_id")}
      where ${where} order by n.created_at desc, n.id desc limit $${args.length}`,
    args,
  );
  const more = rows.length > q.limit;
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return {
    items: page.map((r) => shape(r, userId, q.locale)),
    next_cursor: more && last ? `${last.cur}|${last.id}` : null,
    unread: await unreadCounts(db, userId),
  };
}

export async function getNotification(db: Queryable, userId: string, id: string, locale?: NotifyLocale) {
  if (!isUuid(id)) return null;
  const { rows } = await db.query(`${LIST_SQL} where n.id = $1 and n.user_id = $2 and n.deleted_at is null`, [id, userId]);
  return rows[0] ? shape(rows[0], userId, locale) : null;
}

export async function unreadCounts(db: Queryable, userId: string) {
  const { rows } = await db.query(
    `select category, count(*)::int n from notifications
      where user_id = $1 and read_at is null and deleted_at is null group by category`,
    [userId],
  );
  const by = Object.fromEntries(NOTIFY_CATEGORIES.map((c) => [c, 0])) as Record<NotifyCategory, number>;
  for (const r of rows) by[r.category as NotifyCategory] = r.n;
  return { total: Object.values(by).reduce((a, b) => a + b, 0), by_category: by };
}

/** 兼容旧调用 */
export async function unreadCount(db: Queryable, userId: string) {
  return (await unreadCounts(db, userId)).total;
}

/* ═════════════════════════ 已读、删除（只影响自己的通知记录） ═════════════════════════ */

const readInput = z.object({
  ids: z.array(z.string().uuid()).max(200).optional(),
  all: z.boolean().optional(),
  category: z.enum(NOTIFY_CATEGORIES as [string, ...string[]]).optional(),
});

async function syncDevices(db: Queryable, userId: string) {
  await db.query("select pg_notify('rc_notify', json_build_object('u', $1::text, 't', 'sync')::text)", [userId]);
}

export async function markRead(db: Queryable, userId: string, raw: unknown = { all: true }) {
  const q = readInput.parse(raw ?? { all: true });
  if (!q.all && !q.ids?.length) throw new AppError("VALIDATION", tt("请指定要标为已读的消息"));
  const args: unknown[] = [userId];
  let where = "user_id = $1 and read_at is null and deleted_at is null";
  if (!q.all) { args.push(q.ids); where += " and id = any($2::uuid[])"; }
  if (q.category) { args.push(q.category); where += ` and category = $${args.length}`; }
  const { rowCount } = await db.query(`update notifications set read_at = now() where ${where}`, args);
  if (rowCount) await syncDevices(db, userId);
  return { updated: rowCount ?? 0, unread: await unreadCounts(db, userId) };
}

/** 兼容旧调用 */
export const markAllRead = (db: Queryable, userId: string) => markRead(db, userId, { all: true });

export async function deleteNotifications(db: Queryable, userId: string, ids: string[]) {
  const list = ids.filter(isUuid);
  if (!list.length) throw new AppError("VALIDATION", tt("请指定要删除的消息"));
  const { rowCount } = await db.query(
    "update notifications set deleted_at = now() where user_id = $1 and id = any($2::uuid[]) and deleted_at is null",
    [userId, list],
  );
  if (rowCount) await syncDevices(db, userId);
  return { deleted: rowCount ?? 0, unread: await unreadCounts(db, userId) };
}

/* ═════════════════════════ 开团定时提醒 ═════════════════════════ */

/**
 * 按活动当前状态重排提醒（幂等）：
 * - 正式 / 替补成员按个人设置的提前量；团长、指挥、副团长固定提前 30 分钟
 * - 时间变了：旧提醒取消、按新时间重排；退出、被移出、取消、开始后：取消
 */
export async function syncReminders(c: Queryable, eventId: string) {
  const { rows } = await c.query(
    "select id, status, start_at, started_at, leader_id, commander_id, assistant_id from events where id = $1",
    [eventId],
  );
  const ev = rows[0];
  const want = new Map<string, { user_id: string; audience: string; offset_min: number; fire_at: Date }>();
  if (ev && ev.status === "published" && !ev.started_at) {
    const start = new Date(ev.start_at).getTime();
    const mgr = managersOf(ev);
    const add = (user_id: string, audience: string, offset_min: number) => {
      const fire_at = new Date(start - offset_min * 60000);
      if (fire_at.getTime() > Date.now()) want.set(`${user_id}|${audience}|${offset_min}`, { user_id, audience, offset_min, fire_at });
    };
    for (const m of mgr) add(m, "manager", 30);
    const { rows: mem } = await c.query(
      `select distinct s.user_id, coalesce(ns.reminder_offsets, '{30,5}') offs
         from signups s left join notification_settings ns on ns.user_id = s.user_id
        where s.event_id = $1 and s.status in ('accepted','bench')`,
      [eventId],
    );
    for (const m of mem) if (!mgr.includes(m.user_id)) for (const o of m.offs as number[]) add(m.user_id, "member", o);
  }
  const { rows: cur } = await c.query(
    "select id, user_id, audience, offset_min, fire_at from notification_reminders where event_id = $1 and status = 'pending'",
    [eventId],
  );
  const stale: number[] = [];
  for (const r of cur) {
    const w = want.get(`${r.user_id}|${r.audience}|${r.offset_min}`);
    if (w && new Date(r.fire_at).getTime() === w.fire_at.getTime()) want.delete(`${r.user_id}|${r.audience}|${r.offset_min}`);
    else stale.push(r.id);
  }
  if (stale.length) await c.query("update notification_reminders set status = 'cancelled' where id = any($1::bigint[])", [stale]);
  const add = [...want.values()];
  if (add.length)
    await c.query(
      `insert into notification_reminders (user_id, event_id, audience, offset_min, fire_at)
       select u, $1, a, o, f from unnest($2::uuid[], $3::text[], $4::int[], $5::timestamptz[]) as x(u, a, o, f)
       on conflict (user_id, event_id, audience, offset_min, fire_at) do update set status = 'pending'`,
      [eventId, add.map((x) => x.user_id), add.map((x) => x.audience), add.map((x) => x.offset_min), add.map((x) => x.fire_at.toISOString())],
    );
  return { scheduled: add.length, cancelled: stale.length };
}

export async function syncRemindersForUser(c: Queryable, userId: string) {
  const { rows } = await c.query(
    `select distinct e.id from events e
      where e.status = 'published' and e.started_at is null and e.start_at > now()
        and (e.leader_id = $1 or e.commander_id = $1 or e.assistant_id = $1
             or exists (select 1 from signups s where s.event_id = e.id and s.user_id = $1 and s.status in ('accepted','bench')))`,
    [userId],
  );
  for (const r of rows) await syncReminders(c, r.id);
}

/** 到点的提醒：发出「即将开团」通知；活动已取消、已开始或已过开打时间的直接作废 */
export async function runDueReminders(pool: Pool, now = new Date()) {
  return withTx(pool, async (c) => {
    const { rows } = await c.query(
      `select r.*, e.status e_status, e.start_at, e.started_at, e.max_size
         from notification_reminders r join events e on e.id = r.event_id
        where r.status = 'pending' and r.fire_at <= $1
        order by r.fire_at for update of r skip locked limit 500`,
      [now.toISOString()],
    );
    let sent = 0;
    for (const r of rows) {
      const start = new Date(r.start_at).getTime();
      if (r.e_status !== "published" || r.started_at || start <= now.getTime() ||
          new Date(r.fire_at).getTime() !== start - r.offset_min * 60000) {
        await c.query("update notification_reminders set status = 'cancelled' where id = $1", [r.id]);
        continue;
      }
      const minutes = Math.max(1, Math.round((start - now.getTime()) / 60000));
      const dedupe = `start:${r.event_id}:${r.audience}:${r.offset_min}:${start}`;
      if (r.audience === "manager") {
        const { rows: n } = await c.query("select count(*)::int n from signups where event_id = $1 and status = 'accepted'", [r.event_id]);
        await emit(c, {
          type: "leader_starting_soon", to: [r.user_id], eventId: r.event_id, dedupe,
          params: { minutes, accepted: n[0].n, total: r.max_size, open: Math.max(0, r.max_size - n[0].n) },
        });
      } else {
        await emit(c, { type: "starting_soon", to: [r.user_id], eventId: r.event_id, dedupe, params: { minutes } });
      }
      await c.query("update notification_reminders set status = 'sent', sent_at = now() where id = $1", [r.id]);
      sent++;
    }
    return sent;
  });
}

/* ═════════════════════════ 审计 ═════════════════════════ */
export async function audit(
  db: Queryable,
  actorId: string | null,
  eventId: string | null,
  action: string,
  detail: Record<string, unknown> = {},
  signupId: string | null = null,
) {
  await db.query(
    "insert into audit_logs (actor_id, event_id, signup_id, action, detail) values ($1,$2,$3,$4,$5)",
    [actorId, eventId, signupId, action, detail],
  );
}
