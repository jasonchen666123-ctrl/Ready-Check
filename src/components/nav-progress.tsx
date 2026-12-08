"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * 页面切换时顶部的细进度条：点站内链接立刻出现并慢慢前进，新页面到了就走满后淡出。
 * 不依赖服务器，点下去马上有反应，避免「点了没动静」的卡顿感。
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const started = useRef(0);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      let url: URL;
      try { url = new URL(a.href, location.href); } catch { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      started.current = Date.now();
      setState("loading");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // 地址变了 = 新页面到了
  useEffect(() => {
    if (state !== "loading") return;
    setState("done");
    const t = setTimeout(() => setState("idle"), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, search]);

  // 保险：10 秒还没到（比如被拦截了），收起进度条
  useEffect(() => {
    if (state !== "loading") return;
    const t = setTimeout(() => setState("idle"), 10_000);
    return () => clearTimeout(t);
  }, [state]);

  return <div className={`nav-progress is-${state}`} aria-hidden />;
}
