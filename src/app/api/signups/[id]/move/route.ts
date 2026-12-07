import { authedRoute, body } from "@/server/http";
import { moveMember } from "@/server/signups";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ dir: "up" | "down" }>(req);
  return moveMember(pool, session.id, params.id, b.dir === "up" ? "up" : "down");
});
