/**
 * 玩家信用与双向评价
 *
 * 关系：团员 → 团长（实际指挥）、团长 → 团员、团员 → 团员。都必须来自同一场「已结束」的活动，
 * 且双方都在 raid_members 中（平台确认参团，未被标为未到场）。
 *
 * 双盲：评价先存为 pending。对方也评了自己，或评价窗口结束后，双方的评价才同时公开（published）。
 * 统计只计入 published；管理员判定无效（invalid）的评价保留记录但不计分。
 */
import { z } from "zod";
import type { Pool, PoolClient } from "pg";
import { AppError } from "./errors";
import { withTx, type Queryable } from "./db";
import { isUuid, lockEventAsLeader } from "./guards";
import { audit, emit, syncReminders } from "./notifications";
import { cancelOpenReadyChecks } from "./ready-check";
import { tt } from "@/lib/i18n";

export type RepKind = "leader" | "member";
export type Visibility = "all" | "no_text" | "hidden";
type Role = "tank" | "healer" | "dps";

// ───────────────────────── 参数 ─────────────────────────
export const SETTING_BOUNDS: Record<string, [number, number]> = {
  review_window_days: [1, 30],
  bayes_m: [0, 200],
  bayes_default_c: [1, 5],
  no_show_grace_minutes: [0, 240],
  start_early_minutes: [0, 1440],
  min_duration_minutes: [0, 600],
  pair_repeat_events: [2, 50],
  pair_repeat_days: [1, 90],
};
export async function getSettings(db: Queryable): Promise<Record<string, number>> {
  const { rows } = await db.query("select key, value from reputation_settings");
  return Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
}
export async function updateSettings(pool: Pool, adminId: string, raw: Record<string, unknown>) {
  const entries = Object.entries(raw ?? {});
  for (const [k, v] of entries) {
    const b = SETTING_BOUNDS[k];
    const n = Number(v);
    if (!b) throw new AppError("VALIDATION", tt("未知参数：{0}", k));
    if (!Number.isFinite(n) || n < b[0] || n > b[1]) throw new AppError("VALIDATION", tt("{0} 应在 {1}–{2} 之间", k, b[0], b[1]));
  }
  return withTx(pool, async (c) => {
    for (const [k, v] of entries) {
      await c.query("update reputation_settings set value = $2 where key = $1", [k, Number(v)]);
      await c.query("insert into review_moderation_logs (actor_id, action, detail) values ($1, 'settings.update', $2)", [
        adminId, JSON.stringify({ key: k, value: Number(v) }),
      ]);
    }
    return getSettings(c);
  });
}

// ───────────────────────── 文字评价检测 ─────────────────────────
const CONTACT = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/i, // 邮箱
  /(https?:\/\/|www\.)\S+/i, // 链接
  /\d[\d\s-]{6,}\d/, // 电话、QQ 号等长数字
  /(qq|vx|wx|微信|wechat|line|telegram|tg)\s*[:：号]?\s*[\w-]{4,}/i,
  /discord\s*[:：]?\s*\S+#\d{4}/i,
];
const ABUSE = [
  /傻\s*[逼比b]/i, /煞笔/, /\bsb\b/i, /脑残/, /废物/, /智障/, /弱智/, /白痴/, /狗东西/, /去死/, /你妈/, /尼玛/, /滚(蛋|出去)?[!！。]*$/,
  /\bidiot\b/i, /\bretard(ed)?\b/i, /\bmoron\b/i, /\bkys\b/i, /kill\s+your\s*self/i, /\bf+u+c+k+\s*(you|u)\b/i, /\bstupid\b/i,
];
export function checkComment(text: string): string | null {
  const t = text.normalize("NFKC");
  if (CONTACT.some((r) => r.test(t))) return tt("文字评价不能包含联系方式、链接或账号等个人信息");
  if (ABUSE.some((r) => r.test(t))) return tt("文字评价不能包含侮辱或人身攻击的内容，请就事论事");
  return null;
}

// ───────────────────────── 活动生命周期 ─────────────────────────
async function loadEvent(c: Queryable, eventId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await c.query("select * from events where id = $1", [eventId]);
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  return rows[0];
}

async function charSnapshot(c: Queryable, characterId: string | null) {
  if (!characterId) return { name: "", class_id: null };
  const { rows } = await c.query(
    "select id, name, class_id, realm_id, race_id, faction, level, spec_id from characters where id=$1",
    [characterId],
  );
  return rows[0] ?? { name: "", class_id: null };
}

/** 开始活动：把已录取成员快照为参团成员；指挥、副团长即使没报名也算参团 */
export async function startEvent(pool: Pool, organizerId: string, eventId: string) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, organizerId);
    if (ev.started_at) return { id: eventId, started_at: ev.started_at }; // 幂等
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("只有已发布的活动可以开始"));
    const s = await getSettings(c);
    if (Date.now() < new Date(ev.start_at).getTime() - s.start_early_minutes * 60000)
      throw new AppError("INVALID_STATE", tt("最早在开打前 {0} 分钟开始活动", s.start_early_minutes));
    await c.query(
      `insert into raid_members (event_id, user_id, character_id, char_snapshot, member_role, combat_role)
       select s.event_id, s.user_id, s.character_id, s.char_snapshot,
              case when s.user_id = $2 then 'leader' when s.user_id = $3 then 'assistant' else 'member' end, s.role
         from signups s where s.event_id = $1 and s.status = 'accepted'`,
      [eventId, ev.commander_id, ev.assistant_id],
    );
    for (const [uid, cid, role] of [
      [ev.commander_id, ev.commander_character_id, "leader"],
      [ev.assistant_id, ev.assistant_character_id, "assistant"],
    ] as const) {
      if (!uid) continue;
      await c.query(
        `insert into raid_members (event_id, user_id, character_id, char_snapshot, member_role)
         values ($1,$2,$3,$4,$5) on conflict (event_id, user_id) do update set member_role = excluded.member_role`,
        [eventId, uid, cid, JSON.stringify(await charSnapshot(c, cid)), role],
      );
    }
    const { rows } = await c.query("update events set started_at = now(), updated_at = now() where id = $1 returning started_at", [eventId]);
    await audit(c, organizerId, eventId, "event.start");
    await syncReminders(c, eventId);
    return { id: eventId, started_at: rows[0].started_at };
  });
}

