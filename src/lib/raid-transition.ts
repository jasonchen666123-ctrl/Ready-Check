"use client";
/**
 * 点开团：卡片上的团本场景图放大、移动成详情页顶部的大图（浏览器的「视图过渡」）。
 * Chrome / Edge / Safari 18 支持；不支持、或玩家开了「减少动态效果」、或按着 Ctrl/⌘ 新开标签时，照常跳转。
 */
type Router = { push: (href: string) => void; prefetch: (href: string, opts?: any) => void };

/** 鼠标移到卡片上 / 手指按下时就把详情页（连同数据）预先取好，点下去之后几乎不用等，过渡才连贯 */
const warmed = new Set<string>();
export function warmRaid(href: string, router: Router) {
  if (warmed.has(href)) return;
  warmed.add(href);
  setTimeout(() => warmed.delete(href), 60_000);
  try { router.prefetch(href, { kind: "full" }); } catch { /* 预取失败不影响点击 */ }
}

/** 触屏设备：卡片在屏幕上停留 0.4 秒就预取；每个页面最多预取 6 个，不会一下子发很多请求 */
let seenBudget = 6;
export function warmWhenSeen(el: HTMLElement, href: string, router: Router) {
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia("(hover: none), (pointer: coarse)").matches;
  if (typeof IntersectionObserver === "undefined" || !touch) return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const io = new IntersectionObserver(([en]) => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (en?.isIntersecting && seenBudget > 0) {
      timer = setTimeout(() => { if (seenBudget > 0 && !warmed.has(href)) { seenBudget--; warmRaid(href, router); } io.disconnect(); }, 400);
    }
  }, { threshold: 0.2 });
  io.observe(el);
  return () => { if (timer) clearTimeout(timer); io.disconnect(); };
}
/** 换页后预取额度重新计算 */
if (typeof window !== "undefined") window.addEventListener("popstate", () => { seenBudget = 6; });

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
  // 整张卡片（图 + 文字 + 暗角）一起变成详情页顶部整块大图，不会出现文字突然消失、图突然变亮
  const scene = (e.currentTarget as HTMLElement).closest<HTMLElement>("article.rc");
  if (!scene) return;
  e.preventDefault();
  warmRaid(href, router);
  scene.style.setProperty("view-transition-name", "raid-scene");
  document.documentElement.dataset.vt = "raid";
  const vt = doc.startViewTransition(async () => {
    router.push(href);
    // 等详情页的大图出来再拍新画面（预取过一般几十毫秒；最多等 0.9 秒，太慢就直接过渡）
    await waitFor(`.hero[data-raid="${eventId}"]`, 900);
  });
  vt.finished.finally(() => {
    // 新页面的进场动画在过渡里已经做过了：去掉过渡标记前先关掉它，否则会再播一次，页面闪一下
    document.querySelectorAll<HTMLElement>(".page-view, .page-enter").forEach((el) => { el.style.animation = "none"; });
    scene.style.removeProperty("view-transition-name");
    delete document.documentElement.dataset.vt;
  });
}
