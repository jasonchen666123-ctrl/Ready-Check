import type { Pool } from "pg";
import { z } from "zod";
import { withTx, type Queryable } from "./db";
import { AppError } from "./errors";
import { isUuid } from "./guards";
import { tt } from "@/lib/i18n";

/**
 * 私聊与群聊
 * - 只有会话里的有效成员能读写；退群 / 被移出后看不到之后的消息
 * - 私聊、拉人进群都要过对方的「谁能私聊我」设置和双向拉黑检查
 * - 群主可以改名、加人、设管理员、移出成员；管理员可以加人、移出普通成员；群主退群时转给最早加入的人
 * - 每人每会话每秒最多 1 条，单条最多 1000 字；群最多 50 人
 * 返回的数据只有昵称、主角色名和用户 id，没有邮箱或手机号
 */
export const GROUP_MAX = 50;
export const DM_POLICIES = ["everyone", "raidmates", "nobody"] as const;

const isMember = async (db: Queryable, conv: string, user: string) => {
  const { rows } = await db.query(
    "select role from conversation_members where conversation_id = $1 and user_id = $2 and left_at is null",
    [conv, user],
  );
  return (rows[0]?.role as "owner" | "admin" | "member" | undefined) ?? null;
};

async function blockedEither(db: Queryable, a: string, b: string) {
  const { rows } = await db.query(
    "select 1 from user_blocks where (blocker_id = $1 and blocked_id = $2) or (blocker_id = $2 and blocked_id = $1) limit 1",
    [a, b],
  );
  return !!rows[0];
}

/** 一起报过（正式 / 替补）或一起打过同一个团 */
async function areRaidmates(db: Queryable, a: string, b: string) {
  const { rows } = await db.query(
    `select 1 from (
       select event_id, user_id from signups where status in ('accepted','bench')
       union select event_id, user_id from raid_members
       union select id, leader_id from events where status <> 'draft'
       union select id, commander_id from events where status <> 'draft' and commander_id is not null
     ) x where x.user_id = $1 and x.event_id in (
       select event_id from signups where user_id = $2 and status in ('accepted','bench')
       union select event_id from raid_members where user_id = $2
       union select id from events where status <> 'draft' and (leader_id = $2 or commander_id = $2)
     ) limit 1`,
    [a, b],
  );
  return !!rows[0];
}

/** 对方是否接受 viewer 发起私聊 / 拉进群 */
async function assertReachable(db: Queryable, viewer: string, other: string) {
  const { rows } = await db.query("select id, dm_policy from profiles where id = $1", [other]);
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("玩家不存在"));
  if (await blockedEither(db, viewer, other)) throw new AppError("FORBIDDEN", tt("你们之间有拉黑关系，不能发起会话"));
  if (rows[0].dm_policy === "nobody") throw new AppError("FORBIDDEN", tt("对方设置了不接收新的私聊和群邀请"));
  if (rows[0].dm_policy === "raidmates" && !(await areRaidmates(db, viewer, other)))
    throw new AppError("FORBIDDEN", tt("对方只接收一起打过团的玩家的私聊"));
}

async function broadcast(db: Queryable, convId: string, payload: Record<string, unknown>) {
  await db.query(
    `select pg_notify('rc_notify', (jsonb_build_object('u', user_id::text, 't', 'dm', 'conversation_id', $1::text) || $2::jsonb)::text)
       from conversation_members where conversation_id = $1::uuid and left_at is null`,
    [convId, JSON.stringify(payload)],
  );
}

async function systemMessage(db: Queryable, convId: string, body: string) {
  const { rows } = await db.query(
    "insert into conversation_messages (conversation_id, kind, body) values ($1, 'system', $2) returning id",
    [convId, body.slice(0, 1000)],
  );
  await db.query("update conversations set last_message_at = now() where id = $1", [convId]);
  await broadcast(db, convId, { message_id: rows[0].id });
}

const nameOf = async (db: Queryable, id: string) =>
  ((await db.query("select display_name from profiles where id = $1", [id])).rows[0]?.display_name as string) ?? tt("玩家");

