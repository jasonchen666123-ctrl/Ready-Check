/**
 * 暴雪账号认证：玩家用战网登录授权后，我们读出他战网账号里的角色列表。
 * 只有出现在自己列表里的角色才能「从暴雪同步」，并标记为「暴雪认证」，别人没法冒用同一个角色。
 */
import type { Pool } from "pg";
import type { Queryable } from "./db";
import { AppError } from "./errors";
import { tt } from "@/lib/i18n";
import { characterSlug, type AccountCharacter } from "./blizzard";

/** 授权成功：绑定战网账号、整批替换这个大区的角色列表，并把已有的同名角色标记为认证 */
export async function linkBnetAccount(pool: Pool, userId: string, regionId: string, acc: { bnetId: number; battletag: string; characters: AccountCharacter[] }) {
  const db = await pool.connect();
  try {
    await db.query("begin");
    const { rows: other } = await db.query("select user_id from bnet_links where bnet_id = $1 and user_id <> $2", [acc.bnetId, userId]);
    if (other[0]) throw new AppError("VALIDATION", tt("这个暴雪账号已经绑定了另一个 Ready Check 账号。"));
    await db.query(
      `insert into bnet_links (user_id, bnet_id, battletag) values ($1, $2, $3)
       on conflict (user_id) do update set bnet_id = excluded.bnet_id, battletag = excluded.battletag, linked_at = now()`,
      [userId, acc.bnetId, acc.battletag],
    );
    await db.query("delete from bnet_account_characters where user_id = $1 and region_id = $2", [userId, regionId]);
    for (const c of acc.characters) {
      await db.query(
        `insert into bnet_account_characters (user_id, region_id, character_id, slug, name, level, class_id, race_id, faction)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing`,
        [userId, regionId, c.character_id, c.slug, c.name, c.level, c.class_id, c.race_id, c.faction],
      );
    }
    // 不在这次列表里的角色（删号、转走）不再算认证
    await db.query(
      `update characters c set bnet_verified_at = null, bnet_character_key = null
         from realms r
        where r.id = c.realm_id and r.region_id = $2 and c.user_id = $1 and c.bnet_verified_at is not null
          and not exists (select 1 from bnet_account_characters a where a.user_id = $1 and a.region_id = $2 and c.bnet_character_key = $2 || ':' || a.character_id)`,
      [userId, regionId],
    );
    // 自己已登记的同名角色：认证。别人认证过同一个角色的，改成未认证（这次证明了它属于你）
    const { rows: mine } = await db.query(
      `select c.id, $2 || ':' || a.character_id as key
         from characters c join realms r on r.id = c.realm_id
         join bnet_account_characters a on a.user_id = c.user_id and a.region_id = r.region_id
              and a.slug = lower(c.name) || coalesce('-' || lower(c.surname), '')
        where c.user_id = $1 and r.region_id = $2 and c.archived_at is null`,
      [userId, regionId],
    );
    for (const m of mine) {
      await db.query("update characters set bnet_verified_at = null, bnet_character_key = null where bnet_character_key = $1 and user_id <> $2", [m.key, userId]);
      await db.query("update characters set bnet_verified_at = coalesce(bnet_verified_at, now()), bnet_character_key = $2 where id = $1", [m.id, m.key]);
    }
    await db.query("commit");
    return { characters: acc.characters.length, verified: mine.length };
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}

/** 解除绑定：清掉战网账号、角色列表和所有认证标记 */
export async function unlinkBnetAccount(db: Queryable, userId: string) {
  await db.query("update characters set bnet_verified_at = null, bnet_character_key = null where user_id = $1", [userId]);
  await db.query("delete from bnet_account_characters where user_id = $1", [userId]);
  await db.query("delete from bnet_links where user_id = $1", [userId]);
  return { ok: true };
}

/** 「我的角色」页用：绑定状态 + 这个大区战网账号里的角色（标出哪些已经添加） */
export async function bnetAccountStatus(db: Queryable, userId: string, regionId: string | null) {
  const { rows: l } = await db.query("select battletag, linked_at from bnet_links where user_id = $1", [userId]);
  if (!l[0]) return { linked: null, characters: [] };
  const { rows } = regionId
    ? await db.query(
        `select a.character_id::text as character_id, a.name, a.slug, a.level, a.class_id, a.race_id, a.faction, a.fetched_at,
                (select c.id from characters c join realms r on r.id = c.realm_id
                  where c.user_id = a.user_id and r.region_id = a.region_id and c.archived_at is null
                    and lower(c.name) || coalesce('-' || lower(c.surname), '') = a.slug limit 1) as added_id
           from bnet_account_characters a where a.user_id = $1 and a.region_id = $2
          order by a.level desc nulls last, a.name`,
        [userId, regionId],
      )
    : { rows: [] as any[] };
  return { linked: l[0], characters: rows };
}

/** 这个角色在不在玩家自己的战网账号里；在就返回「大区:角色编号」 */
export async function ownedCharacterKey(db: Queryable, userId: string, regionId: string, name: string, surname: string | null) {
  const { rows } = await db.query(
    "select character_id::text as id from bnet_account_characters where user_id = $1 and region_id = $2 and slug = $3",
    [userId, regionId, characterSlug(name, surname)],
  );
  return rows[0] ? `${regionId}:${rows[0].id}` : null;
}

/** 别人已经用战网账号认证了这个角色名 */
export async function verifiedByOther(db: Queryable, userId: string, regionId: string, name: string, surname: string | null) {
  const { rows } = await db.query(
    `select 1 from characters c join realms r on r.id = c.realm_id
      where r.region_id = $2 and c.user_id <> $1 and c.bnet_verified_at is not null and c.archived_at is null
        and lower(c.name) || coalesce('-' || lower(c.surname), '') = $3 limit 1`,
    [userId, regionId, characterSlug(name, surname)],
  );
  return !!rows[0];
}
