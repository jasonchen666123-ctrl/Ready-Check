import { tl, type Lang } from "./i18n";

/**
 * 通知类型表与各语言文案（英文单独写；简体原文同时是其他语言的翻译键）。服务端（推送、站内消息回退文案）与客户端（消息中心按设备语言、时区渲染）共用。
 * 文案只引用通知里保存的参数，时间统一存 ISO（UTC），显示时再换算成接收者的时区。
 */
export type NotifyLocale = "zh-CN" | "en" | "zh-TW" | "ko" | "de" | "fr" | "es";
export const NOTIFY_LOCALES: NotifyLocale[] = ["zh-CN", "en", "zh-TW", "ko", "de", "fr", "es"];
/** 界面语言 ↔ 通知语言（只有简体中文写法不同） */
export const notifyLocaleOf = (l: Lang): NotifyLocale => (l === "zh" ? "zh-CN" : l);
export const langOfNotify = (n: NotifyLocale): Lang => (n === "zh-CN" ? "zh" : n);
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

/** 简体原文；其他语言（繁體、韩、德、法、西）按同一句话查词典 */
const LOCAL = (L: Lang): Record<NotifyType, Tpl> => {
  const T = (zh: string, ...a: unknown[]) => tl(L, zh, ...a);
  const sp = L === "zh" || L === "zh-TW" ? "" : " ";
  const why = (r: unknown) => (r ? `${sp}${r}` : "");
  return {
    signup_submitted: (p) => [T("报名成功"), T("你已成功报名「{0}」，请等待团长审核。", q(p))],
    accepted: (p) => [T("报名通过"), T("你的入团申请已通过：「{0}」", q(p)) + extra(p.name, " · ")],
    rejected: (p) => [T("报名未通过"), T("你的入团申请未被接受：「{0}」。", q(p)) + why(p.reason)],
    benched: (p) => [T("进入替补名单"), p.order ? T("你已进入「{0}」的替补名单（第 {1} 位）。", q(p), p.order) : T("你已进入「{0}」的替补名单。", q(p))],
    roster_selected: (p) => [T("恭喜入选正式名单"), p.group ? T("「{0}」已发布正式名单，你已入选（第 {1} 组）。快来查看吧！", q(p), p.group) : T("「{0}」已发布正式名单，你已入选。快来查看吧！", q(p))],
    roster_bench: (p) => [T("名单已发布：你在替补"), p.order ? T("「{0}」已发布正式名单，你目前是替补第 {1} 位。", q(p), p.order) : T("「{0}」已发布正式名单，你目前是替补。", q(p))],
    roster_not_selected: (p) => [T("名单已发布：本次未入选"), T("「{0}」已发布正式名单，你这次没有入选。", q(p))],
    promoted: (p) => [T("替补转正"), T("你已从替补名单转入「{0}」的正式名单。", q(p))],
    roster_changed: (p) => [T("名单调整"), p.version ? T("你所在团队「{0}」的成员名单发生变更（第 {1} 版）。", q(p), p.version) : T("你所在团队「{0}」的成员名单发生变更。", q(p))],
    removed: (p) => [T("已被移出团队"), T("你已被移出「{0}」，请查看详情。", q(p)) + why(p.reason)],
    rescheduled: (p, f) => [T("团队时间变更"), T("你报名的「{0}」活动时间已调整为 {1}。", q(p), p.start_at ? f.time(String(p.start_at)) : T("新时间"))],
    info_changed: (p, f) => [T("团队信息变更"), T("「{0}」的{1}发生变更。", q(p), (p.fields as string[] | undefined)?.map(f.field).join(T("、")) || T("招募要求或分配规则"))],
    starting_soon: (p, f) => [T("即将开团"), T("你参加的「{0}」将在 {1}后开始。", q(p), f.dur(Number(p.minutes ?? 30)))],
    ready_check: (p) => ["Ready Check", T("「{0}」团长发起了就绪确认，请在 {1} 秒内确认是否准备完毕。", q(p), p.seconds ?? 60)],
    cancelled: (p) => [T("团队已取消"), T("你报名的「{0}」已取消。", q(p)) + why(p.reason)],
    raid_ended: (p) => [T("活动已结束"), T("「{0}」本次团队活动已结束。", q(p))],
    raid_announcement: (p) => [T("团长公告"), T("「{0}」：{1}", q(p), p.text ?? "")],
    review_open: (p) => [T("开放评价"), T("「{0}」已开放评价，快来评价你的队友和团长。", q(p))],
    new_applicant: (p, f) => [T("新玩家申请"), p.role ? T("{0}（{1}）申请加入「{2}」。", p.name ?? T("有玩家"), f.role(String(p.role)), q(p)) : T("{0}申请加入「{1}」。", p.name ?? T("有玩家"), q(p))],
    signup_withdrawn: (p) => [T("玩家取消报名"), T("{0} 取消了「{1}」的报名。", p.name ?? T("一位玩家"), q(p))],
    member_left: (p) => [T("正式团员退出"), T("已入选的 {0} 退出了「{1}」，正式名单少 1 人。", p.name ?? T("成员"), q(p))],
    bench_left: (p) => [T("替补退出"), T("替补 {0} 退出了「{1}」。", p.name ?? T("成员"), q(p))],
    raid_full: (p) => [T("团队人数已满"), T("「{0}」正式名单已满（{1} 人）。", q(p), p.total)],
    raid_vacancy: (p) => [T("团队有空缺"), T("「{0}」还有 {1} 个空位（{2}/{3}）。", q(p), p.open, p.accepted, p.total)],
    leader_starting_soon: (p, f) => [T("即将开团"), T("「{0}」将在 {1}后开始。", q(p), f.dur(Number(p.minutes ?? 30))) + sp + (Number(p.open) > 0 ? T("还有 {0} 个空位。", p.open) : T("名单已满员。"))],
    ready_check_complete: (p) => [T("Ready Check 已完成"), T("「{0}」{1} 人全部就绪。", q(p), p.ready)],
    ready_check_incomplete: (p) => [T("部分团员尚未确认"), T("「{0}」就绪确认结束：{1} 人未回应，{2} 人未就绪。", q(p), p.pending, p.not_ready ?? 0)],
    ready_check_declined: (p) => [T("团员拒绝就绪"), T("{0} 在「{1}」的就绪确认中选择了未就绪。", p.name ?? T("一位团员"), q(p))],
    reviews_published: (p) => [T("评价结果已公开"), T("你在「{0}」收到的评价已公开，去信用档案看看。", q(p))],
    review_moderated: (p) => [T("举报处理结果"), String((L !== "zh" && L !== "zh-TW" ? p.text_en : null) ?? p.text ?? T("你提交的举报已处理。"))],
    system: (p) => [String((L !== "zh" && L !== "zh-TW" ? p.title_en : null) ?? p.title ?? T("系统通知")), String((L !== "zh" && L !== "zh-TW" ? p.body_en : null) ?? p.body ?? "")],
    roster_published: (p) => [T("名单已发布"), String(p.body ?? T("「{0}」名单已发布", q(p)))],
    withdrawn: (p) => [T("玩家撤回报名"), String(p.body ?? "")],
    review_published: (p) => [T("评价已公开"), String(p.body ?? "")],
  };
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
  const L = langOfNotify(locale);
  const zh = L !== "en";
  return {
    time: (iso) =>
      new Intl.DateTimeFormat(locale, {
        timeZone, month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
        timeZoneName: "short",
      }).format(new Date(iso)),
    dur: (min) =>
      min >= 60
        ? zh ? tl(L, "{0} 小时", Math.round(min / 60)) : `${Math.round(min / 60)} hour${min >= 120 ? "s" : ""}`
        : zh ? tl(L, "{0} 分钟", min) : `${min} minutes`,
    role: (r) => (zh ? (ROLES[r] ? tl(L, ROLES[r][0]) : r) : ROLES[r]?.[1] ?? r),
    field: (f) => (zh ? (FIELDS[f] ? tl(L, FIELDS[f][0]) : f) : FIELDS[f]?.[1] ?? f),
  };
}

export function renderNotification(
  n: { kind: string; params: NotifyParams; title?: string; body?: string },
  locale: NotifyLocale,
  timeZone?: string,
): { title: string; body: string } {
  const tpl = (locale === "en" ? EN : LOCAL(langOfNotify(locale)))[n.kind as NotifyType];
  if (!tpl) return { title: n.title ?? "", body: n.body ?? "" };
  const [title, body] = tpl(n.params ?? {}, formatter(locale, timeZone));
  return { title, body };
}

export const metaOf = (kind: string): Meta => (NOTIFY_TYPES as Record<string, Meta>)[kind] ?? NOTIFY_TYPES.system;
