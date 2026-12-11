"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, copyText, toast } from "@/lib/client";
import { lang, tt } from "@/lib/i18n";
import { openWithSystem } from "@/lib/native-open";

/** App 里交给系统打开（网页里照常跳转） */
const sys = (url: string) => (e: React.MouseEvent) => { if (openWithSystem(url)) e.preventDefault(); };

const gcal = (d: string) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** 活动详情：进了名单（或自己是团长）时，把这场团加到日历 */
export function AddToCalendar({ ev, instance }: { ev: { id: string; title: string; gather_at: string; start_at: string }; instance: string }) {
  const start = ev.gather_at < ev.start_at ? ev.gather_at : ev.start_at;
  const end = new Date(new Date(ev.start_at).getTime() + 3 * 3600_000).toISOString();
  const page = typeof window !== "undefined" ? `${window.location.origin}/raids/${ev.id}` : "";
  const ics = `${typeof window !== "undefined" ? window.location.origin : ""}/api/events/${ev.id}/ics?lang=${lang()}`;
  const google = "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: `${ev.title} · ${instance}`, dates: `${gcal(start)}/${gcal(end)}`, details: page,
  });
  return (
    <section className="panel stack">
      <div className="section-title" style={{ margin: 0 }}>{tt("加到日历")}</div>
      <div className="row">
        {/* target=_blank：App 里会交给系统打开，iPhone 上直接弹出「添加到日历」 */}
        <a className="btn btn-sm" href={ics} target="_blank" rel="noopener" onClick={sys(ics)}>{tt("Apple / Outlook 日历")}</a>
        <a className="btn btn-sm" href={google} target="_blank" rel="noopener" onClick={sys(google)}>{tt("Google 日历")}</a>
      </div>
      <p className="small faint"><CalendarHint /></p>
    </section>
  );
}
const CalendarHint = () => (
  <>
    {tt("只加这一场。想让以后进名单的团都自动出现在日历里（改时间、取消也会同步），")}
    <Link href="/me#calendar">{tt("在「我的」里订阅团本日历")}</Link>
  </>
);

/** 「我的」：订阅团本日历（日历 App 每隔一段时间自动拉取） */
export function CalendarSubscribe() {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ token: string }>("/api/calendar/token").then((r) => setToken(r.token)).catch(() => {}); }, []);
  if (!token) return null;
  const host = typeof window !== "undefined" ? window.location.host : "readycheckraids.com";
  const path = `${host}/api/calendar/${token}.ics?lang=${lang()}`;
  const webcal = `webcal://${path}`;
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;
  async function rotate() {
    if (!confirm(tt("更换后，之前订阅的日历会停止更新，需要重新订阅。确定更换吗？"))) return;
    setBusy(true);
    try { const r = await api<{ token: string }>("/api/calendar/token", { body: {} }); setToken(r.token); toast(tt("订阅地址已更换")); }
    catch (e) { toast((e as Error).message); }
    setBusy(false);
  }
  return (
    <section className="panel stack" id="calendar">
      <div>
        <b>{tt("团本日历")}</b>
        <p className="small muted">{tt("订阅一次，之后进了正式名单或替补的团、你带的团都会自动出现在手机日历里，团长改时间或取消也会同步，开打前 30 分钟提醒。")}</p>
      </div>
      <div className="row">
        <a className="btn btn-sm btn-primary" href={webcal} onClick={sys(webcal)}>{tt("iPhone / Mac 日历订阅")}</a>
        <a className="btn btn-sm" href={google} target="_blank" rel="noopener" onClick={sys(google)}>{tt("Google 日历订阅")}</a>
        <button className="btn btn-sm" onClick={async () => { await copyText(`https://${path}`); toast(tt("订阅地址已复制")); }}>{tt("复制订阅地址")}</button>
      </div>
      <p className="small faint">
        {tt("iPhone 日历一般每小时左右更新一次；Google 日历更新较慢，可能要几个小时。订阅地址相当于一把钥匙，别发给别人。")}{" "}
        <button className="linklike small" disabled={busy} onClick={rotate}>{tt("更换地址")}</button>
      </p>
    </section>
  );
}
