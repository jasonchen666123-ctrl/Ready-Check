/**
 * 界面语言：英文为默认，可切换中文。
 *
 * 代码里的中文原文就是翻译的键：t("今晚打哪个团？") 在英文界面返回 EN 词典里的译文，
 * 中文界面原样返回。带变量的句子用 {0} {1} 占位：t("缺 {0}", n)。
 * 词典里没有的句子原样显示中文，不会报错。
 *
 * 语言从哪里来：
 * - 浏览器：cookie rc_lang（演示版没有真 cookie 时用 localStorage）
 * - 服务器：当前请求的 cookie rc_lang，由 instrumentation 注册的读取函数提供
 * - 请求之外（后台任务、测试）：中文，保持服务端日志和测试断言不变
 */
import { EN } from "./i18n-en";
import { Fragment, createElement, type ReactNode } from "react";

export type Lang = "en" | "zh";
export const LANG_COOKIE = "rc_lang";
export const DEFAULT_LANG: Lang = "en";

type Getter = () => Lang | null | undefined;
const g = globalThis as unknown as { __rcServerLang?: Getter };

let clientLang: Lang | null = null;
function readClientLang(): Lang {
  try {
    const m = document.cookie.match(/(?:^|;\s*)rc_lang=(en|zh)/);
    if (m) return m[1] as Lang;
  } catch { /* 沙盒里可能读不了 cookie */ }
  try {
    const v = localStorage.getItem("rc-lang");
    if (v === "en" || v === "zh") return v;
  } catch { /* 读不了就用默认 */ }
  return DEFAULT_LANG;
}

export function lang(): Lang {
  if (typeof window !== "undefined") return (clientLang ??= readClientLang());
  try {
    const v = g.__rcServerLang?.();
    return v === "en" || v === "zh" ? v : "zh";
  } catch {
    return "zh";
  }
}

/** 服务器启动时注册：从当前请求读语言；不在请求里时抛错或返回 null，按中文处理 */
export function registerServerLang(fn: Getter) {
  g.__rcServerLang = fn;
}

/** 切换语言：写 cookie（一年）和 localStorage，然后整页刷新 */
export function setLang(l: Lang) {
  try { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; } catch { /* ignore */ }
  try { localStorage.setItem("rc-lang", l); } catch { /* ignore */ }
  clientLang = l;
  window.location.reload();
}

function fill(s: string, args: unknown[]) {
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)] ?? "") : m)) : s;
}

/** 翻译一句话；args 依次填进 {0} {1}…（代码里用别名 tt，避免和局部变量 t 撞名） */
export function t(zh: string, ...args: unknown[]): string {
  if (lang() === "en") {
    const en = EN[zh];
    if (en !== undefined) return fill(en, args);
  }
  return fill(zh, args);
}

export const tt = t;

/** 句子里要嵌入链接、加粗等元素时用：tj("只显示 {0} 的区服和活动。", <Link…/>) */
export function tj(zh: string, ...nodes: ReactNode[]): ReactNode[] {
  const s = lang() === "en" && EN[zh] !== undefined ? EN[zh] : zh;
  return s.split(/(\{\d+\})/).filter((x) => x !== "").map((part, i) => {
    const m = part.match(/^\{(\d+)\}$/);
    return createElement(Fragment, { key: i }, m ? nodes[Number(m[1])] : part);
  });
}

const cache = new WeakMap<object, unknown>();
/**
 * 模块级常量（如职责名称表）在导入时就求值，不能直接用 t()。
 * tr() 把对象或数组包一层：每次读取字符串属性时才翻译，所以切换语言后也是对的。
 */
export function tr<T>(v: T): T {
  if (v === null || typeof v !== "object") return v;
  const hit = cache.get(v as object);
  if (hit) return hit as T;
  const p = new Proxy(v as object, {
    get(target, key, recv) {
      const x = Reflect.get(target, key, recv);
      if (typeof x === "string") return t(x);
      if (x && typeof x === "object") return tr(x);
      return x;
    },
  });
  cache.set(v as object, p);
  return p as T;
}

type Named = { name_zh?: string | null; name_en?: string | null } | null | undefined;
/** 字典数据（团本、服务器、职业…）按当前语言取名字 */
type NameOut<T> = 0 extends (1 & T) ? string : [T] extends [null | undefined] ? undefined : null extends T ? string | undefined : undefined extends T ? string | undefined : string;
export function nm<T extends Named>(x: T): NameOut<T> {
  return nmImpl(x) as NameOut<T>;
}
/** 大区在数据库里的英文名只是代码（US / EU…），英文界面用完整名称 */
const REGION_EN: Record<string, string> = { us: "Americas & Oceania", eu: "Europe", cn: "China", kr: "Korea", tw: "Taiwan" };
function nmImpl(x: Named): string | undefined {
  if (!x) return undefined;
  const id = (x as { id?: string; short_zh?: string }).id;
  if (lang() === "en" && id && "short_zh" in (x as object) && REGION_EN[id]) return REGION_EN[id];
  if (lang() === "en" && x.name_en) return x.name_en;
  return x.name_zh ?? x.name_en ?? "";
}
/** 另一种语言的名字：英文界面显示中文名，中文界面显示英文名（作为副标题） */
export function alt(x: Named): string | undefined {
  if (!x) return undefined;
  return (lang() === "en" ? x.name_zh : x.name_en) ?? undefined;
}
/** 大区简称：英文用 name_en（US / EU …），中文用 short_zh */
type Short = { short_zh?: string | null; name_en?: string | null } | null | undefined;
export function nms<T extends Short>(x: T): NameOut<T> {
  if (!x) return undefined as NameOut<T>;
  if (lang() === "en" && x.name_en) return x.name_en as NameOut<T>;
  return (x.short_zh ?? x.name_en ?? "") as NameOut<T>;
}

/** 给 Intl 用的地区代码 */
export function intlLocale() {
  return lang() === "en" ? "en-US" : "zh-CN";
}