/**
 * 取消开始（点错了「开始活动」时用）：回到开始前的状态。
 * 只能在结束前撤销；参团成员快照和未到场标记一并清除，之后可以重新开始，也可以取消活动。
 */
export async function undoStartEvent(pool: Pool, organizerId: string, eventId: string) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, organizerId);
    if (!ev.started_at) return { id: eventId, started_at: null }; // 幂等
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("活动已结束，不能取消开始"));
    await c.query("delete from raid_members where event_id = $1", [eventId]);
    await c.query("update events set started_at = null, updated_at = now() where id = $1", [eventId]);
    await cancelOpenReadyChecks(c, eventId);
    await audit(c, organizerId, eventId, "event.unstart");
    await syncReminders(c, eventId);
    return { id: eventId, started_at: null };
  });
}

/** 结束活动：开放评价窗口（若本场开启评价），给参团成员发通知 */
export async function endEvent(pool: Pool, organizerId: string, eventId: string) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, organizerId);
    if (ev.status === "completed") return { id: eventId, status: "completed", review_deadline: ev.review_deadline };
    if (!ev.started_at) throw new AppError("INVALID_STATE", tt("请先开始活动"));
    const s = await getSettings(c);
    const { rows } = await c.query(
      `update events set status = 'completed', ended_at = now(), updated_at = now(),
              review_deadline = case when review_enabled then now() + make_interval(days => $2::int) end
        where id = $1 returning review_deadline`,
      [eventId, s.review_window_days],
    );
    const { rows: m } = await c.query("select user_id from raid_members where event_id = $1 and not no_show", [eventId]);
    const members = m.map((x) => x.user_id as string);
    await emit(c, { type: "raid_ended", to: members, exclude: organizerId, eventId, dedupe: `ended:${eventId}` });
    if (ev.review_enabled)
      await emit(c, { type: "review_open", to: members, eventId, params: { days: s.review_window_days }, dedupe: `revopen:${eventId}` });
    await cancelOpenReadyChecks(c, eventId);
    await syncReminders(c, eventId);
    await audit(c, organizerId, eventId, "event.end");
    return { id: eventId, status: "completed", review_deadline: rows[0].review_deadline };
  });
}

/** 未到场：只能在开始后的宽限期内标记，之后不能再用它把人移出评价范围 */
export async function setNoShow(pool: Pool, organizerId: string, eventId: string, userId: string, noShow: boolean) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, organizerId);
    if (!ev.started_at || ev.status === "completed") throw new AppError("INVALID_STATE", tt("只能在活动进行中标记未到场"));
    const s = await getSettings(c);
    if (Date.now() > new Date(ev.started_at).getTime() + s.no_show_grace_minutes * 60000)
      throw new AppError("INVALID_STATE", tt("开始 {0} 分钟后不能再修改到场状态", s.no_show_grace_minutes));
    if (userId === ev.commander_id) throw new AppError("VALIDATION", tt("实际指挥不能标为未到场"));
    const { rowCount } = await c.query("update raid_members set no_show = $3 where event_id=$1 and user_id=$2", [eventId, userId, noShow]);
    if (!rowCount) throw new AppError("NOT_FOUND", tt("该玩家不在本场成员中"));
    await audit(c, organizerId, eventId, noShow ? "member.no_show" : "member.present", { user_id: userId });
    return { ok: true };
  });
}

/**
 * 报名状态变化后同步参团成员（在报名事务内调用）。
 * 活动开始后被移出或自己退出：只记录离队，保留评价资格；开始后新录取：加入成员。
 */
export async function syncMemberAfterSignupChange(
  c: Queryable,
  ev: { id: string; started_at: string | null; status: string },
  s: { user_id: string; character_id: string | null; char_snapshot: unknown; role: string },
  from: string,
  to: string,
) {
  if (!ev.started_at || ev.status === "completed") return;
  if (from === "accepted" && to !== "accepted") {
    await c.query(
      `update raid_members set left_at = coalesce(left_at, now()), left_reason = coalesce(left_reason, $3)
        where event_id = $1 and user_id = $2`,
      [ev.id, s.user_id, to === "withdrawn" ? "left" : "removed"],
    );
  } else if (to === "accepted") {
    await c.query(
      `insert into raid_members (event_id, user_id, character_id, char_snapshot, member_role, combat_role)
       values ($1,$2,$3,$4,'member',$5)
       on conflict (event_id, user_id) do update set left_at = null, left_reason = null, combat_role = excluded.combat_role`,
      [ev.id, s.user_id, s.character_id, JSON.stringify(s.char_snapshot), s.role],
    );
  }
}

