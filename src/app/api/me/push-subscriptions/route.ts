import { authedRoute, body } from "@/server/http";
import { listSubscriptions, removeSubscription, saveSubscription } from "@/server/push";

export const GET = authedRoute(({ pool, session }) => listSubscriptions(pool, session.id));
/** 设备授权后由浏览器提交订阅；未授权的设备不会产生订阅，也就不会收到系统推送 */
export const POST = authedRoute(async ({ req, pool, session }) => saveSubscription(pool, session.id, await body(req)));
export const DELETE = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ endpoint?: string }>(req);
  return removeSubscription(pool, session.id, String(b.endpoint ?? ""));
});
