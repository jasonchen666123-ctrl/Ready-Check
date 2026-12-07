/**
 * 页面路由（替代 Next.js 的服务端路由）：地址保存在页面内存里，App Router 的页面和布局按原样渲染。
 */
import { createContext, useContext } from "react";

export type Route = { path: string; query: string; params: Record<string, string>; key: number };
type Ctx = { route: Route; push: (href: string) => void; replace: (href: string) => void; refresh: () => void; back: () => void; hard: (href: string) => void };
export const RouterCtx = createContext<Ctx | null>(null);
export function useRouterCtx() {
  const c = useContext(RouterCtx);
  if (!c) throw new Error("router missing");
  return c;
}

/** 供页面代码调用的跳转（window.location.href = ... 改写成这里） */
export const nav = {
  impl: null as null | { hard: (href: string) => void; reload: () => void },
  hard(href: string) { nav.impl?.hard(href); },
  reload() { nav.impl?.reload(); },
  /** 分享链接里使用的示例域名（演示版没有真实域名） */
  origin: "https://ready-check.example",
};
(globalThis as any).__rcNav = nav;

export class RedirectSignal { constructor(public href: string) {} }
export class NotFoundSignal {}
