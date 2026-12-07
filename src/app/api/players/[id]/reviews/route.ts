import { publicRoute } from "@/server/http";
import { listPlayerReviews } from "@/server/reputation";

/** 分页：?kind=leader|member&cursor=... */
export const GET = publicRoute<{ id: string }>(({ req, pool, params, session }) => {
  const q = new URL(req.url).searchParams;
  return listPlayerReviews(pool, session ? { id: session.id, isAdmin: session.isAdmin } : null, params.id,
    q.get("kind") === "leader" ? "leader" : "member", { cursor: q.get("cursor"), limit: Number(q.get("limit")) || 10 });
});
