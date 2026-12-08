import { z } from "zod";
import type { Pool, PoolClient } from "pg";
import { AppError, isUniqueViolation } from "./errors";
import { withTx, type Queryable } from "./db";
import { audit, emit, managersOf, syncReminders } from "./notifications";
import { reputationSummaries, syncMemberAfterSignupChange } from "./reputation";
import { lockEventAsLeader, isUuid } from "./guards";
import { ROLE_LABEL, eventPhase, type Role } from "@/lib/constants";
import { tt } from "@/lib/i18n";

export const signupInput = z
  .object({
    character_id: z.string().uuid("请选择角色"),
    spec_id: z.string().min(1, "请选择专精"),
    role: z.enum(["tank", "healer", "dps"]),
    alt_role: z.enum(["tank", "healer", "dps"]).nullish(),
    attendance: z.enum(["confirmed", "tentative", "late", "bench_ok"]),
    late_eta: z.string().nullish(),
    experience: z.string().trim().max(300).default(""),
    progress: z.string().trim().max(300).default(""),
    private_note: z.string().trim().max(500).default(""),
  })
  .refine((v) => v.attendance !== "late" || (v.late_eta && !Number.isNaN(Date.parse(v.late_eta))), {
    message: "选择「会迟到」时请填写预计到场时间",
    path: ["late_eta"],
  });
type SignupInput = z.infer<typeof signupInput>;

/** 报名资格校验（服务器、阵营、等级、职业-专精-职责映射）。与前端提示使用同一套规则。 */
async function checkEligibility(c: Queryable, userId: string, ev: Record<string, any>, input: SignupInput) {
  const { rows: chRows } = await c.query("select * from characters where id = $1", [input.character_id]);
  const ch = chRows[0];
  if (!ch || ch.user_id !== userId) throw new AppError("FORBIDDEN", tt("只能使用自己的角色报名"));
  if (ch.archived_at) throw new AppError("VALIDATION", tt("该角色已归档"));
  if (ch.realm_id !== ev.realm_id) throw new AppError("CHARACTER_MISMATCH", tt("角色区服与活动不一致"));
  if (ch.faction !== ev.faction) throw new AppError("CHARACTER_MISMATCH", tt("角色阵营与活动不一致"));
  if (ch.level < ev.min_level) throw new AppError("CHARACTER_MISMATCH", tt("角色等级需达到 {0} 级", ev.min_level));

  const { rows: spRows } = await c.query("select * from specs where id = $1", [input.spec_id]);
  const spec = spRows[0];
  if (!spec || spec.class_id !== ch.class_id) throw new AppError("VALIDATION", tt("专精与角色职业不匹配"));
  if (!spec.roles.includes(input.role)) throw new AppError("VALIDATION", tt("该专精不能承担所选职责"));
  if (input.alt_role && input.alt_role !== input.role) {
    const { rows } = await c.query("select 1 from specs where class_id=$1 and $2 = any(roles)", [ch.class_id, input.alt_role]);
    if (!rows[0]) throw new AppError("VALIDATION", tt("该职业不能承担所选备用职责"));
  }
  return {
    ch,
    snapshot: {
      name: ch.name,
      realm_id: ch.realm_id,
      faction: ch.faction,
      race_id: ch.race_id,
      class_id: ch.class_id,
      spec_id: input.spec_id,
      level: ch.level,
    },
  };
}

function assertOpen(ev: Record<string, any> | undefined) {
  if (!ev || ev.status === "draft" || ev.hidden_at) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (ev.status !== "published") throw new AppError("EVENT_CLOSED", tt("活动已取消或已结束"));
  // 截止时间以服务端时间为准
  if (Date.now() >= new Date(ev.signup_deadline).getTime()) throw new AppError("DEADLINE_PASSED", tt("报名已截止"));
}