/** 设置实际指挥 / 副团长：只能是创建者本人或本场已录取的成员；活动开始后不能再改 */
export async function setLeadership(
  pool: Pool,
  organizerId: string,
  eventId: string,
  raw: { position?: unknown; user_id?: unknown },
) {
  const position = raw.position === "assistant" ? "assistant" : raw.position === "commander" ? "commander" : null;
  if (!position) throw new AppError("VALIDATION", tt("position 应为 commander 或 assistant"));
  const userId = raw.user_id == null || raw.user_id === "" ? null : String(raw.user_id);
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, organizerId);
    if (ev.started_at || ev.status !== "published" && ev.status !== "draft")
      throw new AppError("INVALID_STATE", tt("活动开始后不能更换指挥或副团长"));
    let characterId: string | null = null;
    if (userId === null) {
      if (position === "commander") throw new AppError("VALIDATION", tt("必须有实际指挥"));
    } else if (userId === organizerId) {
      characterId = ev.leader_character_id;
    } else {
      const { rows } = await c.query(
        "select character_id from signups where event_id=$1 and user_id=$2 and status='accepted'",
        [eventId, userId],
      );
      if (!rows[0]) throw new AppError("VALIDATION", tt("只能指定创建者本人或已录取的成员"));
      characterId = rows[0].character_id;
    }
    if (position === "commander") {
      if (userId === ev.assistant_id) await c.query("update events set assistant_id=null, assistant_character_id=null where id=$1", [eventId]);
      await c.query("update events set commander_id=$2, commander_character_id=$3, updated_at=now() where id=$1", [eventId, userId, characterId]);
    } else {
      if (userId && userId === ev.commander_id) throw new AppError("VALIDATION", tt("副团长不能与实际指挥是同一人"));
      await c.query("update events set assistant_id=$2, assistant_character_id=$3, updated_at=now() where id=$1", [eventId, userId, characterId]);
    }
    await audit(c, organizerId, eventId, `event.set_${position}`, { user_id: userId });
    await syncReminders(c, eventId);
    return { ok: true };
  });
}

/** 评价开关：开始后锁定（防止出现争议后关闭评价） */
export function assertReviewToggleAllowed(cur: { started_at: string | null; start_at: string; review_enabled: boolean }, next: boolean) {
  if (cur.review_enabled === next) return;
  if (cur.started_at || Date.now() >= new Date(cur.start_at).getTime())
    throw new AppError("INVALID_STATE", tt("活动开始后不能修改评价开关"));
}

// ───────────────────────── 双盲公开与统计 ─────────────────────────
/** 评价窗口已过的 pending 评价全部公开，并重算相关玩家统计 */
export async function publishExpiredReviews(pool: Pool) {
  const { rows } = await pool.query(
    `select distinct r.reviewee_id from raid_reviews r join events e on e.id = r.event_id
      where r.status = 'pending' and e.review_deadline <= now() limit 500`,
  );
  if (!rows.length) return 0;
  return withTx(pool, async (c) => {
    const { rows: up } = await c.query(
      `update raid_reviews r set status = 'published', published_at = now()
         from events e where e.id = r.event_id and r.status = 'pending' and e.review_deadline <= now()
       returning r.reviewee_id, r.event_id`,
    );
    for (const u of new Set(up.map((x) => x.reviewee_id as string))) await recomputeStats(c, u);
    for (const k of new Set(up.map((x) => `${x.event_id}|${x.reviewee_id}`))) {
      const [eid, uid] = k.split("|");
      await emit(c, { type: "reviews_published", to: [uid], eventId: eid, dedupe: `revpub:${eid}:${uid}` });
    }
    return up.length;
  });
}

export async function recomputeStats(c: Queryable, userId: string) {
  await c.query("select pg_advisory_xact_lock(hashtext('rep:' || $1))", [userId]);
  for (const kind of ["leader", "member"] as const) {
    const { rows: base } = await c.query(
      `select count(*)::int n, coalesce(sum(rating),0)::int s,
              array[count(*) filter (where rating=1), count(*) filter (where rating=2), count(*) filter (where rating=3),
                    count(*) filter (where rating=4), count(*) filter (where rating=5)]::int[] dist
         from raid_reviews where reviewee_id=$1 and reviewee_kind=$2 and status='published'`,
      [userId, kind],
    );
    const { rows: tags } = await c.query(
      `select m.tag_id, count(*)::int n from raid_reviews r join review_tag_mappings m on m.review_id = r.id
        where r.reviewee_id=$1 and r.reviewee_kind=$2 and r.status='published' group by m.tag_id`,
      [userId, kind],
    );
    const { rows: roles } = await c.query(
      `select reviewee_combat_role role, count(*)::int n, sum(rating)::int s from raid_reviews
        where reviewee_id=$1 and reviewee_kind=$2 and status='published' and reviewee_combat_role is not null
        group by reviewee_combat_role`,
      [userId, kind],
    );
    await c.query(
      `insert into reputation_stats (user_id, kind, review_count, rating_sum, dist, tag_counts, role_scores, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,now())
       on conflict (user_id, kind) do update set review_count=excluded.review_count, rating_sum=excluded.rating_sum,
         dist=excluded.dist, tag_counts=excluded.tag_counts, role_scores=excluded.role_scores, updated_at=now()`,
      [
        userId, kind, base[0].n, base[0].s, base[0].dist,
        JSON.stringify(Object.fromEntries(tags.map((t) => [t.tag_id, t.n]))),
        JSON.stringify(Object.fromEntries(roles.map((r) => [r.role, { n: r.n, sum: r.s }]))),
      ],
    );
  }
}

/** 平台同类玩家平均分 C 与 m */
async function bayesParams(db: Queryable, kind: RepKind) {
  const s = await getSettings(db);
  const { rows } = await db.query(
    "select sum(rating_sum)::float / nullif(sum(review_count),0) c from reputation_stats where kind=$1",
    [kind],
  );
  return { m: s.bayes_m, c: rows[0].c ?? s.bayes_default_c };
}
export const bayes = (v: number, r: number, m: number, c: number) => (v + m === 0 ? c : (v * r + m * c) / (v + m));

// ───────────────────────── 评价表 ─────────────────────────
async function reviewContext(db: Queryable, userId: string, eventId: string) {
  const ev = await loadEvent(db, eventId);
  const { rows: members } = await db.query(
    `select m.user_id, m.member_role, m.combat_role, m.char_snapshot, m.no_show, m.left_at, m.left_reason, p.display_name
       from raid_members m join profiles p on p.id = m.user_id where m.event_id = $1`,
    [eventId],
  );
  const me = members.find((m) => m.user_id === userId);
  return { ev, members, me };
}

