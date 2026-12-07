/**
 * 接口层：拦截页面发出的 /api/... 请求，直接调用 src/app/api 下同一份路由处理函数。
 * 请求按顺序一个个处理（浏览器里的数据库只有一个连接）。
 */
import { API_ROUTES } from "../generated/routes";

export const BASE = "https://ready-check.example";
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response> | Response;

const compiled = API_ROUTES.map((r) => {
  const segs = r.pattern.split("/").filter(Boolean);
  return { ...r, segs, dyn: segs.filter((s) => s.startsWith("[")).length };
}).sort((a, b) => a.dyn - b.dyn);

function match(path: string) {
  const parts = path.split("/").filter(Boolean);
  for (const r of compiled) {
    if (r.segs.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const s = r.segs[i];
      if (s.startsWith("[")) params[s.slice(1, -1)] = decodeURIComponent(parts[i]);
      else if (s !== parts[i]) { ok = false; break; }
    }
    if (ok) return { mod: r.mod as Record<string, Handler>, params };
  }
  return null;
}

let queue: Promise<unknown> = Promise.resolve();
/** 串行执行，避免两个请求在同一个数据库连接上交错开事务 */
export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const m = match(url.pathname);
  if (!m) return Response.json({ error: "接口不存在", code: "NOT_FOUND" }, { status: 404 });
  const fn = m.mod[req.method];
  if (!fn) return Response.json({ error: "不支持的请求方法", code: "METHOD" }, { status: 405 });
  try {
    return await fn(req, { params: Promise.resolve(m.params) });
  } catch (e) {
    console.error("[api]", url.pathname, e);
    return Response.json({ error: "服务器错误，请稍后重试", code: "INTERNAL" }, { status: 500 });
  }
}

export function installFetch() {
  const orig = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (raw.startsWith("/api/") || raw.startsWith(BASE + "/api/")) {
      const req = new Request(new URL(raw, BASE), { ...init, cache: undefined });
      return serial(() => handle(req));
    }
    return orig(input as RequestInfo, init);
  }) as typeof fetch;
  window.EventSource = DemoEventSource as unknown as typeof EventSource;
}

/** EventSource 替身：读同一个接口返回的事件流（Server-Sent Events） */
class DemoEventSource extends EventTarget {
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
  readyState = 0;
  url: string;
  withCredentials = false;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private ac = new AbortController();
  constructor(url: string) {
    super();
    this.url = url;
    this.start();
  }
  private fire(type: string, e: Event) {
    this.dispatchEvent(e);
    const h = (this as any)["on" + type];
    if (typeof h === "function") h.call(this, e);
  }
  private async start() {
    try {
      const res = await serial(() => handle(new Request(new URL(this.url, BASE), { signal: this.ac.signal })));
      if (!res.ok || !res.body) throw new Error(String(res.status));
      if (this.readyState === 2) return;
      this.readyState = 1;
      this.fire("open", new Event("open"));
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done || this.readyState === 2) break;
        buf += value;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          let type = "message"; const data: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) type = line.slice(6).trim();
            else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
          }
          if (data.length) this.fire(type, new MessageEvent(type, { data: data.join("\n") }));
        }
      }
    } catch {
      if (this.readyState !== 2) { this.readyState = 2; this.fire("error", new Event("error")); }
    }
  }
  close() { this.readyState = 2; this.ac.abort(); }
}