export async function submitSignup(pool: Pool, userId: string, eventId: string, raw: unknown) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const input = signupInput.parse(raw);
  return withTx(pool, async (c) => {
    // FOR SHARE：与团长改期/取消（FOR UPDATE）互斥，校验看到的是最新活动
    const { rows: evRows } = await c.query("select * from events where id = $1 for share", [eventId]);
    const ev = evRows[0];
    assertOpen(ev);
    const { ch, snapshot } = await checkEligibility(c, userId, ev, input);
    try {
      const { rows } = await c.query(
        `insert into signups (event_id, user_id, character_id, char_snapshot, spec_id, role, alt_role, attendance,
            late_eta, experience, progress, private_note)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         returning id, status, attendance, role, alt_role, spec_id, char_snapshot, created_at`,
        [
          eventId, userId, ch.id, snapshot, input.spec_id, input.role,
          input.alt_role && input.alt_role !== input.role ? input.alt_role : null,
          input.attendance, input.attendance === "late" ? input.late_eta : null,
          input.experience, input.progress, input.private_note,
        ],
      );
      await audit(c, userId, eventId, "signup.create", { role: input.role, attendance: input.attendance }, rows[0].id);
      await emit(c, { type: "signup_submitted", to: [userId], eventId, characterId: ch.id, dedupe: `submit:${rows[0].id}` });
      await emit(c, {
        type: "new_applicant", to: managersOf(ev), exclude: userId, eventId, characterId: ch.id,
        params: { name: ch.name, role: input.role }, dedupe: `apply:${rows[0].id}`,
      });
      return rows[0];
    } catch (e) {
      if (isUniqueViolation(e, "signups_one_active_per_user"))
        throw new AppError("DUPLICATE_SIGNUP", tt("你已报名本场活动（每个账号每场只能有一条有效报名）"));
      throw e;
    }
  });
}

/** 截止前修改「待审核」的报名。已录取/替补需撤回后重新报名。 */
export async function updateSignup(pool: Pool, userId: string, signupId: string, raw: unknown) {
  if (!isUuid(signupId)) throw new AppError("NOT_FOUND", tt("报名不存在"));
  const input = signupInput.parse(raw);
  return withTx(pool, async (c) => {
    const { rows } = await c.query("select * from signups where id=$1", [signupId]);
    const s = rows[0];
    if (!s || s.user_id !== userId) throw new AppError("NOT_FOUND", tt("报名不存在"));
    const { rows: evRows } = await c.query("select * from events where id = $1 for share", [s.event_id]);
    assertOpen(evRows[0]);
    await c.query("select 1 from signups where id=$1 for update", [signupId]);
    const { rows: again } = await c.query("select status from signups where id=$1", [signupId]);
    if (again[0].status !== "pending")
      throw new AppError("INVALID_STATE", tt("只有待审核的报名可以修改；已录取或替补请撤回后重新报名"));
    const { ch, snapshot } = await checkEligibility(c, userId, evRows[0], input);
    const { rows: out } = await c.query(
      `update signups set character_id=$2, char_snapshot=$3, spec_id=$4, role=$5, alt_role=$6, attendance=$7,
              late_eta=$8, experience=$9, progress=$10, private_note=$11, updated_at=now()
        where id=$1 returning id, status, attendance, role, spec_id, char_snapshot`,
      [
        signupId, ch.id, snapshot, input.spec_id, input.role,
        input.alt_role && input.alt_role !== input.role ? input.alt_role : null, input.attendance,
        input.attendance === "late" ? input.late_eta : null, input.experience, input.progress, input.private_note,
      ],
    );
    await audit(c, userId, s.event_id, "signup.update", {}, signupId);
    return out[0];
  });
}

export async function withdrawSignup(pool: Pool, userId: string, signupId: string) {
  if (!isUuid(signupId)) throw new AppError("NOT_FOUND", tt("报名不存在"));
  return withTx(pool, async (c) => {
    const { rows } = await c.query(
      `select s.*, e.leader_id, e.commander_id, e.assistant_id, e.max_size, e.title, e.status as event_status,
              e.signup_deadline, e.start_at, e.started_at
         from signups s join events e on e.id = s.event_id where s.id = $1 for update of s`,
      [signupId],
    );
    const s = rows[0];
    if (!s || s.user_id !== userId) throw new AppError("NOT_FOUND", tt("报名不存在"));
    if (s.status === "withdrawn") return { id: signupId, status: "withdrawn" }; // 幂等
    const phase = eventPhase({ status: s.event_status, signup_deadline: s.signup_deadline, start_at: s.start_at, started_at: s.started_at });
    if (phase === "cancelled" || phase === "completed") throw new AppError("INVALID_STATE", tt("活动已取消或已结束"));
    if (!["pending", "accepted", "bench"].includes(s.status)) throw new AppError("INVALID_STATE", tt("当前状态不能撤回"));
    await c.query(
      "update signups set status='withdrawn', group_no=null, bench_order=null, updated_at=now() where id=$1",
      [signupId],
    );
    await compactBench(c, s.event_id);
    await syncMemberAfterSignupChange(c, { id: s.event_id, started_at: s.started_at, status: s.event_status }, s, s.status, "withdrawn");
    const mgr = managersOf(s);
    const base = { to: mgr, exclude: userId, eventId: s.event_id, characterId: s.character_id, params: { name: s.char_snapshot.name } };
    if (s.status === "pending") await emit(c, { ...base, type: "signup_withdrawn", dedupe: `wd:${signupId}` });
    else if (s.status === "bench") await emit(c, { ...base, type: "bench_left", dedupe: `wd:${signupId}` });
    else {
      await emit(c, { ...base, type: "member_left", dedupe: `wd:${signupId}` });
      await emitVacancy(c, s.event_id, s.max_size, mgr, userId, `vac:${signupId}:wd`);
    }
    await syncReminders(c, s.event_id);
    await audit(c, userId, s.event_id, "signup.withdraw", { from: s.status }, signupId);
    return { id: signupId, status: "withdrawn" };
  });
}

