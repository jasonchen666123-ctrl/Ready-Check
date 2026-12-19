import { authedRoute } from "@/server/http";
import { publishRoster } from "@/server/roster";
import { postRosterToDiscord } from "@/server/discord-webhook";
import { siteOrigin } from "@/server/bnet-oauth";

/** 发布名单；这个团设置了 Discord Webhook 的话，顺便把名单发到频道（发不出去不影响发布） */
export const POST = authedRoute<{ id: string }>(async ({ pool, params, session }) => {
  const r = await publishRoster(pool, session.id, params.id);
  const discord = await postRosterToDiscord(pool, params.id, await siteOrigin()).catch(() => null);
  return { ...r, discord };
});
