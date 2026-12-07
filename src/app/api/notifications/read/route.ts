import { authedRoute, body } from "@/server/http";
import { markRead } from "@/server/notifications";

/** 标为已读：{ all: true } / { ids: [...] }，可加 category 只处理某一类 */
export const POST = authedRoute(async ({ req, pool, session }) => {
  const b = await body(req).catch(() => ({ all: true }));
  return markRead(pool, session.id, Object.keys(b).length ? b : { all: true });
});
