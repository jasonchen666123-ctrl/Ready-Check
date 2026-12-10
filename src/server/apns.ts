import { createPrivateKey, sign } from "node:crypto";
import http2 from "node:http2";

/**
 * 苹果推送（APNs），用 .p8 推送密钥（Token 认证）。环境变量：
 *   APNS_KEY_ID   密钥 ID（10 位）
 *   APNS_TEAM_ID  开发者团队 ID（没设就用 APPLE_TEAM_ID）
 *   APNS_KEY_P8   .p8 文件全文（含 BEGIN/END 两行；Railway 里可以直接粘贴多行，或把换行写成 \n）
 *   APNS_BUNDLE_ID  默认 com.readycheck.raids
 *   APNS_HOST     默认 api.push.apple.com（TestFlight 和 App Store 用正式环境）
 */
const env = () => ({
  keyId: process.env.APNS_KEY_ID?.trim() ?? "",
  teamId: (process.env.APNS_TEAM_ID ?? process.env.APPLE_TEAM_ID ?? "").trim(),
  key: (process.env.APNS_KEY_P8 ?? "").replace(/\\n/g, "\n").trim(),
  bundle: process.env.APNS_BUNDLE_ID?.trim() || "com.readycheck.raids",
  host: process.env.APNS_HOST?.trim() || "api.push.apple.com",
});

export const apnsConfigured = () => {
  const e = env();
  return !!(e.keyId && e.teamId && e.key.includes("BEGIN PRIVATE KEY"));
};

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** JWT 最多 1 小时有效，苹果也不让太频繁换：缓存 50 分钟 */
let cached: { jwt: string; at: number } | null = null;
function token() {
  if (cached && Date.now() - cached.at < 50 * 60_000) return cached.jwt;
  const e = env();
  const head = b64u(JSON.stringify({ alg: "ES256", kid: e.keyId }));
  const body = b64u(JSON.stringify({ iss: e.teamId, iat: Math.floor(Date.now() / 1000) }));
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key: createPrivateKey(e.key), dsaEncoding: "ieee-p1363" });
  cached = { jwt: `${head}.${body}.${b64u(sig)}`, at: Date.now() };
  return cached.jwt;
}

let session: http2.ClientHttp2Session | null = null;
function conn() {
  if (session && !session.closed && !session.destroyed) return session;
  session = http2.connect(`https://${env().host}`);
  session.on("error", () => { session = null; });
  session.on("goaway", () => { session = null; });
  session.setTimeout(10 * 60_000, () => { session?.close(); session = null; });
  return session;
}

export type ApnsResult = { status: number; reason?: string };

export function apnsSend(deviceToken: string, payload: object, opts: { collapseId?: string; urgent?: boolean }): Promise<ApnsResult> {
  const e = env();
  return new Promise((resolve, reject) => {
    const req = conn().request({
      ":method": "POST",
      ":path": `/3/device/${deviceToken}`,
      authorization: `bearer ${token()}`,
      "apns-topic": e.bundle,
      "apns-push-type": "alert",
      "apns-priority": opts.urgent === false ? "5" : "10",
      ...(opts.collapseId ? { "apns-collapse-id": opts.collapseId.slice(0, 64) } : {}),
    });
    let status = 0, data = "";
    req.setTimeout(15_000, () => { req.close(); reject(new Error("APNs timeout")); });
    req.on("response", (h) => { status = Number(h[":status"]); });
    req.setEncoding("utf8");
    req.on("data", (c) => { data += c; });
    req.on("end", () => {
      let reason: string | undefined;
      try { reason = data ? JSON.parse(data).reason : undefined; } catch { /* ignore */ }
      resolve({ status, reason });
    });
    req.on("error", reject);
    req.end(JSON.stringify(payload));
  });
}
