import { z } from "zod";
import { VOICE_LANGS } from "@/lib/voice";
import { normalizeWebhook } from "./discord-webhook";
import type { Pool } from "pg";
import { AppError } from "./errors";
import { withTx, type Queryable } from "./db";
import { audit, emit, managersOf, syncReminders } from "./notifications";
import { cancelOpenReadyChecks } from "./ready-check";
import { getPublicRoster } from "./roster";
import { isUuid, lockEventAsLeader } from "./guards";
import { requireRegion } from "./regions";
import { assertReviewToggleAllowed, reputationSummaries } from "./reputation";
export { isUuid, lockEventAsLeader };
import { COMPLETE_AFTER_HOURS, type Role } from "@/lib/constants";
import { tt } from "@/lib/i18n";

const iso = z
  .union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString() : v))
  .refine((s) => !Number.isNaN(Date.parse(s)), "时间格式不正确");
const text = (max: number) => z.string().trim().max(max).default("");

export const eventInput = z.object({
  title: z.string().trim().min(2, "标题至少 2 个字").max(80),
  description: text(2000),
  instance_id: z.string().min(1, "请选择副本"),
  /** 出团角色：区服和阵营从这个角色带入，前端提交的 realm_id / faction 会被忽略 */
  leader_character_id: z.string().uuid("请选择出团角色"),
  realm_id: z.string().optional(),
  faction: z.enum(["alliance", "horde"]).optional(),
  visibility: z.enum(["public", "unlisted"]).default("public"),
  style_id: z.string().min(1),
  loot_id: z.string().min(1),
  loot_note: text(300),
  timezone: z.string().max(64).default("UTC").refine(isValidTz, "时区无效"),
  gather_at: iso,
  start_at: iso,
  signup_deadline: iso,
  max_size: z.coerce.number().int().min(1).max(80),
  quota_tank: z.coerce.number().int().min(0),
  quota_healer: z.coerce.number().int().min(0),
  quota_dps: z.coerce.number().int().min(0),
  group_size: z.coerce.number().int().min(1).max(40).default(5),
  min_level: z.coerce.number().int().min(1).max(60).default(60),
  class_preferences: text(300),
  gather_location: text(120),
  voice_requirement: text(200),
  voice_lang: z.preprocess((x) => (x === "" || x === undefined ? null : x), z.enum(VOICE_LANGS).nullable()),
  progress_note: text(300),
  gear_requirements: text(1000),
  discord_invite: z
    .string()
    .trim()
    .default("")
    .refine((v) => v === "" || /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+$/.test(v), "Discord 邀请链接格式应为 https://discord.gg/xxxx"),
  /** Discord 频道 Webhook（只有团长看得到）：发布名单时自动发到频道 */
  discord_webhook: z
    .string()
    .trim()
    .default("")
    .refine((v) => normalizeWebhook(v) !== "", "Discord Webhook 地址格式不对，应为 https://discord.com/api/webhooks/…"),
  rules: text(4000),
  /** 本次活动是否开启评价；活动开始后锁定 */
  review_enabled: z.boolean().default(true),
  /** 建团时：团长自己的出团角色也上（自动占一个正式名额）；只在创建时生效 */
  leader_joins: z.boolean().default(true),
  /** 报名表对已报名的玩家公开 */
  signups_visible: z.boolean().default(false),
});
export type EventInput = z.infer<typeof eventInput>;

