/**
 * 从暴雪公开接口读取「无限」角色资料。
 *
 * 暴雪还没有正式发布「无限」的接口文档，以下是开发者社区实测可用的方式（2026-11）：
 * - 命名空间 profile-forever-{region} / dynamic-forever-{region} / static-forever-{region}，美欧韩台可用；国服要单独的接口账号
 * - 没有服务器：角色用「名字-姓氏」小写查询，同一大区唯一；资料里有 ruleset（规则类型）而不是 realm
 * - 角色 10 级以上、并且下线过一次后才查得到，之前一律 404
 * 接口随时可能变，所以解析尽量宽松，读不出的字段留给玩家手填。
 */
import { AppError } from "./errors";
import { getPool } from "./db";
import { blizzardLocales, type Lang } from "@/lib/i18n";
import { tt } from "@/lib/i18n";

export const BLIZZARD_REGIONS = ["us", "eu", "kr", "tw"] as const;
type BRegion = (typeof BLIZZARD_REGIONS)[number];

export function blizzardConfigured() {
  return Boolean(process.env.BLIZZARD_CLIENT_ID && process.env.BLIZZARD_CLIENT_SECRET);
}
/** 当前能从暴雪同步的大区（没配置接口账号时为空） */
export function blizzardRegions(): string[] {
  return blizzardConfigured() ? [...BLIZZARD_REGIONS] : [];
}

const NS = (process.env.BLIZZARD_NAMESPACE_FLAVOR || "forever").trim();
const TIMEOUT = 8000;

let token: { value: string; exp: number } | null = null;
async function getToken(): Promise<string> {
  if (token && Date.now() < token.exp - 60_000) return token.value;
  const id = process.env.BLIZZARD_CLIENT_ID!, secret = process.env.BLIZZARD_CLIENT_SECRET!;
  const res = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: { authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) {
    console.error(`[blizzard] token request failed: ${res.status}`);
    throw new AppError("UPSTREAM", tt("暂时连不上暴雪，请稍后再试或手动填写。"));
  }
  const j = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return token.value;
}

