import { authedRoute, body } from "@/server/http";
import { listMessages, sendMessage } from "@/server/dm";

export const GET = authedRoute<{ id: string }>(({ req, params, pool, session }) => {
  const q = new URL(req.url).searchParams;
  return listMessages(pool, session.id, params.id, { before: q.get("before") ?? undefined, limit: Number(q.get("limit")) || undefined });
});
export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => sendMessage(pool, session.id, params.id, await body(req)));
