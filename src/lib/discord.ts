import { FACTION_LABEL, ROLE_ICON, ROLE_LABEL, type Dictionary, type Faction, type Role, type RosterSnapshot } from "./constants";
import { tt } from "@/lib/i18n";

type EventLike = {
  title: string;
  instance_id: string;
  realm_id: string;
  faction: Faction;
  style_id: string;
  loot_id: string;
  gather_at: string | Date;
  start_at: string | Date;
  gather_location?: string;
  voice_requirement?: string;
  max_size: number;
  quota_tank?: number;
  quota_healer?: number;
  quota_dps?: number;
};

/** Discord 时间戳：每个查看者在 Discord 中会看到自己的本地时间 */
const ts = (d: string | Date, style: "F" | "t" | "R" = "F") =>
  `<t:${Math.floor(new Date(d).getTime() / 1000)}:${style}>`;

function names(dict: Dictionary) {
  const by = <T extends { id: string }>(arr: T[]) => Object.fromEntries(arr.map((x) => [x.id, x]));
  return {
    inst: by(dict.instances),
    realm: by(dict.realms),
    cls: by(dict.classes),
    spec: by(dict.specs),
    style: by(dict.raidStyles),
    loot: by(dict.lootMethods),
  };
}

export function formatEventHeader(ev: EventLike, dict: Dictionary, url?: string) {
  const n = names(dict);
  const lines = [
    `**${ev.title}**`,
    `📍 ${n.inst[ev.instance_id]?.name_zh ?? ev.instance_id} · ${n.realm[ev.realm_id]?.name_zh ?? ev.realm_id} · ${FACTION_LABEL[ev.faction]}`,
    tt("🕗 集合 {0}　开打 {1}（{2}）", ts(ev.gather_at), ts(ev.start_at, "t"), ts(ev.start_at, "R")),
    `🎯 ${n.style[ev.style_id]?.name_zh ?? ev.style_id} · 💰 ${n.loot[ev.loot_id]?.name_zh ?? ev.loot_id}`,
  ];
  if (ev.gather_location) lines.push(tt("🚩 集合地点：{0}", ev.gather_location));
  if (ev.voice_requirement) lines.push(tt("🎙️ 语音：{0}", ev.voice_requirement));
  if (url) lines.push(`🔗 ${url}`);
  return lines.join("\n");
}

/** 生成可直接粘贴到 Discord 的名单文本 */
export function formatRosterForDiscord(
  ev: EventLike,
  roster: { version: number; snapshot: RosterSnapshot },
  dict: Dictionary,
  url?: string,
) {
  const n = names(dict);
  const who = (e: { name: string; class_id: string; spec_id: string; role: Role; left?: boolean }) => {
    const line = `${ROLE_ICON[e.role]} ${e.name} — ${n.spec[e.spec_id]?.name_zh ?? ""}${n.cls[e.class_id]?.name_zh ?? e.class_id}`;
    return e.left ? tt("~~{0}~~（已退出）", line) : line;
  };

  const { members, bench } = roster.snapshot;
  const active = members.filter((m) => !m.left);
  const quota: Record<Role, number | undefined> = { tank: ev.quota_tank, healer: ev.quota_healer, dps: ev.quota_dps };
  const count = (r: Role) => {
    const n = active.filter((m) => m.role === r).length;
    return quota[r] != null ? `${n}/${quota[r]}` : `${n}`;
  };
  const out: string[] = [formatEventHeader(ev, dict, url), ""];
  out.push(
    tt("**名单 v{0}** · {1}/{2} 人 · ", roster.version, active.length, ev.max_size) +
      (["tank", "healer", "dps"] as Role[]).map((r) => `${ROLE_LABEL[r]} ${count(r)}`).join(" / "),
  );

  const groups = new Map<number | null, typeof members>();
  for (const m of members) {
    const k = m.group_no ?? null;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const keys = [...groups.keys()].sort((a, b) => (a ?? 999) - (b ?? 999));
  for (const k of keys) {
    out.push("", k === null ? tt("__未分组__") : tt("__第 {0} 队__", k));
    for (const m of groups.get(k)!) out.push(who(m));
  }
  if (bench.length) {
    out.push("", tt("__替补__"));
    for (const b of bench) out.push(`${b.bench_order}. ${who(b)}`);
  }
  return out.join("\n");
}
