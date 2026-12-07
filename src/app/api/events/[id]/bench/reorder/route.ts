import { authedRoute, body } from "@/server/http";
import { reorderBench } from "@/server/signups";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ ids: string[] }>(req);
  return reorderBench(pool, session.id, params.id, Array.isArray(b.ids) ? b.ids.map(String) : []);
});