function assertWindow(ev: Record<string, any>) {
  if (!ev.review_enabled) throw new AppError("INVALID_STATE", tt("本次活动未开启评价"));
  if (ev.status !== "completed" || !ev.review_deadline) throw new AppError("INVALID_STATE", tt("活动结束后才能评价"));
  if (new Date(ev.review_deadline).getTime() <= Date.now()) throw new AppError("INVALID_STATE", tt("评价窗口已关闭"));
}

const kindOf = (memberRole: string): RepKind => (memberRole === "leader" ? "leader" : "member");

/** 评价页：本场所有可评价的人、各自可选的标签、我已提交的状态 */
export async function getReviewSheet(db: Queryable, userId: string, eventId: string) {
  const { ev, members, me } = await reviewContext(db, userId, eventId);
  if (!me || me.no_show) throw new AppError("FORBIDDEN", tt("只有实际参加本次活动的玩家可以评价"));
  const { rows: tags } = await db.query(
    "select id, target, category, polarity, name_zh, name_en from review_tags where active order by polarity desc, sort, id",
  );
  const { rows: done } = await db.query(
    "select reviewee_id, rating, status, created_at from raid_reviews where event_id=$1 and reviewer_id=$2",
    [eventId, userId],
  );
  const doneMap = new Map(done.map((d) => [d.reviewee_id, d]));
  const targets = members
    .filter((m) => m.user_id !== userId && !m.no_show)
    .map((m) => {
      const kind = kindOf(m.member_role);
      const cats = kind === "leader" ? ["leader"] : ["general", ...(m.combat_role ? [m.combat_role] : [])];
      return {
        user_id: m.user_id,
        display_name: m.display_name,
        character: { name: m.char_snapshot?.name ?? "", class_id: m.char_snapshot?.class_id ?? null },
        member_role: m.member_role,
        combat_role: m.combat_role,
        kind,
        left: m.left_reason ?? null,
        tags: tags.filter((t) => t.target === kind && cats.includes(t.category)),
        submitted: doneMap.has(m.user_id) ? { rating: doneMap.get(m.user_id).rating, status: doneMap.get(m.user_id).status } : null,
      };
    });
  const open = ev.review_enabled && ev.status === "completed" && ev.review_deadline && new Date(ev.review_deadline).getTime() > Date.now();
  return {
    event: { id: ev.id, title: ev.title, instance_id: ev.instance_id, start_at: ev.start_at, ended_at: ev.ended_at,
      review_enabled: ev.review_enabled, review_deadline: ev.review_deadline, open },
    me: { member_role: me.member_role },
    targets,
    pending: targets.filter((t) => !t.submitted).length,
    done: targets.filter((t) => t.submitted).length,
  };
}

const reviewItem = z.object({
  reviewee_id: z.string().uuid(),
  rating: z.coerce.number().int().min(1, "请选择 1–5 星").max(5, "请选择 1–5 星"),
  tag_ids: z.array(z.string()).max(8, "每条评价最多 8 个标签").default([]),
  comment: z.string().trim().max(500, "文字评价最多 500 字").default(""),
});
const reviewBatch = z.object({ reviews: z.array(z.unknown()).min(1, "至少评价一位玩家").max(80) });

export type ReviewResult = { reviewee_id: string; ok: boolean; error?: string; status?: string };

/**
 * 批量提交：每位玩家一条独立评价，逐条校验；某一条失败不影响其他条（保存点）。
 * 并发：同一对玩家的评价加咨询锁，保证「对方已评」检查与插入不会交错；唯一约束兜底防重复。
 */
