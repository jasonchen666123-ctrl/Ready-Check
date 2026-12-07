"use client";
import Link from "next/link";
import { Logo } from "@/components/nav";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { ErrorBox } from "@/components/ui";
import { CodeField, PhoneField, authError, toE164, useCooldown } from "@/components/auth-fields";

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/raids");

export function LoginForm({ mode, demoUsers }: { mode: "supabase" | "demo"; demoUsers: { id: string; displayName: string; role: string }[] }) {
  const search = useSearchParams();
  const next = safeNext(search.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(search.get("error"));
  const [tab, setTab] = useState<"email" | "phone">(search.get("via") === "phone" ? "phone" : "email");
  const [dial, setDial] = useState("86");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [emailWay, setEmailWay] = useState<"password" | "code">("password");
  const [mailSentTo, setMailSentTo] = useState<string | null>(null);
  const cd = useCooldown(60);
  const e164 = toE164(dial, phone);

  /** 手机号登录：只给已注册的号码发验证码（不会顺手创建新账号） */
  async function sendCode() {
    if (!e164) return setError("手机号格式不对，请检查区号和号码。");
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ phone: e164, options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) return setError(authError(error.message));
    setSentTo(e164); cd.start();
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.verifyOtp({ phone: sentTo!, token: code, type: "sms" });
    if (error) { setBusy(false); return setError(authError(error.message)); }
    window.location.href = next;
  }

  /** 邮箱验证码登录：只给已注册的邮箱发码（不会顺手创建新账号） */
  async function sendMailCode() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("请填写正确的邮箱");
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) return setError(authError(error.message));
    setMailSentTo(email.trim()); setCode(""); cd.start();
  }
  async function verifyMail(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.verifyOtp({ email: mailSentTo!, token: code, type: "email" });
    if (error) { setBusy(false); return setError(authError(error.message)); }
    window.location.href = next;
  }

  async function demo(id: string) {
    setBusy(true);
    try {
      await api("/api/auth/demo", { body: { userId: id } });
      window.location.href = next;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message === "Invalid login credentials" ? "邮箱或密码不正确" : authError(error.message));
      setBusy(false);
      return;
    }
    window.location.href = next;
  }

  return (
    <div style={{ maxWidth: 420, margin: "24px auto" }} className="stack">
      <header className="auth-head"><Logo /><h1>登录 Ready Check</h1><p className="muted">Find raids. Sign up. Build your roster.</p></header>
      <ErrorBox error={error} />
      {mode === "demo" ? (
        <div className="panel stack">
          <p className="small muted">本地演示模式：选择一个演示身份登录。配置 Supabase 后这里会换成邮箱登录。</p>
          {demoUsers.map((u) => (
            <button key={u.id} className="btn btn-block" disabled={busy} onClick={() => demo(u.id)} style={{ justifyContent: "space-between" }}>
              <span>{u.displayName}</span><span className="muted small">{u.role}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
        <div className="auth-tabs" role="tablist" aria-label="登录方式">
          <button role="tab" aria-selected={tab === "email"} onClick={() => { setTab("email"); setError(null); }}>邮箱登录</button>
          <button role="tab" aria-selected={tab === "phone"} onClick={() => { setTab("phone"); setError(null); }}>手机号登录</button>
        </div>
        {tab === "phone" ? (
          <form className="panel stack" onSubmit={verify}>
            <PhoneField dial={dial} phone={phone} onDial={(v) => { setDial(v); setSentTo(null); }} onPhone={(v) => { setPhone(v); setSentTo(null); }} invalid={!!phone && !e164 && phone.length > 6} />
            <div className="code-row">
              <CodeField value={code} onChange={setCode} />
              <button type="button" className="btn" disabled={busy || cd.left > 0 || !e164} onClick={sendCode}>{cd.left ? `${cd.left}s` : sentTo ? "重新发送" : "获取验证码"}</button>
            </div>
            <button className="btn btn-primary btn-block" disabled={busy || !sentTo || code.length !== 6}>{busy ? "登录中…" : "登录"}</button>
            <div className="spread small"><span className="faint">没有账号会提示先注册</span><Link href={`/signup?next=${encodeURIComponent(next)}&via=phone`} style={{ color: "var(--gold)" }}>手机号注册</Link></div>
          </form>
        ) : (
        <div className="stack" style={{ gap: 10 }}>
        <div className="chips" role="group" aria-label="邮箱登录方式">
          <button type="button" className="chip" aria-pressed={emailWay === "password"} onClick={() => { setEmailWay("password"); setError(null); }}>密码登录</button>
          <button type="button" className="chip" aria-pressed={emailWay === "code"} onClick={() => { setEmailWay("code"); setError(null); }}>验证码登录</button>
        </div>
        {emailWay === "password" ? (
        <form className="panel stack" onSubmit={submit}>
          <label className="field"><span>邮箱</span><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>密码</span><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "登录中…" : "登录"}</button>
          <div className="spread small">
            <Link href="/forgot-password" className="muted">忘记密码</Link>
            <Link href={`/signup?next=${encodeURIComponent(next)}`} style={{ color: "var(--gold)" }}>注册新账号</Link>
          </div>
        </form>
        ) : (
        <form className="panel stack" onSubmit={verifyMail}>
          <label className="field"><span>邮箱</span><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => { setEmail(e.target.value); setMailSentTo(null); }} /></label>
          <div className="code-row">
            <CodeField value={code} onChange={setCode} />
            <button type="button" className="btn" disabled={busy || cd.left > 0 || !email.trim()} onClick={sendMailCode}>{cd.left ? `${cd.left}s` : mailSentTo ? "重新发送" : "获取验证码"}</button>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy || !mailSentTo || code.length !== 6}>{busy ? "登录中…" : "登录"}</button>
          <div className="spread small"><span className="faint">验证码 10 分钟内有效</span><Link href={`/signup?next=${encodeURIComponent(next)}`} style={{ color: "var(--gold)" }}>注册新账号</Link></div>
        </form>
        )}
        </div>
        )}
        </>
      )}
    </div>
  );
}
