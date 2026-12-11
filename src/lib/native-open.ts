"use client";
/**
 * 在 iOS App 里打开「网页里处理不了」的链接（日历订阅 webcal://、.ics 文件）：交给系统去开，
 * 例如 webcal:// 直接弹出日历的「订阅」，.ics 用 Safari 打开后可以「全部添加」。
 * 网页和安卓里返回 false，照常用链接打开。
 */
type Cap = { getPlatform?: () => string; Plugins?: { AppLauncher?: { openUrl(o: { url: string }): Promise<{ completed: boolean }> } } };
export function openWithSystem(url: string): boolean {
  const c = typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: Cap }).Capacitor;
  const launcher = c?.getPlatform?.() === "ios" ? c.Plugins?.AppLauncher : undefined;
  if (!launcher) return false;
  launcher.openUrl({ url }).catch(() => { location.href = url; });
  return true;
}