export async function submitReviews(pool: Pool, reviewerId: string, eventId: string, raw: unknown) {
  const batch = reviewBatch.parse(raw);
  return withTx(pool, async (c) => {
    const { ev, members, me } = await reviewContext(c, reviewerId, eventId);
    if (!me || me.no_show) throw new AppError("FORBIDDEN", tt("只有实际参加本次活动的玩家可以评价"));
    assertWindow(ev);
    const settings = await getSettings(c);
    const { rows: tagRows } = await c.query("select id, target, category from review_tags where active");
    const tagMap = new Map(tagRows.map((t) => [t.id, t]));
    const memberMap = new Map(members.map((m) => [m.user_id, m]));
    const results: ReviewResult[] = [];
    const touched = new Set<string>();
    const seen = new Set<string>();

    for (const rawItem of batch.reviews) {
      const parsed = reviewItem.safeParse(rawItem);
      const rid = (rawItem as { reviewee_id?: string })?.reviewee_id ?? "";
      if (!parsed.success) {
        results.push({ reviewee_id: rid, ok: false, error: parsed.error.issues[0]?.message ?? tt("格式错误") });
        continue;
      }
      const it = parsed.data;
      const fail = (error: string) => results.push({ reviewee_id: it.reviewee_id, ok: false, error });
      if (it.reviewee_id === reviewerId) { fail(tt("不能评价自己")); continue; }
      if (seen.has(it.reviewee_id)) { fail(tt("同一批次里重复评价了同一位玩家")); continue; }
      seen.add(it.reviewee_id);
      const target = memberMap.get(it.reviewee_id);
      if (!target || target.no_show) { fail(tt("对方没有参加本次活动")); continue; }
      const kind = kindOf(target.member_role);
      const cats = kind === "leader" ? ["leader"] : ["general", target.combat_role];
      const tagIds = [...new Set(it.tag_ids)];
      const badTag = tagIds.find((id) => {
        const t = tagMap.get(id);
        return !t || t.target !== kind || !cats.includes(t.category);
      });
      if (badTag) { fail(tt("标签不适用于对方在本场的身份：{0}", badTag)); continue; }
      const textErr = it.comment ? checkComment(it.comment) : null;
      if (textErr) { fail(textErr); continue; }

      await c.query("savepoint rv");
      try {
        const [a, b] = [reviewerId, it.reviewee_id].sort();
        await c.query("select pg_advisory_xact_lock(hashtext($1))", [`rv:${eventId}:${a}:${b}`]);
        const flags = await detectFlags(c, settings, ev, reviewerId, it.reviewee_id, kind, it.rating);
        const { rows } = await c.query(
          `insert into raid_reviews (event_id, reviewer_id, reviewee_id, reviewer_role, reviewee_kind,
              reviewee_member_role, reviewee_combat_role, rating, comment, flags)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           on conflict (event_id, reviewer_id, reviewee_id) do nothing returning id`,
          [eventId, reviewerId, it.reviewee_id, me.member_role, kind, target.member_role,
            kind === "member" ? target.combat_role : null, it.rating, it.comment, flags],
        );
        if (!rows[0]) { await c.query("release savepoint rv"); fail(tt("你已经评价过这位玩家，评价提交后不能修改")); continue; }
        if (tagIds.length)
          await c.query(
            "insert into review_tag_mappings (review_id, tag_id) select $1, unnest($2::text[])",
            [rows[0].id, tagIds],
          );
        // 双盲：对方也评了我 → 两条同时公开
        const { rows: pub } = await c.query(
          `update raid_reviews set status='published', published_at=now()
            where event_id=$1 and status='pending' and
                  ((reviewer_id=$2 and reviewee_id=$3) or (reviewer_id=$3 and reviewee_id=$2))
              and exists (select 1 from raid_reviews where event_id=$1 and reviewer_id=$3 and reviewee_id=$2)
           returning reviewee_id`,
          [eventId, reviewerId, it.reviewee_id],
        );
        pub.forEach((p) => touched.add(p.reviewee_id));
        for (const p of pub)
          await emit(c, { type: "reviews_published", to: [p.reviewee_id], eventId, dedupe: `revpub:${eventId}:${p.reviewee_id}` });
        await c.query("release savepoint rv");
        results.push({ reviewee_id: it.reviewee_id, ok: true, status: pub.length ? "published" : "pending" });
      } catch (e) {
        await c.query("rollback to savepoint rv");
        throw e;
      }
    }
    for (const u of touched) await recomputeStats(c, u);
    return { results, saved: results.filter((r) => r.ok).length };
  });
}

/** 风控标记：不拦截提交，只标记给管理员审核 */
async function detectFlags(
  c: Queryable, s: Record<string, number>, ev: Record<string, any>,
  reviewerId: string, revieweeId: string, kind: RepKind, rating: number,
) {
  const flags: string[] = [];
  if (ev.started_at && ev.ended_at && new Date(ev.ended_at).getTime() - new Date(ev.started_at).getTime() < s.min_duration_minutes * 60000)
    flags.push("short_event");
  if (rating === 5) {
    // 互刷五星：窗口期内两人在多场活动里互相给五星
    const { rows } = await c.query(
      `select count(distinct a.event_id)::int n from raid_reviews a
         join raid_reviews b on b.event_id = a.event_id and b.reviewer_id = a.reviewee_id and b.reviewee_id = a.reviewer_id
        where a.reviewer_id = $1 and a.reviewee_id = $2 and a.rating = 5 and b.rating = 5
          and a.created_at > now() - make_interval(days => $3::int)`,
      [reviewerId, revieweeId, s.pair_repeat_days],
    );
    if (rows[0].n + 1 >= s.pair_repeat_events) flags.push("mutual_five_star_repeat");
    // 短时间反复同组：同一对玩家近期共同参加的已结束活动很多
    const { rows: co } = await c.query(
      `select count(*)::int n from raid_members a join raid_members b on b.event_id = a.event_id and b.user_id = $2
         join events e on e.id = a.event_id
        where a.user_id = $1 and e.ended_at > now() - make_interval(days => $3::int)`,
      [reviewerId, revieweeId, s.pair_repeat_days],
    );
    if (co[0].n >= s.pair_repeat_events * 2) flags.push("frequent_same_group");
  }
  if (rating <= 2) {
    // 集中差评：同一场里多人给同一对象低分，而对方历史评价稳定良好
    const { rows } = await c.query(
      `select count(*)::int n from raid_reviews where event_id=$1 and reviewee_id=$2 and rating <= 2`,
      [ev.id, revieweeId],
    );
    const { rows: st } = await c.query(
      "select review_count, rating_sum from reputation_stats where user_id=$1 and kind=$2",
      [revieweeId, kind],
    );
    const hist = st[0];
    if (rows[0].n + 1 >= 3 && hist && hist.review_count >= 5 && hist.rating_sum / hist.review_count >= 4)
      flags.push("concentrated_negative");
  }
  return flags;
}

// ───────────────────────── 隐私 ─────────────────────────
const privacyInput = z.object({
  leader_visibility: z.enum(["all", "no_text", "hidden"]),
  member_visibility: z.enum(["all", "no_text", "hidden"]),
});
export async function getPrivacy(db: Queryable, userId: string) {
  const { rows } = await db.query(
    "select leader_visibility, member_visibility from reputation_privacy where user_id=$1",
    [userId],
  );
  return (rows[0] ?? { leader_visibility: "all", member_visibility: "all" }) as {
    leader_visibility: Visibility; member_visibility: Visibility;
  };
}
export async function setPrivacy(db: Queryable, userId: string, raw: unknown) {
  const p = privacyInput.parse(raw);
  await db.query(
    `insert into reputation_privacy (user_id, leader_visibility, member_visibility) values ($1,$2,$3)
     on conflict (user_id) do update set leader_visibility=excluded.leader_visibility,
       member_visibility=excluded.member_visibility, updated_at=now()`,
    [userId, p.leader_visibility, p.member_visibility],
  );
  return p;
}

