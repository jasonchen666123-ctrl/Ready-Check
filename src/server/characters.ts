import { z } from "zod";
import type { Pool } from "pg";
import { AppError, isUniqueViolation } from "./errors";
import type { Queryable } from "./db";
import { requireRegion } from "./regions";
import { tt, type Lang } from "@/lib/i18n";
import { fetchArmory, lookupCharacter, type BlizzardCharacter } from "./blizzard";
import { ownedCharacterKey, verifiedByOther } from "./bnet-account";

const optSpec = z.string().trim().nullish().transform((v) => (v ? v : null));

/**
 * 添加角色：大区（自动用当前大区）→ 区服 → 种族（决定阵营）→ 职业（受种族限制）→ 名称、等级、专精、职责。
 * 阵营不由前端提交，一律按种族配置得出。
 */
export const characterInput = z.object({
  name: z.string().trim().min(2, "角色名至少 2 个字").max(24, "角色名最多 24 个字"),
  surname: z.string().trim().max(24, "姓氏最多 24 个字").nullish().transform((v) => (v ? v : null)),
  /** true：保存前由服务器向暴雪核对，并用暴雪的资料覆盖等级、种族、职业（和能认出的规则类型）。
   *  只能同步自己战网账号里的角色（先用战网登录授权），同步后标记为「暴雪认证」 */
  sync: z.boolean().optional(),
  realm_id: z.string().min(1, "请选择区服"),
  race_id: z.string().min(1, "请选择种族"),
  class_id: z.string().min(1, "请选择职业"),
  level: z.coerce.number().int().min(1).max(60),
  spec_id: optSpec,
  off_spec_id: optSpec,
  roles: z.array(z.enum(["tank", "healer", "dps"])).default([]),
});
export type CharacterInput = z.infer<typeof characterInput>;

/** 校验并返回由种族决定的阵营 */
async function validateRefs(db: Queryable, regionId: string, c: CharacterInput): Promise<"alliance" | "horde"> {
  const { rows } = await db.query(
    `select (select region_id from realms where id = $1 and active) as realm_region,
            (select faction from races where id = $2 and active) as race_faction,
            exists (select 1 from race_classes where race_id = $2 and class_id = $3) as combo_ok,
            (select count(*) from classes where id = $3)::int as cls,
            (select class_id from specs where id = $4) as spec_class,
            (select class_id from specs where id = $5) as off_class`,
    [c.realm_id, c.race_id, c.class_id, c.spec_id, c.off_spec_id],
  );
  const r = rows[0];
  if (!r.realm_region) throw new AppError("VALIDATION", tt("区服不存在或未开放"));
  if (r.realm_region !== regionId) throw new AppError("VALIDATION", tt("只能在当前大区的区服下登记角色"));
  if (!r.race_faction) throw new AppError("VALIDATION", tt("种族不存在"));
  if (r.cls !== 1) throw new AppError("VALIDATION", tt("职业不存在"));
  if (!r.combo_ok) throw new AppError("VALIDATION", tt("该种族在当前版本不能选择这个职业"));
  if (c.spec_id && r.spec_class !== c.class_id) throw new AppError("VALIDATION", tt("主专精与职业不匹配"));
  if (c.off_spec_id && r.off_class !== c.class_id) throw new AppError("VALIDATION", tt("备用专精与职业不匹配"));
  if (c.roles.length) {
    const { rows: rr } = await db.query(
      "select array(select distinct unnest(roles) from specs where class_id=$1) as roles",
      [c.class_id],
    );
    if (c.roles.some((x) => !rr[0].roles.includes(x))) throw new AppError("VALIDATION", tt("该职业不能承担所选职责"));
  }
  return r.race_faction;
}

const COLS = `c.id, c.name, c.surname, c.realm_id, r.region_id, c.race_id, c.faction, c.class_id, c.level, c.spec_id,
  c.off_spec_id, c.roles, c.bnet_synced_at, c.bnet_item_level, c.bnet_verified_at, c.archived_at, c.created_at`;

