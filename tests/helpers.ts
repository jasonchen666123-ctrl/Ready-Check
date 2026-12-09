import { Pool } from "pg";
import { seed } from "../scripts/seed";
import { createCharacter } from "@/server/characters";
import { createEvent } from "@/server/events";
import { AppError } from "@/server/errors";

export const LEADER = "00000000-0000-4000-8000-000000000001";
export const PLAYER = "00000000-0000-4000-8000-000000000002";
export const PLAYER2 = "00000000-0000-4000-8000-000000000003";

export function makePool() {
  return new Pool({
    connectionString: process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/readycheck_test",
    max: 20,
  });
}

export async function reset(pool: Pool) {
  return seed(pool, { quiet: true });
}

let n = 0;

/** 按职业和阵营挑一个当前版本可用的种族 */
export async function raceFor(pool: Pool, class_id: string, faction: string) {
  const { rows } = await pool.query(
    `select r.id from race_classes rc join races r on r.id = rc.race_id
      where rc.class_id = $1 and r.faction = $2 and r.active order by r.sort limit 1`,
    [class_id, faction],
  );
  if (!rows[0]) throw new Error(`没有 ${faction} 的种族能选 ${class_id}`);
  return rows[0].id as string;
}

const regionOf = (realm: string) => realm.split("-")[0];

/** 新建一个测试玩家，带一个指定职业角色（默认国服 PvP服 联盟） */
export async function newPlayer(
  pool: Pool,
  ch: { class_id: string; spec_id: string; roles?: string[]; realm_id?: string; faction?: string; level?: number; region?: string },
) {
  n++;
  const id = `00000000-0000-4000-8000-${String(100000 + n).padStart(12, "0")}`;
  const realm = ch.realm_id ?? "cn-pvp";
  const region = ch.region ?? regionOf(realm);
  await pool.query("insert into profiles (id, display_name, region_id) values ($1,$2,$3) on conflict do nothing", [id, `测试${n}`, region]);
  const c = await createCharacter(pool, id, region, {
    name: `测试角色${n}`,
    realm_id: realm,
    race_id: await raceFor(pool, ch.class_id, ch.faction ?? "alliance"),
    level: ch.level ?? 60,
    class_id: ch.class_id,
    spec_id: ch.spec_id,
    roles: ch.roles ?? [],
  });
  return { userId: id, characterId: c.id as string, regionId: region };
}

/** 找到（或建一个）指定用户在某区服某阵营的出团角色 */
export async function leaderCharacter(pool: Pool, userId: string, realm: string, faction: string) {
  const { rows } = await pool.query(
    `select c.id from characters c join races r on r.id = c.race_id
      where c.user_id = $1 and c.realm_id = $2 and r.faction = $3 and c.archived_at is null limit 1`,
    [userId, realm, faction],
  );
  if (rows[0]) return rows[0].id as string;
  n++;
  const c = await createCharacter(pool, userId, regionOf(realm), {
    name: `出团${n}`, realm_id: realm, race_id: await raceFor(pool, "warrior", faction),
    class_id: "warrior", level: 60, spec_id: "warrior-prot", roles: ["tank"],
  });
  return c.id as string;
}

export const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

/** 旧式写法 {realm_id, faction} → 新模型的 leader_character_id + actor.regionId */
export async function eventAs(
  pool: Pool,
  userId: string,
  input: Record<string, unknown>,
  opts: { publish?: boolean } = {},
) {
  const realm = (input.realm_id as string) ?? "cn-pvp";
  const faction = (input.faction as string) ?? "alliance";
  const { realm_id: _r, faction: _f, ...rest } = input;
  void _r; void _f;
  const leader_character_id = (input.leader_character_id as string) ?? (await leaderCharacter(pool, userId, realm, faction));
  // 老测试默认团长不占名额；需要时传 leader_joins: true
  return createEvent(pool, { id: userId, emailVerified: true, regionId: regionOf(realm) }, { leader_joins: false, ...rest, leader_character_id }, opts);
}

export async function smallEvent(pool: Pool, over: Record<string, unknown> = {}) {
  return eventAs(
    pool,
    LEADER,
    {
      title: "测试小队",
      instance_id: "ubrs",
      realm_id: "cn-pvp",
      faction: "alliance",
      style_id: "pug",
      loot_id: "roll",
      timezone: "America/Vancouver",
      gather_at: hours(47),
      start_at: hours(48),
      signup_deadline: hours(24),
      max_size: 5,
      quota_tank: 1,
      quota_healer: 1,
      quota_dps: 3,
      ...over,
    },
    { publish: true },
  );
}

export async function expectCode(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError && e.code === code) return e;
    throw new Error(`期望错误 ${code}，实际：${e instanceof AppError ? e.code : String(e)}`);
  }
  throw new Error(`期望错误 ${code}，但调用成功`);
}

export const signupBody = (characterId: string, spec_id: string, role: string, extra: Record<string, unknown> = {}) => ({
  character_id: characterId,
  spec_id,
  role,
  attendance: "confirmed",
  ...extra,
});
