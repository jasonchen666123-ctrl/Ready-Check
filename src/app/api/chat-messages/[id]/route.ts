import { authedRoute } from "@/server/http";
import { deleteChat } from "@/server/chat";

export const DELETE = authedRoute<{ id: string }>(({ params, pool, session }) => deleteChat(pool, session, params.id));
