"use client";
import { useState } from "react";
import { api, toast } from "@/lib/client";
import { tt } from "@/lib/i18n";

/** 「我的」页底部：注销账号（输入 DELETE 确认，不可恢复） */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await api("/api/me/account", { method: "DELETE", body: { confirm: text.trim() } });
      await api("/api/auth/logout", { method: "POST" }).catch(() => {});
      toast(tt("账号已注销"));
      window.location.href = "/raids";
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  }
  if (!open)
    return (
      <button type="button" className="btn btn-sm btn-ghost btn-danger" onClick={() => setOpen(true)}>{tt("注销账号")}</button>
    );
  return (
    <section className="panel stack">
      <b>{tt("注销账号")}</b>
      <p className="small">{tt("注销后会删除你的登录账号、邮箱或手机号、角色、战网绑定、通知设置和推送设备，无法恢复。你以前参加过的团和收到的评价会保留，但名字会显示为「已注销玩家」，不再和任何人关联。")}</p>
      <label className="small">{tt("输入 DELETE 确认")}</label>
      <input value={text} onChange={(e) => setText(e.target.value)} autoCapitalize="characters" autoComplete="off" placeholder="DELETE" />
      <div className="row">
        <button type="button" className="btn btn-sm btn-danger" disabled={busy || text.trim() !== "DELETE"} onClick={go}>{tt("永久注销")}</button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => { setOpen(false); setText(""); }}>{tt("取消")}</button>
      </div>
    </section>
  );
}