async function acceptedCounts(c: PoolClient, eventId: string, excludeId?: string) {
  const { rows } = await c.query(
    `select role, count(*)::int n from signups
      where event_id = $1 and status = 'accepted' and ($2::uuid is null or id <> $2) group by role`,
    [eventId, excludeId ?? null],
  );
  const acc: Record<Role, number> = { tank: 0, healer: 0, dps: 0 };
  for (const r of rows) acc[r.role as Role] = r.n;
  return { ...acc, total: acc.tank + acc.healer + acc.dps };
}

/** 离开活动开打不足 2 小时的名单变动属于「临时团队调整」，按紧急通知处理 */
const lastMinute = (ev: { start_at: string | Date }) => new Date(ev.start_at).getTime() - Date.now() < 2 * 3600_000;

async function emitVacancy(c: Queryable, eventId: string, maxSize: number, mgr: string[], actor: string, dedupe: string) {
  const { rows } = await c.query("select count(*)::int n from signups where event_id=$1 and status='accepted'", [eventId]);
  const open = maxSize - rows[0].n;
  if (open > 0)
    await emit(c, { type: "raid_vacancy", to: mgr, exclude: actor, eventId, params: { open, accepted: rows[0].n, total: maxSize }, dedupe });
}

function assertCapacity(ev: Record<string, any>, acc: Record<Role | "total", number>, role: Role) {
  const quota = { tank: ev.quota_tank, healer: ev.quota_healer, dps: ev.quota_dps }[role];
  if (acc.total >= ev.max_size) throw new AppError("CAPACITY_FULL", tt("正式名额已满（{0} 人），可放入替补", ev.max_size));
  if (acc[role] >= quota) throw new AppError("ROLE_FULL", tt("{0}名额已满（{1}），可放入替补", ROLE_LABEL[role], quota));
}

/** 先对活动行加 FOR UPDATE 锁：同一活动的所有名额变更串行执行 */
async function lockSignupForLeader(c: PoolClient, leaderId: string, signupId: string) {
  if (!isUuid(signupId)) throw new AppError("NOT_FOUND", tt("报名不存在"));
  const { rows: pre } = await c.query("select event_id from signups where id = $1", [signupId]);
  if (!pre[0]) throw new AppError("NOT_FOUND", tt("报名不存在"));
  const ev = await lockEventAsLeader(c, pre[0].event_id, leaderId);
  const { rows } = await c.query("select * from signups where id = $1 for update", [signupId]);
  return { ev, s: rows[0] };
}

type Action = "accept" | "bench" | "reject";

/**
 * 团长审核：录取 / 替补 / 拒绝（也用于正式 → 替补、替补 → 正式的补位）。
 * - 容量校验在事务内、活动行锁之后执行，两个并发请求不可能同时拿到最后一个席位
 * - 重复点击幂等：目标状态与当前一致时不做改动
 * - 截止后团长仍可审核、补位（报名关闭只限制新报名）
 */