function isValidTz(tz: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 公开字段白名单（不含邮箱、私人备注、举报等） */
export const PUBLIC_EVENT_COLUMNS = `
  e.id, e.leader_id, p.display_name as leader_name, e.title, e.description, e.instance_id, e.realm_id,
  e.faction, e.visibility, e.style_id, e.loot_id, e.loot_note, e.timezone, e.gather_at, e.start_at,
  e.signup_deadline, e.max_size, e.quota_tank, e.quota_healer, e.quota_dps, e.group_size, e.min_level,
  e.class_preferences, e.gather_location, e.voice_requirement, e.voice_lang, e.progress_note, e.gear_requirements,
  e.discord_invite, e.rules, e.status, e.cancel_reason, e.published_at, e.updated_at,
  e.review_enabled, e.signups_visible, e.started_at, e.ended_at, e.review_deadline,
  e.commander_id, (select display_name from profiles x where x.id = e.commander_id) as commander_name,
  (select name from characters x where x.id = e.commander_character_id) as commander_character_name,
  e.assistant_id, (select display_name from profiles x where x.id = e.assistant_id) as assistant_name`;

/** 席位概况：只给数量，不公开草稿成员姓名 */
const COUNTS = `
  (select count(*) from signups s where s.event_id = e.id and s.status = 'accepted' and s.role = 'tank')::int   as accepted_tank,
  (select count(*) from signups s where s.event_id = e.id and s.status = 'accepted' and s.role = 'healer')::int as accepted_healer,
  (select count(*) from signups s where s.event_id = e.id and s.status = 'accepted' and s.role = 'dps')::int    as accepted_dps,
  (select count(*) from signups s where s.event_id = e.id and s.status in ('pending','bench'))::int as candidate_count`;

/** 本站只组已开放的 10 人及以上团本（字典里 active 的团本；5 人副本不做） */
export const MIN_RAID_SIZE = 10;

async function validateEvent(db: Queryable, ev: EventInput) {
  const { rows } = await db.query(
    `select (select max_size from instances where id=$1 and active) as inst_max,
            (select max_size from instances where id=$1) as any_max,
            (select count(*) from realms where id=$2 and active)::int as realm,
            (select count(*) from raid_styles where id=$3)::int as style,
            (select count(*) from loot_methods where id=$4 and active)::int as loot`,
    [ev.instance_id, ev.realm_id, ev.style_id, ev.loot_id],
  );
  const r = rows[0];
  if (r.any_max != null && r.any_max < MIN_RAID_SIZE) throw new AppError("VALIDATION", tt("本站只组 {0} 人及以上的团本", MIN_RAID_SIZE));
  if (r.any_max != null && r.inst_max == null) throw new AppError("VALIDATION", tt("这个团本还没开放"));
  if (r.inst_max == null) throw new AppError("VALIDATION", tt("副本不存在"));
  if (!r.realm) throw new AppError("VALIDATION", tt("区服不存在"));
  if (!r.style) throw new AppError("VALIDATION", tt("团风格不存在"));
  if (!r.loot) throw new AppError("VALIDATION", tt("分配方式不存在"));
  if (ev.max_size > r.inst_max) throw new AppError("VALIDATION", tt("该副本最多 {0} 人", r.inst_max));
  if (ev.quota_tank + ev.quota_healer + ev.quota_dps !== ev.max_size)
    throw new AppError("VALIDATION", tt("坦克、治疗、DPS 目标人数之和必须等于总容量"));
  const gather = Date.parse(ev.gather_at), start = Date.parse(ev.start_at), dl = Date.parse(ev.signup_deadline);
  if (gather > start) throw new AppError("VALIDATION", tt("集合时间不能晚于开打时间"));
  if (dl > start) throw new AppError("VALIDATION", tt("报名截止时间不能晚于开打时间"));
}

/** 读取出团角色并把区服、阵营写入活动；角色必须属于团长、未归档、在当前大区 */
async function applyLeaderCharacter(db: Queryable, userId: string, regionId: string, ev: EventInput) {
  const { rows } = await db.query(
    `select c.user_id, c.realm_id, c.faction, c.archived_at, r.region_id
       from characters c join realms r on r.id = c.realm_id where c.id = $1`,
    [ev.leader_character_id],
  );
  const ch = rows[0];
  if (!ch || ch.user_id !== userId) throw new AppError("FORBIDDEN", tt("只能用自己的角色出团"));
  if (ch.archived_at) throw new AppError("VALIDATION", tt("该角色已归档"));
  if (ch.region_id !== regionId) throw new AppError("VALIDATION", tt("出团角色不在当前大区"));
  ev.realm_id = ch.realm_id;
  ev.faction = ch.faction;
}

/**
 * 团长自己的出团角色自动占正式名单的一个位置（已录取、确定参加），不发通知。
 * 已有团长本人的报名：换了出团角色就跟着换；没换就不动（团长自己撤回过也不再加回来）。
 */
export async function ensureLeaderSignup(c: Queryable, eventId: string, opts: { insert: boolean } = { insert: true }) {
  const { rows: er } = await c.query(
    `select e.leader_id, e.leader_character_id, e.quota_tank, e.quota_healer, e.quota_dps, e.started_at, e.status,
            ch.name, ch.realm_id, ch.faction, ch.race_id, ch.class_id, ch.level, ch.spec_id as ch_spec, ch.roles as ch_roles
       from events e join characters ch on ch.id = e.leader_character_id where e.id = $1`,
    [eventId],
  );
  const e = er[0];
  if (!e || e.started_at || (e.status !== "draft" && e.status !== "published")) return;
  // 专精：角色的主专精；没填就用这个职业的第一个专精
  const { rows: sp } = await c.query(
    `select id, roles from specs where class_id = $1 order by (id = $2) desc, id limit 1`,
    [e.class_id, e.ch_spec],
  );
  if (!sp[0]) return;
  const roles: string[] = sp[0].roles;
  const want = (e.ch_roles as string[] | null)?.find((r) => roles.includes(r)) ?? roles[0];
  // 职责满了就换一个这个专精能打、还有空位的职责
  const { rows: cnt } = await c.query(
    "select role, count(*)::int n from signups where event_id=$1 and status='accepted' and user_id <> $2 group by role",
    [eventId, e.leader_id],
  );
  const used: Record<string, number> = { tank: 0, healer: 0, dps: 0 };
  for (const r of cnt) used[r.role] = r.n;
  const quota: Record<string, number> = { tank: e.quota_tank, healer: e.quota_healer, dps: e.quota_dps };
  const role = [want, ...roles].find((r) => used[r] < quota[r]) ?? want;
  const snapshot = { name: e.name, realm_id: e.realm_id, faction: e.faction, race_id: e.race_id, class_id: e.class_id, spec_id: sp[0].id, level: e.level };

  const { rows: mine } = await c.query(
    "select id, character_id, status from signups where event_id=$1 and user_id=$2 order by created_at desc limit 1",
    [eventId, e.leader_id],
  );
  const cur = mine[0];
  if (cur && cur.status === "withdrawn") return; // 团长自己撤回了，尊重
  if (cur) {
    if (cur.character_id === e.leader_character_id) return;
    await c.query(
      "update signups set character_id=$2, char_snapshot=$3, spec_id=$4, role=$5, updated_at=now() where id=$1",
      [cur.id, e.leader_character_id, snapshot, sp[0].id, role],
    );
    return;
  }
  if (!opts.insert) return;
  await c.query(
    `insert into signups (event_id, user_id, character_id, char_snapshot, spec_id, role, attendance, status, reviewed_at)
     values ($1, $2, $3, $4, $5, $6, 'confirmed', 'accepted', now())`,
    [eventId, e.leader_id, e.leader_character_id, snapshot, sp[0].id, role],
  );
}

export type Actor = { id: string; emailVerified: boolean; isAdmin?: boolean; regionId?: string | null };

export async function createEvent(pool: Pool, actor: Actor, raw: unknown, opts: { publish?: boolean } = {}) {
  if (!actor.emailVerified) throw new AppError("FORBIDDEN", tt("验证邮箱或手机号后才能建团"));
  const region = requireRegion(actor.regionId ?? null);
  const ev = eventInput.parse(raw);
  await applyLeaderCharacter(pool, actor.id, region, ev);
  await validateEvent(pool, ev);
  if (opts.publish && Date.parse(ev.signup_deadline) <= Date.now())
    throw new AppError("VALIDATION", tt("报名截止时间必须晚于现在"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query(
      `insert into events (leader_id, title, description, instance_id, realm_id, faction, visibility, style_id,
          loot_id, loot_note, timezone, gather_at, start_at, signup_deadline, max_size, quota_tank, quota_healer,
          quota_dps, group_size, min_level, class_preferences, gather_location, voice_requirement, progress_note,
          gear_requirements, discord_invite, rules, status, published_at, commander_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,
               $28, case when $28 = 'published' then now() end, $1)
       returning id, status`,
      [
        actor.id, ev.title, ev.description, ev.instance_id, ev.realm_id, ev.faction, ev.visibility, ev.style_id,
        ev.loot_id, ev.loot_note, ev.timezone, ev.gather_at, ev.start_at, ev.signup_deadline, ev.max_size,
        ev.quota_tank, ev.quota_healer, ev.quota_dps, ev.group_size, ev.min_level, ev.class_preferences,
        ev.gather_location, ev.voice_requirement, ev.progress_note, ev.gear_requirements, ev.discord_invite,
        ev.rules, opts.publish ? "published" : "draft",
      ],
    );
    await c.query("update events set voice_lang = $2, discord_webhook = $3 where id = $1", [rows[0].id, ev.voice_lang, normalizeWebhook(ev.discord_webhook)]);
    await c.query(
      `update events set leader_character_id = $2, commander_id = $3, commander_character_id = $2, review_enabled = $4,
              signups_visible = $5
        where id = $1`,
      [rows[0].id, ev.leader_character_id, actor.id, ev.review_enabled, ev.signups_visible],
    );
    if (ev.leader_joins) await ensureLeaderSignup(c, rows[0].id);
    await audit(c, actor.id, rows[0].id, "event.create", { status: rows[0].status, review_enabled: ev.review_enabled });
    if (rows[0].status === "published") await syncReminders(c, rows[0].id);
    return rows[0] as { id: string; status: string };
  });
}

export async function updateEvent(pool: Pool, userId: string, eventId: string, raw: unknown) {
  await getEventForLeader(pool, userId, eventId); // 先校验权限，再校验输入
  const ev = eventInput.parse(raw);
  const { rows: rg } = await pool.query(
    "select r.region_id from events e join realms r on r.id = e.realm_id where e.id = $1",
    [eventId],
  );
  await applyLeaderCharacter(pool, userId, rg[0].region_id, ev);
  await validateEvent(pool, ev);
  return withTx(pool, async (c) => {
    const cur = await lockEventAsLeader(c, eventId, userId);
    if (cur.status === "cancelled" || cur.status === "completed")
      throw new AppError("INVALID_STATE", tt("已取消或已结束的活动不能编辑"));
    assertReviewToggleAllowed(cur, ev.review_enabled);

    // 容量不能缩到已录取人数以下
    const { rows: cnt } = await c.query(
      `select role, count(*)::int n from signups where event_id=$1 and status='accepted' group by role`,
      [eventId],
    );
    const acc: Record<string, number> = { tank: 0, healer: 0, dps: 0 };
    for (const r of cnt) acc[r.role] = r.n;
    if (ev.quota_tank < acc.tank || ev.quota_healer < acc.healer || ev.quota_dps < acc.dps)
      throw new AppError("VALIDATION", tt("职责目标人数不能低于已录取人数，请先调整录取"));
    if (cur.realm_id !== ev.realm_id || cur.faction !== ev.faction) {
      const { rows: n } = await c.query(
        "select count(*)::int n from signups where event_id=$1 and status <> 'withdrawn'",
        [eventId],
      );
      if (n[0].n > 0) throw new AppError("VALIDATION", tt("已有报名时不能换到其他区服或阵营的出团角色"));
    }

    await c.query(
      `update events set title=$2, description=$3, instance_id=$4, realm_id=$5, faction=$6, visibility=$7,
          style_id=$8, loot_id=$9, loot_note=$10, timezone=$11, gather_at=$12, start_at=$13, signup_deadline=$14,
          max_size=$15, quota_tank=$16, quota_healer=$17, quota_dps=$18, group_size=$19, min_level=$20,
          class_preferences=$21, gather_location=$22, voice_requirement=$23, progress_note=$24,
          gear_requirements=$25, discord_invite=$26, rules=$27, updated_at=now()
        where id=$1`,
      [
        eventId, ev.title, ev.description, ev.instance_id, ev.realm_id, ev.faction, ev.visibility, ev.style_id,
        ev.loot_id, ev.loot_note, ev.timezone, ev.gather_at, ev.start_at, ev.signup_deadline, ev.max_size,
        ev.quota_tank, ev.quota_healer, ev.quota_dps, ev.group_size, ev.min_level, ev.class_preferences,
        ev.gather_location, ev.voice_requirement, ev.progress_note, ev.gear_requirements, ev.discord_invite, ev.rules,
      ],
    );
    await c.query(
      "update events set voice_lang = $2, discord_webhook = $3, discord_error = case when discord_webhook is distinct from $3 then null else discord_error end where id = $1",
      [eventId, ev.voice_lang, normalizeWebhook(ev.discord_webhook)],
    );
    await c.query(
      `update events set leader_character_id = $2, review_enabled = $3, signups_visible = $4,
              commander_character_id = case when commander_id = leader_id then $2 else commander_character_id end
        where id = $1`,
      [eventId, ev.leader_character_id, ev.review_enabled, ev.signups_visible],
    );
    // 团长已经在名单里：换了出团角色就跟着换（编辑时不新增）
    await ensureLeaderSignup(c, eventId, { insert: false });

    const changedTimes =
      new Date(cur.start_at).getTime() !== Date.parse(ev.start_at) ||
      new Date(cur.gather_at).getTime() !== Date.parse(ev.gather_at);
    await audit(c, userId, eventId, changedTimes ? "event.reschedule" : "event.update", {
      before: { gather_at: cur.gather_at, start_at: cur.start_at, signup_deadline: cur.signup_deadline },
      after: { gather_at: ev.gather_at, start_at: ev.start_at, signup_deadline: ev.signup_deadline },
    });
    if (cur.status === "published") {
      const { rows } = await c.query(
        "select user_id from signups where event_id=$1 and status in ('pending','accepted','bench')",
        [eventId],
      );
      const to = [...rows.map((r) => r.user_id), ...managersOf(cur)];
      if (changedTimes)
        await emit(c, {
          type: "rescheduled", to, exclude: userId, eventId, params: { start_at: new Date(ev.start_at).toISOString(), gather_at: new Date(ev.gather_at).toISOString() },
          dedupe: `resched:${eventId}:${Date.parse(ev.start_at)}:${Date.parse(ev.gather_at)}`,
        });
      // 招募要求、分配规则等变化：只列出变了的项目
      const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
      const groups: Record<string, [unknown, unknown][]> = {
        title: [[cur.title, ev.title]],
        description: [[cur.description, ev.description]],
        instance: [[cur.instance_id, ev.instance_id]],
        style: [[cur.style_id, ev.style_id]],
        loot: [[cur.loot_id, ev.loot_id], [cur.loot_note, ev.loot_note]],
        requirements: [[cur.min_level, ev.min_level], [cur.gear_requirements, ev.gear_requirements], [cur.class_preferences, ev.class_preferences], [cur.progress_note, ev.progress_note]],
        quotas: [[cur.max_size, ev.max_size], [cur.quota_tank, ev.quota_tank], [cur.quota_healer, ev.quota_healer], [cur.quota_dps, ev.quota_dps]],
        rules: [[cur.rules, ev.rules]],
        location: [[cur.gather_location, ev.gather_location]],
        voice: [[cur.voice_requirement, ev.voice_requirement], [cur.discord_invite, ev.discord_invite]],
      };
      const fields = Object.entries(groups).filter(([, pairs]) => pairs.some(([a, b]) => !same(a, b))).map(([k]) => k);
      if (fields.length) {
        const { rows: h } = await c.query("select md5($1) h", [JSON.stringify(Object.values(groups))]);
        await emit(c, { type: "info_changed", to, exclude: userId, eventId, params: { fields }, dedupe: `info:${eventId}:${h[0].h}` });
      }
      await syncReminders(c, eventId);
    }
    return { id: eventId, rescheduled: changedTimes };
  });
}

export async function publishEvent(pool: Pool, userId: string, eventId: string) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, userId);
    if (ev.status === "published") return { id: eventId, status: "published" }; // 幂等
    if (ev.status !== "draft") throw new AppError("INVALID_STATE", tt("只有草稿可以发布"));
    if (new Date(ev.signup_deadline).getTime() <= Date.now())
      throw new AppError("VALIDATION", tt("报名截止时间已过，请先修改时间"));
    await c.query("update events set status='published', published_at=now(), updated_at=now() where id=$1", [eventId]);
    await audit(c, userId, eventId, "event.publish");
    await syncReminders(c, eventId);
    return { id: eventId, status: "published" };
  });
}