/** locale 传 null：暴雪返回所有语言的名字（{ en_US, zh_CN, zh_TW, … }），美服欧服也能拿到中文 */
async function bget(region: BRegion, path: string, kind: "profile" | "dynamic" | "static", locale: string | null = "en_US") {
  const t = await getToken();
  const url = `https://${region}.api.blizzard.com${path}${path.includes("?") ? "&" : "?"}namespace=${kind}-${NS}-${region}${locale ? `&locale=${locale}` : ""}`;
  return fetch(url, { headers: { authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(TIMEOUT) });
}

export function characterSlug(name: string, surname?: string | null) {
  const parts = [name, surname].map((x) => (x ?? "").trim().toLowerCase()).filter(Boolean);
  return parts.join("-");
}

/** 暴雪的职业编号 → 本站职业 */
const CLASS_BY_ID: Record<number, string> = { 1: "warrior", 2: "paladin", 3: "hunter", 4: "rogue", 5: "priest", 7: "shaman", 8: "mage", 9: "warlock", 11: "druid" };
const RACE_BY_ID: Record<number, string> = { 1: "human", 2: "orc", 3: "dwarf", 4: "nightelf", 5: "undead", 6: "tauren", 7: "gnome", 8: "troll", 95: "skyborne_a", 96: "skyborne_h" };
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");

function mapClass(c: any): string | null {
  if (!c) return null;
  if (CLASS_BY_ID[c.id]) return CLASS_BY_ID[c.id];
  const n = norm(c.name ?? c.key);
  return Object.values(CLASS_BY_ID).find((x) => x === n) ?? null;
}
function mapRace(r: any, faction: "alliance" | "horde" | null): string | null {
  if (!r) return null;
  const n = norm(r.name ?? r.key);
  if (RACE_BY_ID[r.id]) return RACE_BY_ID[r.id];
  // 天裔：至高秩序（联盟）/ 御风者（部落）
  if (n.includes("highorder")) return "skyborne_a";
  if (n.includes("windshaper")) return "skyborne_h";
  if (n.includes("skyborne")) return faction === "horde" ? "skyborne_h" : faction === "alliance" ? "skyborne_a" : null;
  const byName: Record<string, string> = { human: "human", orc: "orc", dwarf: "dwarf", nightelf: "nightelf", undead: "undead", scourge: "undead", tauren: "tauren", gnome: "gnome", troll: "troll" };
  return byName[n] ?? null;
}
/** 规则类型名 → 本站规则集（normal / pvp / rp / rppvp）；认不出就返回 null，留给玩家选 */
export function mapRuleset(rs: any): string | null {
  const n = String(rs?.name ?? rs?.key ?? rs?.type ?? (typeof rs === "string" ? rs : "")).toLowerCase();
  if (!n) return null;
  const rp = /\brp\b|role ?play/.test(n);
  const pvp = /pvp/.test(n);
  if (rp && pvp) return "rppvp";
  if (rp) return "rp";
  if (pvp) return "pvp";
  if (/normal|pve|standard/.test(n)) return "normal";
  return null;
}

export type BlizzardCharacter = {
  name: string;
  surname: string | null;
  level: number | null;
  class_id: string | null;
  race_id: string | null;
  faction: "alliance" | "horde" | null;
  ruleset_id: string | null;
  ruleset_name: string | null;
  item_level: number | null;
};

const cache = new Map<string, { at: number; data: BlizzardCharacter | null }>();
const HIT_TTL = 15 * 60_000, MISS_TTL = 2 * 60_000;
let loggedShape = false;

export function parseProfile(j: any): BlizzardCharacter {
  const faction = j?.faction?.type === "HORDE" ? "horde" : j?.faction?.type === "ALLIANCE" ? "alliance" : null;
  const rs = j?.ruleset ?? j?.realm;
  return {
    name: String(j?.name ?? ""),
    surname: j?.surname ? String(j.surname) : null,
    level: Number.isFinite(j?.level) ? Math.min(60, Math.max(1, j.level)) : null,
    class_id: mapClass(j?.character_class),
    race_id: mapRace(j?.race, faction),
    faction,
    ruleset_id: mapRuleset(rs),
    ruleset_name: rs?.name ? String(rs.name) : null,
    item_level: Number.isFinite(j?.equipped_item_level) ? j.equipped_item_level : Number.isFinite(j?.average_item_level) ? j.average_item_level : null,
  };
}

/** 按名字和姓氏查角色；查不到返回 null */
export async function lookupCharacter(regionId: string, name: string, surname?: string | null, { fresh = false } = {}): Promise<BlizzardCharacter | null> {
  if (!blizzardConfigured()) throw new AppError("VALIDATION", tt("暂时不能从暴雪同步，请手动填写。"));
  if (!(BLIZZARD_REGIONS as readonly string[]).includes(regionId)) throw new AppError("VALIDATION", tt("国服暂时不支持从暴雪同步，请手动填写。"));
  const region = regionId as BRegion;
  const slug = characterSlug(name, surname);
  if (slug.length < 2) throw new AppError("VALIDATION", tt("请填写角色的名字和姓氏"));
  const key = `${region}:${slug}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < (hit.data ? HIT_TTL : MISS_TTL)) return hit.data;

  let res: Response;
  try {
    res = await bget(region, `/profile/wow/character/${encodeURIComponent(slug)}`, "profile");
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error("[blizzard] lookup failed:", (e as Error).message);
    throw new AppError("UPSTREAM", tt("暴雪服务器暂时没有响应，请稍后再试或手动填写。"));
  }
  if (res.status === 404) {
    cache.set(key, { at: Date.now(), data: null });
    return null;
  }
  if (!res.ok) {
    console.error(`[blizzard] lookup ${region} status ${res.status}`);
    throw new AppError("UPSTREAM", tt("暴雪服务器暂时没有响应，请稍后再试或手动填写。"));
  }
  const j = await res.json();
  if (!loggedShape) {
    // 只记字段名和几个枚举值，方便接口变化时对照；不记角色以外的信息
    loggedShape = true;
    console.log("[blizzard] profile keys:", Object.keys(j).join(","), "class:", JSON.stringify(j?.character_class), "race:", JSON.stringify(j?.race), "ruleset:", JSON.stringify(j?.ruleset ?? j?.realm));
  }
  const data = parseProfile(j);
  // 角色资料里的规则类型可能只有编号没有名字：再查一次规则类型的名字
  const rsId = Number((j?.ruleset ?? j?.realm)?.id);
  if (!data.ruleset_id && Number.isFinite(rsId)) {
    const r = await rulesetName(region, rsId);
    if (r) { data.ruleset_name = r; data.ruleset_id = mapRuleset({ name: r }); }
  }
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return data;
}

const rulesetNames = new Map<string, string | null>();
/** 规则类型编号 → 名字（英文），按大区缓存 */
async function rulesetName(region: BRegion, id: number): Promise<string | null> {
  const k = `${region}:${id}`;
  if (rulesetNames.has(k)) return rulesetNames.get(k)!;
  try {
    const r = await bget(region, `/data/wow/ruleset/${id}`, "dynamic");
    const name = r.ok ? String(((await r.json()) as any)?.name ?? "") || null : null;
    rulesetNames.set(k, name);
    return name;
  } catch {
    return null;
  }
}

/** 服务器启动时检查接口账号是否可用，并把规则类型列表写进日志，方便核对映射 */
export async function blizzardSelfCheck() {
  if (!blizzardConfigured()) return;
  try {
    await getToken();
    console.log("[blizzard] token ok");
    for (const region of ["us", "eu"] as const) {
      const r = await bget(region, "/data/wow/ruleset/index", "dynamic");
      if (!r.ok) { console.log(`[blizzard] ruleset index ${region}: ${r.status}`); continue; }
      const j: any = await r.json();
      const ids: number[] = (j.rulesets ?? j.results ?? []).map((x: any) => Number(x.id)).filter(Number.isFinite);
      const named = await Promise.all(ids.map(async (id) => `${id}:${(await rulesetName(region, id)) ?? "?"}→${mapRuleset({ name: rulesetNames.get(`${region}:${id}`) ?? "" }) ?? "?"}`));
      console.log(`[blizzard] rulesets ${region}:`, named.join(" | "));
    }
    const rr = await bget("us", "/data/wow/playable-race/index", "static");
    if (rr.ok) {
      const j: any = await rr.json();
      console.log("[blizzard] races:", (j.races ?? []).map((x: any) => `${x.id}:${x.name}`).join(" | "));
    } else console.log("[blizzard] race index:", rr.status);
  } catch (e) {
    console.error("[blizzard] self-check failed:", (e as Error).message);
  }
}

// ───────────── 角色详情：副本击杀 + 装备（悬浮卡片用） ─────────────

export type ArmoryRaid = { name: string; bosses_killed: number; bosses_total: number; full_clears: number; boss_kills: number; last_kill: string | null };
/** 点开装备时显示的详细资料（类似游戏里的鼠标提示），文字都按界面语言 */
export type ArmoryItemDetail = {
  binding: string | null; unique: string | null; inventory_type: string | null; subclass: string | null;
  armor: string | null; damage: string | null; speed: string | null; dps: string | null;
  stats: { text: string; bonus: boolean; negative: boolean }[];
  spells: string[]; requirements: string[]; durability: string | null; description: string | null;
  set: { name: string; items: { name: string; equipped: boolean }[]; effects: { text: string; active: boolean }[] } | null;
};
export type ArmoryItem = {
  id: number | null; slot: string; slot_type: string; name: string; quality: string | null; item_level: number | null;
  enchants: string[]; icon: string | null; detail: ArmoryItemDetail;
};
export type Armory = { raids: ArmoryRaid[]; equipment: ArmoryItem[]; item_level: number | null; item_level_known: number; item_level_slots: number; fetched_at: string; partial: boolean };

const armoryCache = new Map<string, { at: number; data: Armory }>();
const ARMORY_TTL = 30 * 60_000;
let loggedArmory = false;
let rawRaidLogs = 0;

/** 把副本击杀记录整理成「每个副本：首领进度、全通次数、首领击杀总数、最近一次击杀」 */
export function parseRaids(j: any): ArmoryRaid[] {
  const instances: any[] = (j?.expansions ?? []).flatMap((e: any) => e?.instances ?? []).concat(j?.instances ?? []);
  const out: ArmoryRaid[] = [];
  for (const inst of instances) {
    const raw = inst?.instance?.name ?? inst?.name;
    const name = (typeof raw === "string" ? raw : pickName(raw, "en")).trim();
    if (!name) continue;
    let best: ArmoryRaid | null = null;
    for (const m of inst?.modes ?? [inst]) {
      const p = m?.progress ?? m;
      const encs: any[] = p?.encounters ?? [];
      const total = Number(p?.total_count ?? encs.length) || encs.length;
      const killed = Number(p?.completed_count ?? encs.filter((e) => (e?.completed_count ?? 0) > 0).length);
      const counts = encs.map((e) => Number(e?.completed_count ?? 0));
      const full = total > 0 && counts.length >= total ? Math.min(...counts) : 0;
      const last = encs.map((e) => Number(e?.last_kill_timestamp ?? 0)).reduce((a, b) => Math.max(a, b), 0);
      const r: ArmoryRaid = {
        name, bosses_killed: killed, bosses_total: total, full_clears: full,
        boss_kills: counts.reduce((a, b) => a + b, 0), last_kill: last ? new Date(last).toISOString() : null,
      };
      if (!best || r.boss_kills > best.boss_kills) best = r;
    }
    if (best && best.boss_kills > 0) out.push(best);
  }
  return out.sort((a, b) => (b.last_kill ?? "").localeCompare(a.last_kill ?? ""));
}

/** 经典旧世各团本首领（统计条目按英文名匹配） */
const CLASSIC_RAIDS: { name: string; bosses: string[][] }[] = [
  { name: "Molten Core", bosses: [["Lucifron"], ["Magmadar"], ["Gehennas"], ["Garr"], ["Shazzrah"], ["Baron Geddon"], ["Golemagg"], ["Sulfuron"], ["Majordomo"], ["Ragnaros"]] },
  { name: "Onyxia's Lair", bosses: [["Onyxia"]] },
  { name: "Blackwing Lair", bosses: [["Razorgore"], ["Vaelastrasz"], ["Broodlord"], ["Firemaw"], ["Ebonroc"], ["Flamegor"], ["Chromaggus"], ["Nefarian"]] },
  { name: "Zul'Gurub", bosses: [["Jeklik"], ["Venoxis"], ["Mar'li"], ["Mandokir"], ["Thekal"], ["Arlokk"], ["Jin'do"], ["Hakkar"]] },
  { name: "Ruins of Ahn'Qiraj", bosses: [["Kurinnaxx"], ["Rajaxx"], ["Moam"], ["Buru"], ["Ayamiss"], ["Ossirian"]] },
  { name: "Temple of Ahn'Qiraj", bosses: [["Skeram"], ["Bug Trio", "Yauj"], ["Sartura"], ["Fankriss"], ["Viscidus"], ["Huhuran"], ["Twin Emperors", "Vek'lor", "Vek'nilash"], ["Ouro"], ["C'Thun"]] },
  { name: "Naxxramas", bosses: [["Anub'Rekhan"], ["Faerlina"], ["Maexxna"], ["Noth"], ["Heigan"], ["Loatheb"], ["Razuvious"], ["Gothik"], ["Four Horsemen", "Horsemen"], ["Patchwerk"], ["Grobbulus"], ["Gluth"], ["Thaddius"], ["Sapphiron"], ["Kel'Thuzad"]] },
];

/** 从角色统计（/statistics）里找首领击杀次数，按团本汇总 */
export function parseRaidStats(j: any): ArmoryRaid[] {
  const stats: { name: string; n: number; at: number }[] = [];
  const walk = (node: any) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.name != null && node.quantity != null) {
      stats.push({ name: pickName(node.name, "en").replace(/[\u2019`]/g, "'").toLowerCase(), n: Number(node.quantity) || 0, at: Number(node.last_updated_timestamp ?? 0) });
    }
    for (const v of Object.values(node)) if (v && typeof v === "object") walk(v);
  };
  walk(j);
  const kills = stats.filter((s) => s.n > 0 && !/(death|died|killed by)/.test(s.name));
  const out: ArmoryRaid[] = [];
  for (const raid of CLASSIC_RAIDS) {
    const counts: number[] = [];
    let last = 0;
    for (const names of raid.bosses) {
      let best = 0;
      for (const s of kills) {
        if (names.some((b) => s.name.includes(b.toLowerCase()))) { best = Math.max(best, s.n); last = Math.max(last, s.at); }
      }
      counts.push(best);
    }
    const killed = counts.filter((c) => c > 0).length;
    if (!killed) continue;
    out.push({
      name: raid.name, bosses_killed: killed, bosses_total: raid.bosses.length,
      full_clears: Math.min(...counts), boss_kills: counts.reduce((a, b) => a + b, 0),
      last_kill: last ? new Date(last).toISOString() : null,
    });
  }
  return out.sort((a, b) => b.boss_kills - a.boss_kills);
}

