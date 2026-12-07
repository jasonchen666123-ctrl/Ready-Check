import { authedRoute } from "@/server/http";
import { listSignupCharacters } from "@/server/signups";

/** 报名表可选角色：只含与活动同大区、同区服、同阵营的本人角色 */
export const GET = authedRoute<{ id: string }>(({ pool, params, session }) =>
  listSignupCharacters(pool, session.id, params.id),
);
