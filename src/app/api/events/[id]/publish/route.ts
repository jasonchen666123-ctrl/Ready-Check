import { authedRoute } from "@/server/http";
import { publishEvent } from "@/server/events";

export const POST = authedRoute<{ id: string }>(({ pool, params, session }) => publishEvent(pool, session.id, params.id));
