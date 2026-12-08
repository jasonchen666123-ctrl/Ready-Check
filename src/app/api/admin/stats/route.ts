import { authedRoute } from "@/server/http";
import { AppError } from "@/server/errors";
import { adminStats } from "@/server/admin-stats";
import { tt } from "@/lib/i18n";

/** 管理员后台：网站运行数据 */
export const GET = authedRoute(({ pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  return adminStats(pool);
});
