import { cookies } from "next/headers";
import { getSession } from "@/server/auth";
import { getPool } from "@/server/db";
import { AppError } from "@/server/errors";
import { bnetAccountFromCode } from "@/server/blizzard";
import { linkBnetAccount } from "@/server/bnet-account";
import { BNET_STATE_COOKIE, callbackUrl, go, readState, withParam } from "@/server/bnet-oauth";
import { safeNext } from "@/lib/safe-next";
import { tt } from "@/lib/i18n";

/** 战网授权回来：核对 state，读出战网账号和角色，绑定并认证 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const store = await cookies();
  const st = readState(store.get(BNET_STATE_COOKIE)?.value, url.searchParams.get("state"));
  const clear = `${BNET_STATE_COOKIE}=; Path=/api/bnet; HttpOnly; SameSite=Lax; Max-Age=0`;
  if (!st) return go(withParam("/me#characters", "bnet_error", tt("授权已过期，请再点一次「连接暴雪账号」。")), clear);
  const next = safeNext(st.next);
  if (url.searchParams.get("error")) return go(withParam(next, "bnet_error", tt("你取消了暴雪授权。")), clear);
  const session = await getSession();
  if (!session) return go(`/login?next=${encodeURIComponent(next)}`, clear);
  const code = url.searchParams.get("code");
  if (!code) return go(withParam(next, "bnet_error", tt("暴雪授权没有成功，请再试一次。")), clear);
  try {
    const acc = await bnetAccountFromCode(st.region, code, await callbackUrl());
    const r = await linkBnetAccount(getPool(), session.id, st.region, acc);
    console.log(`[bnet] linked user ${session.id.slice(0, 8)}… characters=${r.characters} verified=${r.verified}`);
    return go(withParam(next, "bnet", `${r.characters}.${r.verified}`), clear);
  } catch (e) {
    const msg = e instanceof AppError ? e.message : tt("暴雪授权没有成功，请再试一次。");
    if (!(e instanceof AppError)) console.error("[bnet] callback failed:", (e as Error).message);
    return go(withParam(next, "bnet_error", msg), clear);
  }
}
