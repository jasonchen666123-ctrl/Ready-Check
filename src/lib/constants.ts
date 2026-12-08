import { lang, nm, tr, tt } from "@/lib/i18n";
export const ROLES = ["tank", "healer", "dps"] as const;
export type Role = (typeof ROLES)[number];

export const ATTENDANCES = ["confirmed", "tentative", "late", "bench_ok"] as const;
export type Attendance = (typeof ATTENDANCES)[number];

export const SIGNUP_STATUSES = ["pending", "accepted", "bench", "rejected", "withdrawn"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

export const EVENT_STATUSES = ["draft", "published", "cancelled", "completed"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const FACTIONS = ["alliance", "horde"] as const;
export type Faction = (typeof FACTIONS)[number];

export const NOTIFICATION_KINDS = [
  "accepted", "benched", "rejected", "removed", "roster_published", "rescheduled", "cancelled", "withdrawn",
  "review_open", "review_published", "review_moderated",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const ROLE_LABEL: Record<Role, string> = tr({ tank: "坦克", healer: "治疗", dps: "DPS" });
export const ROLE_ICON: Record<Role, string> = { tank: "🛡️", healer: "💚", dps: "⚔️" };

export const ATTENDANCE_LABEL: Record<Attendance, string> = tr({
  confirmed: "确定参加",
  tentative: "可能参加",
  late: "会迟到",
  bench_ok: "愿意替补",
});

export const STATUS_LABEL: Record<SignupStatus, string> = tr({
  pending: "待审核",
  accepted: "正式录取",
  bench: "替补",
  rejected: "未录取",
  withdrawn: "已撤回",
});

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = tr({
  draft: "草稿",
  published: "招募中",
  cancelled: "已取消",
  completed: "已结束",
});

export const FACTION_LABEL: Record<Faction, string> = tr({ alliance: "联盟", horde: "部落" });

/** 名单公开条目：只包含角色名、职业、专精、职责、分队和顺序；left=已退出 */
export type RosterEntry = {
  name: string;
  class_id: string;
  spec_id: string;
  role: Role;
  group_no: number | null;
  left?: boolean;
};
export type BenchEntry = Omit<RosterEntry, "group_no"> & { bench_order: number };

export type RosterSnapshot = {
  members: RosterEntry[];
  bench: BenchEntry[];
};

/** 活动阶段：存储状态 + 时间派生（报名关闭 / 已开打 / 已结束） */
export type EventPhase = "draft" | "open" | "closed" | "started" | "completed" | "cancelled";
export const PHASE_LABEL: Record<EventPhase, string> = tr({
  draft: "草稿",
  open: "招募中",
  closed: "报名关闭",
  started: "进行中",
  completed: "已结束",
  cancelled: "已取消",
});
export const COMPLETE_AFTER_HOURS = 6;
export function eventPhase(
  ev: { status: string; signup_deadline: string | Date; start_at: string | Date; started_at?: string | Date | null },
  now = Date.now(),
): EventPhase {
  if (ev.status === "draft") return "draft";
  if (ev.status === "cancelled") return "cancelled";
  if (ev.status === "completed") return "completed";
  if (ev.started_at) return "started"; // 团长已点「开始活动」，等「结束活动」
  const start = new Date(ev.start_at).getTime();
  if (now >= start + COMPLETE_AFTER_HOURS * 3600_000) return "completed";
  if (now >= start) return "started";
  if (now >= new Date(ev.signup_deadline).getTime()) return "closed";
  return "open";
}

export type Dictionary = {
  instances: {
    id: string; name_zh: string; name_en: string; aliases: string[]; kind: "raid" | "dungeon";
    default_size: number; max_size: number; default_tank: number; default_healer: number;
  }[];
  regions: { id: string; name_zh: string; short_zh: string; name_en: string }[];
  /** 种族：选种族即确定阵营；raceClasses 为当前版本可用的「种族-职业」组合 */
  races: { id: string; name_zh: string; name_en: string; faction: Faction }[];
  raceClasses: { race_id: string; class_id: string }[];
  rulesets: { id: string; name_zh: string; name_en: string; pvp: boolean; roleplay: boolean }[];
  /** 服务器 = 地区 × 规则集（韩服、台服只开放普通与 PvP） */
  realms: { id: string; name_zh: string; name_en: string; region_id: string; ruleset_id: string }[];
  classes: { id: string; name_zh: string; name_en: string; color: string }[];
  specs: { id: string; class_id: string; name_zh: string; name_en: string; roles: Role[] }[];
  raidStyles: { id: string; name_zh: string; name_en: string }[];
  lootMethods: { id: string; name_zh: string; name_en: string }[];
  /** 能从暴雪同步角色的大区（服务器没配置接口账号时为空） */
  blizzardSync?: string[];
};

/** 美服（美洲及大洋洲，US）、欧服（EU） */
export const regionLabel = (g: { id?: string; name_zh: string; name_en: string; short_zh?: string }) =>
  lang() === "en" ? `${nm(g)} (${g.name_en})` : g.name_zh.endsWith("）") ? `${g.name_zh.slice(0, -1)}，${g.name_en}）` : `${g.name_zh}（${g.name_en}）`;
/** 角色扮演 PvP（Roleplay-PvP）；中英文相同时只显示一次 */
export const rulesetLabel = (s: { name_zh: string; name_en: string }) =>
  lang() === "en" || s.name_zh === s.name_en ? nm(s) : `${s.name_zh}（${s.name_en}）`;
