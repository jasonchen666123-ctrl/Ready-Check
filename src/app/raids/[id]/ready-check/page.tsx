"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { api, lookup, useDictionary } from "@/lib/client";
import { Empty, ErrorBox } from "@/components/ui";
import { useSession } from "@/components/session";
import { InstanceIcon, useNotify } from "@/components/notifications";
import { nm, tr, tt } from "@/lib/i18n";

const TX = tr({
  "zh-CN": { title: "就绪确认", back: "返回团队", start: "发起就绪确认", dur: "确认时长", s: (n: number) => tt("{0} 秒", n), cancel: "取消确认",
    ready: "已就绪", notReady: "未就绪", pending: "未回应", left: (n: number) => tt("剩余 {0} 秒", n), none: "还没有发起过就绪确认。",
    wait: "等待团长发起就绪确认。", window: "开打前 2 小时内或活动进行中才能发起。", st: { open: "进行中", completed: "已完成", expired: "已超时", cancelled: "已取消" } as Record<string, string>,
    you: "你", login: "登录后查看。", summary: (r: number, n: number, p: number) => tt("就绪 {0} · 未就绪 {1} · 未回应 {2}", r, n, p) },
  en: { title: "Ready check", back: "Back to raid", start: "Start ready check", dur: "Time to answer", s: (n: number) => `${n}s`, cancel: "Cancel check",
    ready: "Ready", notReady: "Not ready", pending: "No answer", left: (n: number) => `${n}s left`, none: "No ready check yet.",
    wait: "Waiting for the leader to start a ready check.", window: "You can start one within 2 hours of the start time or while the raid is running.",
    st: { open: "In progress", completed: "Completed", expired: "Timed out", cancelled: "Cancelled" } as Record<string, string>,
    you: "you", login: "Log in to view.", summary: (r: number, n: number, p: number) => `Ready ${r} · Not ready ${n} · No answer ${p}` },
});

export default function ReadyCheckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const session = useSession();
  const { locale } = useNotify();
  const x = locale === "en" ? TX.en : TX["zh-CN"];
  const L = lookup(useDictionary());
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [seconds, setSeconds] = useState(60);

  const load = useCallback(() => api(`/api/events/${id}/ready-check`).then((r) => { setD(r); setSkew(Date.parse(r.server_now) - Date.now()); setErr(null); }).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { if (session) load(); }, [session, load]);
  // 实时：SSE 推来的进度；进行中时再每 5 秒兜底刷新
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail?.event_id === id) load(); };
    window.addEventListener("rc:ready-check", on);
    return () => window.removeEventListener("rc:ready-check", on);
  }, [id, load]);
  const open = d?.check?.status === "open";
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), 500), p = setInterval(load, 5000);
    return () => { clearInterval(t); clearInterval(p); };
  }, [open, load]);
  const left = open ? Math.max(0, Math.round((Date.parse(d.check.expires_at) - (now + skew)) / 1000)) : 0;
  useEffect(() => { if (open && left === 0) load(); }, [open, left, load]);

  if (!session) return <Empty action={<Link className="btn btn-primary" href={`/login?next=/raids/${id}/ready-check`}>{tt("登录")}</Link>}>{x.login}</Empty>;
  const act = (p: Promise<unknown>) => p.then(load).catch((e) => setErr(e.message));
  const inst = d?.event?.instance_id ? L.inst[d.event.instance_id] : null;
  const cnt = (k: string) => d?.responses?.filter((r: any) => r.response === k).length ?? 0;

  return (
    <>
      <header className="page-head">
        <div className="row" style={{ gap: 12 }}>
          {d?.event?.instance_id && <InstanceIcon id={d.event.instance_id} name={locale === "en" ? inst?.name_en : nm(inst)} />}
          <div><h1>{x.title}</h1><p>{d?.event?.title}</p></div>
        </div>
        <Link className="btn btn-sm" href={`/raids/${id}`}>{x.back}</Link>
      </header>
      <ErrorBox error={err} />
      {d && (
        <div className="stack">
          {d.check ? (
            <section className="panel stack" aria-live="polite">
              <div className="spread">
                <b>{x.st[d.check.status]}</b>
                {open && <span className="num" style={{ fontSize: 28, color: "var(--gold)" }}>{x.left(left)}</span>}
              </div>
              <p className="small muted">{x.summary(cnt("ready"), cnt("not_ready"), cnt("pending"))}</p>
              {open && d.me && (
                <div className="rc-ans">
                  <button className="btn btn-primary" aria-pressed={d.me.response === "ready"} onClick={() => act(api(`/api/ready-checks/${d.check.id}/respond`, { body: { response: "ready" } }))}>{x.ready}</button>
                  <button className="btn" aria-pressed={d.me.response === "not_ready"} onClick={() => act(api(`/api/ready-checks/${d.check.id}/respond`, { body: { response: "not_ready" } }))}>{x.notReady}</button>
                </div>
              )}
              <div className="rc-board">
                {d.responses.map((r: any, i: number) => (
                  <div key={i} className={`rc-row ${r.response} ${r.is_me ? "me" : ""}`}>
                    <span style={{ color: r.response === "ready" ? "var(--ok)" : r.response === "not_ready" ? "var(--bad)" : "var(--faint)" }} aria-hidden="true">
                      {r.response === "ready" ? "✓" : r.response === "not_ready" ? "✕" : "…"}
                    </span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}{r.is_me ? ` (${x.you})` : ""}</span>
                    <span className="small faint">{r.response === "ready" ? x.ready : r.response === "not_ready" ? x.notReady : x.pending}</span>
                  </div>
                ))}
              </div>
              {open && d.is_manager && <button className="btn btn-ghost btn-sm" onClick={() => act(api(`/api/ready-checks/${d.check.id}/cancel`, { method: "POST" }))}>{x.cancel}</button>}
            </section>
          ) : <p className="muted">{d.is_manager ? x.none : x.wait}</p>}

          {d.is_manager && !open && (
            <section className="panel stack">
              <div className="field">
                <span>{x.dur}</span>
                <div className="row">{[30, 60, 90, 120].map((s) => <button key={s} className="chip" aria-pressed={seconds === s} onClick={() => setSeconds(s)}>{x.s(s)}</button>)}</div>
              </div>
              <button className="btn btn-primary" disabled={!d.can_start} onClick={() => act(api(`/api/events/${id}/ready-check`, { body: { seconds } }))}>{x.start}</button>
              {!d.can_start && <p className="small muted">{x.window}</p>}
            </section>
          )}
        </div>
      )}
    </>
  );
}
