"use client";
import Link from "next/link";
import { RaidIcon } from "./art";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, lookup, useDictionary } from "@/lib/client";
import { useSession } from "./session";
import {
  metaOf, renderNotification, notifyLocaleOf, NOTIFY_CATEGORIES, type NotifyCategory, type NotifyLocale, type NotifyParams,
} from "@/lib/notify-templates";
import { nm, tr, tt } from "@/lib/i18n";
import { lang } from "@/lib/i18n";

/* ═════════════════════════ 文案（中英） ═════════════════════════ */
const UI = tr({
  "zh-CN": {
    title: "消息", sub: "报名、名单、开团提醒、就绪确认和评价都会在这里。", all: "全部", raid: "团队通知", application: "报名审核",
    ready_check: "就绪确认", reputation: "信用评价", system: "系统通知", unreadOnly: "只看未读", markAll: "全部标为已读",
    markRead: "标为已读", del: "删除", more: "加载更多", empty: "这里还没有消息。", emptyUnread: "没有未读消息。", seeAll: "查看全部消息",
    login: "登录后查看消息。", bell: "消息通知", unread: (n: number) => tt("{0} 条未读", n), now: "刚刚",
    state: { cancelled: "团队已取消", completed: "活动已结束", deleted: "团队已删除，无法打开", unavailable: "团队已不可访问", no_access: "你已不是该团的管理者，将打开团队详情", closed: "评价已截止，将打开团队详情", ok: "" },
    ready: "已就绪", notReady: "未就绪", left: (s: number) => tt("剩余 {0} 秒", s), view: "查看", later: "知道了", expired: "确认已结束",
    open: "打开",
  },
  en: {
    title: "Notifications", sub: "Sign-ups, rosters, start reminders, ready checks and reviews show up here.", all: "All", raid: "Raid",
    application: "Applications", ready_check: "Ready check", reputation: "Reputation", system: "System", unreadOnly: "Unread only",
    markAll: "Mark all read", markRead: "Mark read", del: "Delete", more: "Load more", empty: "Nothing here yet.", emptyUnread: "No unread notifications.",
    seeAll: "See all notifications", login: "Log in to see notifications.", bell: "Notifications", unread: (n: number) => `${n} unread`, now: "just now",
    state: { cancelled: "Raid cancelled", completed: "Raid finished", deleted: "Raid deleted, can't open", unavailable: "Raid is no longer available", no_access: "You no longer manage this raid; opening raid details", closed: "Reviews have closed; opening raid details", ok: "" },
    ready: "Ready", notReady: "Not ready", left: (s: number) => `${s}s left`, view: "View", later: "Got it", expired: "Ready check ended",
    open: "Open",
  },
});
export type Item = {
  id: string; kind: string; category: NotifyCategory; priority: string; params: NotifyParams; title: string; body: string;
  event_id: string | null; instance_id: string | null; read: boolean; created_at: string;
  target: { state: keyof (typeof UI)["en"]["state"]; url: string | null };
};
type Counts = { total: number; by_category: Record<NotifyCategory, number> };
type Settings = Record<string, any>;

/* ═════════════════════════ 全局状态：未读数、实时连接、弹窗 ═════════════════════════ */
type Ctx = {
  unread: Counts; locale: NotifyLocale; t: (typeof UI)["en"]; settings: Settings | null;
  setSettings: (s: Settings) => void; setUnread: (c: Counts) => void; feed: Item | null; render: (n: Item) => { title: string; body: string };
  dmUnread: number; refreshDm: () => void;
};
const NotifyCtx = createContext<Ctx | null>(null);
export const useNotify = () => useContext(NotifyCtx)!;

const zero = (): Counts => ({ total: 0, by_category: Object.fromEntries(NOTIFY_CATEGORIES.map((c) => [c, 0])) as Counts["by_category"] });

