import { authedRoute, body } from "@/server/http";
import { updateSignup } from "@/server/signups";

/** 截止前修改待审核的报名 */
export const PATCH = authedRoute<{ id: string }>(async ({ req, pool, params, session }) =>
  updateSignup(pool, session.id, params.id, await body(req)),
);
