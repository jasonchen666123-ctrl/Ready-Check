import { authedRoute } from "@/server/http";
import { listConversations } from "@/server/dm";

export const GET = authedRoute(({ pool, session }) => listConversations(pool, session.id));
