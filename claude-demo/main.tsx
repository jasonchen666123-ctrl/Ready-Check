/**
 * Ready Check · Claude 演示版入口。
 * 页面、组件、接口、数据库逻辑全部来自 src/ 与 scripts/ 的同一份代码；这里只负责在浏览器里把它们接起来：
 *   - 数据库：PGlite（浏览器里的 PostgreSQL），运行同样的迁移和示例数据
 *   - 接口：拦截 fetch / EventSource，调用 src/app/api 下的路由处理函数
 *   - 页面：按 src/app 的目录结构路由，布局与页面原样渲染
 */
import "./runtime/polyfills";
import "../src/lib/i18n-all"; // 演示版：所有语言的词典都打包进来
import AppLoading from "../src/app/loading";
import { Component, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode, isValidElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { PAGES, ROOT_LAYOUT, SEGMENT_LAYOUTS, NOT_FOUND } from "./generated/pages";
import { RouterCtx, RedirectSignal, NotFoundSignal, nav, type Route, useRouterCtx } from "./runtime/router";
import { installFetch, serial } from "./runtime/api";
import { bootDatabase } from "./runtime/db";
import { cookieJar } from "./shims/cookies";
import { getPool } from "@/server/db";
import { runNotificationJobs } from "@/server/jobs";

const compiled = PAGES.map((p) => ({ ...p, segs: p.pattern.split("/").filter(Boolean) }))
  .sort((a, b) => a.segs.filter((s) => s.startsWith("[")).length - b.segs.filter((s) => s.startsWith("[")).length);

function matchPage(path: string) {
  const parts = path.split("/").filter(Boolean);
  for (const p of compiled) {
    if (p.segs.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (p.segs.every((s, i) => (s.startsWith("[") ? ((params[s.slice(1, -1)] = decodeURIComponent(parts[i])), true) : s === parts[i]))) return { page: p, params };
  }
  return null;
}

let routeKey = 1;
function toRoute(href: string, from?: Route): Route {
  const u = new URL(href, "https://x" + (from?.path ?? "/"));
  const path = u.pathname.replace(/\/+$/, "") || "/";
  return { path, query: u.search.replace(/^\?/, ""), params: matchPage(path)?.params ?? {}, key: routeKey++ };
}

/** 让 React use() 直接读到已完成的 Promise，避免页面反复挂起 */
function settled<T>(v: T): Promise<T> {
  const p = Promise.resolve(v) as Promise<T> & { status?: string; value?: T };
  p.status = "fulfilled"; p.value = v;
  return p;
}
const propCache = new Map<number, { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }>();
function pageProps(r: Route) {
  let v = propCache.get(r.key);
  if (!v) { v = { params: settled(r.params), searchParams: settled(Object.fromEntries(new URLSearchParams(r.query))) }; propCache.set(r.key, v); }
  return v;
}

class Signals extends Component<{ children: ReactNode; onRedirect: (h: string) => void; resetKey: number }, { notFound: boolean; error: unknown }> {
  state = { notFound: false, error: null as unknown };
  static getDerivedStateFromError(e: unknown) { return e instanceof NotFoundSignal ? { notFound: true, error: null } : { notFound: false, error: e }; }
  componentDidCatch(e: unknown) { if (e instanceof RedirectSignal) this.props.onRedirect(e.href); else if (!(e instanceof NotFoundSignal)) console.error(e); }
  componentDidUpdate(prev: { resetKey: number }) { if (prev.resetKey !== this.props.resetKey && (this.state.notFound || this.state.error)) this.setState({ notFound: false, error: null }); }
  render() {
    if (this.state.notFound) return <NOT_FOUND />;
    if (this.state.error) return this.state.error instanceof RedirectSignal ? null : <div className="notice bad">页面出错了：{String((this.state.error as Error)?.message ?? this.state.error)}</div>;
    return this.props.children;
  }
}

/** 服务端异步页面（async Server Component）：在浏览器里调用一次，渲染它返回的内容 */
function AsyncPage({ mod, route, version }: { mod: any; route: Route; version: number }) {
  const r = useRouterCtx();
  const [el, setEl] = useState<ReactNode>(null);
  const [nf, setNf] = useState(false);
  useEffect(() => {
    let live = true;
    setNf(false);
    serial(() => mod.default(pageProps(route))).then((x) => live && setEl(x as ReactNode)).catch((e) => {
      if (!live) return;
      if (e instanceof RedirectSignal) r.replace(e.href);
      else if (e instanceof NotFoundSignal) setNf(true);
      else { console.error(e); setEl(<div className="notice bad">页面出错了：{String(e?.message ?? e)}</div>); }
    });
    return () => { live = false; };
  }, [route.key, version]);
  if (nf) return <NOT_FOUND />;
  return <>{el}</>;
}

function Outlet() {
  const r = useRouterCtx();
  const { route } = r;
  const version = (r as unknown as { version: number }).version;
  const m = matchPage(route.path);
  let content: ReactNode;
  if (!m) content = <NOT_FOUND />;
  else if (m.page.async) content = <AsyncPage key={route.path} mod={m.page.mod} route={route} version={version} />;
  else { const P = m.page.mod.default; content = <P key={route.path} {...pageProps(route)} />; }
  for (const L of SEGMENT_LAYOUTS.filter((l) => route.path === l.prefix || route.path.startsWith(l.prefix + "/")).reverse()) {
    const C = L.mod.default;
    content = <C>{content}</C>;
  }
  // 与真实网站的 template.tsx / loading.tsx 一致：每次换页淡入，加载中显示占位
  return <Signals resetKey={route.key} onRedirect={r.replace}><Suspense fallback={<AppLoading />}><div key={route.key} className="page-enter">{content}</div></Suspense></Signals>;
}


/** 根布局（src/app/layout.tsx，async）：取出 <body> 里的内容渲染 */
function bodyOf(el: unknown): ReactNode {
  if (!isValidElement(el)) return el as ReactNode;
  const e = el as ReactElement<{ children?: ReactNode }>;
  if (e.type === "body") return e.props.children;
  const kids = ([] as unknown[]).concat(e.props.children ?? []);
  for (const k of kids) { const b = isValidElement(k) && (k as ReactElement).type === "body" ? (k as ReactElement<{ children?: ReactNode }>).props.children : null; if (b) return b; }
  for (const k of kids) { if (isValidElement(k) && (k as ReactElement).type === "html") return bodyOf(k); }
  return e;
}

function App() {
  const [route, setRoute] = useState<Route>(() => toRoute(sessionStorage.getItem("rc-demo-path") || "/raids"));
  const [version, setVersion] = useState(0);
  const [shell, setShell] = useState<ReactNode>(null);
  const [shellKey, setShellKey] = useState(0);

  const loadShell = useCallback(async (hard: boolean) => {
    const el = await serial(() => (ROOT_LAYOUT.default as any)({ children: <Outlet /> }));
    setShell(bodyOf(el));
    if (hard) setShellKey((k) => k + 1);
  }, []);
  useEffect(() => { loadShell(true); }, [loadShell]);

  const go = useCallback((href: string, opts: { replace?: boolean; hard?: boolean } = {}) => {
    setRoute((cur) => {
      const next = toRoute(href, cur);
      try { sessionStorage.setItem("rc-demo-path", next.path + (next.query ? "?" + next.query : "")); } catch { /* 无痕模式 */ }
      if (!opts.replace) history.pushState({ rc: next.path + (next.query ? "?" + next.query : "") }, "");
      return next;
    });
    window.scrollTo(0, 0);
    if (opts.hard) loadShell(true);
  }, [loadShell]);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => { if (e.state?.rc) setRoute((cur) => toRoute(e.state.rc, cur)); };
    window.addEventListener("popstate", onPop);
    history.replaceState({ rc: route.path + (route.query ? "?" + route.query : "") }, "");
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const ctx = useMemo(() => ({
    route,
    version,
    push: (h: string) => go(h),
    replace: (h: string) => go(h, { replace: true }),
    refresh: () => { setVersion((v) => v + 1); loadShell(false); },
    back: () => history.back(),
    hard: (h: string) => go(h, { hard: true }),
  }), [route, version, go, loadShell]);
  nav.impl = { hard: ctx.hard, reload: () => { setVersion((v) => v + 1); loadShell(true); } };

  return <RouterCtx.Provider value={ctx}><div key={shellKey} style={{ display: "contents" }}>{shell}</div></RouterCtx.Provider>;
}

async function start() {
  const boot = document.getElementById("boot")!;
  const msg = document.getElementById("boot-msg")!;
  const fresh = location.hash === "#reset";
  if (fresh) { try { sessionStorage.clear(); } catch { /* ignore */ } cookieJar.clear(); history.replaceState(null, "", location.pathname); }
  try {
    installFetch();
    await bootDatabase((t) => (msg.textContent = t), { fresh });
    setInterval(() => serial(() => runNotificationJobs(getPool())).catch((e) => console.error("[jobs]", e)), 30_000);
    createRoot(document.getElementById("app")!).render(<App />);
    boot.remove();
  } catch (e) {
    console.error(e);
    msg.textContent = "演示版启动失败：" + ((e as Error)?.message ?? e);
    document.getElementById("boot-retry")!.hidden = false;
  }
}
start();
