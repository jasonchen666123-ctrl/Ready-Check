"use client";
/**
 * 点开团：卡片上的团本场景图放大、移动成详情页顶部的大图（浏览器的「视图过渡」）。
 * Chrome / Edge / Safari 18 支持；不支持、或玩家开了「减少动态效果」、或按着 Ctrl/⌘ 新开标签时，照常跳转。
 */
type Router = { push: (href: string) => void };

/** 视图过渡准备期间浏览器暂停绘制，requestAnimationFrame 不会触发，所以用定时器轮询 */
function waitFor(sel: string, ms: number) {
  return new Promise<void>((resolve) => {
    const t0 = Date.now();
    const tick = () => (document.querySelector(sel) || Date.now() - t0 > ms ? resolve() : setTimeout(tick, 16));
    tick();
  });
}

export function openRaid(e: React.MouseEvent, eventId: string, href: string, router: Router) {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } };
  if (!doc.startViewTransition || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const card = (e.currentTarget as HTMLElement).closest("article.rc");
  const scene = card?.querySelector<HTMLElement>(".scene-wrap");
  if (!scene) return;
  e.preventDefault();
  scene.style.setProperty("view-transition-name", "raid-scene");
  document.documentElement.dataset.vt = "raid";
  const vt = doc.startViewTransition(async () => {
    router.push(href);
    // 等详情页的大图出来再拍新画面（最多 1.5 秒，太慢就直接过渡）
    await waitFor(`.hero[data-raid="${eventId}"] .scene`, 1500);
  });
  vt.finished.finally(() => {
    scene.style.removeProperty("view-transition-name");
    delete document.documentElement.dataset.vt;
  });
}
