import { authedRoute } from "@/server/http";
import { publishRoster } from "@/server/roster";

export const POST = authedRoute<{ id: string }>(({ pool, params, session }) => publishRoster(pool, session.id, params.id));