/* ═════════════ 找人 ═════════════ */

/** 按昵称或角色名找玩家（同大区优先），排除自己和拉黑关系 */
export async function searchPlayers(db: Queryable, viewer: string, q: string) {
  const term = q.trim();
  if (term.length < 1) return [];
  const { rows } = await db.query(
    `select p.id, p.display_name, p.region_id,
            (select c.name || '|' || c.class_id from characters c where c.user_id = p.id order by c.created_at limit 1) main
       from profiles p
      where p.id <> $1
        and (p.display_name ilike $2 or exists (select 1 from characters c where c.user_id = p.id and c.name ilike $2))
        and not exists (select 1 from user_blocks b where (b.blocker_id = $1 and b.blocked_id = p.id) or (b.blocker_id = p.id and b.blocked_id = $1))
      order by (p.region_id = (select region_id from profiles where id = $1)) desc nulls last, p.display_name
      limit 20`,
    [viewer, `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`],
  );
  return rows.map((r) => {
    const [char, cls] = (r.main ?? "").split("|");
    return { id: r.id as string, display_name: r.display_name as string, region_id: r.region_id as string | null, main_character: char || null, class_id: cls || null };
  });
}

/* ═════════════ 建会话 ═════════════ */

export async function openDirect(pool: Pool, viewer: string, other: string) {
  if (!isUuid(other) || other === viewer) throw new AppError("VALIDATION", tt("不能和自己私聊"));
  return withTx(pool, async (c) => {
    const key = [viewer, other].sort().join(":");
    const { rows: ex } = await c.query("select id from conversations where direct_key = $1", [key]);
    if (ex[0]) {
      // 已有会话直接打开（拉黑时仍可查看历史，但不能发新消息）
      return { id: ex[0].id as string, created: false };
    }
    await assertReachable(c, viewer, other);
    const { rows } = await c.query(
      "insert into conversations (kind, direct_key, created_by) values ('direct', $1, $2) on conflict (direct_key) do update set direct_key = excluded.direct_key returning id",
      [key, viewer],
    );
    await c.query(
      "insert into conversation_members (conversation_id, user_id, role) values ($1,$2,'member'),($1,$3,'member') on conflict do nothing",
      [rows[0].id, viewer, other],
    );
    return { id: rows[0].id as string, created: true };
  });
}

const groupInput = z.object({
  title: z.string().trim().min(1, "群名不能为空").max(40, "群名最多 40 字"),
  member_ids: z.array(z.string().uuid()).min(1, "至少再选 1 个人").max(GROUP_MAX - 1, `群最多 ${GROUP_MAX} 人`),
});

export async function createGroup(pool: Pool, viewer: string, raw: unknown) {
  const p = groupInput.safeParse(raw);
  if (!p.success) throw new AppError("VALIDATION", p.error.issues[0]?.message ?? tt("群信息无效"));
  const ids = [...new Set(p.data.member_ids.filter((x) => x !== viewer))];
  if (!ids.length) throw new AppError("VALIDATION", tt("至少再选 1 个人"));
  return withTx(pool, async (c) => {
    for (const id of ids) await assertReachable(c, viewer, id);
    const { rows } = await c.query("insert into conversations (kind, title, created_by) values ('group', $1, $2) returning id", [p.data.title, viewer]);
    const conv = rows[0].id as string;
    await c.query("insert into conversation_members (conversation_id, user_id, role) values ($1, $2, 'owner')", [conv, viewer]);
    await c.query(
      "insert into conversation_members (conversation_id, user_id, role) select $1, u, 'member' from unnest($2::uuid[]) u",
      [conv, ids],
    );
    await systemMessage(c, conv, tt("{0} 创建了群聊「{1}」", await nameOf(c, viewer), p.data.title));
    return { id: conv };
  });
}

/* ═════════════ 列表与消息 ═════════════ */

