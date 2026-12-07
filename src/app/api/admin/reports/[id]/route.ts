import { authedRoute, body } from "@/server/http";
import { resolveReport } from "@/server/events";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ action: "hide" | "dismiss" | "unhide"; resolution?: string }>(req);
  if (!["hide", "dismiss", "unhide"].includes(b.action)) throw new Error("未知操作");
  return resolveReport(pool, { id: session.id, emailVerified: session.emailVerified, isAdmin: session.isAdmin },
    params.id, b.action, String(b.resolution ?? ""));
});
