"use client";
import { useEffect, useState } from "react";
import { tr, tt } from "@/lib/i18n";

/** 常用国家/地区区号；号码统一转成 E.164（+区号+号码）提交 */
export const DIAL = tr([
  { code: "86", label: "+86 中国大陆", re: /^1[3-9]\d{9}$/ },
  { code: "852", label: "+852 中国香港", re: /^[4-9]\d{7}$/ },
  { code: "853", label: "+853 中国澳门", re: /^6\d{7}$/ },
  { code: "886", label: "+886 中国台湾", re: /^9\d{8}$/ },
  { code: "1", label: "+1 美国 / 加拿大", re: /^[2-9]\d{9}$/ },
  { code: "82", label: "+82 韩国", re: /^1\d{8,9}$/ },
  { code: "81", label: "+81 日本", re: /^[789]0\d{8}$/ },
  { code: "61", label: "+61 澳大利亚", re: /^4\d{8}$/ },
  { code: "64", label: "+64 新西兰", re: /^2\d{7,9}$/ },
  { code: "44", label: "+44 英国", re: /^7\d{9}$/ },
  { code: "49", label: "+49 德国", re: /^1[5-7]\d{8,9}$/ },
  { code: "33", label: "+33 法国", re: /^[67]\d{8}$/ },
  { code: "34", label: "+34 西班牙", re: /^[67]\d{8}$/ },
  { code: "65", label: "+65 新加坡", re: /^[89]\d{7}$/ },
]);

/** 去掉空格、横线和开头的 0，返回 E.164；号码格式不对时返回 null */
export function toE164(dial: string, raw: string) {
  const d = DIAL.find((x) => x.code === dial);
  const n = raw.replace(/[\s\-()]/g, "").replace(/^0+/, "");
  if (!d || !/^\d+$/.test(n) || !d.re.test(n)) return null;
  return `+${dial}${n}`;
}

export function PhoneField({ dial, phone, onDial, onPhone, invalid }: {
  dial: string; phone: string; onDial: (v: string) => void; onPhone: (v: string) => void; invalid?: boolean;
}) {
  return (
    <div className="field">
      <span>{tt("手机号")}</span>
      <div className="phone-row">
        <select className="input" aria-label={tt("国家或地区区号")} value={dial} onChange={(e) => onDial(e.target.value)}>
          {DIAL.map((d) => <option key={d.code} value={d.code}>{d.label}</option>)}
        </select>
        <input className="input" type="tel" inputMode="numeric" autoComplete="tel-national" required value={phone}
          aria-invalid={invalid || undefined} placeholder={tt("手机号码")} onChange={(e) => onPhone(e.target.value)} />
      </div>
      {invalid && <small style={{ color: "var(--bad)" }}>{tt("手机号格式不对，请检查区号和号码。")}</small>}
    </div>
  );
}

/** 获取验证码按钮：发送后 60 秒内不能重发 */
export function useCooldown(seconds = 60) {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [until]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return { left, start: () => { setUntil(Date.now() + seconds * 1000); setNow(Date.now()); } };
}

export function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>{tt("短信验证码")}</span>
      <input className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
        pattern="\d{6}" placeholder={tt("6 位数字")} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
    </label>
  );
}

/** 密码要求：至少 8 位，同时包含字母和数字 */
export function passwordProblem(pw: string) {
  if (pw.length < 8) return tt("密码至少 8 位");
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return tt("密码需要同时包含字母和数字");
  return null;
}

/** Supabase 常见错误换成中文 */
export function authError(msg: string) {
  const m = msg.toLowerCase();
  // 发送失败要先判断：这类英文原文里也带 otp / phone 字样，放后面会被误认成「验证码错误」
  if (m.includes("error sending") && (m.includes("sms") || m.includes("otp") || m.includes("phone") || m.includes("provider")))
    return tt("暂时无法发送短信，请改用邮箱注册");
  if (m.includes("error sending") && m.includes("email")) return tt("验证邮件暂时发不出去，请稍后再试");
  if (m.includes("already registered") || m.includes("already exists")) return tt("这个邮箱或手机号已经注册过，请直接登录。");
  if (m.includes("invalid login credentials")) return tt("账号或密码不正确");
  if (m.includes("email not confirmed")) return tt("邮箱还没验证：请输入注册邮件里的验证码，或点邮件里的链接");
  if (m.includes("token has expired") || m.includes("invalid otp") || m.includes("otp")) return tt("验证码不正确或已过期，请重新获取");
  if (m.includes("email rate limit")) return tt("网站这一小时发出的验证邮件已经到上限了，请过一会儿再试。不是你操作太快。");
  if (m.includes("rate limit") || m.includes("security purposes")) return tt("操作太频繁，请稍后再试");
  if (m.includes("signups not allowed") || m.includes("user not found")) return tt("这个账号还没有注册，请先注册");
  if (m.includes("phone") && m.includes("provider")) return tt("暂时无法发送短信，请改用邮箱注册");
  return msg;
}