/**
 * 用暴雪的资料覆盖玩家填写的字段。规则类型认得出就换成同大区对应的区服；
 * 职业变了就清掉专精和职责（它们属于原职业）。
 */
async function applyBlizzard(db: Queryable, userId: string, regionId: string, c: CharacterInput): Promise<{ c: CharacterInput; b: BlizzardCharacter; key: string }> {
  const key = await ownedCharacterKey(db, userId, regionId, c.name, c.surname);
  if (!key) throw new AppError("VALIDATION", tt(NOT_OWNED));
  const b = await lookupCharacter(regionId, c.name, c.surname);
  if (!b) throw new AppError("VALIDATION", tt("没找到这个角色。请检查名字和姓氏；角色要 10 级以上，并且下线过一次后才能查到。"));
  // 角色资料里没有装等：按身上装备算平均装等（查不到不影响保存）
  if (b.item_level == null) {
    const a = await fetchArmory(regionId, b.name || c.name, b.surname ?? c.surname, "en").catch(() => null);
    if (a?.item_level != null) b.item_level = Math.round(a.item_level);
  }
  const out = { ...c };
  if (b.level) out.level = b.level;
  if (b.race_id) out.race_id = b.race_id;
  if (b.class_id && b.class_id !== c.class_id) {
    out.class_id = b.class_id; out.spec_id = null; out.off_spec_id = null; out.roles = [];
  }
  if (b.ruleset_id) out.realm_id = `${regionId}-${b.ruleset_id}`;
  if (b.name) out.name = b.name;
  if (b.surname) out.surname = b.surname;
  return { c: out, b, key };
}

/** 角色列表；传入大区时只返回该大区下的角色 */
export async function listCharacters(db: Queryable, userId: string, regionId?: string | null, includeArchived = false) {
  const { rows } = await db.query(
    `select ${COLS} from characters c join realms r on r.id = c.realm_id
      where c.user_id = $1 ${includeArchived ? "" : "and c.archived_at is null"}
        and ($2::text is null or r.region_id = $2)
      order by c.archived_at nulls first, c.created_at`,
    [userId, regionId ?? null],
  );
  return rows;
}

async function selectOne(db: Queryable, id: string) {
  const { rows } = await db.query(`select ${COLS} from characters c join realms r on r.id = c.realm_id where c.id = $1`, [id]);
  return rows[0];
}

const DUP = "该区服下已有同名角色（不区分大小写）";
const NOT_OWNED = "只能同步你自己暴雪账号里的角色。请先在「我的角色」里连接暴雪账号。";
const TAKEN = "这个角色已经由它的主人用暴雪账号认证过，不能再登记。如果这是你的角色，请连接你的暴雪账号。";

/** 保存前：同步就核对归属；手填的名字不能是别人已认证的角色 */
async function prepare(db: Queryable, userId: string, region: string, raw: unknown) {
  let c = characterInput.parse(raw);
  let b: BlizzardCharacter | null = null, key: string | null = null;
  if (c.sync) ({ c, b, key } = await applyBlizzard(db, userId, region, c));
  else if (await verifiedByOther(db, userId, region, c.name, c.surname)) throw new AppError("VALIDATION", tt(TAKEN));
  return { c, b, key };
}

/** 认证了这个角色：别人对同一个暴雪角色的旧认证作废（归属以最近一次战网授权为准） */
async function claim(db: Queryable, userId: string, key: string | null) {
  if (key) await db.query("update characters set bnet_verified_at = null, bnet_character_key = null where bnet_character_key = $1 and user_id <> $2", [key, userId]);
}

/** 新增角色：每次都是新记录，不会覆盖已有角色 */
export async function createCharacter(db: Pool, userId: string, regionId: string | null, raw: unknown) {
  const region = requireRegion(regionId);
  const { c, b, key } = await prepare(db, userId, region, raw);
  const faction = await validateRefs(db, region, c);
  try {
    await claim(db, userId, key);
    const { rows } = await db.query(
      `insert into characters (user_id, name, surname, realm_id, race_id, faction, class_id, level, spec_id, off_spec_id, roles,
                               bnet_synced_at, bnet_item_level, bnet_verified_at, bnet_character_key)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $12 then now() end, $13, case when $14::text is not null then now() end, $14) returning id`,
      [userId, c.name, c.surname, c.realm_id, c.race_id, faction, c.class_id, c.level, c.spec_id, c.off_spec_id, c.roles, !!b, b?.item_level ?? null, key],
    );
    return selectOne(db, rows[0].id);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("VALIDATION", DUP);
    throw e;
  }
}

