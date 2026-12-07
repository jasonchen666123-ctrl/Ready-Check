/** node:crypto 的最小替身：演示登录令牌只在本浏览器内签发和校验 */
function h(s: string) { let a = 0x811c9dc5, b = 0x01000193; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, b) >>> 0; } return a.toString(36); }
export function createHmac(_alg: string, key: string) {
  let data = "";
  const o = { update(d: string) { data += d; return o; }, digest() { return h(key + "|" + data) + h(data + "|" + key); } };
  return o;
}
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i]; return r === 0; }
export function randomUUID() { return crypto.randomUUID(); }
export function randomBytes(n: number) { const u = new Uint8Array(n); crypto.getRandomValues(u); return u; }
export default { createHmac, timingSafeEqual, randomUUID, randomBytes };
