import { authedRoute, body } from "@/server/http";
import { listSignupsForLeader, submitSignup } from "@/server/signups";

type P = { id: string };

/** 玩家报名 */
export const POST = authedRoute<P>(async ({ req, pool, params, session }) =>
  submitSignup(pool, session.id, params.id, await body(req)),
);

/** 团长查看报名（可按职业、专精、职责、出勤意向、状态筛选） */
export const GET = authedRoute<P>(({ req, pool, params, session }) => {
  const q = new URL(req.url).searchParams;
  return listSignupsForLeader(pool, session.id, params.id, {
    class: q.get("class") ?? undefined,
    spec: q.get("spec") ?? undefined,
    role: q.get("role") ?? undefined,
    attendance: q.get("attendance") ?? undefined,
    status: q.get("status") ?? undefined,
  });
});
