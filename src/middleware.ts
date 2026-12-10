import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { LANG_COOKIE, parseAcceptLanguage, pickLang } from "./lib/i18n-detect";
import { REF_COOKIE, REF_MAX_AGE, normalizePromo } from "./lib/promo";

/** 测试版访问码：设置 BETA_ACCESS_CODE 后，没输入过访问码的人只能看到输入页 */
export const BETA_COOKIE = "rc_beta";
export async function betaToken(code: string) {
  const data = new TextEncoder().encode(`${code}|${process.env.DEMO_AUTH_SECRET ?? ""}|rc-beta`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const OPEN = ["/promo", "/api/promo-stats", "/api/calendar", "/beta-access", "/api/beta-access", "/api/health", "/manifest.webmanifest", "/sw.js", "/.well-known", "/api/assetlinks"];

/** 第一次访问：按浏览器语言选界面语言，写进 cookie（这次请求也带上，服务器渲染就用它） */
function detectLang(req: NextRequest) {
  if (req.cookies.get(LANG_COOKIE)?.value) return null;
  const l = pickLang(parseAcceptLanguage(req.headers.get("accept-language")));
  req.cookies.set(LANG_COOKIE, l);
  return l;
}
/** 推广链接 ?ref=CODE：记 30 天，注册时自动带上。已经记过的不覆盖（算第一个带他来的推广员） */
function detectRef(req: NextRequest) {
  const ref = normalizePromo(req.nextUrl.searchParams.get("ref"));
  if (!ref || req.cookies.get(REF_COOKIE)?.value) return null;
  req.cookies.set(REF_COOKIE, ref);
  return ref;
}
type First = { l: string | null; ref: string | null };
function withLang<T extends NextResponse>(res: T, { l, ref }: First): T {
  if (l) res.cookies.set(LANG_COOKIE, l, { path: "/", maxAge: 31536000, sameSite: "lax" });
  if (ref) res.cookies.set(REF_COOKIE, ref, { path: "/", maxAge: REF_MAX_AGE, sameSite: "lax" });
  return res;
}

/** Supabase 模式下刷新会话 cookie；演示模式直接放行。 */
export async function middleware(req: NextRequest) {
  const l: First = { l: detectLang(req), ref: detectRef(req) };
  const code = process.env.BETA_ACCESS_CODE;
  if (code && !OPEN.some((p) => req.nextUrl.pathname === p || req.nextUrl.pathname.startsWith(p + "/"))) {
    if (req.cookies.get(BETA_COOKIE)?.value !== (await betaToken(code))) {
      if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: { code: "BETA_LOCKED", message: "需要测试版访问码" } }, { status: 401 });
      const to = req.nextUrl.clone();
      to.pathname = "/beta-access";
      to.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
      return withLang(NextResponse.redirect(to), l);
    }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (process.env.AUTH_MODE === "demo" || !url || !key) return withLang(NextResponse.next({ request: req }), l);

  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of list) res.cookies.set(name, value, options);
      },
    },
  });
  // 只在本地校验登录令牌（快要过期时才去 Supabase 换新），不再每个请求都去 Supabase 查一遍
  await supabase.auth.getClaims();
  return withLang(res, l);
}

export const config = {
  // 图片、图标等静态文件不经过中间件
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-touch-icon.png|wi/|art/|manifest.webmanifest|sw.js|i18n/|\\.well-known/|api/assetlinks|.*\\.(?:webp|png|jpg|jpeg|svg|ico|woff2?)$).*)"],
};