/** 多语言名字（不带 locale 请求时是对象）取当前界面语言；没有就退到相近语言，再没有用英文 */
export function pickName(v: unknown, lang: Lang): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  const o = v as Record<string, string>;
  const order = blizzardLocales(lang);
  for (const k of order) if (o[k]) return o[k];
  return Object.values(o).find((x) => typeof x === "string") ?? "";
}

export function parseItemDetail(it: any, lang: Lang): ArmoryItemDetail {
  const ds = (x: any) => { const v = pickName(x?.display_string ?? x, lang); return v ? v : null; };
  const arr = (x: any) => (Array.isArray(x) ? x : []);
  const req = it?.requirements ?? {};
  return {
    binding: ds(it?.binding?.name),
    unique: ds(it?.unique_equipped),
    inventory_type: ds(it?.inventory_type?.name),
    subclass: it?.is_subclass_hidden ? null : ds(it?.item_subclass?.name),
    armor: ds(it?.armor?.display),
    damage: ds(it?.weapon?.damage),
    speed: ds(it?.weapon?.attack_speed),
    dps: ds(it?.weapon?.dps),
    stats: arr(it?.stats).map((st: any) => ({
      text: pickName(st?.display?.display_string ?? st?.display_string, lang),
      bonus: !!(st?.is_equip_bonus || (st?.display?.color && st.display.color.g > 200 && st.display.color.r < 100)),
      negative: !!st?.is_negated,
    })).filter((x: { text: string }) => x.text),
    spells: arr(it?.spells).map((sp: any) => pickName(sp?.description, lang)).filter(Boolean),
    requirements: [ds(req?.level), ds(req?.playable_classes), ds(req?.skill), ds(req?.reputation)].filter((x): x is string => !!x),
    durability: ds(it?.durability),
    description: ds(it?.description),
    set: it?.set ? {
      name: pickName(it.set.display_string ?? it.set.item_set?.name, lang),
      items: arr(it.set.items).map((x: any) => ({ name: pickName(x?.item?.name, lang), equipped: !!x?.is_equipped })).filter((x: { name: string }) => x.name),
      effects: arr(it.set.effects).map((x: any) => ({ text: pickName(x?.display_string, lang), active: !!x?.is_active })).filter((x: { text: string }) => x.text),
    } : null,
  };
}

