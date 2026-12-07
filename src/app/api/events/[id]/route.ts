import { authedRoute, body, publicRoute } from "@/server/http";
import { deleteDraft, getEventForViewer, updateEvent } from "@/server/events";

type P = { id: string };

/** 活动详情（公开字段 + 最新发布名单 + 我的报名） */
export const GET = publicRoute<P>(({ pool, params, session }) =>
  getEventForViewer(pool, params.id, session ? { id: session.id, isAdmin: session.isAdmin } : null),
);

export const PUT = authedRoute<P>(async ({ req, pool, params, session }) =>
  updateEvent(pool, session.id, params.id, await body(req)),
);

export const DELETE = authedRoute<P>(({ pool, params, session }) => deleteDraft(pool, session.id, params.id));