export async function listConversations(db: Queryable, viewer: string) {
  const { rows } = await db.query(
    `select c.id, c.kind, c.title, c.last_message_at, m.role, m.last_read_at,
            (select count(*)::int from conversation_messages x
              where x.conversation_id = c.id and x.created_at > m.last_read_at and x.user_id is distinct from $1 and x.deleted_at is null) unread,
            (select json_build_object('body', x.body, 'kind', x.kind, 'user_id', x.user_id, 'created_at', x.created_at,
                    'author', (select display_name from profiles where id = x.user_id))
               from conversation_messages x where x.conversation_id = c.id and x.deleted_at is null
              order by x.created_at desc limit 1) last,
            (select json_agg(json_build_object('id', p.id, 'display_name', p.display_name) order by mm.joined_at)
               from conversation_members mm join profiles p on p.id = mm.user_id
              where mm.conversation_id = c.id and mm.left_at is null) members
       from conversation_members m join conversations c on c.id = m.conversation_id
      where m.user_id = $1 and m.left_at is null
      order by c.last_message_at desc
      limit 200`,
    [viewer],
  );
  const items = rows.map((r) => {
    const others = (r.members ?? []).filter((x: { id: string }) => x.id !== viewer);
    return {
      id: r.id as string,
      kind: r.kind as "direct" | "group",
      title: r.kind === "group" ? (r.title as string) : (others[0]?.display_name ?? tt("玩家")),
      other_user_id: r.kind === "direct" ? (others[0]?.id ?? null) : null,
      member_count: (r.members ?? []).length,
      unread: r.unread as number,
      last: r.last,
      last_message_at: r.last_message_at,
      role: r.role,
    };
  });
  return { items, unread_total: items.reduce((a, b) => a + b.unread, 0) };
}

export async function getConversation(db: Queryable, viewer: string, convId: string) {
  if (!isUuid(convId)) throw new AppError("NOT_FOUND", tt("会话不存在"));
  const role = await isMember(db, convId, viewer);
  if (!role) throw new AppError("NOT_FOUND", tt("会话不存在"));
  const { rows } = await db.query("select id, kind, title, created_at from conversations where id = $1", [convId]);
  const { rows: members } = await db.query(
    `select p.id, p.display_name, m.role,
            (select c.name from characters c where c.user_id = p.id order by c.created_at limit 1) main_character,
            (select c.class_id from characters c where c.user_id = p.id order by c.created_at limit 1) class_id
       from conversation_members m join profiles p on p.id = m.user_id
      where m.conversation_id = $1 and m.left_at is null order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.joined_at`,
    [convId],
  );
  const other = rows[0].kind === "direct" ? members.find((m) => m.id !== viewer) : null;
  const blocked = other ? await blockedEither(db, viewer, other.id) : false;
  const { rows: mine } = await db.query("select 1 from user_blocks where blocker_id = $1 and blocked_id = $2", [viewer, other?.id ?? viewer]);
  return {
    id: rows[0].id as string,
    kind: rows[0].kind as "direct" | "group",
    title: rows[0].kind === "group" ? rows[0].title : (other?.display_name ?? tt("玩家")),
    my_role: role,
    members,
    can_send: !blocked,
    i_blocked: !!mine[0],
  };
}

export async function listMessages(db: Queryable, viewer: string, convId: string, opts: { before?: string; limit?: number } = {}) {
  if (!isUuid(convId)) throw new AppError("NOT_FOUND", tt("会话不存在"));
  if (!(await isMember(db, convId, viewer))) throw new AppError("NOT_FOUND", tt("会话不存在"));
  const { rows: jm } = await db.query("select joined_at from conversation_members where conversation_id=$1 and user_id=$2", [convId, viewer]);
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 100);
  const args: unknown[] = [convId, limit + 1, jm[0].joined_at];
  let cond = "";
  if (opts.before) {
    const [ts, id] = opts.before.split("|");
    if (!ts || !isUuid(id ?? "") || Number.isNaN(Date.parse(ts))) throw new AppError("VALIDATION", tt("游标无效"));
    args.push(ts, id);
    cond = "and (m.created_at, m.id) < ($4::timestamptz, $5::uuid)";
  }
  // 群里新加入的人只看得到入群之后的消息
  const { rows } = await db.query(
    `select m.id, m.user_id, m.kind, case when m.deleted_at is null then m.body else '' end body, m.deleted_at is not null deleted, m.created_at,
            p.display_name author, to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cur
       from conversation_messages m left join profiles p on p.id = m.user_id
      where m.conversation_id = $1 and m.created_at >= $3::timestamptz - interval '1 second' ${cond}
      order by m.created_at desc, m.id desc limit $2`,
    args,
  );
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  return {
    messages: page.reverse().map(({ cur, ...r }) => ({ ...r, mine: r.user_id === viewer })),
    older_cursor: more ? `${rows[limit - 1].cur}|${rows[limit - 1].id}` : null,
  };
}