export function parseEquipment(j: any, lang: Lang = "en"): ArmoryItem[] {
  return (j?.equipped_items ?? []).map((it: any) => ({
    id: Number(it?.item?.id) || null,
    slot: pickName(it?.slot?.name, lang) || String(it?.slot?.type ?? ""),
    slot_type: String(it?.slot?.type ?? ""),
    name: pickName(it?.name ?? it?.item?.name, lang),
    quality: it?.quality?.type ? String(it.quality.type) : null,
    item_level: Number.isFinite(it?.level?.value) ? it.level.value : Number.isFinite(it?.item_level) ? it.item_level : null,
    enchants: (it?.enchantments ?? []).map((e: any) => pickName(e?.display_string ?? e?.source_item?.name, lang)).filter(Boolean),
    icon: null,
    detail: parseItemDetail(it, lang),
  })).filter((x: ArmoryItem) => x.name);
}

/** 装备图标：先读本站缓存表，没有的向暴雪物品图标接口要，要到就存表 */
const iconMem = new Map<number, string | null>();
async function itemIcons(region: BRegion, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const need = ids.filter((id) => { const v = iconMem.get(id); if (v) out.set(id, v); return v === undefined; });
  if (need.length && process.env.DATABASE_URL) {
    try {
      const { rows } = await getPool().query<{ id: number; icon: string }>("select id, icon from item_icons where id = any($1::int[])", [need]);
      for (const r of rows) { out.set(r.id, r.icon); iconMem.set(r.id, r.icon); }
    } catch { /* 表还没建好 */ }
  }
  await Promise.all(need.filter((id) => !out.has(id)).map(async (id) => {
    try {
      const r = await bget(region, `/data/wow/media/item/${id}`, "static", "en_US");
      if (!r.ok) { if (r.status === 404) iconMem.set(id, null); return; }
      const j = (await r.json()) as any;
      const url = (j?.assets ?? []).find((a: any) => a?.key === "icon")?.value;
      if (typeof url !== "string" || !url.startsWith("https://")) { iconMem.set(id, null); return; }
      out.set(id, url); iconMem.set(id, url);
      if (process.env.DATABASE_URL) await getPool().query("insert into item_icons (id, icon) values ($1, $2) on conflict (id) do update set icon = excluded.icon, updated_at = now()", [id, url]).catch(() => {});
    } catch { /* 下次再试 */ }
  }));
  if (iconMem.size > 50_000) iconMem.delete(iconMem.keys().next().value!);
  return out;
}

