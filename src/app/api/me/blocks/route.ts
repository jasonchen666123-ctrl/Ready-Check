import { authedRoute, body } from "@/server/http";
import { listBlocks, setBlock } from "@/server/dm";

export const GET = authedRoute(({ pool, session }) => listBlocks(pool, session.id));
/** { user_id, blocked: true|false } */
export const POST = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ user_id?: string; blocked?: boolean }>(req);
  return setBlock(pool, session.id, String(b.user_id ?? ""), b.blocked !== false);
});