export async function cancelEvent(pool: Pool, userId: string, eventId: string, reason = "") {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, userId);
    if (ev.status === "cancelled") return { id: eventId, status: "cancelled" };
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("只有招募中或报名关闭的活动可以取消"));
    if (ev.started_at) throw new AppError("INVALID_STATE", tt("活动已开始，不能取消；请结束活动"));
    const r = reason.trim().slice(0, 300);
    await c.query(
      "update events set status='cancelled', cancel_reason=$2, cancelled_at=now(), updated_at=now() where id=$1",
      [eventId, r],
    );
    const { rows } = await c.query(
      "select user_id from signups where event_id=$1 and status in ('pending','accepted','bench')",
      [eventId],
    );
    await emit(c, {
      type: "cancelled", to: [...rows.map((x) => x.user_id), ...managersOf(ev)], exclude: userId, eventId,
      params: { reason: r }, dedupe: `cancel:${eventId}`,
    });
    await cancelOpenReadyChecks(c, eventId);
    await syncReminders(c, eventId);
    await audit(c, userId, eventId, "event.cancel", { reason: r });
    return { id: eventId, status: "cancelled" };
  });
}

/** 草稿可直接删除（没有任何公开痕迹） */
export async function deleteDraft(pool: Pool, userId: string, eventId: string) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, userId);
    if (ev.status !== "draft") throw new AppError("INVALID_STATE", tt("只有草稿可以删除，已发布活动请使用取消"));
    await c.query("delete from events where id=$1", [eventId]);
    return { ok: true };
  });
}