/** 本站装备表里没有的物品：按编号问暴雪物品资料（物品等级不会变，内存永久缓存），查到的顺手存进装备表 */
const itemLevels = new Map<string, number | null>();
async function itemLevel(region: BRegion, id: number): Promise<number | null> {
  const k = `${region}:${id}`;
  if (itemLevels.has(k)) return itemLevels.get(k)!;
  try {
    const r = await bget(region, `/data/wow/item/${id}`, "static", "en_US");
    const j = r.ok ? ((await r.json()) as any) : null;
    const lv = Number(j?.level);
    const v = Number.isFinite(lv) && lv > 0 && lv <= 1000 ? lv : null;
    if (r.ok || r.status === 404) itemLevels.set(k, v); // 别的错误下次再试
    if (itemLevels.size > 50_000) itemLevels.delete(itemLevels.keys().next().value!);
    if (v != null) void rememberItem(id, j, v);
    return v;
  } catch {
    return null;
  }
}

/** 把暴雪查到的物品存进装备表（只补缺，不覆盖导入的资料） */
async function rememberItem(id: number, j: any, level: number) {
  if (!process.env.DATABASE_URL) return;
  const str = (x: unknown, d: string) => (typeof x === "string" && x ? x : d);
  try {
    await getPool().query(
      `insert into items (id, name_en, item_level, required_level, quality, category, type, slot, obtainable)
       values ($1, $2, $3, $4, $5, $6, $7, $8, true) on conflict (id) do nothing`,
      [id, str(j?.name, `#${id}`), level, Number.isFinite(j?.required_level) ? j.required_level : 0,
       str(j?.quality?.type, "").toLowerCase() || "unknown", str(j?.item_class?.name, "Unknown"),
       str(j?.item_subclass?.name, "Unknown"), str(j?.inventory_type?.type, "").toLowerCase() || "unknown"],
    );
  } catch { /* 表还没建好时忽略 */ }
}

