import { authedRoute } from "@/server/http";
import { searchPlayers } from "@/server/dm";

export const GET = authedRoute(({ req, pool, session }) => searchPlayers(pool, session.id, new URL(req.url).searchParams.get("q") ?? ""));