export type EventFilters = {
  q?: string;
  /** 开打时间段（看玩家自己的时区，单位小时 0–24，可以跨午夜，如 22→2） */
  hourFrom?: number;
  hourTo?: number;
  tz?: string;
  /** 语音语言：选了某种语言时，「语言不限」的团也算；「无语音」只看不开语音的团 */
  voiceLang?: string;
  instance?: string;
  realm?: string;
  region?: string;
  ruleset?: string;
  faction?: string;
  style?: string;
  loot?: string;
  roles?: Role[]; // 缺少其中任一职责
  from?: string; // ISO：由前端按设备本地日期换算
  to?: string;
  phase?: "open" | "closed" | "upcoming" | "cancelled";
  /** 团长信用筛选：评分隐藏的团长不参与分数、标签筛选 */
  minLeaderScore?: number;
  minLeaderRaids?: number;
  leaderTags?: string[]; // 团长必须获得过全部这些标签
  reviewEnabled?: boolean;
  leaderPublic?: boolean;
  sort?: "time" | "leader"; // 默认 upcoming = 招募中 + 报名关闭（未开打）
  page?: number;
  pageSize?: number;
};

/**
 * 找团列表。regionId 必填，由后端按账号（或游客 cookie）决定，前端无法改写：
 * 无论区服、阵营等筛选如何组合，结果都只包含该大区下各区服的活动。
 */
