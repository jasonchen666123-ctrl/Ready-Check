import { authedRoute, body } from "@/server/http";
import { endEvent, setLeadership, setNoShow, startEvent, undoStartEvent } from "@/server/reputation";

/** 团长操作：{ action: "start" | "unstart" | "end" | "no_show" | "present" | "leadership", ... } */
export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) => {
  const b = await body<{ action?: string; user_id?: string; position?: string }>(req);
  if (b.action === "start") return startEvent(pool, session.id, params.id);
  if (b.action === "unstart") return undoStartEvent(pool, session.id, params.id);
  if (b.action === "end") return endEvent(pool, session.id, params.id);
  if (b.action === "no_show" || b.action === "present")
    return setNoShow(pool, session.id, params.id, String(b.user_id ?? ""), b.action === "no_show");
  if (b.action === "leadership") return setLeadership(pool, session.id, params.id, b);
  return { error: "unknown action" };
});
