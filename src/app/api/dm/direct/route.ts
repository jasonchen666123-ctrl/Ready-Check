import { authedRoute, body } from "@/server/http";
import { openDirect } from "@/server/dm";

/** 打开（或新建）和某个玩家的私聊：{ user_id } */
export const POST = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ user_id?: string }>(req);
  return openDirect(pool, session.id, String(b.user_id ?? ""));
});
