import "server-only";
import { headers } from "next/headers";
import { randomBytes, timingSafeEqual } from "node:crypto";

export const BNET_STATE_COOKIE = "rc_bnet_state";

/** 网站对外的正式域名：用户从哪个域名进来，暴雪登录就回到哪个域名（两个都已在暴雪后台登记） */
const KNOWN_HOSTS = new Set(["readycheckraids.com", "web-production-745c5197.up.railway.app"]);

/** 网站对外地址（暴雪授权回调要用完整地址，且必须和暴雪后台登记的一致） */
export async function siteOrigin() {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim().toLowerCase();
  // 登录状态的 cookie 只在当前域名下，所以回调必须回到同一个域名
  if (KNOWN_HOSTS.has(host)) return `https://${host}`;
  const env = process.env.PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (env) return env;
  const fallback = host || "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (fallback.startsWith("localhost") ? "http" : "https");
  return `${proto}://${fallback}`;
}
export const callbackUrl = async () => `${await siteOrigin()}/api/bnet/callback`;

/** state = 随机串.大区.跳回地址；存在只发往 /api/bnet 的 httpOnly cookie 里，10 分钟有效 */
export function newState(region: string, next: string) {
  const nonce = randomBytes(24).toString("hex");
  return { nonce, cookie: `${nonce}.${region}.${Buffer.from(next).toString("base64url")}` };
}
export function readState(cookie: string | undefined, nonce: string | null) {
  if (!cookie || !nonce) return null;
  const [n, region, next] = cookie.split(".");
  if (!n || !region || n.length !== nonce.length || !timingSafeEqual(Buffer.from(n), Buffer.from(nonce))) return null;
  return { region, next: Buffer.from(next ?? "", "base64url").toString() };
}

/** 303 跳转（相对地址，避免代理后面拼出容器内部地址） */
export function go(location: string, setCookie?: string) {
  const h = new Headers({ Location: location, "Cache-Control": "no-store" });
  if (setCookie) h.append("Set-Cookie", setCookie);
  return new Response(null, { status: 303, headers: h });
}
export function withParam(path: string, key: string, value: string) {
  const [base, hash] = path.split("#");
  return `${base}${base.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}${hash ? `#${hash}` : ""}`;
}
