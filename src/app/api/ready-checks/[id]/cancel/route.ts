import { authedRoute } from "@/server/http";
import { cancelReadyCheck } from "@/server/ready-check";

export const POST = authedRoute<{ id: string }>(({ params, pool, session }) => cancelReadyCheck(pool, session.id, params.id));
