import { authedRoute } from "@/server/http";
import { getDraftRoster } from "@/server/roster";

export const GET = authedRoute<{ id: string }>(({ pool, params, session }) => getDraftRoster(pool, session.id, params.id));