export async function listPublicEvents(db: Queryable, regionId: string | null, f: EventFilters = {}, viewerId: string | null = null) {
  const region = requireRegion(regionId);
  const where: string[] = ["e.visibility = 'public'", "e.hidden_at is null"];
  const args: unknown[] = [];
  const bind = (v: unknown) => {
    args.push(v);
    return `$${args.length}`;
  };
  where.push(`e.realm_id in (select id from realms where region_id = ${bind(region)})`);
  const phase = f.phase ?? "upcoming";
  // 已开打的活动从招募结果中移除
  if (phase === "cancelled") where.push("e.status = 'cancelled'", "e.start_at > now()");
  else {
    where.push("e.status = 'published'", "e.start_at > now()");
    if (phase === "open") where.push("e.signup_deadline > now()");
    if (phase === "closed") where.push("e.signup_deadline <= now()");
  }
  if (f.instance) where.push(`e.instance_id = ${bind(f.instance)}`);
  if (f.realm) where.push(`e.realm_id = ${bind(f.realm)}`);
  if (f.ruleset) where.push(`e.realm_id in (select id from realms where ruleset_id = ${bind(f.ruleset)})`);
  if (f.faction) where.push(`e.faction = ${bind(f.faction)}`);
  if (f.style) where.push(`e.style_id = ${bind(f.style)}`);
  if (f.loot) where.push(`e.loot_id = ${bind(f.loot)}`);
  if (f.from) where.push(`e.start_at >= ${bind(f.from)}::timestamptz`);
  if (f.to) where.push(`e.start_at < ${bind(f.to)}::timestamptz`);
  if (f.hourFrom !== undefined && f.hourTo !== undefined && f.hourFrom !== f.hourTo && f.tz && isValidTz(f.tz)) {
    const m = `(extract(hour from e.start_at at time zone ${bind(f.tz)}) * 60 + extract(minute from e.start_at at time zone ${bind(f.tz)}))`;
    const a = f.hourFrom * 60, b = f.hourTo * 60;
    where.push(a < b ? `(${m} >= ${bind(a)} and ${m} < ${bind(b)})` : `(${m} >= ${bind(a)} or ${m} < ${bind(b)})`);
  }
  if (f.voiceLang && (VOICE_LANGS as readonly string[]).includes(f.voiceLang)) {
    // 无语音 / 语言不限：只看这一种；选了具体语言：这种语言 + 语言不限
    where.push(f.voiceLang === "any" || f.voiceLang === "none" ? `e.voice_lang = ${bind(f.voiceLang)}` : `e.voice_lang in (${bind(f.voiceLang)}, 'any')`);
  }
  if (f.q?.trim()) {
    const p = bind(`%${f.q.trim().replace(/[%_\\]/g, (m) => "\\" + m)}%`);
    where.push(
      `(e.title ilike ${p} or exists (select 1 from instances i where i.id = e.instance_id and
         (i.name_zh ilike ${p} or i.name_en ilike ${p} or exists (select 1 from unnest(i.aliases) a where a ilike ${p}))))`,
    );
  }
  // 团长（实际指挥）信用
  const lp = "coalesce((select leader_visibility from reputation_privacy rp where rp.user_id = e.commander_id), 'all')";
  const ls = (col: string) => `(select ${col} from reputation_stats rs where rs.user_id = e.commander_id and rs.kind = 'leader')`;
  const leaderRaids = `(select count(*) from raid_members rm join events ex on ex.id = rm.event_id
       where rm.user_id = e.commander_id and rm.member_role = 'leader' and ex.status = 'completed' and not rm.no_show)`;
  if (f.reviewEnabled !== undefined) where.push(`e.review_enabled = ${bind(f.reviewEnabled)}`);
  if (f.leaderPublic !== undefined) where.push(f.leaderPublic ? `${lp} <> 'hidden'` : `${lp} = 'hidden'`);
  if (f.minLeaderScore) where.push(`${lp} <> 'hidden'`, `${ls("rating_sum::float / nullif(review_count,0)")} >= ${bind(f.minLeaderScore)}`);
  if (f.minLeaderRaids) where.push(`${lp} <> 'hidden'`, `${leaderRaids} >= ${bind(f.minLeaderRaids)}`);
  for (const tag of (f.leaderTags ?? []).slice(0, 5))
    where.push(`${lp} <> 'hidden'`, `coalesce((${ls("tag_counts")} ->> ${bind(tag)})::int, 0) > 0`);
  const gaps: string[] = [];
  for (const r of f.roles ?? []) {
    // 团队配置里要这个职责（不按录取进度判断，进度不对外公开）
    if (r === "tank") gaps.push("quota_tank > 0");
    if (r === "healer") gaps.push("quota_healer > 0");
    if (r === "dps") gaps.push("quota_dps > 0");
  }
  const pageSize = Math.min(Math.max(f.pageSize ?? 20, 1), 50);
  const page = Math.max(f.page ?? 1, 1);
  const viewer = bind(viewerId);
  const { rows } = await db.query(
    `select *, count(*) over() as total from (
       select ${PUBLIC_EVENT_COLUMNS}, ${COUNTS},
              (select s.status from signups s where s.event_id = e.id and s.user_id = ${viewer}::uuid
                 and s.status <> 'withdrawn') as my_status,
              case when ${lp} = 'hidden' then null else
                (coalesce(${ls("rating_sum")},0) + bp.m * bp.c) / (coalesce(${ls("review_count")},0) + bp.m) end as leader_rank
         from events e join profiles p on p.id = e.leader_id
         cross join (select (select value from reputation_settings where key='bayes_m')::float m,
                            coalesce((select sum(rating_sum)::float / nullif(sum(review_count),0) from reputation_stats where kind='leader'),
                                     (select value from reputation_settings where key='bayes_default_c')::float) c) bp
        where ${where.join(" and ")}
     ) x ${gaps.length ? `where (${gaps.join(" or ")})` : ""}
     order by ${f.sort === "leader" ? "leader_rank desc nulls last, start_at asc" : "start_at asc"}
     limit ${pageSize} offset ${(page - 1) * pageSize}`,
    args,
  );
  const total = rows[0] ? Number(rows[0].total) : 0;
  const reps = await reputationSummaries(db, rows.map((r) => r.commander_id), "leader", viewerId);
  return {
    items: rows.map(({ total: _t, leader_rank: _r, ...r }) => ({ ...r, leader_rep: reps[r.commander_id] ?? null })),
    page, pageSize, total,
  };
}

