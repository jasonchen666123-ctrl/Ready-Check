/** Twilio 短信（Messages API）。from 与 messagingServiceSid 二选一 */
export type TwilioSms = { accountSid: string; authToken: string; from: string; messagingServiceSid: string; to: string; body: string };

export async function twilioSendSms(o: TwilioSms) {
  const form = new URLSearchParams({ To: o.to, Body: o.body });
  if (o.messagingServiceSid) form.set("MessagingServiceSid", o.messagingServiceSid);
  else if (o.from) form.set("From", o.from);
  else throw new Error("TWILIO_FROM 或 TWILIO_MESSAGING_SERVICE_SID 需要设置一个");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${o.accountSid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${o.accountSid}:${o.authToken}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(`Twilio 失败：${data.code ?? res.status} ${data.message ?? ""}`.trim());
  }
}