export async function getMessage(db: Queryable, viewer: string, id: string) {
  if (!isUuid(id)) return null;
  const { rows } = await db.query(
    `select m.id, m.conversation_id, m.user_id, m.kind, case when m.deleted_at is null then m.body else '' end body,
            m.deleted_at is not null deleted, m.created_at, p.display_name author
       from conversation_messages m left join profiles p on p.id = m.user_id where m.id = $1`,
    [id],
  );
  if (!rows[0] || !(await isMember(db, rows[0].conversation_id, viewer))) return null;
  return { ...rows[0], mine: rows[0].user_id === viewer };
}

const bodyInput = z.string().trim().min(1, "消息不能为空").max(1000, "单条消息最多 1000 字");

export async function sendMessage(pool: Pool, viewer: string, convId: string, raw: unknown) {
  if (!isUuid(convId)) throw new AppError("NOT_FOUND", tt("会话不存在"));
  const b = bodyInput.safeParse((raw as { body?: unknown })?.body);
  if (!b.success) throw new AppError("VALIDATION", b.error.issues[0]?.message ?? tt("消息无效"));
  return withTx(pool, async (c) => {
    if (!(await isMember(c, convId, viewer))) throw new AppError("NOT_FOUND", tt("会话不存在"));
    const { rows: cv } = await c.query("select kind from conversations where id = $1 for share", [convId]);
    if (cv[0].kind === "direct") {
      const { rows: o } = await c.query("select user_id from conversation_members where conversation_id = $1 and user_id <> $2", [convId, viewer]);
      if (o[0] && (await blockedEither(c, viewer, o[0].user_id))) throw new AppError("FORBIDDEN", tt("你们之间有拉黑关系，不能发送消息"));
    }
    await c.query("select pg_advisory_xact_lock(hashtext($1))", [`dm:${convId}:${viewer}`]);
    const { rows: last } = await c.query(
      "select 1 from conversation_messages where conversation_id = $1 and user_id = $2 and created_at > clock_timestamp() - interval '1 second'",
      [convId, viewer],
    );
    if (last[0]) throw new AppError("VALIDATION", tt("发得太快了，请稍等一下"));
    const { rows } = await c.query(
      "insert into conversation_messages (conversation_id, user_id, body) values ($1,$2,$3) returning id, created_at",
      [convId, viewer, b.data],
    );
    await c.query("update conversations set last_message_at = $2 where id = $1", [convId, rows[0].created_at]);
    await c.query("update conversation_members set last_read_at = $3 where conversation_id = $1 and user_id = $2", [convId, viewer, rows[0].created_at]);
    await broadcast(c, convId, { message_id: rows[0].id });
    return getMessage(c, viewer, rows[0].id);
  });
}

export async function markConversationRead(db: Queryable, viewer: string, convId: string) {
  if (!isUuid(convId)) throw new AppError("NOT_FOUND", tt("会话不存在"));
  const { rowCount } = await db.query(
    "update conversation_members set last_read_at = clock_timestamp() where conversation_id = $1 and user_id = $2 and left_at is null",
    [convId, viewer],
  );
  if (!rowCount) throw new AppError("NOT_FOUND", tt("会话不存在"));
  await db.query("select pg_notify('rc_notify', json_build_object('u', $1::text, 't', 'dm_read', 'conversation_id', $2::text)::text)", [viewer, convId]);
  return { ok: true };
}

