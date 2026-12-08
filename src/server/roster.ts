import type { Pool } from "pg";
import { AppError } from "./errors";
import { withTx, type Queryable } from "./db";
import { audit, emit } from "./notifications";
import { lockEventAsLeader, isUuid } from "./guards";
import type { RosterSnapshot, Role } from "@/lib/constants";
import { tt } from "@/lib/i18n";

/** 数据库中保存的快照：比公开快照多 signup_id（内部使用，不对外输出） */
type StoredMember = { signup_id: string; name: string; class_id: string; spec_id: string; role: Role; group_no: number | null };
type StoredBench = Omit<StoredMember, "group_no"> & { bench_order: number };
type StoredSnapshot = { members: StoredMember[]; bench: StoredBench[] };

const ROLE_ORDER = "case s.role when 'tank' then 0 when 'healer' then 1 else 2 end";

/** 正式名单排序：分队 → 职责（坦克/治疗/DPS）→ 队内顺序 */
export async function buildStoredSnapshot(db: Queryable, eventId: string): Promise<StoredSnapshot> {
  const { rows: members } = await db.query(
    `select s.id as signup_id, s.char_snapshot->>'name' as name, s.char_snapshot->>'class_id' as class_id,
            s.spec_id, s.role, s.group_no
       from signups s where s.event_id = $1 and s.status = 'accepted'
      order by s.group_no nulls last, ${ROLE_ORDER}, s.slot_order, s.reviewed_at, s.created_at`,
    [eventId],
  );
  const { rows: bench } = await db.query(
    `select s.id as signup_id, s.char_snapshot->>'name' as name, s.char_snapshot->>'class_id' as class_id,
            s.spec_id, s.role, s.bench_order
       from signups s where s.event_id = $1 and s.status = 'bench' order by s.bench_order`,
    [eventId],
  );
  return { members, bench };
}

const strip = (s: StoredSnapshot, left: Set<string> = new Set()): RosterSnapshot => ({
  members: s.members.map(({ signup_id, ...m }) => (left.has(signup_id) ? { ...m, left: true } : m)),
  bench: s.bench.map(({ signup_id, ...b }) => (left.has(signup_id) ? { ...b, left: true } : b)),
});

/** 团长名单草稿（实时，未发布，仅团长可见） */
export async function getDraftRoster(db: Queryable, leaderId: string, eventId: string) {
  if (!isUuid(eventId)) throw new AppError("NOT_FOUND", tt("活动不存在"));
  const { rows } = await db.query("select leader_id from events where id=$1", [eventId]);
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("活动不存在"));
  if (rows[0].leader_id !== leaderId) throw new AppError("FORBIDDEN", tt("只有该活动的团长可以查看名单草稿"));
  return strip(await buildStoredSnapshot(db, eventId));
}

const key = (m: StoredMember | StoredBench) =>
  "group_no" in m ? `M|${m.role}|${m.spec_id}|${m.group_no}` : `B|${m.role}|${m.spec_id}|${m.bench_order}`;

/**
 * 发布名单：生成新版本快照。首版通知所有正式与替补；之后只通知发生变动的人
 * （新加入、被移出、分队/职责/替补顺位变化）。
 */
