import { authedRoute, body } from "@/server/http";
import { getReviewSheet, submitReviews } from "@/server/reputation";

/** 评价页：可评价的人、标签、我的完成情况 */
export const GET = authedRoute<{ id: string }>(({ pool, params, session }) => getReviewSheet(pool, session.id, params.id));
/** 批量提交：{ reviews: [{ reviewee_id, rating, tag_ids, comment }] } */
export const POST = authedRoute<{ id: string }>(async ({ req, pool, params, session }) =>
  submitReviews(pool, session.id, params.id, await body(req)),
);
