"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { ErrorBox } from "@/components/ui";
import { tt } from "@/lib/i18n";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/auth/callback?next=/update-password`,
    });
    if (error) setError(error.message);
    else setSent(true);
  }
  return (
    <div style={{ maxWidth: 420, margin: "24px auto" }} className="stack">
      <header><h1>{tt("重置密码")}</h1><p className="muted">{tt("输入注册邮箱，我们会发送重置链接。")}</p></header>
      <ErrorBox error={error} />
      {sent ? <div className="notice ok">{tt("如果该邮箱已注册，你会收到一封重置邮件。")}</div> : (
        <form className="panel stack" onSubmit={submit}>
          <label className="field"><span>{tt("邮箱")}</span><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <button className="btn btn-primary btn-block">{tt("发送重置链接")}</button>
        </form>
      )}
    </div>
  );
}
