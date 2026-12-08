import { NextResponse } from "next/server";
import { BETA_COOKIE, betaToken } from "@/middleware";
import { tt } from "@/lib/i18n";

/** 校验测试版访问码，正确后写入 30 天的 cookie；连续输错由前端提示，服务器每次固定延迟防止暴力猜测 */
export async function POST(req: Request) {
  const code = process.env.BETA_ACCESS_CODE;
  const b = (await req.json().catch(() => ({}))) as { code?: string };
  await new Promise((r) => setTimeout(r, 600));
  if (!code) return NextResponse.json({ ok: true });
  if (typeof b.code !== "string" || b.code.trim() !== code) return NextResponse.json({ error: { code: "VALIDATION", message: tt("访问码不对") } }, { status: 400 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(BETA_COOKIE, await betaToken(code), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === "production" && process.env.DEMO_COOKIE_INSECURE !== "true",
  });
  return res;
}