// ───────────────────────── 列表用摘要 ─────────────────────────
export type RepSummary =
  | { visibility: "hidden" }
  | { visibility: Exclude<Visibility, "hidden">; avg: number | null; count: number; weighted: number; raids: number;
      top_tags: { id: string; n: number }[]; is_new: boolean };

/** 批量取摘要（团队大厅、申请者列表）。隐藏者只返回 visibility: hidden，分数不出服务端 */
export async function reputationSummaries(db: Queryable, userIds: string[], kind: RepKind, viewerId?: string | null) {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out: Record<string, RepSummary> = {};
  if (!ids.length) return out;
  const { m, c } = await bayesParams(db, kind);
  const { rows } = await db.query(
    `select u.id, coalesce(p.${kind}_visibility, 'all') vis, coalesce(s.review_count,0) n, coalesce(s.rating_sum,0) sum,
            coalesce(s.tag_counts,'{}') tags,
            (select count(*)::int from raid_members rm join events e on e.id = rm.event_id
              where rm.user_id = u.id and e.status = 'completed' and not rm.no_show
                and ${kind === "leader" ? "rm.member_role = 'leader'" : "rm.member_role <> 'leader'"}) raids
       from unnest($1::uuid[]) u(id)
       left join reputation_privacy p on p.user_id = u.id
       left join reputation_stats s on s.user_id = u.id and s.kind = $2`,
    [ids, kind],
  );
  for (const r of rows) {
    if (r.vis === "hidden" && r.id !== viewerId) {
      out[r.id] = { visibility: "hidden" };
      continue;
    }
    const n = r.n as number;
    const avg = n ? r.sum / n : null;
    out[r.id] = {
      visibility: r.vis === "hidden" ? "all" : r.vis,
      avg: avg === null ? null : Math.round(avg * 100) / 100,
      count: n,
      weighted: Math.round(bayes(n, avg ?? 0, m, c) * 1000) / 1000,
      raids: r.raids,
      top_tags: topTags(r.tags, 3),
      is_new: n === 0,
    };
  }
  return out;
}
function topTags(tags: Record<string, number>, k: number) {
  return Object.entries(tags ?? {})
    .map(([id, n]) => ({ id, n: Number(n) }))
    .sort((a, b) => b.n - a.n || a.id.localeCompare(b.id))
    .slice(0, k);
}

// ───────────────────────── 个人信用主页 ─────────────────────────
export async function getPlayerReputation(pool: Pool, viewer: { id: string; isAdmin?: boolean } | null, userId: string) {
  if (!isUuid(userId)) throw new AppError("NOT_FOUND", tt("玩家不存在"));
  await publishExpiredReviews(pool);
  const { rows: prof } = await pool.query("select id, display_name, created_at from profiles where id=$1", [userId]);
  if (!prof[0]) throw new AppError("NOT_FOUND", tt("玩家不存在"));
  const privacy = await getPrivacy(pool, userId);
  const self = viewer?.id === userId;
  const { rows: chars } = await pool.query(
    `select c.id, c.name, c.class_id, c.realm_id, c.faction, c.level from characters c
      where c.user_id=$1 and c.archived_at is null order by c.created_at limit 12`,
    [userId],
  );
  const section = async (kind: RepKind) => {
    const vis = privacy[`${kind}_visibility`];
    if (vis === "hidden" && !self && !viewer?.isAdmin) return { visibility: "hidden" as const };
    const { m, c } = await bayesParams(pool, kind);
    const { rows: st } = await pool.query("select * from reputation_stats where user_id=$1 and kind=$2", [userId, kind]);
    const s = st[0] ?? { review_count: 0, rating_sum: 0, dist: [0, 0, 0, 0, 0], tag_counts: {}, role_scores: {} };
    const n = s.review_count as number;
    const avg = n ? s.rating_sum / n : null;
    const { rows: raids } = await pool.query(
      `select count(*)::int n from raid_members rm join events e on e.id = rm.event_id
        where rm.user_id=$1 and e.status='completed' and not rm.no_show and
              ${kind === "leader" ? "rm.member_role='leader'" : "rm.member_role <> 'leader'"}`,
      [userId],
    );
    const recent = await listPlayerReviews(pool, viewer, userId, kind, { limit: 5 });
    const roleScores = Object.fromEntries(
      Object.entries((s.role_scores ?? {}) as Record<string, { n: number; sum: number }>).map(([r, v]) => [
        r, { count: v.n, avg: Math.round((v.sum / v.n) * 100) / 100 },
      ]),
    );
    return {
      visibility: vis,
      self_view_of_hidden: vis === "hidden",
      avg: avg === null ? null : Math.round(avg * 100) / 100,
      count: n,
      weighted: Math.round(bayes(n, avg ?? 0, m, c) * 1000) / 1000,
      dist: s.dist,
      tags: topTags(s.tag_counts, 6), // 主页只展示获得次数最多的 6 个标签
      raids: raids[0].n,
      role_scores: kind === "member" ? roleScores : undefined,
      recent: recent.items,
      next_cursor: recent.next_cursor,
    };
  };
  // 组织与指挥身份公开，不受评分隐私影响
  const { rows: organized } = await pool.query(
    `select e.id, e.title, e.instance_id, e.start_at, e.status, e.leader_id = $1 as organizer, e.commander_id = $1 as commander
       from events e where (e.leader_id = $1 or e.commander_id = $1) and e.status in ('published','completed')
        and e.hidden_at is null and e.visibility = 'public'
      order by e.start_at desc limit 10`,
    [userId],
  );
  return {
    player: { ...prof[0], characters: chars },
    privacy: self ? privacy : undefined,
    leader: await section("leader"),
    member: await section("member"),
    organized,
  };
}

