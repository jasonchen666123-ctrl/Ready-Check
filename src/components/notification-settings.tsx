"use client";
import { LANGS } from "@/lib/i18n";
import { notifyLocaleOf } from "@/lib/notify-templates";
import { useEffect, useState } from "react";
import { api, toast } from "@/lib/client";
import { useNotify } from "./notifications";
import { REMINDER_OFFSETS, SETTING_KEYS } from "@/lib/notify-templates";
import { tr, tt } from "@/lib/i18n";
import { enableNativePush, isIosApp, nativePushState } from "@/lib/native-push";

const TXT = tr({
  "zh-CN": {
    title: "通知设置", sub: "关闭某一类后不再推送、弹窗或响铃，但站内消息中心照样保留这些通知。",
    keys: { application: "报名审核通知", roster: "团队名单通知", raid_change: "团队变更通知", new_applicant: "新玩家报名通知（团长）", start_reminder: "开团时间提醒", ready_check: "Ready Check 提醒", reputation: "信用评价通知", system: "系统通知" },
    remind: "开团前提醒", remindHint: "对你已入选或替补的团生效，改期后自动重排。",
    offs: { 1440: "24 小时", 60: "1 小时", 30: "30 分钟", 15: "15 分钟", 5: "5 分钟" } as Record<number, string>,
    push: "手机 / 浏览器推送", pushHint: "关闭 App 或切到其他应用时也能收到。需要设备授权。",
    pushOff: "服务器还没有配置推送，目前只有站内通知。", pushDenied: "这台设备拒绝了通知权限，请在系统或浏览器设置里允许后再试。",
    pushUnsupported: "这个浏览器不支持推送。iPhone 需要先把网站「添加到主屏幕」再打开。", pushOn: "这台设备已开启推送", pushEnable: "在这台设备开启推送",
    sound: "消息提示音", quiet: "免打扰时段", quietHint: "这段时间不推送、不弹窗、不响铃（按你的时区）。", from: "从", to: "到",
    lang: "通知语言", saved: "已保存",
  },
  en: {
    title: "Notification settings", sub: "Turning a type off stops push, pop-ups and sounds for it. It still shows in your notification center.",
    keys: { application: "Application updates", roster: "Roster updates", raid_change: "Raid changes", new_applicant: "New applicants (leaders)", start_reminder: "Start reminders", ready_check: "Ready check alerts", reputation: "Reputation", system: "System notices" },
    remind: "Remind me before start", remindHint: "For raids you're on the roster or bench for. Rescheduling updates them automatically.",
    offs: { 1440: "24 hours", 60: "1 hour", 30: "30 min", 15: "15 min", 5: "5 min" } as Record<number, string>,
    push: "Phone / browser push", pushHint: "Get alerts when the app is closed. Needs permission on this device.",
    pushOff: "Push isn't set up on the server yet; you'll get in-app notifications only.", pushDenied: "This device blocked notifications. Allow them in system or browser settings and try again.",
    pushUnsupported: "This browser doesn't support push. On iPhone, add the site to your Home Screen first.", pushOn: "Push is on for this device", pushEnable: "Turn on push for this device",
    sound: "Notification sound", quiet: "Quiet hours", quietHint: "No push, pop-ups or sounds during this time (your time zone).", from: "From", to: "To",
    lang: "Notification language", saved: "Saved",
  },
});

