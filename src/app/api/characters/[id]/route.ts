import { authedRoute, body } from "@/server/http";
import { removeCharacter, updateCharacter } from "@/server/characters";

type P = { id: string };
export const PUT = authedRoute<P>(async ({ req, pool, params, session }) =>
  updateCharacter(pool, session.id, session.regionId, params.id, await body(req)),
);
export const DELETE = authedRoute<P>(({ pool, params, session }) => removeCharacter(pool, session.id, params.id));