/** 本站装备资料里的装等（db/data/forever-items.csv 导入）；表不存在或查询失败时返回空 */
async function localItemLevels(ids: number[]): Promise<Map<number, number>> {
  if (!ids.length || !process.env.DATABASE_URL) return new Map();
  try {
    const { rows } = await getPool().query<{ id: number; item_level: number }>("select id, item_level from items where id = any($1::int[])", [ids]);
    return new Map(rows.map((r) => [r.id, r.item_level]));
  } catch {
    return new Map();
  }
}

/** 平均装等：衬衣、战袍不算 */
const SKIP_SLOTS = new Set(["SHIRT", "TABARD"]);
export function averageItemLevel(items: ArmoryItem[]) {
  const counted = items.filter((i) => !SKIP_SLOTS.has(i.slot_type));
  const known = counted.filter((i) => i.item_level != null);
  const avg = known.length ? Math.round((known.reduce((a, i) => a + (i.item_level as number), 0) / known.length) * 10) / 10 : null;
  return { item_level: avg, item_level_known: known.length, item_level_slots: counted.length };
}

/** 读取角色的副本击杀和当前装备；两项各自失败不影响另一项。名字按界面语言给（美服欧服也能给中文） */
export async function fetchArmory(regionId: string, name: string, surname: string | null, lang: Lang): Promise<Armory> {
  if (!blizzardConfigured() || !(BLIZZARD_REGIONS as readonly string[]).includes(regionId)) {
    throw new AppError("VALIDATION", tt("暂时不能从暴雪同步，请手动填写。"));
  }
  const region = regionId as BRegion;
  const slug = characterSlug(name, surname);
  const key = `${region}:${slug}:${lang}`;
  const hit = armoryCache.get(key);
  if (hit && Date.now() - hit.at < ARMORY_TTL) return hit.data;
  const base = `/profile/wow/character/${encodeURIComponent(slug)}`;
  const get = async (path: string) => {
    try {
      const r = await bget(region, base + path, "profile", null);
      if (!r.ok) { if (r.status !== 404) console.error(`[blizzard] ${path} ${region} status ${r.status}`); return null; }
      return await r.json();
    } catch (e) {
      console.error(`[blizzard] ${path} failed:`, (e as Error).message);
      return null;
    }
  };
  const [enc, eq] = await Promise.all([get("/encounters/raids"), get("/equipment")]);
  if (!enc && !eq) throw new AppError("UPSTREAM", tt("暴雪服务器暂时没有响应，请稍后再试或手动填写。"));
  const equipment = eq ? parseEquipment(eq, lang) : [];
  // 每件装备的装等：先查本站装备资料（items 表，一次查完），再用暴雪装备数据自带的，最后问暴雪物品资料
  const ids = equipment.map((it) => it.id).filter(Boolean) as number[];
  const [local, icons] = await Promise.all([localItemLevels(ids), itemIcons(region, ids)]);
  await Promise.all(equipment.map(async (it) => {
    if (it.id) {
      it.item_level = local.get(it.id) ?? it.item_level ?? (await itemLevel(region, it.id));
      it.icon = icons.get(it.id) ?? null;
    }
  }));
  let raids = enc ? parseRaids(enc).map((r) => ({ ...r, name: typeof r.name === "string" ? r.name : pickName(r.name, lang) })) : [];
  // 经典服（周年服/永久服）暴雪多半不给 /encounters/raids，改从角色统计里的首领击杀数推算
  if (!raids.length) {
    const st = await get("/statistics");
    if (st) raids = parseRaidStats(st);
    if (rawRaidLogs < 5) {
      rawRaidLogs++;
      console.log(`[blizzard] raids fallback ${region}:${slug} enc=${enc ? "yes" : "none"} stats=${st ? "yes" : "none"} parsed=${raids.length}`,
        st ? JSON.stringify(st).slice(0, 3000) : "");
    }
  }
  const data: Armory = { raids, equipment, ...averageItemLevel(equipment), fetched_at: new Date().toISOString(), partial: !eq };
  armoryCache.set(key, { at: Date.now(), data });
  if (armoryCache.size > 3000) armoryCache.delete(armoryCache.keys().next().value!);
  return data;
}

