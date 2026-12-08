import { getSession, currentRegion } from "@/server/auth";
import { BLIZZARD_REGIONS, blizzardConfigured, bnetAuthorizeUrl } from "@/server/blizzard";
import { BNET_STATE_COOKIE, callbackUrl, go, newState, withParam } from "@/server/bnet-oauth";
import { safeNext } from "@/lib/safe-next";
import { tt } from "@/lib/i18n";

/** 开始暴雪账号认证：跳到战网登录授权页 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get("next") ?? "/me#characters");
  const session = await getSession();
  if (!session) return go(`/login?next=${encodeURIComponent(next)}`);
  const region = await currentRegion(session);
  if (!blizzardConfigured() || !region || !(BLIZZARD_REGIONS as readonly string[]).includes(region)) {
    return go(withParam(next, "bnet_error", tt("这个大区暂时不能用暴雪账号认证。")));
  }
  const { nonce, cookie } = newState(region, next);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return go(bnetAuthorizeUrl(nonce, await callbackUrl()), `${BNET_STATE_COOKIE}=${cookie}; Path=/api/bnet; HttpOnly; SameSite=Lax; Max-Age=600${secure}`);
}
