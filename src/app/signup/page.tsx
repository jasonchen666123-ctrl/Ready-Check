"use client";
import Link from "next/link";
import { Logo } from "@/components/nav";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useDictionary } from "@/lib/client";
import { useAuthMode } from "@/components/session";
import { ErrorBox } from "@/components/ui";
import { CodeField, PhoneField, authError, passwordProblem, toE164, useCooldown } from "@/components/auth-fields";

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/my/characters");
const mask = (p: string, dial: string) => { const n = p.slice(dial.length + 1); return `+${dial} ${n.slice(0, 3)}****${n.slice(-4)}`; };

export default function SignupPage() {
  return <Suspense><Signup /></Suspense>;
}

function Signup() {
  const mode = useAuthMode();
  const search = useSearchParams();
  const next = safeNext(search.get("next"));
  const dict = useDictionary();
  const [tab, setTab] = useState<"email" | "phone">(search.get("via") === "phone" ? "phone" : "email");
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [dial, setDial] = useState("86");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [mailSent, setMailSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touchedPhone, setTouchedPhone] = useState(false);
  const cd = useCooldown(60);

  if (mode === "demo")
    return <div className="empty"><p>本地演示模式不开放注册，请用演示身份登录。</p><Link className="btn btn-primary" href="/login">去登录</Link></div>;

  const meta = { display_name: name.trim(), region_id: region };
  const common = () => {
    if (name.trim().length < 2) return "昵称至少 2 个字";
    if (!region) return "请选择大区";
    return null;
  };
  const e164 = toE164(dial, phone);
  const strength = [password.length >= 8, /[A-Za-z]/.test(password) && /\d/.test(password), password.length >= 12 && /[^A-Za-z0-9]/.test(password)];

  async function signupEmail(e: React.FormEvent) {
    e.preventDefault();
    const bad = common() ?? passwordProblem(password);
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const { data, error } = await supabaseBrowser().auth.signUp({
      email: email.trim(), password,
      options: { data: meta, emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    setBusy(false);
    if (error) return setError(authError(error.message));
    // 邮箱已注册时 Supabase 为防探测不报错，只返回空 identities
    if (data.user && data.user.identities?.length === 0) return setError("这个邮箱已经注册过，请直接登录。");
    setMailSent(true);
    setCode("");
    cd.start();
  }

  async function resendMail() {
    setBusy(true);
    const { error } = await supabaseBrowser().auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}` } });
    setBusy(false);
    if (error) return setError(authError(error.message));
    cd.start();
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setTouchedPhone(true);
    const bad = common() ?? (e164 ? null : "手机号格式不对，请检查区号和号码。");
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOtp({ phone: e164!, options: { shouldCreateUser: true, data: meta } });
    setBusy(false);
    if (error) return setError(authError(error.message));
    setCodeSentTo(e164);
    setCode("");
    cd.start();
  }

  /** 邮箱验证码：注册邮件里同时有 6 位验证码和验证链接，任选其一 */
  async function verifyEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError("请输入 6 位验证码");
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.verifyOtp({ email: email.trim(), token: code, type: "email" });
    if (error) { setBusy(false); return setError(authError(error.message)); }
    window.location.href = next;
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError("请输入 6 位验证码");
    setBusy(true); setError(null);
    const { error } = await supabaseBrowser().auth.verifyOtp({ phone: codeSentTo!, token: code, type: "sms" });
    if (error) { setBusy(false); return setError(authError(error.message)); }
    window.location.href = next;
  }

  if (mailSent)
    return (
      <div className="auth-wrap stack">
        <header className="auth-head"><Logo /><h1>查收验证邮件</h1><p className="muted">我们已向 <b>{email}</b> 发送了 6 位验证码。输入验证码就完成注册，也可以直接点邮件里的链接。</p></header>
        <ErrorBox error={error} />
        <form className="panel stack" onSubmit={verifyEmail}>
          <CodeField value={code} onChange={setCode} />
          <button className="btn btn-primary btn-block" disabled={busy || code.length !== 6}>{busy ? "验证中…" : "完成注册"}</button>
        </form>
        <div className="panel stack">
          <p className="small muted">验证码 10 分钟内有效。没收到？看看垃圾邮件文件夹，或重新发送。</p>
          <button className="btn" disabled={busy || cd.left > 0} onClick={resendMail}>{cd.left ? `${cd.left} 秒后可重新发送` : "重新发送验证邮件"}</button>
          <button className="btn btn-ghost" onClick={() => { setMailSent(false); setError(null); }}>换一个邮箱</button>
        </div>
      </div>
    );

  const regions = dict?.regions ?? [];
  const shared = (
    <>
      <label className="field"><span>昵称</span><input className="input" required minLength={2} maxLength={40} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} /><small>会显示在团长和队友看到的信用主页上</small></label>
      <label className="field"><span>大区</span>
        <select className="input" required value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="" disabled>{dict ? "选择你玩的大区" : "正在加载大区…（一直没有就刷新页面）"}</option>
          {regions.map((r) => <option key={r.id} value={r.id}>{r.name_zh}（{r.id.toUpperCase()}）</option>)}
        </select>
        <small>大厅只显示这个大区的团，之后可以在「我的」里更换</small>
      </label>
    </>
  );

  return (
    <div className="auth-wrap stack">
      <header className="auth-head"><Logo /><h1>注册</h1><p className="muted">用邮箱或手机号注册，验证后就能报名和建团。</p></header>
      <div className="auth-tabs" role="tablist" aria-label="注册方式">
        <button role="tab" aria-selected={tab === "email"} onClick={() => { setTab("email"); setError(null); }}>邮箱注册</button>
        <button role="tab" aria-selected={tab === "phone"} onClick={() => { setTab("phone"); setError(null); }}>手机号注册</button>
      </div>
      <ErrorBox error={error} />

      {tab === "email" ? (
        <form className="panel stack" onSubmit={signupEmail} noValidate>
          {shared}
          <label className="field"><span>邮箱</span><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <div className="field">
            <span>密码</span>
            <div className="pw-wrap">
              <input className="input" type={showPw ? "text" : "password"} autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="pw-hint" />
              <button type="button" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw}>{showPw ? "隐藏" : "显示"}</button>
            </div>
            <div className="pw-meter" aria-hidden="true">{strength.map((on, i) => <i key={i} className={on ? "on" : ""} />)}</div>
            <small id="pw-hint">至少 8 位，同时包含字母和数字</small>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "注册中…" : "注册并发送验证码"}</button>
          <p className="small muted">已有账号？<Link href={`/login?next=${encodeURIComponent(next)}`} style={{ color: "var(--gold)" }}>登录</Link></p>
        </form>
      ) : !codeSentTo ? (
        <form className="panel stack" onSubmit={sendCode} noValidate>
          {shared}
          <PhoneField dial={dial} phone={phone} onDial={setDial} onPhone={setPhone} invalid={touchedPhone && !!phone && !e164} />
          <button className="btn btn-primary btn-block" disabled={busy || cd.left > 0}>{busy ? "发送中…" : cd.left ? `${cd.left} 秒后可重新获取` : "获取验证码"}</button>
          <p className="small faint">手机号注册不需要密码，每次用短信验证码登录。短信可能产生运营商费用。</p>
          <p className="small muted">已有账号？<Link href={`/login?next=${encodeURIComponent(next)}&via=phone`} style={{ color: "var(--gold)" }}>登录</Link></p>
        </form>
      ) : (
        <form className="panel stack" onSubmit={verify}>
          <p className="small muted">验证码已发送到 <b>{mask(codeSentTo, dial)}</b>，10 分钟内有效。</p>
          <div className="code-row">
            <CodeField value={code} onChange={setCode} />
            <button type="button" className="btn" disabled={busy || cd.left > 0} onClick={() => sendCode()}>{cd.left ? `${cd.left}s` : "重新发送"}</button>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy || code.length !== 6}>{busy ? "验证中…" : "完成注册"}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setCodeSentTo(null); setError(null); }}>换一个手机号</button>
        </form>
      )}
    </div>
  );
}
