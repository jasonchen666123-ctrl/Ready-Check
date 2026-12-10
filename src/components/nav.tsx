"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { RegionBadge } from "./region";
import { NotificationBell, useNotify } from "./notifications";
import { BetaBadge, FeedbackButton } from "./beta";
import { useSession } from "./session";
import { startNativePush } from "@/lib/native-push";
import { LOGO_URI } from "@/lib/art-data";
import { lang, setLang, LANGS, type Lang } from "@/lib/i18n";
import { notifyLocaleOf } from "@/lib/notify-templates";
import { tr, tt } from "@/lib/i18n";

const I = {
  find: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>,
  mine: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>,
  chat: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 5h14v10H10l-4 4v-4H5Z" /><path d="M9 9h6M9 12h4" /></svg>,
  me: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="4" /><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>,
  back: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>,
};

/** 底部标签栏的几个首页：在这些页面不显示返回键 */
const ROOTS = ["/", "/raids", "/my/events", "/chats", "/notifications", "/me"];
/** 直接打开某个页面（没有上一页）时，返回键回到它所属的那个首页 */
function parentOf(path: string) {
  if (path.startsWith("/leader") || path.startsWith("/my/events")) return "/my/events";
  if (path.startsWith("/my/") || path.startsWith("/admin") || path.startsWith("/update-password")) return "/me";
  if (path.startsWith("/messages")) return "/notifications";
  if (path.startsWith("/chats")) return "/chats";
  return "/raids";
}
// 这次打开 App 之后有没有在站内跳转过：有就真的“返回上一页”，没有就回所属首页
let movedInApp = false;

/** 返回键（App 风格）：有上一页就回上一页 */
export function BackButton({ className }: { className: string }) {
  const path = usePathname();
  const router = useRouter();
  const first = useRef(path);
  useEffect(() => { if (path !== first.current) movedInApp = true; }, [path]);
  if (ROOTS.includes(path)) return null;
  return (
    <button type="button" className={className} aria-label={tt("返回")} title={tt("返回")}
      onClick={() => (movedInApp && window.history.length > 1 ? router.back() : router.push(parentOf(path)))}>
      {I.back}
    </button>
  );
}

const ITEMS = tr([
  { href: "/raids", label: "找团", icon: I.find, match: ["/raids"] },
  { href: "/my/events", label: "我的活动", icon: I.mine, match: ["/my/events", "/leader"] },
  { href: "/chats", label: "聊天", icon: I.chat, match: ["/chats"] },
  { href: "/notifications", label: "消息", icon: null, match: ["/notifications", "/messages"] },
  { href: "/me", label: "我的", icon: I.me, match: ["/me", "/my/characters", "/login", "/signup", "/admin"] },
]);

/** 语言菜单：每种语言用它自己的写法显示；选了写 cookie 并刷新页面 */
export function LangSwitch({ className = "" }: { className?: string }) {
  // 菜单上的简短标记（每种语言自己的写法，不翻译）
  const SHORT: Record<Lang, string> = { en: "EN", zh: "简", "zh-TW": "繁", ko: "한", de: "DE", fr: "FR", es: "ES" };
  const cur = lang();
  const session = useSession();
  const go = async (to: Lang) => {
    if (to === cur) return;
    // 登录用户顺便把推送和邮件提醒的语言也改过去（失败不影响切换）
    if (session) {
      await fetch("/api/me/notification-settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ locale: notifyLocaleOf(to) }) }).catch(() => {});
    }
    setLang(to);
  };
  return (
    <label className={`lang-sw ${className}`} title="Language / 语言">
      <span aria-hidden>{SHORT[cur]}</span>
      <select value={cur} onChange={(e) => go(e.target.value as Lang)} aria-label="Language / 语言">
        {LANGS.map((l) => <option key={l.id} value={l.id} lang={l.intl}>{l.label}</option>)}
      </select>
    </label>
  );
}

export function Logo() {
  return <span className="logo-mark"><img src={LOGO_URI} alt="" width={120} height={120} /></span>;
}

/** 与演示版一致：桌面顶部导航（铃铛在右），手机顶部品牌条 + 底部 5 项标签栏 */
export function Nav() {
  const path = usePathname();
  const session = useSession();
  const navRouter = useRouter();
  // iOS App：登录后开启系统推送，点通知打开对应页面
  useEffect(() => { if (session) startNativePush((u) => navRouter.push(u)); }, [session, navRouter]);
  const { dmUnread } = useNotify();
  const isActive = (m: string[]) => m.some((x) => path === x || path.startsWith(x + "/"));
  const badge = (href: string) => href === "/chats" && dmUnread > 0 ? <span className="nbd num">{dmUnread > 99 ? "99+" : dmUnread}</span> : null;
  return (
    <>
      <header className="top">
        <BackButton className="top-back" />
        <Link href="/raids" className="logo" aria-label={tt("Ready Check 首页")}>
          <Logo />
          <span><b>Ready Check <BetaBadge /></b><small>{tt("魔兽无限组团助手")}</small></span>
        </Link>
        <nav className="tnav" aria-label={tt("主导航")}>
          {ITEMS.filter((it) => it.icon).map((it) => (
            <Link key={it.href} href={it.href} prefetch={false} aria-current={isActive(it.match) ? "page" : undefined}>
              {it.label}{badge(it.href)}
            </Link>
          ))}
        </nav>
        <div className="me">
          <NotificationBell variant="top" active={isActive(["/notifications", "/messages"])} />
          <LangSwitch />
          <RegionBadge compact />
          {session ? (
            <Link href="/me" prefetch={false} className="me-link"><i aria-hidden>{session.displayName.slice(0, 1)}</i><span>{session.displayName}</span></Link>
          ) : (
            <Link href="/login" className="btn btn-sm">{tt("登录")}</Link>
          )}
        </div>
      </header>
      {/* 折叠屏 / 横屏：右侧两组竖排按钮（上：大区、语言、消息；下：主导航和头像），代替顶栏和底部标签栏 */}
      <aside className="rail" aria-label={tt("主导航")}>
        <div className="rail-g rail-tools">
          <RegionBadge compact />
          <LangSwitch className="rail-btn" />
          <NotificationBell variant="top" active={isActive(["/notifications", "/messages"])} />
          <FeedbackButton variant="rail" />
          <BackButton className="rail-btn rail-back" />
        </div>
        <nav className="rail-g rail-nav">
          {ITEMS.filter((it) => it.icon && it.href !== "/me").map((it) => (
            <Link key={it.href} href={it.href} prefetch={false} className="rail-btn" title={it.label} aria-label={it.label}
              aria-current={isActive(it.match) ? "page" : undefined}>
              {it.icon}{badge(it.href)}
            </Link>
          ))}
          {session ? (
            <Link href="/me" prefetch={false} className="rail-me" title={tt("我的")} aria-label={tt("我的")}
              aria-current={isActive(ITEMS[ITEMS.length - 1].match) ? "page" : undefined}><i aria-hidden>{session.displayName.slice(0, 1)}</i></Link>
          ) : (
            <Link href="/login" className="rail-btn" title={tt("登录")} aria-label={tt("登录")}>{I.me}</Link>
          )}
        </nav>
      </aside>
      <nav className="tabbar" aria-label={tt("主导航")}>
        {ITEMS.map((it) => {
          const active = isActive(it.match);
          if (!it.icon) return <NotificationBell key={it.href} active={active} />;
          return (
            <Link key={it.href} href={it.href} prefetch={false} aria-current={active ? "page" : undefined}>
              {it.icon}
              <span>{it.label}</span>
              {badge(it.href)}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
