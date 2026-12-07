import { authedRoute, body } from "@/server/http";
import { pinChat } from "@/server/chat";

export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  const b = await body<{ pinned?: boolean }>(req).catch(() => ({ pinned: true }));
  return pinChat(pool, session, params.id, b.pinned !== false);
});
