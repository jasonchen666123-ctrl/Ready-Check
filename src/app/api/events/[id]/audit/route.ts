import { authedRoute } from "@/server/http";
import { getAuditLog } from "@/server/events";

export const GET = authedRoute<{ id: string }>(({ pool, params, session }) => getAuditLog(pool, session.id, params.id));
