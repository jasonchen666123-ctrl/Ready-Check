/**
 * 阿里云短信 SendSms（RPC 风格接口，HMAC-SHA1 签名，签名版本 1.0）。
 * 文档：阿里云短信服务 API 参考 · SendSms；签名机制 · RPC 风格。
 * 模板示例（需在阿里云控制台申请并审核通过）：「你的验证码是 ${code}，10 分钟内有效。」
 */
export type AliyunSms = { accessKeyId: string; accessKeySecret: string; signName: string; templateCode: string; phone: string; code: string };

/** RFC 3986 编码，阿里云要求：空格 %20，* 为 %2A，~ 不编码 */
export const pct = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

export async function signAliyun(params: Record<string, string>, secret: string, method = "GET") {
  const canon = Object.keys(params).sort().map((k) => `${pct(k)}=${pct(params[k])}`).join("&");
  const toSign = `${method}&${pct("/")}&${pct(canon)}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret + "&"), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(toSign)));
  return { canon, signature: btoa(String.fromCharCode(...sig)) };
}

export async function aliyunSendSms(o: AliyunSms, now = new Date(), nonce = crypto.randomUUID()) {
  const params: Record<string, string> = {
    AccessKeyId: o.accessKeyId,
    Action: "SendSms",
    Format: "JSON",
    PhoneNumbers: o.phone,
    RegionId: "cn-hangzhou",
    SignName: o.signName,
    SignatureMethod: "HMAC-SHA1",
    SignatureNonce: nonce,
    SignatureVersion: "1.0",
    TemplateCode: o.templateCode,
    TemplateParam: JSON.stringify({ code: o.code }),
    Timestamp: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
    Version: "2017-05-25",
  };
  const { canon, signature } = await signAliyun(params, o.accessKeySecret);
  const res = await fetch(`https://dysmsapi.aliyuncs.com/?Signature=${pct(signature)}&${canon}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.Code !== "OK") throw new Error(`阿里云短信失败：${data.Code ?? res.status} ${data.Message ?? ""}`.trim());
}
