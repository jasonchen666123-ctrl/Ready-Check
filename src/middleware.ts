import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/** 测试版访问码：设置 BETA_ACCESS_CODE 后，没输入过访问码的人只能看到输入页 */
export const BETA_COOKIE = "rc_beta";
export async function betaToken(code: string) {
  const data = new TextEncoder().encode(`${code}|${process.env.DEMO_AUTH_SECRET ?? ""}|rc-beta`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const OPEN = ["/beta-access", "/api/beta-access", "/api/health", "/manifest.webmanifest", "/sw.js", "/.well-known", "/api/assetlinks"];

/** Supabase 模式下刷新会话 cookie；演示模式直接放行。 */
export async function middleware(req: NextRequest) {
  const code = process.env.BETA_ACCESS_CODE;
  if (code && !OPEN.some((p) => req.nextUrl.pathname === p || req.nextUrl.pathname.startsWith(p + "/"))) {
    if (req.cookies.get(BETA_COOKIE)?.value !== (await betaToken(code))) {
      if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: { code: "BETA_LOCKED", message: "需要测试版访问码" } }, { status: 401 });
      const to = req.nextUrl.clone();
      to.pathname = "/beta-access";
      to.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
      return NextResponse.redirect(to);
    }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (process.env.AUTH_MODE === "demo" || !url || !key) return NextResponse.next();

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
  return res;
}

export const config = {
  // 图片、图标等静态文件不经过中间件
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|wi/|art/|manifest.webmanifest|sw.js|\\.well-known/|api/assetlinks|.*\\.(?:webp|png|jpg|jpeg|svg|ico|woff2?)$).*)"],
};