// ───────────── 战网账号授权（玩家本人登录战网，证明角色归属） ─────────────

export type AccountCharacter = { character_id: number; slug: string; name: string; level: number | null; class_id: string | null; race_id: string | null; faction: "alliance" | "horde" | null };

/** 战网账号角色列表里的一项 → 本站格式；slug 取自角色链接最后一段（「名字-姓氏」小写） */
export function parseAccountCharacter(c: any): AccountCharacter | null {
  const id = Number(c?.id);
  const href = String(c?.character?.href ?? c?.key?.href ?? "");
  const last = href.split("?")[0].split("/").filter(Boolean).pop() ?? "";
  let slug = "";
  try { slug = decodeURIComponent(last).toLowerCase(); } catch { slug = last.toLowerCase(); }
  const name = typeof c?.name === "string" ? c.name : pickName(c?.name, "en");
  if (!Number.isFinite(id) || !name) return null;
  if (!slug || slug === "character") slug = characterSlug(name, typeof c?.surname === "string" ? c.surname : null);
  const faction = c?.faction?.type === "HORDE" ? "horde" : c?.faction?.type === "ALLIANCE" ? "alliance" : null;
  return {
    character_id: id, slug, name,
    level: Number.isFinite(c?.level) ? c.level : null,
    class_id: mapClass(c?.playable_class), race_id: mapRace(c?.playable_race, faction), faction,
  };
}

