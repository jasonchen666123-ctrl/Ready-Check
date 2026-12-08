import type { Dictionary } from "@/lib/constants";
import type { Queryable } from "./db";
import { blizzardRegions } from "./blizzard";

let cache: { at: number; data: Dictionary } | null = null;
const TTL = 60_000;

export async function loadDictionary(db: Queryable, fresh = false): Promise<Dictionary> {
  if (!fresh && cache && Date.now() - cache.at < TTL) return cache.data;
  const [instances, regions, rulesets, realms, classes, specs, raidStyles, lootMethods, races, raceClasses] = await Promise.all([
    db.query("select id, name_zh, name_en, aliases, kind, default_size, max_size, default_tank, default_healer from instances where active order by sort, id"),
    db.query("select id, name_zh, short_zh, name_en from regions where active order by sort"),
    db.query("select id, name_zh, name_en, pvp, roleplay from rulesets order by sort"),
    db.query(
      `select r.id, r.name_zh, r.name_en, r.region_id, r.ruleset_id from realms r
         join regions g on g.id = r.region_id join rulesets s on s.id = r.ruleset_id
        where r.active and g.active order by g.sort, s.sort, r.sort, r.id`,
    ),
    db.query("select id, name_zh, name_en, color from classes order by sort, id"),
    db.query("select id, class_id, name_zh, name_en, roles from specs order by class_id, sort"),
    db.query("select id, name_zh, name_en from raid_styles order by sort"),
    db.query("select id, name_zh, name_en from loot_methods where active order by sort"),
    db.query("select id, name_zh, name_en, faction from races where active order by sort"),
    db.query("select race_id, class_id from race_classes"),
  ]);
  const data: Dictionary = {
    instances: instances.rows,
    regions: regions.rows,
    rulesets: rulesets.rows,
    realms: realms.rows,
    classes: classes.rows,
    specs: specs.rows,
    raidStyles: raidStyles.rows,
    blizzardSync: blizzardRegions(),
    races: races.rows,
    raceClasses: raceClasses.rows,
    lootMethods: lootMethods.rows,
  };
  cache = { at: Date.now(), data };
  return data;
}

export function clearDictionaryCache() {
  cache = null;
}
