import { authedRoute, body } from "@/server/http";
import { setChatMute } from "@/server/chat";

/** { user_id, muted: true|false } */
export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  const b = await body<{ user_id?: string; muted?: boolean }>(req);
  return setChatMute(pool, session, params.id, String(b.user_id ?? ""), b.muted !== false);
});
