import { authedRoute, body } from "@/server/http";
import { listTags, upsertTag } from "@/server/reputation";
import { AppError } from "@/server/errors";
import { tt } from "@/lib/i18n";

export const GET = authedRoute(({ pool, session }) => {
  if (!session.isAdmin) throw new AppError("FORBIDDEN", tt("需要管理员权限"));
  return listTags(pool, true);
});
export const POST = authedRoute(async ({ req, pool, session }) =>
  upsertTag(pool, { id: session.id, isAdmin: session.isAdmin }, await body(req)),
);