export async function updateCharacter(db: Pool, userId: string, regionId: string | null, id: string, raw: unknown) {
  const region = requireRegion(regionId);
  const { c, b, key } = await prepare(db, userId, region, raw);
  const faction = await validateRefs(db, region, c);
  try {
    await claim(db, userId, key);
    // 没有重新同步时：名字、姓氏、区服、种族、职业、等级只要改了一项，就不再算「暴雪同步」
    const { rows } = await db.query(
      `update characters set name=$3, surname=$4, realm_id=$5, race_id=$6, faction=$7, class_id=$8, level=$9, spec_id=$10,
              off_spec_id=$11, roles=$12, updated_at=now(),
              bnet_synced_at = case when $13 then now()
                                    when name is distinct from $3 or surname is distinct from $4 or realm_id is distinct from $5
                                      or race_id is distinct from $6 or class_id is distinct from $8 or level is distinct from $9
                                    then null else bnet_synced_at end,
              bnet_item_level = case when $13 then $14
                                     when name is distinct from $3 or surname is distinct from $4 or realm_id is distinct from $5
                                       or race_id is distinct from $6 or class_id is distinct from $8 or level is distinct from $9
                                     then null else bnet_item_level end,
              -- 认证跟着名字走：重新同步就认证；改了名字或姓氏就不再算认证
              bnet_verified_at = case when $15::text is not null then coalesce(bnet_verified_at, now())
                                      when name is distinct from $3 or surname is distinct from $4 then null else bnet_verified_at end,
              bnet_character_key = case when $15::text is not null then $15
                                        when name is distinct from $3 or surname is distinct from $4 then null else bnet_character_key end
        where id=$1 and user_id=$2 and archived_at is null returning id`,
      [id, userId, c.name, c.surname, c.realm_id, c.race_id, faction, c.class_id, c.level, c.spec_id, c.off_spec_id, c.roles, !!b, b?.item_level ?? null, key],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", tt("角色不存在"));
    return selectOne(db, id);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("VALIDATION", DUP);
    throw e;
  }
}

/** 用暴雪的最新资料刷新已有角色（等级、装备等级等） */
export async function resyncCharacter(db: Pool, userId: string, regionId: string | null, id: string) {
  const region = requireRegion(regionId);
  const { rows } = await db.query(
    `select c.name, c.surname, c.realm_id, c.race_id, c.class_id, c.level, c.spec_id, c.off_spec_id, c.roles
       from characters c join realms r on r.id = c.realm_id
      where c.id=$1 and c.user_id=$2 and c.archived_at is null and r.region_id=$3`,
    [id, userId, region],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("角色不存在"));
  return updateCharacter(db, userId, regionId, id, { ...rows[0], sync: true });
}

/** 只查不存：添加角色前先看暴雪那边的资料 */
export async function previewBlizzard(db: Queryable, userId: string, regionId: string | null, raw: unknown) {
  const region = requireRegion(regionId);
  const q = z.object({ name: z.string().trim().min(1).max(24), surname: z.string().trim().max(24).nullish() }).parse(raw);
  if (!(await ownedCharacterKey(db, userId, region, q.name, q.surname ?? null))) throw new AppError("VALIDATION", tt(NOT_OWNED));
  const b = await lookupCharacter(region, q.name, q.surname);
  if (!b) throw new AppError("NOT_FOUND", tt("没找到这个角色。请检查名字和姓氏；角色要 10 级以上，并且下线过一次后才能查到。"));
  return { ...b, realm_id: b.ruleset_id ? `${region}-${b.ruleset_id}` : null };
}

/** 删除角色；被报名或建团引用过的角色改为归档（报名快照不受影响） */
export async function removeCharacter(db: Pool, userId: string, id: string) {
  const { rows } = await db.query(
    `select c.id, (exists (select 1 from signups s where s.character_id = c.id)
                   or exists (select 1 from events e where e.leader_character_id = c.id)) as referenced
       from characters c where c.id=$1 and c.user_id=$2`,
    [id, userId],
  );
  if (!rows[0]) throw new AppError("NOT_FOUND", tt("角色不存在"));
  if (rows[0].referenced) {
    await db.query("update characters set archived_at = now(), updated_at = now() where id=$1", [id]);
    return { archived: true };
  }
  await db.query("delete from characters where id=$1", [id]);
  return { archived: false };
}

/**
 * 悬浮卡片：角色的副本经验和装备（来自暴雪）。
 * 能看的人：角色本人；或这个角色报过名的活动的团长、实际指挥、副团长。
 * 只给「暴雪同步」过的角色查，保证名字和姓氏确实对应这个角色。
 */
export async function characterArmory(db: Queryable, viewerId: string, id: string, uiLang: Lang) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("NOT_FOUND", tt("角色不存在"));
  const { rows } = await db.query(
    `select c.user_id, c.name, c.surname, c.bnet_synced_at, c.bnet_item_level, c.level, r.region_id,
            (c.user_id = $2 or exists (
               select 1 from signups s join events e on e.id = s.event_id
                where s.character_id = c.id and $2 in (e.leader_id, e.commander_id, e.assistant_id))) as allowed
       from characters c join realms r on r.id = c.realm_id where c.id = $1`,
    [id, viewerId],
  );
  const c = rows[0];
  if (!c || !c.allowed) throw new AppError("NOT_FOUND", tt("角色不存在"));
  const base = { name: c.name, surname: c.surname, level: c.level, item_level: c.bnet_item_level, synced_at: c.bnet_synced_at };
  if (!c.bnet_synced_at) return { ...base, source: "self" as const };
  const armory = await fetchArmory(c.region_id, c.name, c.surname, uiLang);
  // 算出了平均装等就记到角色上，报名表和角色列表也能直接显示
  if (armory.item_level != null && Math.round(armory.item_level) !== c.bnet_item_level) {
    await db.query("update characters set bnet_item_level = $2 where id = $1", [id, Math.round(armory.item_level)]);
  }
  return { ...base, source: "blizzard" as const, ...armory, item_level: armory.item_level ?? base.item_level };
}