/**
 * 活动详情：
 * - 草稿只有团长可见；管理员隐藏的活动只有团长和管理员可见
 * - 「链接可访问」的活动凭随机 ID 访问
 * - 只附带最新发布的名单版本（草稿永不公开）
 */
export async function getEventForViewer(db: Queryable, eventId: string, viewer: { id: string; isAdmin?: boolean } | null) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await db.query(
    `select ${PUBLIC_EVENT_COLUMNS}, ${COUNTS}, e.hidden_at is not null as hidden
       from events e join profiles p on p.id = e.leader_id where e.id = $1`,
    [eventId],
  );
  const ev = rows[0];
  if (!ev) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const isLeader = viewer?.id === ev.leader_id;
  if (ev.status === "draft" && !isLeader) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (ev.hidden && !isLeader && !viewer?.isAdmin) throw new AppError("NOT_FOUND", tt("活动不存在"));

  const roster = await getPublicRoster(db, eventId);
  let mySignup = null;
  if (viewer) {
    const { rows: s } = await db.query(
      `select id, character_id, char_snapshot, spec_id, role, alt_role, attendance, late_eta, experience, progress,
              private_note, status, reject_reason, bench_order, group_no, created_at
         from signups where event_id=$1 and user_id=$2 and status <> 'withdrawn'`,
      [eventId, viewer.id],
    );
    mySignup = s[0] ?? null;
  }
  if (isLeader) {
    const { rows: lc } = await db.query(
      "select leader_character_id, discord_webhook, discord_posted_at, discord_error from events where id=$1",
      [eventId],
    );
    ev.leader_character_id = lc[0]?.leader_character_id ?? null;
    // Webhook 地址等于频道的发帖权限，只给团长自己
    ev.discord_webhook = lc[0]?.discord_webhook ?? "";
    ev.discord_posted_at = lc[0]?.discord_posted_at ?? null;
    ev.discord_error = lc[0]?.discord_error ?? null;
  }
  const { rows: rr } = await db.query("select region_id from realms where id=$1", [ev.realm_id]);
  ev.region_id = rr[0]?.region_id ?? null;
  ev.leader_rep = (await reputationSummaries(db, [ev.commander_id], "leader", viewer?.id))[ev.commander_id] ?? null;
  if (viewer) {
    const { rows: mm } = await db.query(
      "select member_role, no_show, left_reason from raid_members where event_id=$1 and user_id=$2",
      [eventId, viewer.id],
    );
    ev.my_membership = mm[0] ?? null;
  }
  const manager = isLeader || viewer?.id === ev.commander_id || viewer?.id === ev.assistant_id;
  const signupList = manager || (ev.signups_visible && mySignup) ? await listVisibleSignups(db, eventId) : null;
  return { event: ev, roster, isLeader, mySignup, signupList };
}

