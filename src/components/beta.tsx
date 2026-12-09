"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, toast } from "@/lib/client";
import { useSession } from "./session";
import { tt } from "@/lib/i18n";

/** 测试版标识与反馈入口：设置 NEXT_PUBLIC_BETA_LABEL（如「测试版」）后出现 */
export const BETA_LABEL = process.env.NEXT_PUBLIC_BETA_LABEL ?? "";
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "";

export function BetaBadge() {
  if (!BETA_LABEL) return null;
  return <span className="beta-badge" title={APP_VERSION ? tt("版本 {0}", APP_VERSION) : undefined}>{BETA_LABEL}</span>;
}

export function FeedbackButton({ variant = "fab" }: { variant?: "fab" | "rail" }) {
  const session = useSession();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState("bug");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) ref.current?.showModal?.(); }, [open]);
  if (!BETA_LABEL || !session) return null;
  const send = async () => {
    setBusy(true);
    try {
      await api("/api/feedback", { body: { category: cat, body: text, page: path, user_agent: navigator.userAgent.slice(0, 300), app_version: APP_VERSION } });
      toast(tt("收到了，谢谢！")); setText(""); setOpen(false);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <>
      {variant === "rail" ? (
        <button className="rail-btn fb-rail" onClick={() => setOpen(true)} aria-haspopup="dialog" title={tt("反馈")} aria-label={tt("反馈")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 5h14v10H10l-4 4v-4H5Z" /><path d="M12 8v3M12 13.2v.1" strokeLinecap="round" /></svg>
        </button>
      ) : <button className="fb-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">{tt("反馈")}</button>}
      {open && (
        <dialog ref={ref} className="dm-dialog" onClose={() => setOpen(false)} aria-labelledby="fb-h">
          <div className="spread"><h2 id="fb-h">{tt("反馈问题或建议")}</h2><button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>{tt("关闭")}</button></div>
          <div className="row">{[["bug", tt("遇到问题")], ["suggestion", tt("建议")], ["other", tt("其他")]].map(([k, l]) => <button key={k} className="chip" aria-pressed={cat === k} onClick={() => setCat(k)}>{l}</button>)}</div>
          <label className="field"><span>{cat === "bug" ? tt("发生了什么？你当时在做什么？") : tt("想说的话")}</span>
            <textarea className="input" rows={5} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={cat === "bug" ? tt("比如：在团长工具里点「发布名单」后页面没有反应，用的是 iPhone Safari。") : ""} /></label>
          <p className="small faint" style={{ margin: 0 }}>{tt("会一起记下当前页面（{0}）、浏览器和版本号，方便定位问题。", path)}</p>
          <button className="btn btn-primary btn-block" disabled={busy || text.trim().length < 5} onClick={send}>{busy ? tt("提交中…") : tt("提交反馈")}</button>
        </dialog>
      )}
    </>
  );
}