export async function reviewSignup(
  pool: Pool,
  leaderId: string,
  signupId: string,
  action: Action,
  opts: { reason?: string } = {},
) {
  if (!["accept", "bench", "reject"].includes(action)) throw new AppError("VALIDATION", tt("未知操作"));
  return withTx(pool, async (c) => {
    const { ev, s } = await lockSignupForLeader(c, leaderId, signupId);
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("活动已取消或已结束"));
    if (s.status === "withdrawn") throw new AppError("INVALID_STATE", tt("玩家已撤回报名"));
    if (ev.started_at && action !== "accept" && (s.user_id === ev.commander_id))
      throw new AppError("VALIDATION", tt("实际指挥不能被移出本场活动"));

    const target = action === "accept" ? "accepted" : action === "bench" ? "bench" : "rejected";
    if (s.status === target) return { id: signupId, status: target, changed: false };
    const wasAccepted = s.status === "accepted";
    const role = s.role as Role;

    if (action === "accept") {
      assertCapacity(ev, await acceptedCounts(c, ev.id, signupId), role);
      const { rows: mx } = await c.query(
        "select coalesce(max(slot_order),0)::int m from signups where event_id=$1 and status='accepted'",
        [ev.id],
      );
      await c.query(
        `update signups set status='accepted', bench_order=null, slot_order=$2, reject_reason='',
                reviewed_at=now(), updated_at=now() where id=$1`,
        [signupId, mx[0].m + 1],
      );
      const { rows: pub } = await c.query("select 1 from roster_versions where event_id=$1 limit 1", [ev.id]);
      const promoted = s.status === "bench" && !!pub[0];
      await emit(c, {
        type: promoted ? "promoted" : "accepted", to: [s.user_id], eventId: ev.id, characterId: s.character_id,
        params: { name: s.char_snapshot.name, role }, priority: promoted && lastMinute(ev) ? "urgent" : undefined,
      });
      const { rows: full } = await c.query(
        "select count(*)::int n, md5(string_agg(id::text, ',' order by id)) h from signups where event_id=$1 and status='accepted'",
        [ev.id],
      );
      if (full[0].n >= ev.max_size)
        await emit(c, { type: "raid_full", to: managersOf(ev), exclude: leaderId, eventId: ev.id, params: { total: ev.max_size }, dedupe: `full:${ev.id}:${full[0].h}` });
    } else if (action === "bench") {
      const { rows: mx } = await c.query(
        "select coalesce(max(bench_order), 0)::int m from signups where event_id=$1 and status='bench'",
        [ev.id],
      );
      await c.query(
        `update signups set status='bench', bench_order=$2, group_no=null, reject_reason='',
                reviewed_at=now(), updated_at=now() where id=$1`,
        [signupId, mx[0].m + 1],
      );
      await emit(c, {
        type: "benched", to: [s.user_id], eventId: ev.id, characterId: s.character_id,
        params: { order: mx[0].m + 1, from: s.status }, priority: wasAccepted && lastMinute(ev) ? "urgent" : undefined,
      });
    } else {
      const reason = (opts.reason ?? "").trim().slice(0, 300);
      await c.query(
        `update signups set status='rejected', reject_reason=$2, bench_order=null, group_no=null,
                reviewed_at=now(), updated_at=now() where id=$1`,
        [signupId, reason],
      );
      await emit(c, {
        type: wasAccepted ? "removed" : "rejected", to: [s.user_id], eventId: ev.id, characterId: s.character_id,
        params: { reason }, priority: wasAccepted && lastMinute(ev) ? "urgent" : undefined,
      });
    }
    await compactBench(c, ev.id);
    if (wasAccepted) await emitVacancy(c, ev.id, ev.max_size, managersOf(ev), leaderId, `vac:${signupId}:${Date.now()}`);
    await syncMemberAfterSignupChange(c, ev, s, s.status, target);
    await syncReminders(c, ev.id);
    await audit(c, leaderId, ev.id, `signup.${action}`, { from: s.status, to: target }, signupId);
    return { id: signupId, status: target, changed: true };
  });
}

async function compactBench(c: Queryable, eventId: string) {
  await c.query(
    `update signups s set bench_order = x.rn
       from (select id, row_number() over (order by bench_order nulls last, created_at) rn
               from signups where event_id = $1 and status = 'bench') x
      where s.id = x.id and s.bench_order is distinct from x.rn`,
    [eventId],
  );
}