export async function deleteMessage(pool: Pool, viewer: string, messageId: string) {
  if (!isUuid(messageId)) throw new AppError("NOT_FOUND", tt("消息不存在"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from conversation_messages where id = $1 for update", [messageId]);
    const m = rows[0];
    if (!m || m.deleted_at) throw new AppError("NOT_FOUND", tt("消息不存在"));
    const role = await isMember(c, m.conversation_id, viewer);
    if (!role) throw new AppError("NOT_FOUND", tt("消息不存在"));
    // 自己的消息可以撤回；群主、管理员可以删除群里任何人的消息
    if (m.user_id !== viewer && role === "member") throw new AppError("FORBIDDEN", tt("只能撤回自己的消息"));
    await c.query("update conversation_messages set deleted_at = now() where id = $1", [messageId]);
    await broadcast(c, m.conversation_id, { message_id: messageId, deleted: true });
    return { ok: true };
  });
}

/* ═════════════ 群管理 ═════════════ */

async function groupRole(c: Queryable, convId: string, viewer: string) {
  const { rows } = await c.query("select kind from conversations where id = $1 for update", [convId]);
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("会话不存在"));
  if (rows[0].kind !== "group") throw new AppError("VALIDATION", tt("私聊不能做这个操作"));
  const role = await isMember(c, convId, viewer);
  if (!role) throw new AppError("NOT_FOUND", tt("会话不存在"));
  return role;
}

export async function renameGroup(pool: Pool, viewer: string, convId: string, title: unknown) {
  const t = z.string().trim().min(1, tt("群名不能为空")).max(40, tt("群名最多 40 字")).safeParse(title);
  if (!t.success) throw new AppError("VALIDATION", t.error.issues[0]?.message ?? tt("群名无效"));
  return withTx(pool, async (c) => {
    const role = await groupRole(c, convId, viewer);
    if (role === "member") throw new AppError("FORBIDDEN", tt("只有群主或管理员可以改群名"));
    await c.query("update conversations set title = $2 where id = $1", [convId, t.data]);
    await systemMessage(c, convId, tt("{0} 把群名改为「{1}」", await nameOf(c, viewer), t.data));
    return { title: t.data };
  });
}

export async function addMembers(pool: Pool, viewer: string, convId: string, raw: unknown) {
  const ids = z.array(z.string().uuid()).min(1).max(GROUP_MAX).safeParse((raw as { user_ids?: unknown })?.user_ids);
  if (!ids.success) throw new AppError("VALIDATION", tt("请选择要加入的玩家"));
  return withTx(pool, async (c) => {
    const role = await groupRole(c, convId, viewer);
    if (role === "member") throw new AppError("FORBIDDEN", tt("只有群主或管理员可以拉人"));
    const { rows: n } = await c.query("select count(*)::int n from conversation_members where conversation_id = $1 and left_at is null", [convId]);
    const add = [...new Set(ids.data)].filter((x) => x !== viewer);
    const { rows: cur } = await c.query("select user_id from conversation_members where conversation_id = $1 and left_at is null and user_id = any($2::uuid[])", [convId, add]);
    const fresh = add.filter((x) => !cur.some((r) => r.user_id === x));
    if (n[0].n + fresh.length > GROUP_MAX) throw new AppError("VALIDATION", tt("群最多 {0} 人", GROUP_MAX));
    for (const id of fresh) await assertReachable(c, viewer, id);
    for (const id of fresh) {
      await c.query(
        `insert into conversation_members (conversation_id, user_id, role) values ($1, $2, 'member')
         on conflict (conversation_id, user_id) do update set left_at = null, role = 'member', joined_at = now(), last_read_at = now()`,
        [convId, id],
      );
      await systemMessage(c, convId, tt("{0} 邀请 {1} 加入了群聊", await nameOf(c, viewer), await nameOf(c, id)));
    }
    return { added: fresh.length };
  });
}

