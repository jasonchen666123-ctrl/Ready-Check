/** 推广码：链接里的 ?ref=CODE 会记进这个 cookie（30 天），注册时自动带上 */
export const REF_COOKIE = "rc_ref";
export const REF_MAX_AGE = 30 * 86400;
export const PROMO_RE = /^[A-Z0-9_-]{3,20}$/;
export function normalizePromo(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toUpperCase();
  return PROMO_RE.test(c) ? c : null;
}
/** 浏览器里读推广码 cookie */
export function readRefCookie(): string {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(/(?:^|;\s*)rc_ref=([^;]*)/);
  return m ? normalizePromo(decodeURIComponent(m[1])) ?? "" : "";
}