/**
 * 团员可见的报名表：只给角色名、职业、专精、职责、到场情况和报名时间。
 * 不含邮箱、私人备注、拒绝理由、录取状态，也不带角色 id（装备卡只给团长看）。
 */
export async function listVisibleSignups(db: Queryable, eventId: string) {
  const { rows } = await db.query(
    `select s.id, s.char_snapshot->>'name' as name, s.char_snapshot->'class_id' as class_id, s.spec_id,
            s.role, s.alt_role, s.attendance, s.created_at, (s.user_id = e.leader_id) as is_leader,
            c.bnet_verified_at is not null as verified
       from signups s join events e on e.id = s.event_id left join characters c on c.id = s.character_id
      where s.event_id = $1 and s.status <> 'withdrawn'
      order by s.created_at`,
    [eventId],
  );
  return rows as { id: string; name: string; class_id: any; spec_id: string | null; role: string; alt_role: string | null;
    attendance: string; created_at: string; is_leader: boolean; verified: boolean }[];
}

export async function listLeaderEvents(db: Queryable, userId: string) {
  const { rows } = await db.query(
    `select ${PUBLIC_EVENT_COLUMNS}, ${COUNTS},
            (select max(version) from roster_versions r where r.event_id = e.id) as roster_version
       from events e join profiles p on p.id = e.leader_id
      where e.leader_id = $1
      order by (e.start_at > now() - interval '${COMPLETE_AFTER_HOURS} hours') desc, e.start_at asc`,
    [userId],
  );
  return rows;
}

