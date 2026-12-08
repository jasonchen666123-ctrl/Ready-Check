import type { Pool } from "pg";
import { z } from "zod";
import { withTx, type Queryable } from "./db";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import { audit, emit, managersOf } from "./notifications";
import { tt } from "@/lib/i18n";

/**
 * 团聊天
 * - 读：能看到这个团的人都能看（草稿、被管理员隐藏的团除外）
 * - 写：按团长设置的发言权限；被禁言的人不能发言；只有团长、实际指挥、副团长能发公告、置顶、删除别人的消息、禁言
 * - 同一账号在同一团每 2 秒最多发 1 条；单条最多 500 字
 * 返回给前端的数据不含邮箱、私密备注等，只有昵称/角色名和用户 id（用于打开信用主页）
 */
export const CHAT_POLICIES = ["everyone", "signed_up", "roster", "leaders", "off"] as const;
export type ChatPolicy = (typeof CHAT_POLICIES)[number];

const sendInput = z.object({
  body: z.string().trim().min(1, "消息不能为空").max(500, "单条消息最多 500 字"),
  announce: z.boolean().default(false),
  pin: z.boolean().optional(),
});

type Viewer = { id: string; isAdmin?: boolean; regionId?: string | null } | null;

async function loadEvent(db: Queryable, eventId: string, viewer: Viewer, lock = false) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await db.query(
    `select e.*, r.region_id from events e join realms r on r.id = e.realm_id where e.id = $1 ${lock ? "for share of e" : ""}`,
    [eventId],
  );
  const ev = rows[0];
  if (!ev) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const mgr = managersOf(ev).includes(viewer?.id ?? "");
  if ((ev.status === "draft" || ev.hidden_at) && !mgr && !viewer?.isAdmin) throw new AppError("NOT_FOUND", tt("活动不存在"));
  return ev;
}

/** 当前用户在这个团里的身份与发言权限 */
async function standing(db: Queryable, ev: any, viewer: Viewer) {
  if (!viewer) return { canPost: false, reason: "login", isManager: false, role: "visitor", name: "", cls: null as string | null };
  const isManager = managersOf(ev).includes(viewer.id);
  const role = viewer.id === ev.leader_id ? "leader" : viewer.id === ev.commander_id ? "commander" : viewer.id === ev.assistant_id ? "assistant" : "member";
  const { rows: s } = await db.query(
    "select status, char_snapshot from signups where event_id = $1 and user_id = $2 and status in ('pending','accepted','bench') limit 1",
    [ev.id, viewer.id],
  );
  const signup = s[0];
  let name = signup?.char_snapshot?.name as string | undefined;
  let cls = (signup?.char_snapshot?.class_id as string | undefined) ?? null;
  if (!name && isManager) {
    const cid = viewer.id === ev.leader_id ? ev.leader_character_id : viewer.id === ev.commander_id ? ev.commander_character_id : ev.assistant_character_id;
    const { rows } = await db.query("select name, class_id from characters where id = $1", [cid]);
    name = rows[0]?.name; cls = rows[0]?.class_id ?? null;
  }
  if (!name) {
    const { rows } = await db.query("select display_name from profiles where id = $1", [viewer.id]);
    name = rows[0]?.display_name ?? tt("玩家");
  }
  const { rows: m } = await db.query("select 1 from raid_chat_mutes where event_id = $1 and user_id = $2", [ev.id, viewer.id]);
  let reason: string | null = null;
  if (isManager) reason = null;
  else if (ev.status === "cancelled") reason = "cancelled";
  else if (m[0]) reason = "muted";
  else if (ev.chat_policy === "off") reason = "off";
  else if (ev.chat_policy === "leaders") reason = "leaders";
  else if (ev.chat_policy === "roster" && signup?.status !== "accepted") reason = "roster";
  else if (ev.chat_policy === "signed_up" && !signup) reason = "signed_up";
  else if (ev.chat_policy === "everyone" && viewer.regionId && viewer.regionId !== ev.region_id) reason = "region";
  return { canPost: !reason, reason, isManager, role: signup ? role : isManager ? role : "visitor", name: name!, cls };
}

const shape = (r: Record<string, any>, viewerId: string | null, isManager: boolean) => ({
  id: r.id as string,
  user_id: r.user_id as string,
  author_name: r.author_name as string,
  author_class: r.author_class as string | null,
  author_role: r.author_role as string,
  kind: r.kind as "message" | "announcement",
  body: r.deleted_at ? "" : (r.body as string),
  deleted: !!r.deleted_at,
  pinned: r.pinned as boolean,
  created_at: r.created_at as string,
  mine: r.user_id === viewerId,
  can_delete: !r.deleted_at && (r.user_id === viewerId || isManager),
});