function b64(s: string) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function NotificationSettings() {
  const { settings, setSettings, locale } = useNotify();
  const x = locale === "en" ? TXT.en : TXT["zh-CN"];
  const [cfg, setCfg] = useState<{ web: { available: boolean; public_key: string | null }; ios?: { available: boolean } } | null>(null);
  const native = typeof window !== "undefined" && isIosApp();
  const [device, setDevice] = useState<"on" | "off" | "denied" | "unsupported">("off");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/api/push/config").then(setCfg).catch(() => {});
    // iOS App 用苹果推送，不走网页推送
    if (isIosApp()) { nativePushState().then((s) => setDevice(s === "unsupported" ? "off" : s)).catch(() => {}); return; }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setDevice("unsupported"); return; }
    if (Notification.permission === "denied") { setDevice("denied"); return; }
    navigator.serviceWorker.getRegistration("/sw.js").then((r) => r?.pushManager.getSubscription()).then((s) => setDevice(s ? "on" : "off")).catch(() => {});
  }, []);

  if (!settings) return null;
  const save = async (patch: Record<string, unknown>) => {
    const prev = settings;
    setSettings({ ...settings, ...patch });
    try { setSettings(await api("/api/me/notification-settings", { method: "PUT", body: patch })); }
    catch (e) { setSettings(prev); toast((e as Error).message, true); }
  };

  /** 只有用户点按钮、浏览器弹出授权并同意后才订阅；不会在未授权时发送系统推送 */
  const enablePush = async () => {
    if (native) {
      setBusy(true);
      try { const r = await enableNativePush(); setDevice(r === "unsupported" ? "off" : r); if (r === "on") await save({ push_enabled: true }); }
      catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
      return;
    }
    if (!cfg?.web.available || !cfg.web.public_key) return;
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setDevice(perm === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(cfg.web.public_key) }));
      const j = sub.toJSON();
      await api("/api/me/push-subscriptions", { body: { platform: "web", endpoint: j.endpoint, keys: j.keys, user_agent: navigator.userAgent.slice(0, 300) } });
      setDevice("on");
      await save({ push_enabled: true });
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const disablePush = async () => {
    if (native) { await save({ push_enabled: false }); return; }
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await api("/api/me/push-subscriptions", { method: "DELETE", body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
      setDevice("off");
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };

  const offs: number[] = settings.reminder_offsets ?? [];
  const Sw = ({ k, label }: { k: string; label: string }) => (
    <label className="switch-row"><span>{label}</span><input type="checkbox" className="switch" role="switch" checked={!!settings[k]} onChange={(e) => save({ [k]: e.target.checked })} /></label>
  );
  return (
    <section className="panel stack" aria-labelledby="nset">
      <div><h2 id="nset">{x.title}</h2><p className="small muted">{x.sub}</p></div>
      <div>{SETTING_KEYS.map((k) => <Sw key={k} k={k} label={x.keys[k]} />)}</div>

      <div className="field">
        <span>{x.remind}</span>
        <div className="row">
          {REMINDER_OFFSETS.map((o) => (
            <button key={o} type="button" className="chip" aria-pressed={offs.includes(o)}
              onClick={() => save({ reminder_offsets: offs.includes(o) ? offs.filter((v) => v !== o) : [...offs, o] })}>{x.offs[o]}</button>
          ))}
        </div>
        <small>{x.remindHint}</small>
      </div>

      <div className="field">
        <span>{x.push}</span>
        <small>{x.pushHint}</small>
        {!(native ? cfg?.ios?.available : cfg?.web.available) ? <p className="small muted">{x.pushOff}</p>
          : device === "unsupported" ? <p className="small muted">{x.pushUnsupported}</p>
          : device === "denied" ? <p className="small" style={{ color: "var(--warn)" }}>{x.pushDenied}</p>
          : device === "on" ? (
            <div className="row"><span className="tag tag-open">{x.pushOn}</span><button className="btn btn-sm" disabled={busy} onClick={disablePush}>×</button></div>
          ) : <button className="btn btn-sm" disabled={busy} onClick={enablePush}>{x.pushEnable}</button>}
        {(native ? cfg?.ios?.available : cfg?.web.available) && device === "on" && <Sw k="push_enabled" label={x.push} />}
      </div>

      <div>
        <Sw k="sound" label={x.sound} />
        <Sw k="quiet_enabled" label={x.quiet} />
        {settings.quiet_enabled && (
          <div className="row" style={{ paddingBottom: 8 }}>
            <label className="field"><span>{x.from}</span><input className="input" type="time" value={settings.quiet_start} onChange={(e) => save({ quiet_start: e.target.value })} /></label>
            <label className="field"><span>{x.to}</span><input className="input" type="time" value={settings.quiet_end} onChange={(e) => save({ quiet_end: e.target.value })} /></label>
            <small className="faint">{x.quietHint} {settings.timezone}</small>
          </div>
        )}
      </div>

      <label className="field"><span>{x.lang}</span>
        <select className="input" value={settings.locale} onChange={(e) => save({ locale: e.target.value })}>
          {LANGS.map((l) => <option key={l.id} value={notifyLocaleOf(l.id)}>{l.label}</option>)}
        </select>
      </label>
    </section>
  );
}
