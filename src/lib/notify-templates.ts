/**
 * 通知类型表与中英文文案。服务端（推送、站内消息回退文案）与客户端（消息中心按设备语言、时区渲染）共用。
 * 文案只引用通知里保存的参数，时间统一存 ISO（UTC），显示时再换算成接收者的时区。
 */
export type NotifyLocale = "zh-CN" | "en";
export type NotifyCategory = "raid" | "application" | "ready_check" | "reputation" | "system";
export type NotifyPriority = "normal" | "important" | "urgent";
/** 设置页里的开关，控制推送 / 弹窗 / 提示音；站内消息始终保留 */
export type SettingKey =
  | "application" | "roster" | "raid_change" | "new_applicant" | "start_reminder" | "ready_check" | "reputation" | "system";
/** 点开通知去哪儿 */
export type ActionKind = "raid" | "roster" | "leader" | "ready_check" | "review" | "profile" | "chat" | "none";

type Meta = { category: NotifyCategory; setting: SettingKey; priority: NotifyPriority; action: ActionKind; icon: string };

export const NOTIFY_TYPES = {
  // ── 团员
  signup_submitted:    { category: "application", setting: "application",   priority: "normal",    action: "raid",        icon: "signup" },
  accepted:            { category: "application", setting: "application",   priority: "normal",    action: "raid",        icon: "ok" },
  rejected:            { category: "application", setting: "application",   priority: "normal",    action: "raid",        icon: "no" },
  benched:             { category: "application", setting: "application",   priority: "normal",    action: "roster",      icon: "bench" },
  roster_selected:     { category: "raid",        setting: "roster",        priority: "important", action: "roster",      icon: "star" },
  roster_bench:        { category: "raid",        setting: "roster",        priority: "important", action: "roster",      icon: "bench" },
  roster_not_selected: { category: "raid",        setting: "roster",        priority: "important", action: "roster",      icon: "roster" },
  promoted:            { category: "raid",        setting: "roster",        priority: "important", action: "roster",      icon: "up" },
  roster_changed:      { category: "raid",        setting: "roster",        priority: "normal",    action: "roster",      icon: "roster" },
  removed:             { category: "raid",        setting: "roster",        priority: "important", action: "raid",        icon: "no" },
  rescheduled:         { category: "raid",        setting: "raid_change",   priority: "important", action: "raid",        icon: "clock" },
  info_changed:        { category: "raid",        setting: "raid_change",   priority: "normal",    action: "raid",        icon: "edit" },
  starting_soon:       { category: "raid",        setting: "start_reminder",priority: "urgent",    action: "raid",        icon: "bell" },
  ready_check:         { category: "ready_check", setting: "ready_check",   priority: "urgent",    action: "ready_check", icon: "ready" },
  cancelled:           { category: "raid",        setting: "raid_change",   priority: "important", action: "raid",        icon: "no" },
  raid_ended:          { category: "raid",        setting: "raid_change",   priority: "normal",    action: "raid",        icon: "flag" },
  raid_announcement:   { category: "raid",        setting: "raid_change",   priority: "important", action: "chat",        icon: "info" },
  review_open:         { category: "reputation",  setting: "reputation",    priority: "normal",    action: "review",      icon: "rate" },
  // ── 团长 / 实际指挥 / 副团长
  new_applicant:       { category: "application", setting: "new_applicant", priority: "normal",    action: "leader",      icon: "signup" },
  signup_withdrawn:    { category: "application", setting: "new_applicant", priority: "normal",    action: "leader",      icon: "out" },
  member_left:         { category: "raid",        setting: "new_applicant", priority: "important", action: "leader",      icon: "out" },
  bench_left:          { category: "raid",        setting: "new_applicant", priority: "normal",    action: "leader",      icon: "out" },
  raid_full:           { category: "raid",        setting: "new_applicant", priority: "normal",    action: "leader",      icon: "ok" },
  raid_vacancy:        { category: "raid",        setting: "new_applicant", priority: "normal",    action: "leader",      icon: "gap" },
  leader_starting_soon:{ category: "raid",        setting: "start_reminder",priority: "urgent",    action: "leader",      icon: "bell" },
  ready_check_complete:{ category: "ready_check", setting: "ready_check",   priority: "normal",    action: "ready_check", icon: "ok" },
  ready_check_incomplete:{category: "ready_check",setting: "ready_check",   priority: "important", action: "ready_check", icon: "gap" },
  ready_check_declined:{ category: "ready_check", setting: "ready_check",   priority: "important", action: "ready_check", icon: "no" },
  // ── 信用、系统
  reviews_published:   { category: "reputation",  setting: "reputation",    priority: "normal",    action: "profile",     icon: "rate" },
  review_moderated:    { category: "reputation",  setting: "reputation",    priority: "normal",    action: "profile",     icon: "shield" },
  system:              { category: "system",      setting: "system",        priority: "normal",    action: "none",        icon: "info" },
  // ── 旧类型
  roster_published:    { category: "raid",        setting: "roster",        priority: "important", action: "roster",      icon: "roster" },
  withdrawn:           { category: "application", setting: "new_applicant", priority: "normal",    action: "leader",      icon: "out" },
  review_published:    { category: "reputation",  setting: "reputation",    priority: "normal",    action: "profile",     icon: "rate" },
} as const satisfies Record<string, Meta>;