async function broadcast(db: Queryable, eventId: string, type: string, id?: string) {
  await db.query("select pg_notify('rc_notify', json_build_object('u', 'ev:' || $1::text, 't', $2::text, 'id', $3::text)::text)", [eventId, type, id ?? null]);
}

/** 聊天记录：最新的在后；before 游标向前翻页 */
export async function listChat(db: Queryable, eventId: string, viewer: Viewer, opts: { before?: string; limit?: number } = {}) {
  const ev = await loadEvent(db, eventId, viewer);
  const me = await standing(db, ev, viewer);
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 100);
  const args: unknown[] = [eventId, limit + 1];
  let cond = "";
  if (opts.before) {
    const [ts, id] = opts.before.split("|");
    if (!ts || !isUuid(id ?? "") || Number.isNaN(Date.parse(ts))) throw new AppError("VALIDATION", tt("游标无效"));
    args.push(ts, id);
    cond = "and (created_at, id) < ($3::timestamptz, $4::uuid)";
  }
  const { rows } = await db.query(
    `select *, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cur from raid_chat_messages
      where event_id = $1 ${cond} order by created_at desc, id desc limit $2`,
    args,
  );
  const more = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  const { rows: pinned } = await db.query(
    "select * from raid_chat_messages where event_id = $1 and pinned and deleted_at is null order by created_at desc limit 3",
    [eventId],
  );
  const mutes = me.isManager
    ? (await db.query("select m.user_id from raid_chat_mutes m where m.event_id = $1", [eventId])).rows.map((r) => r.user_id as string)
    : [];
  return {
    policy: ev.chat_policy as ChatPolicy,
    me: { can_post: me.canPost, reason: me.reason, is_manager: me.isManager, name: me.name },
    pinned: pinned.map((r) => shape(r, viewer?.id ?? null, me.isManager)),
    messages: page.map((r) => shape(r, viewer?.id ?? null, me.isManager)),
    older_cursor: more && page[0] ? `${rows[limit - 1].cur}|${rows[limit - 1].id}` : null,
    muted_user_ids: mutes,
  };
}

export async function getChatMessage(db: Queryable, id: string, viewer: Viewer) {
  if (!isUuid(id)) return null;
  const { rows } = await db.query("select * from raid_chat_messages where id = $1", [id]);
  if (!rows[0]) return null;
  const ev = await loadEvent(db, rows[0].event_id, viewer);
  return shape(rows[0], viewer?.id ?? null, managersOf(ev).includes(viewer?.id ?? ""));
}

