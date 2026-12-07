import { authedRoute } from "@/server/http";
import { withdrawSignup } from "@/server/signups";

export const POST = authedRoute<{ id: string }>(({ pool, params, session }) => withdrawSignup(pool, session.id, params.id));