function inQuiet(s: Settings | null) {
  if (!s?.quiet_enabled) return false;
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: s.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const m = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  const c = m(f), a = m(s.quiet_start), b = m(s.quiet_end);
  return a === b ? false : a < b ? c >= a && c < b : c >= a || c < b;
}

function beep() {
  try {
    const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, ac.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.35);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.4);
  } catch { /* 浏览器不允许自动播放时忽略 */ }
}

/** 两个时区名在冬令时和夏令时的时差都一样，就当作同一个时区（比如 America/Vancouver 和 America/Cambridge_Bay） */
function sameOffset(a: string, b: string) {
  try {
    const off = (tz: string, d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(d).find((x) => x.type === "timeZoneName")?.value;
    const y = new Date().getFullYear();
    return [new Date(y, 0, 15), new Date(y, 6, 15)].every((d) => off(a, d) === off(b, d));
  } catch { return false; }
}

export function NotificationProvider({ initialUnread, children }: { initialUnread: number; children: ReactNode }) {
  const session = useSession();
  const [unread, setUnread] = useState<Counts>(() => ({ ...zero(), total: initialUnread }));
  const [settings, setSettings] = useState<Settings | null>(null);
  const [feed, setFeed] = useState<Item | null>(null);
  const [dmUnread, setDmUnread] = useState(0);
  const refreshDm = useCallback(() => { api<{ unread_total: number }>("/api/dm/conversations").then((r) => setDmUnread(r.unread_total)).catch(() => {}); }, []);
  const [banner, setBanner] = useState<Item | null>(null);
  const [urgent, setUrgent] = useState<Item | null>(null);
  // 默认中文（与站内其他页面一致）；玩家可在通知设置里切换为 English
  // 通知中心跟随界面语言；推送和邮件提醒用通知设置里的语言
  const locale: NotifyLocale = notifyLocaleOf(lang());
  const t = locale === "en" ? UI.en : UI["zh-CN"];
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const render = useCallback((n: Item) => renderNotification(n, locale), [locale]);

  useEffect(() => {
    if (!session) return;
    api<Settings>("/api/me/notification-settings").then((s) => {
      setSettings(s);
      // 记住设备时区，推送文案和免打扰按玩家所在时区计算
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && s.timezone !== tz && !sameOffset(s.timezone, tz)) api("/api/me/notification-settings", { method: "PUT", body: { timezone: tz } }).then(setSettings).catch(() => {});
    }).catch(() => {});
  }, [session]);

  // 实时连接：SSE；失败时退回 30 秒轮询
  useEffect(() => {
    if (!session) return;
    refreshDm();
    let es: EventSource | null = null, poll: ReturnType<typeof setInterval> | null = null, failures = 0;
    const startPoll = () => {
      if (poll) return;
      poll = setInterval(() => api<Counts>("/api/notifications/unread").then(setUnread).catch(() => {}), 30_000);
    };
    const onItem = (item: Item) => {
      setFeed(item);
      const s = settingsRef.current, key = metaOf(item.kind).setting;
      const popup = !s || (s[key] !== false && !inQuiet(s));
      if (!popup) return;
      if (s?.sound !== false) beep();
      if (item.priority === "urgent") setUrgent(item);
      else if (item.priority === "important") setBanner(item);
    };
    try {
      es = new EventSource(`/api/notifications/stream?locale=${locale}`);
      es.addEventListener("unread", (e) => { failures = 0; setUnread(JSON.parse((e as MessageEvent).data)); });
      es.addEventListener("notification", (e) => { const d = JSON.parse((e as MessageEvent).data); setUnread(d.unread); onItem(d.item); });
      // 私聊 / 群聊：交给聊天页面实时显示；未读数从服务器重新取（多设备已读也会同步过来）
      es.addEventListener("dm", (e) => { window.dispatchEvent(new CustomEvent("rc:dm", { detail: JSON.parse((e as MessageEvent).data) })); refreshDm(); });
      es.addEventListener("dm_read", () => refreshDm());
      es.addEventListener("ready_check", (e) => window.dispatchEvent(new CustomEvent("rc:ready-check", { detail: JSON.parse((e as MessageEvent).data) })));
      es.onerror = () => { if (++failures >= 3) { es?.close(); startPoll(); } };
    } catch { startPoll(); }
    const vis = () => { if (document.visibilityState === "visible") api<Counts>("/api/notifications/unread").then(setUnread).catch(() => {}); };
    document.addEventListener("visibilitychange", vis);
    return () => { es?.close(); if (poll) clearInterval(poll); document.removeEventListener("visibilitychange", vis); };
  }, [session, locale, refreshDm]);

  useEffect(() => { if (!banner) return; const id = setTimeout(() => setBanner(null), 6000); return () => clearTimeout(id); }, [banner]);

  const value = useMemo(() => ({ unread, setUnread, locale, t, settings, setSettings, feed, render, dmUnread, refreshDm }), [unread, locale, t, settings, feed, render, dmUnread, refreshDm]);
  return (
    <NotifyCtx.Provider value={value}>
      {children}
      {banner && <Banner item={banner} onClose={() => setBanner(null)} />}
      {urgent && <UrgentDialog item={urgent} onClose={() => setUrgent(null)} />}
    </NotifyCtx.Provider>
  );
}

