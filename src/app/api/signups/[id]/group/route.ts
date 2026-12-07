import { authedRoute, body } from "@/server/http";
import { setGroup } from "@/server/signups";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ group_no: number | null }>(req);
  const g = b.group_no === null || b.group_no === undefined ? null : Number(b.group_no);
  return setGroup(pool, session.id, params.id, g);
});
