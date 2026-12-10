import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { NavProgress } from "@/components/nav-progress";
import "./globals.css";
import { Nav } from "@/components/nav";
import { ToastHost } from "@/components/ui";
import { SessionProvider } from "@/components/session";
import { NotificationProvider } from "@/components/notifications";
import { FeedbackButton } from "@/components/beta";
import { authMode, currentRegion, getSession } from "@/server/auth";
import { RegionGate } from "@/components/region";
import { unreadCount } from "@/server/notifications";
import { getPool } from "@/server/db";
import { ATMO_HTML } from "@/lib/art-data";
import { tr } from "@/lib/i18n";
import { lang, intlLocale } from "@/lib/i18n";
import { I18N_V } from "@/lib/i18n-version";

export const metadata: Metadata = tr({
  title: { default: "Ready Check · 魔兽无限组团助手", template: "%s · Ready Check" },
  description: "Find raids. Sign up. Build your roster. 为《魔兽世界：无限》找团、报名和排名单。",
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon-192.png", type: "image/png", sizes: "192x192" }],
    apple: "/apple-touch-icon.png",
  },
});

// maximumScale 1：点输入框时不自动放大（iPhone 上双指缩放仍然可用）
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover", themeColor: "#0e1420" };

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession().catch(() => null);
  // 未读数和大区互不依赖，同时查
  const [unread, regionId] = await Promise.all([
    session ? unreadCount(getPool(), session.id).catch(() => 0) : 0,
    currentRegion(session).catch(() => null),
  ]);
  return (
    <html lang={intlLocale()}>
      <head>
        {/* 英文、简体以外的语言：先加载这一种语言的词典（浏览器会缓存），再渲染页面 */}
        {lang() !== "en" && lang() !== "zh" && <script src={`/i18n/${lang()}.js?v=${I18N_V}`} />}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;500;600;700;900&display=swap"
        />
      </head>
      <body>
        <SessionProvider session={session} authMode={authMode()} regionId={regionId}>
          <NotificationProvider initialUnread={unread}>
            <Suspense fallback={null}><NavProgress /></Suspense>
            <div className="app">
              <div dangerouslySetInnerHTML={{ __html: ATMO_HTML }} style={{ display: "contents" }} />
              <Nav />
              <main className="page"><RegionGate>{children}</RegionGate></main>
            </div>
            <ToastHost />
            <FeedbackButton />
          </NotificationProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
