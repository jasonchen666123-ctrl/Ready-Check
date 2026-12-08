import { supabaseServer } from "@/server/auth";
import { safeNext } from "@/lib/safe-next";
import { tt } from "@/lib/i18n";

/**
 * Supabase 邮件链接回调：邮箱验证、密码重置都会带 ?code=... 回到这里。
 * next 参数只允许站内相对路径，防止开放重定向。
 *
 * 跳转用相对地址：部署在 Railway 等反向代理后面时，req.url 的主机是容器内部地址
 * （如 0.0.0.0:3000），拿它拼绝对地址会把用户带到打不开的页面。
 */
function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return redirect(`/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent(tt("没能自动登录：链接可能已用过、已过期，或是在另一个浏览器打开的。邮箱如果已经验证，直接用邮箱和密码登录即可。"))}`);
  }
  return redirect(next);
}