/** 战网授权页地址（只要角色资料权限） */
export function bnetAuthorizeUrl(state: string, redirectUri: string) {
  const q = new URLSearchParams({ client_id: process.env.BLIZZARD_CLIENT_ID ?? "", scope: "openid wow.profile", state, redirect_uri: redirectUri, response_type: "code" });
  return `https://oauth.battle.net/authorize?${q}`;
}

/** 用授权码换玩家的访问令牌，读出战网账号编号、BattleTag 和这个大区「无限」里的角色；令牌用完即丢，不保存 */
export async function bnetAccountFromCode(regionId: string, code: string, redirectUri: string) {
  if (!blizzardConfigured() || !(BLIZZARD_REGIONS as readonly string[]).includes(regionId)) {
    throw new AppError("VALIDATION", tt("这个大区暂时不能用暴雪账号认证。"));
  }
  const region = regionId as BRegion;
  const id = process.env.BLIZZARD_CLIENT_ID!, secret = process.env.BLIZZARD_CLIENT_SECRET!;
  const tr = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: { authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri }).toString(),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!tr.ok) {
    console.error(`[bnet] code exchange failed: ${tr.status} ${(await tr.text()).slice(0, 200)}`);
    throw new AppError("UPSTREAM", tt("暴雪授权没有成功，请再试一次。"));
  }
  const userToken = ((await tr.json()) as any).access_token as string;
  const auth = { authorization: `Bearer ${userToken}` };
  const ui = await fetch("https://oauth.battle.net/userinfo", { headers: auth, signal: AbortSignal.timeout(TIMEOUT) });
  if (!ui.ok) throw new AppError("UPSTREAM", tt("暴雪授权没有成功，请再试一次。"));
  const info = (await ui.json()) as any;
  const bnetId = Number(info?.id ?? info?.sub);
  const battletag = String(info?.battletag ?? info?.battle_tag ?? "");
  if (!Number.isFinite(bnetId)) throw new AppError("UPSTREAM", tt("暴雪授权没有成功，请再试一次。"));

  const r = await fetch(`https://${region}.api.blizzard.com/profile/user/wow?namespace=profile-${NS}-${region}&locale=en_US`, { headers: auth, signal: AbortSignal.timeout(TIMEOUT) });
  let characters: AccountCharacter[] = [];
  if (r.ok) {
    const j = (await r.json()) as any;
    const raw = (j?.wow_accounts ?? []).flatMap((a: any) => a?.characters ?? []);
    if (raw.length) console.log(`[bnet] account characters: ${raw.length}; sample keys: ${Object.keys(raw[0]).join(",")}; href: ${String(raw[0]?.character?.href ?? "").split("?")[0]}`);
    characters = raw.map(parseAccountCharacter).filter(Boolean) as AccountCharacter[];
  } else if (r.status !== 404) {
    console.error(`[bnet] /profile/user/wow ${region} status ${r.status}`);
    throw new AppError("UPSTREAM", tt("暂时读不到你暴雪账号里的角色，请稍后再试。"));
  }
  return { bnetId, battletag, characters };
}
