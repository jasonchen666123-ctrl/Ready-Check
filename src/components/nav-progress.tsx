"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { net } from "@/lib/client";

/**
 * 页面切换时顶部的进度条：点站内链接立刻出现并慢慢前进；
 * 等新页面到了、而且新页面要的数据也都回来了，才走满淡出。
 * 这样进度条消失的那一刻，页面内容就是完整的，不会先空一下再蹦出来。
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const loading = useRef(false);
  const arrived = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = () => {
    if (!loading.current) return;
    loading.current = false;
    setState("done");
    // 新页面内容到齐：淡入（点开团的放大过渡期间不叠加）
    if (document.documentElement.dataset.vt) { delete document.documentElement.dataset.nav; } else document.documentElement.dataset.nav = "entering";
    setTimeout(() => { if (document.documentElement.dataset.nav === "entering") delete document.documentElement.dataset.nav; }, 420);
    setTimeout(() => setState((s) => (s === "done" ? "idle" : s)), 380);
  };
  // 新页面到了、并且没有进行中的请求，再等一小会儿（新页面挂载后才发请求）仍然空闲，就算加载完
  const trySettle = () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    if (!loading.current || !arrived.current || net.count() > 0) return;
    settleTimer.current = setTimeout(() => { if (net.count() === 0) finish(); }, 200);
  };

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") ?? "";
      if (!href || href === "#" || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      // 演示版的站内链接是 #/路径
      if (href.startsWith("#") && !href.startsWith("#/")) return;
      if (!href.startsWith("#")) {
        let url: URL;
        try { url = new URL(a.href, location.href); } catch { return; }
        if (url.origin !== location.origin) return;
        if (url.pathname === location.pathname && url.search === location.search) return;
      }
      loading.current = true;
      arrived.current = false;
      setState("loading");
      // 旧页面立刻变暗下沉，告诉玩家「正在换页」；点开团有自己的放大过渡，不变暗
      if (!a.hasAttribute("data-raid-open")) document.documentElement.dataset.nav = "leaving";
    };
    document.addEventListener("click", onClick, true);
    const off = net.subscribe(trySettle);
    return () => { document.removeEventListener("click", onClick, true); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 地址变了 = 新页面到了，接下来等它的数据
  useEffect(() => {
    if (!loading.current) return;
    arrived.current = true;
    trySettle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, search]);

  // 保险：10 秒还没完成也收起
  useEffect(() => {
    if (state !== "loading") return;
    const t = setTimeout(finish, 10_000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return <div className={`nav-progress is-${state}`} aria-hidden />;
}