export async function sendChat(pool: Pool, viewer: NonNullable<Viewer>, eventId: string, raw: unknown) {
  const parsed = sendInput.safeParse(raw);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message ?? tt("消息无效"));
  const input = parsed.data;
  return withTx(pool, async (c) => {
    const ev = await loadEvent(c, eventId, viewer, true);
    const me = await standing(c, ev, viewer);
    if (input.announce && !me.isManager) throw new AppError("FORBIDDEN", tt("只有团长、实际指挥或副团长可以发公告"));
    if (!me.canPost) {
      const msg: Record<string, string> = {
        muted: tt("你已被团长禁言"), off: tt("团长已关闭聊天"), leaders: tt("当前只有团长可以发言"), roster: tt("当前只有正式名单成员可以发言"),
        signed_up: tt("报名后才能在这里发言"), region: tt("只能在自己大区的团里发言"), cancelled: tt("活动已取消"),
      };
      throw new AppError("FORBIDDEN", msg[me.reason ?? ""] ?? tt("当前不能发言"));
    }
    // 限流：同一团 2 秒 1 条
    await c.query("select pg_advisory_xact_lock(hashtext($1))", [`chat:${eventId}:${viewer.id}`]);
    const { rows: last } = await c.query(
      "select 1 from raid_chat_messages where event_id = $1 and user_id = $2 and created_at > clock_timestamp() - interval '2 seconds'",
      [eventId, viewer.id],
    );
    if (last[0]) throw new AppError("VALIDATION", tt("发得太快了，请稍等一下"));
    const kind = input.announce ? "announcement" : "message";
    const pin = input.announce ? input.pin !== false : false;
    if (pin) await c.query("update raid_chat_messages set pinned = false where event_id = $1 and pinned", [eventId]);
    const { rows } = await c.query(
      `insert into raid_chat_messages (event_id, user_id, author_name, author_class, author_role, kind, body, pinned)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [eventId, viewer.id, me.name, me.cls, me.isManager ? me.role : "member", kind, input.body, pin],
    );
    if (kind === "announcement") {
      const { rows: people } = await c.query(
        "select user_id from signups where event_id = $1 and status in ('pending','accepted','bench')",
        [eventId],
      );
      await emit(c, {
        type: "raid_announcement", to: [...people.map((p) => p.user_id), ...managersOf(ev)], exclude: viewer.id, eventId,
        params: { text: input.body.length > 120 ? `${input.body.slice(0, 120)}…` : input.body }, dedupe: `ann:${rows[0].id}`,
      });
      await audit(c, viewer.id, eventId, "chat.announce", { id: rows[0].id });
    }
    await broadcast(c, eventId, "chat", rows[0].id);
    return shape(rows[0], viewer.id, me.isManager);
  });
}

export async function deleteChat(pool: Pool, viewer: NonNullable<Viewer>, messageId: string) {
  if (!isUuid(messageId)) throw new AppError("NOT_FOUND", tt("消息不存在"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from raid_chat_messages where id = $1 for update", [messageId]);
    const m = rows[0];
    if (!m) throw new AppError("NOT_FOUND", tt("消息不存在"));
    const ev = await loadEvent(c, m.event_id, viewer);
    const isManager = managersOf(ev).includes(viewer.id);
    if (m.user_id !== viewer.id && !isManager && !viewer.isAdmin) throw new AppError("FORBIDDEN", tt("只能删除自己的消息"));
    if (m.deleted_at) return { ok: true };
    await c.query("update raid_chat_messages set deleted_at = now(), deleted_by = $2, pinned = false where id = $1", [messageId, viewer.id]);
    if (m.user_id !== viewer.id) await audit(c, viewer.id, m.event_id, "chat.delete", { id: messageId, author: m.user_id });
    await broadcast(c, m.event_id, "chat_update", messageId);
    return { ok: true };
  });
}

export async function pinChat(pool: Pool, viewer: NonNullable<Viewer>, messageId: string, pinned: boolean) {
  if (!isUuid(messageId)) throw new AppError("NOT_FOUND", tt("消息不存在"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from raid_chat_messages where id = $1 for update", [messageId]);
    const m = rows[0];
    if (!m || m.deleted_at) throw new AppError("NOT_FOUND", tt("消息不存在"));
    const ev = await loadEvent(c, m.event_id, viewer);
    if (!managersOf(ev).includes(viewer.id)) throw new AppError("FORBIDDEN", tt("只有团长、实际指挥或副团长可以置顶"));
    if (pinned) await c.query("update raid_chat_messages set pinned = false where event_id = $1 and pinned", [m.event_id]);
    await c.query("update raid_chat_messages set pinned = $2 where id = $1", [messageId, pinned]);
    await broadcast(c, m.event_id, "chat_update", messageId);
    return { ok: true };
  });
}

/** 团长设置发言权限 */
export async function setChatPolicy(pool: Pool, viewer: NonNullable<Viewer>, eventId: string, policy: unknown) {
  if (!CHAT_POLICIES.includes(policy as ChatPolicy)) throw new AppError("VALIDATION", tt("发言权限无效"));
  return withTx(pool, async (c) => {
    const ev = await loadEvent(c, eventId, viewer);
    if (!managersOf(ev).includes(viewer.id)) throw new AppError("FORBIDDEN", tt("只有团长、实际指挥或副团长可以修改发言权限"));
    await c.query("update events set chat_policy = $2 where id = $1", [eventId, policy]);
    await audit(c, viewer.id, eventId, "chat.policy", { from: ev.chat_policy, to: policy });
    await broadcast(c, eventId, "chat_policy");
    return { policy };
  });
}

/** 禁言 / 解除禁言（不能禁言团长、实际指挥、副团长） */
export async function setChatMute(pool: Pool, viewer: NonNullable<Viewer>, eventId: string, userId: string, muted: boolean) {
  if (!isUuid(userId)) throw new AppError("VALIDATION", tt("玩家无效"));
  return withTx(pool, async (c) => {
    const ev = await loadEvent(c, eventId, viewer);
    const mgr = managersOf(ev);
    if (!mgr.includes(viewer.id)) throw new AppError("FORBIDDEN", tt("只有团长、实际指挥或副团长可以禁言"));
    if (mgr.includes(userId)) throw new AppError("VALIDATION", tt("不能禁言团长、实际指挥或副团长"));
    if (muted)
      await c.query("insert into raid_chat_mutes (event_id, user_id, muted_by) values ($1,$2,$3) on conflict do nothing", [eventId, userId, viewer.id]);
    else await c.query("delete from raid_chat_mutes where event_id = $1 and user_id = $2", [eventId, userId]);
    await audit(c, viewer.id, eventId, muted ? "chat.mute" : "chat.unmute", { user_id: userId });
    await broadcast(c, eventId, "chat_policy");
    return { muted };
  });
}
