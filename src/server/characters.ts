import { z } from "zod";
import type { Pool } from "pg";
import { AppError, isUniqueViolation } from "./errors";
import type { Queryable } from "./db";
import { requireRegion } from "./regions";
import { tt } from "@/lib/i18n";

const optSpec = z.string().trim().nullish().transform((v) => (v ? v : null));

/**
 * 添加角色：大区（自动用当前大区）→ 区服 → 种族（决定阵营）→ 职业（受种族限制）→ 名称、等级、专精、职责。
 * 阵营不由前端提交，一律按种族配置得出。
 */
export const characterInput = z.object({
  name: z.string().trim().min(2, "角色名至少 2 个字").max(24, "角色名最多 24 个字"),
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

const COLS = `c.id, c.name, c.realm_id, r.region_id, c.race_id, c.faction, c.class_id, c.level, c.spec_id,
  c.off_spec_id, c.roles, c.archived_at, c.created_at`;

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

/** 新增角色：每次都是新记录，不会覆盖已有角色 */
export async function createCharacter(db: Pool, userId: string, regionId: string | null, raw: unknown) {
  const region = requireRegion(regionId);
  const c = characterInput.parse(raw);
  const faction = await validateRefs(db, region, c);
  try {
    const { rows } = await db.query(
      `insert into characters (user_id, name, realm_id, race_id, faction, class_id, level, spec_id, off_spec_id, roles)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [userId, c.name, c.realm_id, c.race_id, faction, c.class_id, c.level, c.spec_id, c.off_spec_id, c.roles],
    );
    return selectOne(db, rows[0].id);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("VALIDATION", DUP);
    throw e;
  }
}

export async function updateCharacter(db: Pool, userId: string, regionId: string | null, id: string, raw: unknown) {
  const region = requireRegion(regionId);
  const c = characterInput.parse(raw);
  const faction = await validateRefs(db, region, c);
  try {
    const { rows } = await db.query(
      `update characters set name=$3, realm_id=$4, race_id=$5, faction=$6, class_id=$7, level=$8, spec_id=$9,
              off_spec_id=$10, roles=$11, updated_at=now()
        where id=$1 and user_id=$2 and archived_at is null returning id`,
      [id, userId, c.name, c.realm_id, c.race_id, faction, c.class_id, c.level, c.spec_id, c.off_spec_id, c.roles],
    );
    if (!rows[0]) throw new AppError("NOT_FOUND", tt("角色不存在"));
    return selectOne(db, id);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("VALIDATION", DUP);
    throw e;
  }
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
