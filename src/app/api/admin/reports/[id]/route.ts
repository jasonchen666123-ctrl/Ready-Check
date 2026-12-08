import { authedRoute, body } from "@/server/http";
import { resolveReport } from "@/server/events";
import { tt } from "@/lib/i18n";

export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ action: "hide" | "dismiss" | "unhide"; resolution?: string }>(req);
  if (!["hide", "dismiss", "unhide"].includes(b.action)) throw new Error(tt("未知操作"));
  return resolveReport(pool, { id: session.id, emailVerified: session.emailVerified, isAdmin: session.isAdmin },
    params.id, b.action, String(b.resolution ?? ""));
});
