/**
 * Supabase Auth「发送短信」钩子（Send SMS Hook）：Supabase 生成验证码后调用这里，由我们发出短信。
 *   +86 号码 → 阿里云短信（国内需要已审核的签名和模板）
 *   其他号码 → Twilio
 * 只接受带正确钩子签名的请求；验证码不写日志。
 *
 * 部署：supabase functions deploy send-sms --no-verify-jwt
 * 密钥：supabase secrets set SEND_SMS_HOOK_SECRET=... ALIYUN_ACCESS_KEY_ID=... （完整列表见 SUPABASE.md）
 */
import { Webhook } from "npm:standardwebhooks@1.0.0";
import { aliyunSendSms } from "./aliyun.ts";
import { twilioSendSms } from "./twilio.ts";

type HookPayload = { user: { id: string; phone: string }; sms: { otp: string } };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (status: number, message: string) => json(status, { error: { http_code: status, message } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return fail(405, "Method not allowed");
  const secret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (!secret) return fail(500, "SEND_SMS_HOOK_SECRET 未设置");

  const raw = await req.text();
  let payload: HookPayload;
  try {
    // 控制台给的密钥形如 v1,whsec_xxxx；standardwebhooks 需要去掉前缀后的 base64 部分
    const wh = new Webhook(secret.replace(/^v1,whsec_/, ""));
    payload = wh.verify(raw, Object.fromEntries(req.headers)) as HookPayload;
  } catch {
    return fail(401, "签名校验失败");
  }

  const phone = (payload.user?.phone ?? "").replace(/^\+/, "");
  const otp = payload.sms?.otp ?? "";
  if (!/^\d{6,15}$/.test(phone) || !/^\d{4,10}$/.test(otp)) return fail(400, "手机号或验证码格式不对");

  try {
    if (phone.startsWith("86")) {
      await aliyunSendSms({
        accessKeyId: need("ALIYUN_ACCESS_KEY_ID"),
        accessKeySecret: need("ALIYUN_ACCESS_KEY_SECRET"),
        signName: need("ALIYUN_SMS_SIGN_NAME"),
        templateCode: need("ALIYUN_SMS_TEMPLATE_CODE"),
        phone: phone.slice(2),
        code: otp,
      });
    } else {
      await twilioSendSms({
        accountSid: need("TWILIO_ACCOUNT_SID"),
        authToken: need("TWILIO_AUTH_TOKEN"),
        from: Deno.env.get("TWILIO_FROM") ?? "",
        messagingServiceSid: Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") ?? "",
        to: `+${phone}`,
        body: `【Ready Check】你的验证码是 ${otp}，10 分钟内有效。Your Ready Check code is ${otp}.`,
      });
    }
  } catch (e) {
    // 只记录失败原因，不记录手机号和验证码
    console.error("[send-sms]", (e as Error).message);
    return fail(502, "短信发送失败，请稍后再试");
  }
  return json(200, {});
});

function need(name: string) {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`${name} 未设置`);
  return v;
}
