import { authedRoute, body } from "@/server/http";
import { getSettings, updateSettings } from "@/server/reputation";
import { AppError } from "@/server/errors";
import { tt } from "@/lib/i18n";

export const GET = authedRoute(({ pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  return getSettings(pool);
});
export const PUT = authedRoute(async ({ req, pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  return updateSettings(pool, session.id, await body(req));
});