/** 团长改派职责：必须是该专精可承担的职责；若已录取须满足新职责配额 */
export async function assignRole(pool: Pool, leaderId: string, signupId: string, role: Role) {
  if (!["tank", "healer", "dps"].includes(role)) throw new AppError("VALIDATION", tt("职责无效"));
  return withTx(pool, async (c) => {
    const { ev, s } = await lockSignupForLeader(c, leaderId, signupId);
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("活动已取消或已结束"));
    if (s.role === role) return { id: signupId, role, changed: false };
    const { rows } = await c.query("select roles from specs where id=$1", [s.spec_id]);
    if (!rows[0]?.roles.includes(role)) throw new AppError("VALIDATION", tt("该专精不能承担此职责"));
    if (s.status === "accepted") {
      const acc = await acceptedCounts(c, ev.id, signupId);
      const quota = { tank: ev.quota_tank, healer: ev.quota_healer, dps: ev.quota_dps }[role];
      if (acc[role] >= quota) throw new AppError("ROLE_FULL", tt("{0}名额已满（{1}）", ROLE_LABEL[role], quota));
    }
    await c.query("update signups set role=$2, updated_at=now() where id=$1", [signupId, role]);
    await audit(c, leaderId, ev.id, "signup.assign_role", { from: s.role, to: role }, signupId);
    return { id: signupId, role, changed: true };
  });
}

/** 替补排序：传入该活动全部替补的 id，按顺序写入顺位 */
export async function reorderBench(pool: Pool, leaderId: string, eventId: string, orderedIds: string[]) {
  return withTx(pool, async (c) => {
    await lockEventAsLeader(c, eventId, leaderId);
    const { rows } = await c.query("select id from signups where event_id=$1 and status='bench'", [eventId]);
    const current = new Set(rows.map((r) => r.id));
    if (orderedIds.length !== current.size || new Set(orderedIds).size !== current.size || !orderedIds.every((id) => current.has(id)))
      throw new AppError("VALIDATION", tt("替补列表已变化，请刷新后重试"));
    for (let i = 0; i < orderedIds.length; i++)
      await c.query("update signups set bench_order=$2 where id=$1", [orderedIds[i], i + 1]);
    await audit(c, leaderId, eventId, "bench.reorder", { count: orderedIds.length });
    return { ok: true };
  });
}

