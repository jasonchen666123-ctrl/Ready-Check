import { authedRoute } from "@/server/http";
import { markConversationRead } from "@/server/dm";

export const POST = authedRoute<{ id: string }>(({ params, pool, session }) => markConversationRead(pool, session.id, params.id));
