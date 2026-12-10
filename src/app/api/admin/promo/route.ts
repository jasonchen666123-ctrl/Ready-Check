import { authedRoute, body } from "@/server/http";
import { AppError } from "@/server/errors";
import { createPromo, listPromos } from "@/server/promo";
import { tt } from "@/lib/i18n";

const admin = (isAdmin: boolean) => { if (!isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限")); };

/** 管理员：推广码列表和每个码的人数 */
export const GET = authedRoute(({ pool, session }) => { admin(session.isAdmin); return listPromos(pool); });
export const POST = authedRoute(async ({ req, pool, session }) => { admin(session.isAdmin); return createPromo(pool, await body(req)); });
