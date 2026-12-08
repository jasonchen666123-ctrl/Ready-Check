"use client";
import { useSearchParams } from "next/navigation";
import { Logo } from "@/components/nav";
import { Suspense, useState } from "react";
import { tt } from "@/lib/i18n";

export default function BetaAccess() {
  return <Suspense><Gate /></Suspense>;
}

function Gate() {
  const next = useSearchParams().get("next");
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const r = await fetch("/api/beta-access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    setBusy(false);
    if (!r.ok) { setErr(tt("访问码不对，请向发给你链接的人确认。")); return; }
    window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/raids";
  };
  return (
    <div className="auth-wrap stack">
      <header className="auth-head"><Logo /><h1>{tt("Ready Check 测试版")}</h1><p className="muted">{tt("这是内部测试版本，请输入发给你的访问码。")}</p></header>
      <form className="panel stack" onSubmit={go}>
        {err && <div className="notice bad" role="alert">{err}</div>}
        <label className="field"><span>{tt("访问码")}</span><input className="input" autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <button className="btn btn-primary btn-block" disabled={busy || !code.trim()}>{busy ? tt("验证中…") : tt("进入测试版")}</button>
      </form>
      <p className="small faint">{tt("测试期间数据可能会被清空。遇到问题请点页面右下角的「反馈」。")}</p>
    </div>
  );
}
