"use client";
import Link from "next/link";
import { useState } from "react";
import { api, toast } from "@/lib/client";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { Empty } from "@/components/ui";
import { useAuthMode, useSession } from "@/components/session";
import { RegionChooser } from "@/components/region";
import { PromoBind } from "@/components/promo-bind";
import { WebLink } from "@/components/web-link";
import { DeleteAccount } from "@/components/delete-account";
import { CalendarSubscribe } from "@/components/calendar";
import { ReputationPrivacy, ReviewTasks } from "@/components/reputation-settings";
import { NotificationSettings } from "@/components/notification-settings";
import { DmSettings } from "@/components/dm";
import { APP_VERSION } from "@/components/beta";
import { CharactersSection } from "@/components/characters";
import { tt } from "@/lib/i18n";

export default function MePage() {
  const session = useSession();
  const mode = useAuthMode();
  const [busy, setBusy] = useState(false);

  if (!session)
    return (
      <div className="stack">
      <Empty action={<div className="row"><Link className="btn btn-primary" href="/login">{tt("登录")}</Link><Link className="btn" href="/signup">{tt("注册")}</Link></div>}>{tt("登录后可以保存角色、报名和建团。手机和电脑可以同时登录同一个账号。")}</Empty>
      <div id="region" className="panel"><RegionChooser /></div>
      </div>
    );

  async function logout() {
    setBusy(true);
    await api("/api/auth/logout", { method: "POST" });
    window.location.href = "/raids";
  }
  async function resend() {
    const { error } = await supabaseBrowser().auth.resend({
      type: "signup", email: session!.email!, options: { emailRedirectTo: `${location.origin}/auth/callback?next=/me` },
    });
    toast(error ? error.message : tt("验证邮件已发送"), !!error);
  }

  return (
    <>
      <header className="page-head"><div><h1>{tt("我的")}</h1><p className="sub">{tt("账号、角色、大区、通知和隐私。")}</p></div></header>
      <div className="stack">
        <section className="panel spread">
          <div>
            <b>{session.displayName}</b>
            <p className="small muted">{session.email ?? (session as { phone?: string | null }).phone ?? tt("演示账号")}</p>
          </div>
          <div className="row">
            {mode === "demo" && <Link className="btn btn-sm btn-ghost" href="/login">{tt("切换演示账号")}</Link>}
            <button className="btn btn-sm" disabled={busy} onClick={logout}>{tt("退出登录")}</button>
          </div>
        </section>
        {!session.emailVerified && (
          <div className="notice">{tt("邮箱还没有验证，验证后才能建团。")}<button className="btn btn-sm" style={{ marginLeft: 8 }} onClick={resend}>{tt("重新发送验证邮件")}</button></div>
        )}
        <CharactersSection />
        <CalendarSubscribe />
        <PromoBind />
        <ReviewTasks />
        <div className="panel list">
          <Link href={`/players/${session.id}`} className="spread"><span>{tt("我的信用主页")}</span><span className="muted">{tt("查看")}</span></Link>
          <Link href="/my/events" className="spread"><span>{tt("我的活动")}</span><span className="muted">{tt("查看")}</span></Link>
          <Link href="/leader/raids/new" className="spread"><span>{tt("建团")}</span><span className="muted">{session.emailVerified ? tt("新建") : tt("需验证账号")}</span></Link>
          <WebLink />
          {mode === "supabase" && <Link href="/update-password" className="spread"><span>{tt("修改密码")}</span><span className="muted">{tt("设置")}</span></Link>}
          {session.isAdmin && <Link href="/admin/monitor" className="spread"><span>{tt("运行数据")}</span><span className="muted">{tt("管理员")}</span></Link>}
          {session.isAdmin && <Link href="/admin/promo" className="spread"><span>{tt("推广码")}</span><span className="muted">{tt("管理员")}</span></Link>}
          {session.isAdmin && <Link href="/admin" className="spread"><span>{tt("举报与评价审核")}</span><span className="muted">{tt("管理员")}</span></Link>}
        </div>
        <div id="region" className="panel"><RegionChooser /></div>
        <NotificationSettings />
        <DmSettings />
        <ReputationPrivacy />
        <p className="small faint">{tt("退出登录只会退出这台设备，其他设备上的登录保持不变。")}</p>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <Link className="small muted" href="/privacy">{tt("隐私政策")}</Link>
          <DeleteAccount />
        </div>
      </div>
      {APP_VERSION && <p className="small faint" style={{ textAlign: "center", marginTop: 24 }}>Ready Check {APP_VERSION}</p>}
    </>
  );
}
