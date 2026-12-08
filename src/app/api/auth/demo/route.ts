import { NextResponse } from "next/server";
import { authMode, DEMO_COOKIE, DEMO_USERS, signDemoToken } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { AppError } from "@/server/errors";
import { tt } from "@/lib/i18n";

/** 本地演示登录：仅 AUTH_MODE=demo 时可用，只能登录预置的演示账号 */
export async function POST(req: Request) {
  try {
    if (authMode() !== "demo") throw new AppError("FORBIDDEN", tt("演示登录未启用"));
    const { userId } = (await req.json()) as { userId?: string };
    if (!DEMO_USERS.some((u) => u.id === userId)) throw new AppError("VALIDATION", tt("未知的演示账号"));
    const res = NextResponse.json({ ok: true });
    res.cookies.set(DEMO_COOKIE, signDemoToken(userId!), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production" && process.env.DEMO_COOKIE_INSECURE !== "true",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