/** 从自己战网账号的角色列表里一键添加（自动认证）；规则类型读不出时先按普通，提醒玩家改区服 */
export async function importFromBnet(db: Pool, userId: string, regionId: string | null, raw: unknown) {
  const region = requireRegion(regionId);
  const { character_id } = z.object({ character_id: z.coerce.string().regex(/^\d+$/) }).parse(raw);
  const { rows } = await db.query(
    "select name, slug, level, class_id, race_id from bnet_account_characters where user_id = $1 and region_id = $2 and character_id = $3::bigint",
    [userId, region, character_id],
  );
  const a = rows[0];
  if (!a) throw new AppError("NOT_FOUND", tt(NOT_OWNED));
  const surname = a.slug.includes("-") ? a.slug.slice(a.slug.indexOf("-") + 1) : null;
  const b = await lookupCharacter(region, a.name, surname);
  if (!b) throw new AppError("VALIDATION", tt("没找到这个角色。请检查名字和姓氏；角色要 10 级以上，并且下线过一次后才能查到。"));
  const race = b.race_id ?? a.race_id, cls = b.class_id ?? a.class_id;
  if (!race || !cls) throw new AppError("VALIDATION", tt("暂时读不到这个角色的种族或职业，请用「添加角色」手动填写后再同步。"));
  const character = await createCharacter(db, userId, region, {
    name: b.name || a.name, surname: b.surname ?? surname, realm_id: `${region}-${b.ruleset_id ?? "normal"}`,
    race_id: race, class_id: cls, level: b.level ?? a.level ?? 60, roles: [], sync: true,
  });
  return { character, ruleset_guessed: !b.ruleset_id };
}
