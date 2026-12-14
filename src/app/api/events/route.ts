import { authedRoute, body, publicRoute } from "@/server/http";
import { createEvent, listPublicEvents } from "@/server/events";
import { currentRegion } from "@/server/auth";
import type { Role } from "@/lib/constants";

const hour = (v: string | null) => {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 24 ? n : undefined;
};

/** 找团大厅：公开活动列表 */
export const GET = publicRoute(async ({ req, pool, session }) => {
  const q = new URL(req.url).searchParams;
  // 大区只来自账号资料（游客为 cookie），查询参数里的 region 一律忽略
  const region = await currentRegion(session);
  const roles = (q.get("roles") ?? "").split(",").filter((r): r is Role => ["tank", "healer", "dps"].includes(r));
  const phase = q.get("phase");
  return listPublicEvents(
    pool,
    region,
    {
      q: q.get("q") ?? undefined,
      instance: q.get("instance") ?? undefined,
      realm: q.get("realm") ?? undefined,
      ruleset: q.get("ruleset") ?? undefined,
      faction: q.get("faction") ?? undefined,
      style: q.get("style") ?? undefined,
      loot: q.get("loot") ?? undefined,
      from: q.get("from") ?? undefined,
      to: q.get("to") ?? undefined,
      hourFrom: hour(q.get("hour_from")),
      hourTo: hour(q.get("hour_to")),
      tz: q.get("tz") ?? undefined,
      voiceLang: q.get("voice") ?? undefined,
      roles,
      phase: phase === "open" || phase === "closed" || phase === "cancelled" ? phase : "upcoming",
      page: Number(q.get("page") ?? 1) || 1,
      minLeaderScore: Number(q.get("min_leader_score")) || undefined,
      minLeaderRaids: Number(q.get("min_leader_raids")) || undefined,
      leaderTags: (q.get("leader_tags") ?? "").split(",").filter(Boolean),
      reviewEnabled: q.get("review") === "on" ? true : q.get("review") === "off" ? false : undefined,
      leaderPublic: q.get("leader_public") === "1" ? true : q.get("leader_public") === "0" ? false : undefined,
      sort: q.get("sort") === "leader" ? "leader" : "time",
    },
    session?.id ?? null,
  );
});

/** 建团：{ event, publish } */
export const POST = authedRoute(async ({ req, pool, session }) => {
  const b = await body<{ event: unknown; publish?: boolean }>(req);
  return createEvent(pool, { id: session.id, emailVerified: session.emailVerified, regionId: session.regionId }, b.event, { publish: !!b.publish });
});