/** 补位：按替补顺位，录取第一位所在职责仍有空缺的替补（可指定职责） */
export async function promoteNextFromBench(pool: Pool, leaderId: string, eventId: string, role?: Role) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows: ev } = await pool.query("select leader_id from events where id=$1", [eventId]);
  if (!ev[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (ev[0].leader_id !== leaderId) throw new AppError("FORBIDDEN", tt("只有该活动的团长可以补位"));
  const { rows } = await pool.query(
    `select id from signups where event_id=$1 and status='bench' and ($2::text is null or role=$2) order by bench_order`,
    [eventId, role ?? null],
  );
  for (const r of rows) {
    try {
      return await reviewSignup(pool, leaderId, r.id, "accept");
    } catch (e) {
      if (e instanceof AppError && e.code === "ROLE_FULL") continue;
      throw e;
    }
  }
  throw new AppError("INVALID_STATE", tt("没有可补位的替补（或对应职责已满）"));
}

/** 分队：groupNo 为 null 表示未分组 */
export async function setGroup(pool: Pool, leaderId: string, signupId: string, groupNo: number | null) {
  return withTx(pool, async (c) => {
    const { ev, s } = await lockSignupForLeader(c, leaderId, signupId);
    if (s.status !== "accepted") throw new AppError("INVALID_STATE", tt("只有正式成员可以分队"));
    if (groupNo !== null) {
      const maxGroups = Math.ceil(ev.max_size / ev.group_size);
      if (!Number.isInteger(groupNo) || groupNo < 1 || groupNo > maxGroups)
        throw new AppError("VALIDATION", tt("小队编号应为 1–{0}", maxGroups));
      const { rows: n } = await c.query(
        "select count(*)::int n from signups where event_id=$1 and status='accepted' and group_no=$2 and id<>$3",
        [ev.id, groupNo, signupId],
      );
      if (n[0].n >= ev.group_size) throw new AppError("CAPACITY_FULL", tt("第 {0} 队已满（{1} 人）", groupNo, ev.group_size));
    }
    await c.query("update signups set group_no=$2, updated_at=now() where id=$1", [signupId, groupNo]);
    await audit(c, leaderId, ev.id, "signup.group", { from: s.group_no, to: groupNo }, signupId);
    return { id: signupId, group_no: groupNo };
  });
}

/** 队内顺序：与同一分队、同一职责区内相邻成员交换位置（手机上的上移/下移） */
export async function moveMember(pool: Pool, leaderId: string, signupId: string, dir: "up" | "down") {
  return withTx(pool, async (c) => {
    const { ev, s } = await lockSignupForLeader(c, leaderId, signupId);
    if (s.status !== "accepted") throw new AppError("INVALID_STATE", tt("只有正式成员可以调整顺序"));
    const { rows } = await c.query(
      `select id from signups where event_id=$1 and status='accepted' and role=$2 and group_no is not distinct from $3
        order by slot_order, reviewed_at, created_at`,
      [ev.id, s.role, s.group_no],
    );
    const ids = rows.map((r) => r.id as string);
    const i = ids.indexOf(signupId);
    const j = dir === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return { ok: true, changed: false };
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (let k = 0; k < ids.length; k++) await c.query("update signups set slot_order=$2 where id=$1", [ids[k], k + 1]);
    return { ok: true, changed: true };
  });
}

/** 团长视角报名列表（包含仅团长可见的备注；不含邮箱） */
export async function listSignupsForLeader(
  db: Queryable,
  leaderId: string,
  eventId: string,
  f: { class?: string; spec?: string; role?: string; attendance?: string; status?: string } = {},
) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows: ev } = await db.query("select leader_id from events where id=$1", [eventId]);
  if (!ev[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (ev[0].leader_id !== leaderId) throw new AppError("FORBIDDEN", tt("只有该活动的团长可以查看报名"));
  const where = ["s.event_id = $1"];
  const args: unknown[] = [eventId];
  const add = (col: string, v?: string) => {
    if (!v) return;
    args.push(v);
    where.push(`${col} = $${args.length}`);
  };
  add("s.char_snapshot->>'class_id'", f.class);
  add("s.spec_id", f.spec);
  add("s.role", f.role);
  add("s.attendance", f.attendance);
  add("s.status", f.status);
  const { rows } = await db.query(
    `select s.id, s.user_id, p.display_name, s.char_snapshot, s.spec_id, s.role, s.alt_role, s.attendance, s.late_eta,
            s.experience, s.progress, s.private_note, s.status, s.reject_reason, s.bench_order, s.group_no,
            s.slot_order, s.created_at, s.reviewed_at, s.character_id, ch.bnet_synced_at, ch.bnet_item_level, ch.bnet_verified_at
       from signups s join profiles p on p.id = s.user_id left join characters ch on ch.id = s.character_id
      where ${where.join(" and ")}
      order by case s.status when 'pending' then 0 when 'accepted' then 1 when 'bench' then 2 when 'rejected' then 3 else 4 end,
               s.bench_order nulls last, s.created_at`,
    args,
  );
  // 团员信用摘要：隐藏者只给 visibility: hidden；是否录取由团长决定，系统不按分数自动拒绝
  const reps = await reputationSummaries(db, rows.map((r) => r.user_id), "member", leaderId);
  return rows.map((r) => ({ ...r, member_rep: reps[r.user_id] ?? null }));
}

export async function listMySignups(db: Queryable, userId: string) {
  const { rows } = await db.query(
    `select s.id, s.event_id, s.char_snapshot, s.spec_id, s.role, s.attendance, s.late_eta, s.status,
            s.reject_reason, s.bench_order, s.group_no, s.created_at, s.character_id,
            e.title, e.instance_id, e.realm_id, e.faction, e.start_at, e.gather_at, e.signup_deadline,
            e.status as event_status
       from signups s join events e on e.id = s.event_id
      where s.user_id = $1
      order by (e.start_at > now()) desc, e.start_at asc, s.created_at desc`,
    [userId],
  );
  return rows;
}

/**
 * 报名表可选角色：只返回与活动大区、区服、阵营一致且未归档的本人角色。
 * 等级不够的角色也返回（带 reason），以便提示；其他区服、阵营的角色一律不返回。
 */
export async function listSignupCharacters(db: Queryable, userId: string, eventId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows: ev } = await db.query(
    `select e.id, e.realm_id, e.faction, e.min_level, r.region_id
       from events e join realms r on r.id = e.realm_id
      where e.id = $1 and e.status <> 'draft' and e.hidden_at is null`,
    [eventId],
  );
  if (!ev[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const e = ev[0];
  const { rows } = await db.query(
    `select c.id, c.name, c.realm_id, c.race_id, c.faction, c.class_id, c.level, c.spec_id, c.off_spec_id, c.roles
       from characters c
      where c.user_id = $1 and c.realm_id = $2 and c.faction = $3 and c.archived_at is null
      order by c.created_at`,
    [userId, e.realm_id, e.faction],
  );
  return {
    event: { realm_id: e.realm_id, faction: e.faction, region_id: e.region_id, min_level: e.min_level },
    characters: rows.map((c) => ({ ...c, reason: c.level < e.min_level ? tt("等级需达到 {0} 级", e.min_level) : null })),
  };
}
