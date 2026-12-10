import { authedRoute, body } from "@/server/http";
import { AppError } from "@/server/errors";
import { promoUsers, updatePromo } from "@/server/promo";
import { tt } from "@/lib/i18n";

const admin = (isAdmin: boolean) => { if (!isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限")); };

export const GET = authedRoute<{ code: string }>(({ params, pool, session }) => { admin(session.isAdmin); return promoUsers(pool, params.code); });
export const PATCH = authedRoute<{ code: string }>(async ({ req, params, pool, session }) => {
  admin(session.isAdmin);
  return updatePromo(pool, params.code.toUpperCase(), await body(req));
});