export type NotifyType = keyof typeof NOTIFY_TYPES;
export const NOTIFY_CATEGORIES: NotifyCategory[] = ["raid", "application", "ready_check", "reputation", "system"];
export const SETTING_KEYS: SettingKey[] = [
  "application", "roster", "raid_change", "new_applicant", "start_reminder", "ready_check", "reputation", "system",
];
export const REMINDER_OFFSETS = [1440, 60, 30, 15, 5] as const;

export type NotifyParams = Record<string, string | number | null | undefined | string[]>;

type Fmt = { time: (iso: string) => string; dur: (min: number) => string; role: (r: string) => string; field: (f: string) => string };
type Tpl = (p: NotifyParams, f: Fmt) => [title: string, body: string];

const q = (p: NotifyParams) => p.raid ?? "";
const extra = (s: unknown, pre = " ") => (s ? `${pre}${s}` : "");

const ZH: Record<NotifyType, Tpl> = {
  signup_submitted: (p) => ["报名成功", `你已成功报名「${q(p)}」，请等待团长审核。`],
  accepted: (p) => ["报名通过", `你的入团申请已通过：「${q(p)}」${extra(p.name, " · ")}`],
  rejected: (p) => ["报名未通过", `你的入团申请未被接受：「${q(p)}」。${extra(p.reason, "")}`.trim()],
  benched: (p) => ["进入替补名单", `你已进入「${q(p)}」的替补名单${p.order ? `（第 ${p.order} 位）` : ""}。`],
  roster_selected: (p) => ["恭喜入选正式名单", `「${q(p)}」已发布正式名单，你已入选${p.group ? `（第 ${p.group} 组）` : ""}。快来查看吧！`],
  roster_bench: (p) => ["名单已发布：你在替补", `「${q(p)}」已发布正式名单，你目前是替补${p.order ? `第 ${p.order} 位` : ""}。`],
  roster_not_selected: (p) => ["名单已发布：本次未入选", `「${q(p)}」已发布正式名单，你这次没有入选。`],
  promoted: (p) => ["替补转正", `你已从替补名单转入「${q(p)}」的正式名单。`],
  roster_changed: (p) => ["名单调整", `你所在团队「${q(p)}」的成员名单发生变更${p.version ? `（第 ${p.version} 版）` : ""}。`],
  removed: (p) => ["已被移出团队", `你已被移出「${q(p)}」，请查看详情。${extra(p.reason, "")}`.trim()],
  rescheduled: (p, f) => ["团队时间变更", `你报名的「${q(p)}」活动时间已调整为 ${p.start_at ? f.time(String(p.start_at)) : "新时间"}。`],
  info_changed: (p, f) => ["团队信息变更", `「${q(p)}」的${(p.fields as string[] | undefined)?.map(f.field).join("、") || "招募要求或分配规则"}发生变更。`],
  starting_soon: (p, f) => ["即将开团", `你参加的「${q(p)}」将在 ${f.dur(Number(p.minutes ?? 30))}后开始。`],
  ready_check: (p) => ["Ready Check", `「${q(p)}」团长发起了就绪确认，请在 ${p.seconds ?? 60} 秒内确认是否准备完毕。`],
  cancelled: (p) => ["团队已取消", `你报名的「${q(p)}」已取消。${extra(p.reason, "")}`.trim()],
  raid_ended: (p) => ["活动已结束", `「${q(p)}」本次团队活动已结束。`],
  raid_announcement: (p) => ["团长公告", `「${q(p)}」：${p.text ?? ""}`],
  review_open: (p) => ["开放评价", `「${q(p)}」已开放评价，快来评价你的队友和团长。`],
  new_applicant: (p, f) => ["新玩家申请", `${p.name ?? "有玩家"}${p.role ? `（${f.role(String(p.role))}）` : ""}申请加入「${q(p)}」。`],
  signup_withdrawn: (p) => ["玩家取消报名", `${p.name ?? "一位玩家"} 取消了「${q(p)}」的报名。`],
  member_left: (p) => ["正式团员退出", `已入选的 ${p.name ?? "成员"} 退出了「${q(p)}」，正式名单少 1 人。`],
  bench_left: (p) => ["替补退出", `替补 ${p.name ?? "成员"} 退出了「${q(p)}」。`],
  raid_full: (p) => ["团队人数已满", `「${q(p)}」正式名单已满（${p.total} 人）。`],
  raid_vacancy: (p) => ["团队有空缺", `「${q(p)}」还有 ${p.open} 个空位（${p.accepted}/${p.total}）。`],
  leader_starting_soon: (p, f) => ["即将开团", `「${q(p)}」将在 ${f.dur(Number(p.minutes ?? 30))}后开始。${Number(p.open) > 0 ? `还有 ${p.open} 个空位。` : "名单已满员。"}`],
  ready_check_complete: (p) => ["Ready Check 已完成", `「${q(p)}」${p.ready} 人全部就绪。`],
  ready_check_incomplete: (p) => ["部分团员尚未确认", `「${q(p)}」就绪确认结束：${p.pending} 人未回应，${p.not_ready ?? 0} 人未就绪。`],
  ready_check_declined: (p) => ["团员拒绝就绪", `${p.name ?? "一位团员"} 在「${q(p)}」的就绪确认中选择了未就绪。`],
  reviews_published: (p) => ["评价结果已公开", `你在「${q(p)}」收到的评价已公开，去信用档案看看。`],
  review_moderated: (p) => ["举报处理结果", String(p.text ?? "你提交的举报已处理。")],
  system: (p) => [String(p.title ?? "系统通知"), String(p.body ?? "")],
  roster_published: (p) => ["名单已发布", String(p.body ?? `「${q(p)}」名单已发布`)],
  withdrawn: (p) => ["玩家撤回报名", String(p.body ?? "")],
  review_published: (p) => ["评价已公开", String(p.body ?? "")],
};

