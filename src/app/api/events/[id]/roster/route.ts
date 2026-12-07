import { publicRoute } from "@/server/http";
import { getEventForViewer } from "@/server/events";

/** 公开名单：只返回最新发布版本 */
export const GET = publicRoute<{ id: string }>(async ({ pool, params, session }) => {
  const { event, roster } = await getEventForViewer(pool, params.id, session ? { id: session.id, isAdmin: session.isAdmin } : null);
  return { event_id: event.id, title: event.title, start_at: event.start_at, roster };
});