/* ═════════════════════════ 图标 ═════════════════════════ */
const P: Record<string, ReactNode> = {
  signup: <path d="M5 4h10l4 4v12H5zM9 12h6M12 9v6" />, ok: <path d="m5 12 5 5L19 7" />, no: <path d="M6 6l12 12M18 6 6 18" />,
  bench: <path d="M4 14h16M6 14v5M18 14v5M7 10h10" />, star: <path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />,
  roster: <path d="M5 5h14v14H5zM9 9h6M9 13h6M9 17h3" />, up: <path d="M12 19V5M6 11l6-6 6 6" />, clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  edit: <path d="M5 19h4L19 9l-4-4L5 15zM13 7l4 4" />, bell: <path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />,
  ready: <><circle cx="12" cy="12" r="8" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>, flag: <path d="M6 21V4l11 4-11 4" />,
  rate: <path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />, out: <path d="M10 5H5v14h5M14 8l4 4-4 4M18 12H9" />,
  gap: <><circle cx="12" cy="12" r="8" strokeDasharray="3 3" /><path d="M12 9v6M9 12h6" /></>, shield: <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />,
  info: <><circle cx="12" cy="12" r="8" /><path d="M12 11v5M12 8h.01" /></>,
};
const TONE: Record<string, string> = { urgent: "var(--bad)", important: "var(--gold)", normal: "var(--muted)" };
export function TypeIcon({ kind, priority }: { kind: string; priority: string }) {
  return (
    <span className="ntype" style={{ color: TONE[priority] ?? TONE.normal }} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{P[metaOf(kind).icon] ?? P.info}</svg>
    </span>
  );
}

/** 副本图标：与找团列表同一套团本图标 */
export function InstanceIcon({ id, name }: { id: string; name?: string }) {
  return <span title={name} aria-hidden="true" style={{ display: "inline-flex" }}><RaidIcon instanceId={id} className="tiny" /></span>;
}

function ago(iso: string, locale: NotifyLocale, now: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return now;
  const rf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (s < 3600) return rf.format(-Math.round(s / 60), "minute");
  if (s < 86400) return rf.format(-Math.round(s / 3600), "hour");
  if (s < 7 * 86400) return rf.format(-Math.round(s / 86400), "day");
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(iso));
}

