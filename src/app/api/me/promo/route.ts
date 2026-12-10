import { authedRoute, body } from "@/server/http";
import { bindPromo, promoStatus } from "@/server/promo";

/** 注册后补填推广码 */
export const GET = authedRoute(({ pool, session }) => promoStatus(pool, session.id));
export const POST = authedRoute(async ({ req, pool, session }) => bindPromo(pool, session.id, (await body<{ code?: unknown }>(req)).code));