/** 团长编辑/管理用（需团长身份） */
export async function getEventForLeader(db: Queryable, userId: string, eventId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await db.query(
    `select ${PUBLIC_EVENT_COLUMNS}, ${COUNTS},
            (select max(version) from roster_versions r where r.event_id = e.id) as roster_version
       from events e join profiles p on p.id = e.leader_id where e.id = $1`,
    [eventId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (rows[0].leader_id !== userId) throw new AppError("FORBIDDEN", tt("只有该活动的团长可以管理"));
  return rows[0];
}

export async function getAuditLog(db: Queryable, userId: string, eventId: string) {
  await getEventForLeader(db, userId, eventId);
  const { rows } = await db.query(
    `select a.action, a.detail, a.created_at, p.display_name as actor
       from audit_logs a left join profiles p on p.id = a.actor_id
      where a.event_id = $1 order by a.created_at desc limit 100`,
    [eventId],
  );
  return rows;
}

// ───────── 举报与管理员 ─────────
export async function reportEvent(pool: Pool, userId: string, eventId: string, reason: string) {
  const r = z.string().trim().min(2, tt("请填写举报原因")).max(500).parse(reason);
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rowCount } = await pool.query("select 1 from events where id=$1 and status <> 'draft'", [eventId]);
  if (!rowCount) throw new AppError("NOT_FOUND", tt("活动不存在"));
  await pool.query("insert into reports (event_id, reporter_id, reason) values ($1,$2,$3)", [eventId, userId, r]);
  return { ok: true };
}

export async function listReports(db: Queryable, actor: Actor) {
  if (!actor.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  const { rows } = await db.query(
    `select r.id, r.event_id, r.reason, r.status, r.resolution, r.created_at, r.resolved_at,
            e.title, e.hidden_at, rp.display_name as reporter
       from reports r join events e on e.id = r.event_id join profiles rp on rp.id = r.reporter_id
      order by (r.status = 'open') desc, r.created_at desc limit 200`,
  );
  return rows;
}

export async function resolveReport(
  pool: Pool,
  actor: Actor,
  reportId: string,
  action: "hide" | "dismiss" | "unhide",
  resolution = "",
) {
  if (!actor.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from reports where id=$1 for update", [reportId]);
    if (!rows[0]) throw new AppError("NOT_FOUND", tt("举报不存在"));
    const eventId = rows[0].event_id;
    if (action === "hide") await c.query("update events set hidden_at = now() where id=$1", [eventId]);
    if (action === "unhide") await c.query("update events set hidden_at = null where id=$1", [eventId]);
    await c.query(
      "update reports set status=$2, resolution=$3, resolved_by=$4, resolved_at=now() where id=$1",
      [reportId, action === "dismiss" ? "dismissed" : "resolved", resolution.slice(0, 300), actor.id],
    );
    await audit(c, actor.id, eventId, `admin.${action}`, { report: reportId, resolution });
    return { ok: true };
  });
}
