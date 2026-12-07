import { NextResponse } from "next/server";
import { supabaseServer } from "@/server/auth";

/**
 * Supabase 邮件链接回调：邮箱验证、密码重置都会带 ?code=... 回到这里。
 * next 参数只允许站内相对路径，防止开放重定向。
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const nextRaw = url.searchParams.get("next") ?? "/raids";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/raids";
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent("链接已失效，请重新获取")}`, url.origin));
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
