import { authedRoute } from "@/server/http";
import { listRaidMembers } from "@/server/reputation-views";

export const GET = authedRoute<{ id: string }>(({ pool, params, session }) => listRaidMembers(pool, session.id, params.id));
