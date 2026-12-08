"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { toast } from "@/lib/client";
import { ErrorBox } from "@/components/ui";
import { tt } from "@/lib/i18n";

export default function UpdatePasswordPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError(tt("密码至少 8 位"));
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    if (error) return setError(error.message);
    toast(tt("密码已更新"));
    window.location.href = "/me";
  }
  return (
    <div style={{ maxWidth: 420, margin: "24px auto" }} className="stack">
      <header><h1>{tt("设置新密码")}</h1></header>
      <ErrorBox error={error} />
      <form className="panel stack" onSubmit={submit}>
        <label className="field"><span>{tt("新密码")}</span><input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="btn btn-primary btn-block">{tt("保存新密码")}</button>
      </form>
    </div>
  );
}
