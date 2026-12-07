import { authedRoute, body, publicRoute } from "@/server/http";
import { listChat, sendChat } from "@/server/chat";
import { currentRegion } from "@/server/auth";

/** 读：公开（能看到这个团的人都能看）；?before= 向前翻页 */
export const GET = publicRoute<{ id: string }>(async ({ req, params, pool, session }) => {
  const q = new URL(req.url).searchParams;
  const viewer = session ? { ...session, regionId: await currentRegion(session) } : null;
  return listChat(pool, params.id, viewer, { before: q.get("before") ?? undefined, limit: Number(q.get("limit")) || undefined });
});

/** 发言 / 发公告：{ body, announce?, pin? } */
export const POST = authedRoute<{ id: string }>(async ({ req, params, pool, session }) => sendChat(pool, session, params.id, await body(req)));
