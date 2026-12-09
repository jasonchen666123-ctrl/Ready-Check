/* Ready Check 推送 Service Worker：显示系统通知，点击后直接打开对应团队或操作页面 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: "Ready Check", body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(d.title || "Ready Check", {
      body: d.body || "",
      tag: d.tag || d.id,
      renotify: d.priority === "urgent",
      requireInteraction: d.priority === "urgent",
      icon: "/icon-192.png",
      badge: "/favicon-48.png",
      data: { url: d.url || "/notifications", id: d.id },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/notifications", self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) { await c.focus(); return c.navigate(url); }
    }
    return self.clients.openWindow(url);
  })());
});