export async function removeMember(pool: Pool, viewer: string, convId: string, target: string) {
  if (!isUuid(target)) throw new AppError("VALIDATION", tt("玩家无效"));
  return withTx(pool, async (c) => {
    const role = await groupRole(c, convId, viewer);
    const tRole = await isMember(c, convId, target);
    if (!tRole) throw new AppError("NOT_FOUND", tt("对方不在群里"));
    if (target === viewer) throw new AppError("VALIDATION", tt("退出群聊请用「退出」"));
    if (role === "member" || tRole === "owner" || (role === "admin" && tRole === "admin"))
      throw new AppError("FORBIDDEN", tt("没有权限移出这个人"));
    await c.query("update conversation_members set left_at = now() where conversation_id = $1 and user_id = $2", [convId, target]);
    await c.query("select pg_notify('rc_notify', json_build_object('u', $1::text, 't', 'dm', 'conversation_id', $2::text, 'removed', true)::text)", [target, convId]);
    await systemMessage(c, convId, tt("{0} 将 {1} 移出了群聊", await nameOf(c, viewer), await nameOf(c, target)));
    return { ok: true };
  });
}

export async function setAdmin(pool: Pool, viewer: string, convId: string, target: string, admin: boolean) {
  if (!isUuid(target)) throw new AppError("VALIDATION", tt("玩家无效"));
  return withTx(pool, async (c) => {
    const role = await groupRole(c, convId, viewer);
    if (role !== "owner") throw new AppError("FORBIDDEN", tt("只有群主可以设置管理员"));
    const tRole = await isMember(c, convId, target);
    if (!tRole || tRole === "owner") throw new AppError("VALIDATION", tt("不能设置这个人"));
    await c.query("update conversation_members set role = $3 where conversation_id = $1 and user_id = $2", [convId, target, admin ? "admin" : "member"]);
    await systemMessage(c, convId, `${await nameOf(c, target)} ${admin ? tt("成为了管理员") : tt("不再是管理员")}`);
    return { ok: true };
  });
}

export async function leaveGroup(pool: Pool, viewer: string, convId: string) {
  return withTx(pool, async (c) => {
    const role = await groupRole(c, convId, viewer);
    await c.query("update conversation_members set left_at = now() where conversation_id = $1 and user_id = $2", [convId, viewer]);
    if (role === "owner") {
      const { rows } = await c.query(
        `update conversation_members set role = 'owner' where (conversation_id, user_id) = (
           select conversation_id, user_id from conversation_members where conversation_id = $1 and left_at is null
            order by case role when 'admin' then 0 else 1 end, joined_at limit 1) returning user_id`,
        [convId],
      );
      if (rows[0]) await systemMessage(c, convId, tt("{0} 退出了群聊，{1} 成为新群主", await nameOf(c, viewer), await nameOf(c, rows[0].user_id)));
    } else await systemMessage(c, convId, tt("{0} 退出了群聊", await nameOf(c, viewer)));
    return { ok: true };
  });
}

/* ═════════════ 拉黑与私聊设置 ═════════════ */

export async function setBlock(db: Queryable, viewer: string, target: string, blocked: boolean) {
  if (!isUuid(target) || target === viewer) throw new AppError("VALIDATION", tt("玩家无效"));
  if (blocked) await db.query("insert into user_blocks (blocker_id, blocked_id) values ($1,$2) on conflict do nothing", [viewer, target]);
  else await db.query("delete from user_blocks where blocker_id = $1 and blocked_id = $2", [viewer, target]);
  return { blocked };
}

export async function listBlocks(db: Queryable, viewer: string) {
  const { rows } = await db.query(
    "select p.id, p.display_name, b.created_at from user_blocks b join profiles p on p.id = b.blocked_id where b.blocker_id = $1 order by b.created_at desc",
    [viewer],
  );
  return rows;
}

export async function getDmPolicy(db: Queryable, viewer: string) {
  const { rows } = await db.query("select dm_policy from profiles where id = $1", [viewer]);
  return { dm_policy: rows[0]?.dm_policy ?? "everyone" };
}

export async function setDmPolicy(db: Queryable, viewer: string, policy: unknown) {
  if (!DM_POLICIES.includes(policy as (typeof DM_POLICIES)[number])) throw new AppError("VALIDATION", tt("设置无效"));
  await db.query("update profiles set dm_policy = $2 where id = $1", [viewer, policy]);
  return { dm_policy: policy };
}
