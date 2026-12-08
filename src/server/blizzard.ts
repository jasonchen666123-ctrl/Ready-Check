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

async function bget(region: BRegion, path: string, kind: "profile" | "dynamic" | "static", locale = "en_US") {
  const t = await getToken();
  const url = `https://${region}.api.blizzard.com${path}${path.includes("?") ? "&" : "?"}namespace=${kind}-${NS}-${region}&locale=${locale}`;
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
export type ArmoryItem = { slot: string; name: string; quality: string | null; item_level: number | null; enchants: string[] };
export type Armory = { raids: ArmoryRaid[]; equipment: ArmoryItem[]; fetched_at: string; partial: boolean };

const armoryCache = new Map<string, { at: number; data: Armory }>();
const ARMORY_TTL = 30 * 60_000;
let loggedArmory = false;

/** 把副本击杀记录整理成「每个副本：首领进度、全通次数、首领击杀总数、最近一次击杀」 */
export function parseRaids(j: any): ArmoryRaid[] {
  const instances: any[] = (j?.expansions ?? []).flatMap((e: any) => e?.instances ?? []).concat(j?.instances ?? []);
  const out: ArmoryRaid[] = [];
  for (const inst of instances) {
    const name = String(inst?.instance?.name ?? inst?.name ?? "").trim();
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

export function parseEquipment(j: any): ArmoryItem[] {
  return (j?.equipped_items ?? []).map((it: any) => ({
    slot: String(it?.slot?.name ?? it?.slot?.type ?? ""),
    name: String(it?.name ?? it?.item?.name ?? ""),
    quality: it?.quality?.type ? String(it.quality.type) : null,
    item_level: Number.isFinite(it?.level?.value) ? it.level.value : Number.isFinite(it?.item_level) ? it.item_level : null,
    enchants: (it?.enchantments ?? []).map((e: any) => String(e?.display_string ?? e?.source_item?.name ?? "")).filter(Boolean),
  })).filter((x: ArmoryItem) => x.name);
}

/** 读取角色的副本击杀和当前装备；两项各自失败不影响另一项 */
export async function fetchArmory(regionId: string, name: string, surname: string | null, locale: string): Promise<Armory> {
  if (!blizzardConfigured() || !(BLIZZARD_REGIONS as readonly string[]).includes(regionId)) {
    throw new AppError("VALIDATION", tt("暂时不能从暴雪同步，请手动填写。"));
  }
  const region = regionId as BRegion;
  const slug = characterSlug(name, surname);
  const key = `${region}:${slug}:${locale}`;
  const hit = armoryCache.get(key);
  if (hit && Date.now() - hit.at < ARMORY_TTL) return hit.data;
  const base = `/profile/wow/character/${encodeURIComponent(slug)}`;
  const get = async (path: string) => {
    try {
      const r = await bget(region, base + path, "profile", locale);
      if (!r.ok) { if (r.status !== 404) console.error(`[blizzard] ${path} ${region} status ${r.status}`); return null; }
      return await r.json();
    } catch (e) {
      console.error(`[blizzard] ${path} failed:`, (e as Error).message);
      return null;
    }
  };
  const [enc, eq] = await Promise.all([get("/encounters/raids"), get("/equipment")]);
  if (!loggedArmory && (enc || eq)) {
    loggedArmory = true;
    console.log("[blizzard] encounters keys:", enc ? Object.keys(enc).join(",") : "none",
      "first instance:", JSON.stringify((enc?.expansions?.[0]?.instances ?? enc?.instances ?? [])[0] ?? null)?.slice(0, 600),
      "| equipment item keys:", eq?.equipped_items?.[0] ? Object.keys(eq.equipped_items[0]).join(",") : "none");
  }
  if (!enc && !eq) throw new AppError("UPSTREAM", tt("暴雪服务器暂时没有响应，请稍后再试或手动填写。"));
  const data: Armory = { raids: enc ? parseRaids(enc) : [], equipment: eq ? parseEquipment(eq) : [], fetched_at: new Date().toISOString(), partial: !enc || !eq };
  armoryCache.set(key, { at: Date.now(), data });
  if (armoryCache.size > 3000) armoryCache.delete(armoryCache.keys().next().value!);
  return data;
}