export async function publishRoster(pool: Pool, leaderId: string, eventId: string) {
  return withTx(pool, async (c) => {
    const ev = await lockEventAsLeader(c, eventId, leaderId);
    if (ev.status !== "published") throw new AppError("INVALID_STATE", tt("只有招募中或报名关闭的活动可以发布名单"));
    const snapshot = await buildStoredSnapshot(c, eventId);
    const { rows: prevRows } = await c.query(
      "select version, snapshot from roster_versions where event_id=$1 order by version desc limit 1",
      [eventId],
    );
    const prev: StoredSnapshot | null = prevRows[0]?.snapshot ?? null;
    const version = (prevRows[0]?.version ?? 0) + 1;
    const { rows } = await c.query(
      `insert into roster_versions (event_id, version, snapshot, published_by) values ($1,$2,$3,$4)
       returning version, published_at`,
      [eventId, version, snapshot, leaderId],
    );

    const now = new Map<string, string>();
    for (const m of [...snapshot.members, ...snapshot.bench]) now.set(m.signup_id, key(m));
    const before = new Map<string, string>();
    for (const m of prev ? [...prev.members, ...prev.bench] : []) before.set(m.signup_id, key(m));
    const changed = new Set<string>();
    for (const [id, k] of now) if (before.get(id) !== k) changed.add(id);
    for (const id of before.keys()) if (!now.has(id)) changed.add(id);

    // 按每个人的实际状态通知：正式入选 / 替补 / 未入选 / 替补转正 / 名单调整。
    // 去重键带版本号；与上一版完全相同的名单不会产生任何通知。
    const urgent = new Date(ev.start_at).getTime() - Date.now() < 2 * 3600_000;
    const { rows: people } = await c.query(
      "select id, user_id, character_id, status from signups where event_id = $1 and status <> 'withdrawn'",
      [eventId],
    );
    const prevStatus = new Map<string, "accepted" | "bench">();
    for (const m of prev?.members ?? []) prevStatus.set(m.signup_id, "accepted");
    for (const b of prev?.bench ?? []) prevStatus.set(b.signup_id, "bench");
    const groupOf = new Map(snapshot.members.map((m) => [m.signup_id, m.group_no]));
    const orderOf = new Map(snapshot.bench.map((b) => [b.signup_id, b.bench_order]));
    const unchangedMembers: string[] = [];
    let notified = 0;
    for (const p of people) {
      const was = prevStatus.get(p.id);
      const base = { to: [p.user_id], eventId, characterId: p.character_id, dedupe: `roster:${eventId}:v${version}:${p.id}` };
      let sent: unknown[] = [];
      if (p.status === "accepted") {
        if (!changed.has(p.id)) { unchangedMembers.push(p.user_id); continue; }
        if (was === "bench") sent = await emit(c, { ...base, type: "promoted", priority: urgent ? "urgent" : undefined });
        else if (was === "accepted") sent = await emit(c, { ...base, type: "roster_changed", params: { version }, priority: urgent ? "urgent" : undefined });
        else sent = await emit(c, { ...base, type: "roster_selected", params: { group: groupOf.get(p.id) ?? null } });
      } else if (p.status === "bench") {
        if (!changed.has(p.id)) continue;
        sent = await emit(c, { ...base, type: "roster_bench", params: { order: orderOf.get(p.id) ?? null } });
      } else if (!was) {
        // 待审核、未录取：每人只通知一次「本次未入选」（之后改为入选会另行通知）
        sent = await emit(c, { ...base, type: "roster_not_selected", dedupe: `roster_ns:${eventId}:${p.user_id}` });
      }
      notified += sent.length;
    }
    // 名单有变动时，位置没变的正式成员收到「名单调整」
    if (version > 1 && changed.size && unchangedMembers.length) {
      const r = await emit(c, {
        type: "roster_changed", to: unchangedMembers, eventId, params: { version },
        dedupe: `roster:${eventId}:v${version}:team`, priority: urgent ? "urgent" : undefined,
      });
      notified += r.length;
    }
    await audit(c, leaderId, eventId, "roster.publish", { version, changed: changed.size });
    return { version, published_at: rows[0].published_at, snapshot: strip(snapshot), notified };
  });
}

/**
 * 最新发布版本（公开）。草稿永远不会从这里返回。
 * 版本发布后撤回的成员标记为「已退出」。
 */
export async function getPublicRoster(db: Queryable, eventId: string) {
  const { rows } = await db.query(
    `select version, snapshot, published_at from roster_versions
      where event_id = $1 order by version desc limit 1`,
    [eventId],
  );
  if (!rows[0]) return null;
  const stored: StoredSnapshot = rows[0].snapshot;
  const ids = [...stored.members, ...stored.bench].map((m) => m.signup_id);
  const { rows: w } = await db.query(
    "select id from signups where id = any($1::uuid[]) and status = 'withdrawn'",
    [ids],
  );
  return {
    version: rows[0].version as number,
    published_at: rows[0].published_at as string,
    snapshot: strip(stored, new Set(w.map((r) => r.id))),
  };
}
