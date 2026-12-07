import { Buffer } from "buffer";
const g = globalThis as any;
g.Buffer ??= Buffer;
g.process ??= { env: {} };
// 演示页面运行在沙盒里，没有 Service Worker；通知设置会显示「此设备不支持」
if (!("serviceWorker" in navigator)) {
  Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => undefined, register: async () => { throw new Error("演示版不支持系统推送"); }, ready: new Promise(() => {}) } });
}
