import { authedRoute } from "@/server/http";
import { deleteMessage } from "@/server/dm";

export const DELETE = authedRoute<{ id: string }>(({ params, pool, session }) => deleteMessage(pool, session.id, params.id));