/** 公开评价列表：不含评价者身份；no_text 时隐藏文字；分页按 (published_at, id) 游标 */
export async function listPlayerReviews(
  db: Queryable,
  viewer: { id: string; isAdmin?: boolean } | null,
  userId: string,
  kind: RepKind,
  opts: { cursor?: string | null; limit?: number } = {},
) {
  const privacy = await getPrivacy(db, userId);
  const vis = privacy[`${kind}_visibility`];
  const self = viewer?.id === userId;
  if (vis === "hidden" && !self && !viewer?.isAdmin) return { visibility: "hidden" as const, items: [], next_cursor: null };
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
  let cur: [string, string] | null = null;
  if (opts.cursor) {
    const [t, id] = String(opts.cursor).split("_");
    if (!Number.isNaN(Date.parse(t)) && isUuid(id)) cur = [t, id];
  }
  const { rows } = await db.query(
    `select r.id, r.rating, r.comment, r.reviewee_member_role, r.reviewee_combat_role, r.published_at, r.created_at,
            e.id event_id, e.title event_title, e.instance_id, e.start_at,
            to_char(r.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cur_ts,
            coalesce((select array_agg(m.tag_id order by m.tag_id) from review_tag_mappings m where m.review_id = r.id), '{}') tag_ids
       from raid_reviews r join events e on e.id = r.event_id
      where r.reviewee_id = $1 and r.reviewee_kind = $2 and r.status = 'published'
        and ($3::timestamptz is null or (r.published_at, r.id) < ($3::timestamptz, $4::uuid))
      order by r.published_at desc, r.id desc limit $5`,
    [userId, kind, cur?.[0] ?? null, cur?.[1] ?? null, limit + 1],
  );
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const items = page.map(({ cur_ts: _c, ...r }) => ({
    ...r,
    comment: vis === "no_text" && !self && !viewer?.isAdmin ? null : r.comment,
  }));
  const last = page[page.length - 1];
  return { visibility: vis, items, next_cursor: more && last ? `${last.cur_ts}_${last.id}` : null };
}

// ───────────────────────── 我的评价任务 ─────────────────────────
export async function listReviewTasks(pool: Pool, userId: string) {
  await publishExpiredReviews(pool);
  const { rows } = await pool.query(
    `select e.id, e.title, e.instance_id, e.start_at, e.ended_at, e.review_deadline,
            (select count(*)::int from raid_members o where o.event_id = e.id and o.user_id <> $1 and not o.no_show) as total,
            (select count(*)::int from raid_reviews r where r.event_id = e.id and r.reviewer_id = $1) as done
       from raid_members m join events e on e.id = m.event_id
      where m.user_id = $1 and not m.no_show and e.status = 'completed' and e.review_enabled
        and e.review_deadline > now()
      order by e.review_deadline asc`,
    [userId],
  );
  return rows.map((r) => ({ ...r, pending: Math.max(r.total - r.done, 0) }));
}

// ───────────────────────── 举报与申诉 ─────────────────────────
const reportInput = z.object({
  kind: z.enum(["report", "appeal"]),
  reason: z.string().trim().min(2, "请写明原因").max(500),
});
export async function reportReview(pool: Pool, userId: string, reviewId: string, raw: unknown) {
  if (!isUuid(reviewId)) throw new AppError("NOT_FOUND", tt("评价不存在"));
  const r = reportInput.parse(raw);
  const { rows } = await pool.query("select reviewer_id, reviewee_id, status from raid_reviews where id=$1", [reviewId]);
  const rv = rows[0];
  // 未公开（双盲中）的评价只有被评价者以外的人看不到：对外一律当作不存在
  if (!rv || rv.status !== "published") throw new AppError("NOT_FOUND", tt("评价不存在"));
  if (rv.reviewer_id === userId) throw new AppError("VALIDATION", tt("不能举报自己写的评价"));
  if (r.kind === "appeal" && rv.reviewee_id !== userId) throw new AppError("FORBIDDEN", tt("只有被评价者本人可以申诉"));
  try {
    const { rows: ins } = await pool.query(
      "insert into review_reports (review_id, reporter_id, kind, reason) values ($1,$2,$3,$4) returning id, status",
      [reviewId, userId, r.kind, r.reason],
    );
    return ins[0];
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new AppError("VALIDATION", tt("你对这条评价已有处理中的举报或申诉"));
    throw e;
  }
}

