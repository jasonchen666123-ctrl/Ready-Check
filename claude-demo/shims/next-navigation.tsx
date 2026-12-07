import { useMemo } from "react";
import { NotFoundSignal, RedirectSignal, useRouterCtx } from "../runtime/router";

export function useRouter() {
  const r = useRouterCtx();
  return useMemo(() => ({ push: r.push, replace: r.replace, refresh: r.refresh, back: r.back, forward() {}, prefetch() {} }), [r]);
}
export function usePathname() { return useRouterCtx().route.path; }
export function useSearchParams() {
  const q = useRouterCtx().route.query;
  return useMemo(() => new URLSearchParams(q), [q]);
}
export function useParams<T = Record<string, string>>() { return useRouterCtx().route.params as T; }
export function redirect(href: string): never { throw new RedirectSignal(href); }
export function permanentRedirect(href: string): never { throw new RedirectSignal(href); }
export function notFound(): never { throw new NotFoundSignal(); }
