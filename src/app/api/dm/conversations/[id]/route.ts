import { authedRoute, body } from "@/server/http";
import { getConversation, renameGroup } from "@/server/dm";

export const GET = authedRoute<{ id: string }>(({ params, pool, session }) => getConversation(pool, session.id, params.id));
/** 改群名：{ title } */
export const PATCH = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  const b = await body<{ title?: string }>(req);
  return renameGroup(pool, session.id, params.id, b.title);
});