const EN: Record<NotifyType, Tpl> = {
  signup_submitted: (p) => ["Sign-up received", `You signed up for “${q(p)}”. The leader will review it.`],
  accepted: (p) => ["Application accepted", `You're in for “${q(p)}”${extra(p.name, " · ")}.`],
  rejected: (p) => ["Application not accepted", `Your application to “${q(p)}” wasn't accepted.${extra(p.reason)}`],
  benched: (p) => ["Added to the bench", `You're on the bench for “${q(p)}”${p.order ? ` (#${p.order})` : ""}.`],
  roster_selected: (p) => ["You made the roster", `The roster for “${q(p)}” is out and you're in${p.group ? ` (group ${p.group})` : ""}. Take a look!`],
  roster_bench: (p) => ["Roster posted: you're on the bench", `The roster for “${q(p)}” is out. You're bench${p.order ? ` #${p.order}` : ""}.`],
  roster_not_selected: (p) => ["Roster posted: not picked this time", `The roster for “${q(p)}” is out. You weren't picked this time.`],
  promoted: (p) => ["Moved up from the bench", `You've moved from the bench to the roster for “${q(p)}”.`],
  roster_changed: (p) => ["Roster updated", `The roster for “${q(p)}” changed${p.version ? ` (v${p.version})` : ""}.`],
  removed: (p) => ["Removed from the raid", `You were removed from “${q(p)}”. Open it for details.${extra(p.reason)}`],
  rescheduled: (p, f) => ["Raid time changed", `“${q(p)}” now starts ${p.start_at ? f.time(String(p.start_at)) : "at a new time"}.`],
  info_changed: (p, f) => ["Raid details changed", `The leader changed ${(p.fields as string[] | undefined)?.map(f.field).join(", ") || "requirements or loot rules"} for “${q(p)}”.`],
  starting_soon: (p, f) => ["Raid starting soon", `“${q(p)}” starts in ${f.dur(Number(p.minutes ?? 30))}.`],
  ready_check: (p) => ["Ready check", `The leader of “${q(p)}” started a ready check. Answer within ${p.seconds ?? 60} seconds.`],
  cancelled: (p) => ["Raid cancelled", `“${q(p)}” was cancelled.${extra(p.reason)}`],
  raid_ended: (p) => ["Raid finished", `“${q(p)}” has ended.`],
  raid_announcement: (p) => ["Leader announcement", `“${q(p)}”: ${p.text ?? ""}`],
  review_open: (p) => ["Reviews are open", `Rate your teammates and leader from “${q(p)}”.`],
  new_applicant: (p, f) => ["New applicant", `${p.name ?? "A player"}${p.role ? ` (${f.role(String(p.role))})` : ""} applied to “${q(p)}”.`],
  signup_withdrawn: (p) => ["Sign-up withdrawn", `${p.name ?? "A player"} withdrew from “${q(p)}”.`],
  member_left: (p) => ["Roster member left", `${p.name ?? "A member"} left “${q(p)}”. The roster is one short.`],
  bench_left: (p) => ["Bench player left", `${p.name ?? "A bench player"} left “${q(p)}”.`],
  raid_full: (p) => ["Raid is full", `The roster for “${q(p)}” is full (${p.total}).`],
  raid_vacancy: (p) => ["Open spots", `“${q(p)}” has ${p.open} open spot(s) (${p.accepted}/${p.total}).`],
  leader_starting_soon: (p, f) => ["Raid starting soon", `“${q(p)}” starts in ${f.dur(Number(p.minutes ?? 30))}. ${Number(p.open) > 0 ? `${p.open} spot(s) still open.` : "The roster is full."}`],
  ready_check_complete: (p) => ["Ready check complete", `All ${p.ready} players in “${q(p)}” are ready.`],
  ready_check_incomplete: (p) => ["Some players didn't confirm", `Ready check for “${q(p)}” ended: ${p.pending} didn't answer, ${p.not_ready ?? 0} not ready.`],
  ready_check_declined: (p) => ["Player not ready", `${p.name ?? "A player"} answered “not ready” in “${q(p)}”.`],
  reviews_published: (p) => ["Reviews published", `Reviews you received from “${q(p)}” are now public. Check your reputation profile.`],
  review_moderated: (p) => ["Report reviewed", String(p.text_en ?? p.text ?? "Your report was handled.")],
  system: (p) => [String(p.title_en ?? p.title ?? "Notice"), String(p.body_en ?? p.body ?? "")],
  roster_published: (p) => ["Roster posted", String(p.body ?? `The roster for “${q(p)}” is out.`)],
  withdrawn: (p) => ["Sign-up withdrawn", String(p.body ?? "")],
  review_published: (p) => ["Reviews published", String(p.body ?? "")],
};

const FIELDS: Record<string, [string, string]> = {
  title: ["团队名称", "raid name"], description: ["团队简介", "description"], loot: ["装备分配规则", "loot rules"],
  requirements: ["招募要求", "requirements"], quotas: ["团队配置", "raid setup"], rules: ["团规", "rules"],
  location: ["集合地点", "meeting place"], voice: ["语音要求", "voice"], instance: ["副本", "raid"], style: ["打法", "pace"],
};
const ROLES: Record<string, [string, string]> = { tank: ["坦克", "tank"], healer: ["治疗", "healer"], dps: ["DPS", "DPS"] };

export function formatter(locale: NotifyLocale, timeZone?: string): Fmt {
  const zh = locale === "zh-CN";
  return {
    time: (iso) =>
      new Intl.DateTimeFormat(locale, {
        timeZone, month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
        timeZoneName: "short",
      }).format(new Date(iso)),
    dur: (min) =>
      min >= 60
        ? zh ? `${Math.round(min / 60)} 小时` : `${Math.round(min / 60)} hour${min >= 120 ? "s" : ""}`
        : zh ? `${min} 分钟` : `${min} minutes`,
    role: (r) => ROLES[r]?.[zh ? 0 : 1] ?? r,
    field: (f) => FIELDS[f]?.[zh ? 0 : 1] ?? f,
  };
}

export function renderNotification(
  n: { kind: string; params: NotifyParams; title?: string; body?: string },
  locale: NotifyLocale,
  timeZone?: string,
): { title: string; body: string } {
  const tpl = (locale === "en" ? EN : ZH)[n.kind as NotifyType];
  if (!tpl) return { title: n.title ?? "", body: n.body ?? "" };
  const [title, body] = tpl(n.params ?? {}, formatter(locale, timeZone));
  return { title, body };
}

export const metaOf = (kind: string): Meta => (NOTIFY_TYPES as Record<string, Meta>)[kind] ?? NOTIFY_TYPES.system;