// ───────────────────────── 管理员 ─────────────────────────
function assertAdmin(actor: { isAdmin?: boolean }) {
  if (!actor.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
}

/** 审核队列：未处理的举报/申诉 + 被风控标记且未处理的评价。后台可看到评价者身份 */
export async function moderationQueue(db: Queryable, actor: { isAdmin?: boolean }) {
  assertAdmin(actor);
  const cols = `r.id, r.event_id, e.title event_title, r.reviewer_id, pr.display_name reviewer_name,
                r.reviewee_id, pe.display_name reviewee_name, r.reviewee_kind, r.rating, r.comment, r.status, r.flags,
                r.created_at, r.published_at,
                coalesce((select array_agg(m.tag_id) from review_tag_mappings m where m.review_id = r.id), '{}') tag_ids`;
  const { rows: reports } = await db.query(
    `select rp.id report_id, rp.kind, rp.reason, rp.created_at report_created_at, rp.reporter_id,
            pp.display_name reporter_name, ${cols}
       from review_reports rp join raid_reviews r on r.id = rp.review_id join events e on e.id = r.event_id
       join profiles pr on pr.id = r.reviewer_id join profiles pe on pe.id = r.reviewee_id
       join profiles pp on pp.id = rp.reporter_id
      where rp.status = 'open' order by rp.created_at limit 200`,
  );
  const { rows: flagged } = await db.query(
    `select ${cols} from raid_reviews r join events e on e.id = r.event_id
       join profiles pr on pr.id = r.reviewer_id join profiles pe on pe.id = r.reviewee_id
      where r.flags <> '{}' and r.status <> 'invalid'
        and not exists (select 1 from review_moderation_logs l where l.review_id = r.id and l.action = 'review.keep')
      order by r.created_at desc limit 200`,
  );
  return { reports, flagged };
}

/** 处理评价：invalidate（判定无效，不计分）/ restore（恢复）/ keep（核实无误，清出风控队列） */
export async function moderateReview(
  pool: Pool,
  actor: { id: string; isAdmin?: boolean },
  reviewId: string,
  raw: { action?: unknown; note?: unknown; report_id?: unknown },
) {
  assertAdmin(actor);
  if (!isUuid(reviewId)) throw new AppError("NOT_FOUND", tt("评价不存在"));
  const action = String(raw.action ?? "");
  if (!["invalidate", "restore", "keep"].includes(action)) throw new AppError("VALIDATION", tt("action 应为 invalidate / restore / keep"));
  const note = String(raw.note ?? "").slice(0, 500);
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from raid_reviews where id=$1 for update", [reviewId]);
    const rv = rows[0];
    if (!rv) throw new AppError("NOT_FOUND", tt("评价不存在"));
    if (action === "invalidate" && rv.status !== "invalid") {
      await c.query("update raid_reviews set status='invalid', invalidated_at=now() where id=$1", [reviewId]);
    } else if (action === "restore" && rv.status === "invalid") {
      await c.query(
        "update raid_reviews set status = case when published_at is null then 'pending' else 'published' end, invalidated_at=null where id=$1",
        [reviewId],
      );
    }
    // 处理该评价所有未结的举报 / 申诉
    const reportStatus = action === "invalidate" ? "upheld" : "rejected";
    const { rows: closed } = await c.query(
      `update review_reports set status=$2, resolution=$3, resolved_by=$4, resolved_at=now()
        where review_id=$1 and status='open' returning reporter_id, kind`,
      [reviewId, reportStatus, note, actor.id],
    );
    await c.query(
      "insert into review_moderation_logs (review_id, actor_id, action, detail) values ($1,$2,$3,$4)",
      [reviewId, actor.id, `review.${action}`, JSON.stringify({ note, before: rv.status, reports: closed.length })],
    );
    await recomputeStats(c, rv.reviewee_id);
    if (closed.length)
      await emit(c, {
        type: "review_moderated", to: closed.map((x) => x.reporter_id), eventId: rv.event_id,
        params: {
          text: (action === "invalidate" ? tt("你举报或申诉的评价已被判定无效。") : tt("你举报或申诉的评价经审核予以保留。")) + (note ? ` ${note}` : ""),
          text_en: (action === "invalidate" ? "The review you reported was removed." : "The review you reported was kept after review.") + (note ? ` ${note}` : ""),
        },
      });
    return { id: reviewId, action };
  });
}

// 标签管理
const tagInput = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,40}$/, "id 只能包含小写字母、数字和下划线").optional(),
  target: z.enum(["leader", "member"]).optional(),
  category: z.enum(["leader", "general", "dps", "healer", "tank"]).optional(),
  polarity: z.enum(["positive", "improve"]).optional(),
  name_zh: z.string().trim().min(1).max(20).optional(),
  name_en: z.string().trim().min(1).max(40).optional(),
  sort: z.coerce.number().int().min(0).max(999).optional(),
  active: z.boolean().optional(),
});
export async function listTags(db: Queryable, includeInactive = false) {
  const { rows } = await db.query(
    `select id, target, category, polarity, name_zh, name_en, sort, active from review_tags
      ${includeInactive ? "" : "where active"} order by target, category, polarity desc, sort, id`,
  );
  return rows;
}
export async function upsertTag(pool: Pool, actor: { id: string; isAdmin?: boolean }, raw: unknown, existingId?: string) {
  assertAdmin(actor);
  const t = tagInput.parse(raw);
  return withTx(pool, async (c) => {
    if (existingId) {
      const { rows } = await c.query(
        `update review_tags set name_zh=coalesce($2,name_zh), name_en=coalesce($3,name_en), sort=coalesce($4,sort),
                active=coalesce($5,active), polarity=coalesce($6,polarity), updated_at=now() where id=$1 returning *`,
        [existingId, t.name_zh ?? null, t.name_en ?? null, t.sort ?? null, t.active ?? null, t.polarity ?? null],
      );
      if (!rows[0]) throw new AppError("NOT_FOUND", tt("标签不存在"));
      await c.query("insert into review_moderation_logs (tag_id, actor_id, action, detail) values ($1,$2,'tag.update',$3)", [
        existingId, actor.id, JSON.stringify(t),
      ]);
      return rows[0];
    }
    if (!t.id || !t.target || !t.category || !t.polarity || !t.name_zh || !t.name_en)
      throw new AppError("VALIDATION", tt("新标签需要 id、对象、分类、正负面和中英文名称"));
    if ((t.target === "leader") !== (t.category === "leader")) throw new AppError("VALIDATION", tt("团长标签的分类必须是 leader"));
    try {
      const { rows } = await c.query(
        `insert into review_tags (id, target, category, polarity, name_zh, name_en, sort) values ($1,$2,$3,$4,$5,$6,$7) returning *`,
        [t.id, t.target, t.category, t.polarity, t.name_zh, t.name_en, t.sort ?? 100],
      );
      await c.query("insert into review_moderation_logs (tag_id, actor_id, action, detail) values ($1,$2,'tag.create',$3)", [
        t.id, actor.id, JSON.stringify(t),
      ]);
      return rows[0];
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new AppError("VALIDATION", tt("标签 id 已存在"));
      throw e;
    }
  });
}

export type { PoolClient };
