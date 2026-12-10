"use client";
import { api } from "./client";

/**
 * iOS App 里的系统推送（Capacitor 的 PushNotifications 插件由 App 外壳注入，网页本身不打包它）。
 * 在网页或安卓里这些函数什么都不做。
 */
type Listener = { remove: () => Promise<void> };
type PushPlugin = {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  addListener(ev: "registration", cb: (t: { value: string }) => void): Promise<Listener>;
  addListener(ev: "registrationError", cb: (e: { error: string }) => void): Promise<Listener>;
  addListener(ev: "pushNotificationActionPerformed", cb: (a: { notification: { data?: Record<string, unknown> } }) => void): Promise<Listener>;
};
type Cap = { getPlatform?: () => string; isNativePlatform?: () => boolean; Plugins?: { PushNotifications?: PushPlugin } };
const cap = () => (typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: Cap }).Capacitor);

export const isIosApp = () => cap()?.getPlatform?.() === "ios";
const plugin = () => (isIosApp() ? cap()?.Plugins?.PushNotifications : undefined);

/** 拿到设备令牌并登记到服务器 */
async function registerToken(p: PushPlugin) {
  const token = await new Promise<string>((resolve, reject) => {
    let done = false;
    const ls: Promise<Listener>[] = [];
    const finish = (fn: () => void) => { if (done) return; done = true; ls.forEach((l) => l.then((x) => x.remove())); fn(); };
    ls.push(p.addListener("registration", (t) => finish(() => resolve(t.value))));
    ls.push(p.addListener("registrationError", (e) => finish(() => reject(new Error(e.error)))));
    setTimeout(() => finish(() => reject(new Error("timeout"))), 20_000);
    p.register().catch((e) => finish(() => reject(e)));
  });
  await api("/api/me/push-subscriptions", { body: { platform: "ios", endpoint: token, user_agent: navigator.userAgent.slice(0, 300) } });
  return token;
}

/** 状态：unsupported 不是 iOS App；off 还没授权；denied 被拒绝；on 已开启 */
export async function nativePushState(): Promise<"unsupported" | "off" | "denied" | "on"> {
  const p = plugin();
  if (!p) return "unsupported";
  const { receive } = await p.checkPermissions();
  return receive === "granted" ? "on" : receive === "denied" ? "denied" : "off";
}

/** 用户点按钮开启：弹出系统授权，同意后登记 */
export async function enableNativePush() {
  const p = plugin();
  if (!p) return "unsupported" as const;
  const { receive } = await p.requestPermissions();
  if (receive !== "granted") return receive === "denied" ? ("denied" as const) : ("off" as const);
  await registerToken(p);
  return "on" as const;
}

let started = false;
/**
 * App 启动、已登录时调用：
 * - 已经授权过：重新登记一次（令牌可能变）
 * - 从没问过：问一次（之后不再自动问，用户可在通知设置里开）
 * - 点了通知：打开对应页面
 */
export async function startNativePush(navigate: (url: string) => void) {
  const p = plugin();
  if (!p || started) return;
  started = true;
  p.addListener("pushNotificationActionPerformed", (a) => {
    const url = a.notification.data?.url;
    if (typeof url === "string" && url.startsWith("/")) navigate(url);
  });
  try {
    // 服务器还没配好苹果推送时先不问，免得用掉唯一一次系统弹窗
    const cfg = await api<{ ios?: { available?: boolean } }>("/api/push/config");
    if (!cfg.ios?.available) return;
    const { receive } = await p.checkPermissions();
    if (receive === "granted") await registerToken(p);
    else if (receive === "prompt" && !localStorage.getItem("rc_push_asked")) {
      localStorage.setItem("rc_push_asked", "1");
      await enableNativePush();
    }
  } catch { /* 没配置推送或网络问题：静默，通知设置里可以重试 */ }
}
