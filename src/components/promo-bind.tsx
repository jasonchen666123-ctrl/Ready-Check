"use client";
import { useEffect, useState } from "react";
import { api, toast } from "@/lib/client";
import { tt } from "@/lib/i18n";
import { normalizePromo } from "@/lib/promo";

/** 「我的」页：注册 7 天内还能补填推广码（填过或超时就不显示） */
export function PromoBind() {
  const [st, setSt] = useState<{ code: string | null; canBind: boolean } | null>(null);
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api("/api/me/promo").then(setSt).catch(() => {}); }, []);
  if (!st?.canBind) return null;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const c = normalizePromo(v);
    if (!c) return setErr(tt("推广码格式不对"));
    setBusy(true); setErr(null);
    try { await api("/api/me/promo", { body: { code: c } }); toast(tt("推广码已填写")); setSt({ code: c, canBind: false }); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <form className="panel stack" onSubmit={save} noValidate>
      <div><b>{tt("填写推广码")}</b><p className="small muted">{tt("有人推荐你来的话，注册后 7 天内可以补填他的推广码，只能填一次。")}</p></div>
      <div className="row">
        <input className={`input promo-input${err ? " bad" : ""}`} style={{ flex: 1 }} maxLength={20} autoCapitalize="characters" autoComplete="off" spellCheck={false}
          aria-label={tt("推广码")} value={v} onChange={(e) => setV(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} />
        <button className="btn" disabled={busy || v.length < 3}>{tt("提交")}</button>
      </div>
      {err && <p className="small" style={{ color: "var(--bad)" }}>{err}</p>}
    </form>
  );
}