/* ═════════════════════════ 消息卡片 ═════════════════════════ */
export function NotificationCard({ item, compact, onChange }: { item: Item; compact?: boolean; onChange?: (patch: Partial<Item> | null) => void }) {
  const { t, locale, render, setUnread } = useNotify();
  const router = useRouter();
  const dict = useDictionary();
  const L = lookup(dict);
  const inst = item.instance_id ? L.inst[item.instance_id] : null;
  const { title, body } = render(item);
  const [note, setNote] = useState<string | null>(null);
  const read = async () => {
    if (item.read) return;
    onChange?.({ read: true });
    const r = await api("/api/notifications/read", { body: { ids: [item.id] } }).catch(() => null);
    if (r?.unread) setUnread(r.unread);
  };
  const open = async () => {
    await read();
    const { state, url } = item.target;
    if (!url) { setNote(t.state[state] || t.state.unavailable); return; }
    if (state !== "ok" && t.state[state]) setNote(t.state[state]);
    router.push(url);
  };
  const remove = async () => {
    onChange?.(null);
    const r = await api(`/api/notifications/${item.id}`, { method: "DELETE" }).catch(() => null);
    if (r?.unread) setUnread(r.unread);
  };
  return (
    <article className={`ncard ${item.read ? "" : "unread"} p-${item.priority} ${compact ? "compact" : ""}`}>
      <button type="button" className="nmain" onClick={open} aria-label={`${title}. ${body}`}>
        <TypeIcon kind={item.kind} priority={item.priority} />
        <span className="nbody">
          <span className="ntitle"><b>{title}</b>{!item.read && <i className="ndot" aria-label={tt("未读")} />}</span>
          <span className="ntext">{body}</span>
          <span className="nmeta">
            {item.instance_id && <InstanceIcon id={item.instance_id} name={locale === "en" ? inst?.name_en : nm(inst)} />}
            {item.params.raid && <span className="nraid">{String(item.params.raid)}</span>}
            <time dateTime={item.created_at} title={new Date(item.created_at).toLocaleString(locale)}>{ago(item.created_at, locale, t.now)}</time>
            {item.target.state !== "ok" && <span className="tag tag-quiet">{t.state[item.target.state]}</span>}
          </span>
          {note && <span className="small" role="status" style={{ color: "var(--warn)" }}>{note}</span>}
        </span>
      </button>
      {!compact && (
        <span className="nacts">
          {!item.read && <button type="button" className="btn btn-ghost btn-sm" onClick={read}>{t.markRead}</button>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={remove} aria-label={`${t.del}: ${title}`}>{t.del}</button>
        </span>
      )}
    </article>
  );
}

/* ═════════════════════════ 铃铛：桌面下拉预览，手机进独立页面 ═════════════════════════ */
export function NotificationBell({ active, variant = "tab" }: { active: boolean; variant?: "tab" | "top" }) {
  const { unread, t, feed } = useNotify();
  const session = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const { locale, setUnread } = useNotify();
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api(`/api/notifications?limit=6&locale=${locale}`).then((r) => { setItems(r.items); setUnread(r.unread); }).catch(() => setItems([])), [locale, setUnread]);
  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => { if (open && feed) setItems((l) => (l ? [feed, ...l.filter((x) => x.id !== feed.id)].slice(0, 6) : l)); }, [feed, open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const n = unread.total;
  const click = (e: React.MouseEvent) => {
    if (!session || !window.matchMedia("(min-width: 721px)").matches) return; // 手机：直接进消息页
    e.preventDefault();
    setOpen((o) => !o);
  };
  return (
    <div className={`bell-wrap ${variant}`} ref={box}>
      <Link href="/notifications" onClick={click} className={variant === "top" ? "bellb" : undefined} aria-current={active ? "page" : undefined} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${t.bell}${n ? tt("，{0}", t.unread(n)) : ""}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
        {variant === "tab" && <span>{t.title}</span>}
        {n > 0 && <span className={`${variant === "top" ? "bdg" : "dot"} num`}>{n > 99 ? "99+" : n}</span>}
      </Link>
      {open && (
        <div className="bell-pop panel" role="dialog" aria-label={t.bell}>
          <div className="spread" style={{ marginBottom: 8 }}>
            <b>{t.title}</b>
            {n > 0 && <button className="btn btn-ghost btn-sm" onClick={async () => { const r = await api("/api/notifications/read", { body: { all: true } }); setUnread(r.unread); setItems((l) => l?.map((x) => ({ ...x, read: true })) ?? l); }}>{t.markAll}</button>}
          </div>
          {items === null ? <p className="small muted">…</p> : items.length === 0 ? <p className="small muted">{t.empty}</p> :
            <div className="nlist">{items.map((it) => <NotificationCard key={it.id} item={it} compact onChange={(p) => setItems((l) => l && (p ? l.map((x) => (x.id === it.id ? { ...x, ...p } : x)) : l.filter((x) => x.id !== it.id)))} />)}</div>}
          <button className="btn btn-block btn-sm" style={{ marginTop: 10 }} onClick={() => { setOpen(false); router.push("/notifications"); }}>{t.seeAll}</button>
        </div>
      )}
    </div>
  );
}

/* ═════════════════════════ 重要通知横幅、紧急弹窗 ═════════════════════════ */
function Banner({ item, onClose }: { item: Item; onClose: () => void }) {
  const { render, t } = useNotify();
  const router = useRouter();
  const { title, body } = render(item);
  return (
    <div className="nbanner" role="status" aria-live="polite">
      <TypeIcon kind={item.kind} priority={item.priority} />
      <div style={{ minWidth: 0, flex: 1 }}><b>{title}</b><p className="small muted">{body}</p></div>
      {item.target.url && <button className="btn btn-sm" onClick={() => { onClose(); router.push(item.target.url!); }}>{t.view}</button>}
      <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tt("关闭")}>×</button>
    </div>
  );
}

function UrgentDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const { render, t, setUnread } = useNotify();
  const router = useRouter();
  const { title, body } = render(item);
  const isRC = item.kind === "ready_check" && item.params.check_id;
  const expires = item.params.expires_at ? Date.parse(String(item.params.expires_at)) : 0;
  const [left, setLeft] = useState(() => Math.max(0, Math.round((expires - Date.now()) / 1000)));
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal?.(); }, []);
  useEffect(() => {
    if (!isRC) return;
    const id = setInterval(() => setLeft(Math.max(0, Math.round((expires - Date.now()) / 1000))), 500);
    return () => clearInterval(id);
  }, [isRC, expires]);
  const markRead = () => api("/api/notifications/read", { body: { ids: [item.id] } }).then((r) => setUnread(r.unread)).catch(() => {});
  const answer = async (response: "ready" | "not_ready") => {
    try {
      await api(`/api/ready-checks/${item.params.check_id}/respond`, { body: { response } });
      markRead();
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <dialog ref={ref} className="nurgent" onClose={onClose} aria-labelledby="nurgent-t">
      <div className="row" style={{ gap: 10 }}><TypeIcon kind={item.kind} priority="urgent" /><h2 id="nurgent-t">{title}</h2></div>
      <p style={{ margin: "10px 0 6px" }}>{body}</p>
      {isRC && <p className="num" style={{ fontSize: 28, color: left ? "var(--gold)" : "var(--faint)" }} aria-live="polite">{left ? t.left(left) : t.expired}</p>}
      {err && <p className="small" style={{ color: "var(--bad)" }}>{err}</p>}
      <div className="row" style={{ marginTop: 14 }}>
        {isRC && left > 0 ? (
          <>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => answer("ready")}>{t.ready}</button>
            <button className="btn" style={{ flex: 1 }} onClick={() => answer("not_ready")}>{t.notReady}</button>
          </>
        ) : (
          item.target.url && <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => { markRead(); onClose(); router.push(item.target.url!); }}>{t.view}</button>
        )}
        <button className="btn btn-ghost" onClick={onClose}>{t.later}</button>
      </div>
    </dialog>
  );
}
