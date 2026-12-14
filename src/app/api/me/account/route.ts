import { authedRoute, body } from "@/server/http";
import { deleteAccount } from "@/server/account";
import { authMode, supabaseServer } from "@/server/auth";

/** 注销账号（不可恢复）。成功后同时退出当前设备 */
export const DELETE = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ confirm?: string }>(req);
  const r = await deleteAccount(pool, session.id, String(b.confirm ?? ""));
  if (authMode() === "supabase") {
    const supabase = await supabaseServer();
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  }
  return r;
});
