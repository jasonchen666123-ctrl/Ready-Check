/**
 * 界面语言：英文、简体中文、繁體中文、한국어、Deutsch、Français、Español。
 *
 * 代码里的简体中文原文就是翻译的键：t("今晚打哪个团？") 在其他语言界面返回对应词典里的译文，
 * 简体中文界面原样返回。带变量的句子用 {0} {1} 占位：t("缺 {0}", n)。
 * 词典里没有的句子：韩德法西退回英文，繁體退回简体原文，不会报错。
 *
 * 语言从哪里来：
 * - 第一次访问：中间件按浏览器语言（Accept-Language）选一个，写进 cookie rc_lang
 * - 浏览器：cookie rc_lang（演示版没有真 cookie 时用 localStorage）
 * - 服务器：当前请求的 cookie rc_lang，由 instrumentation 注册的读取函数提供
 * - 请求之外（后台任务、测试）：简体中文，保持服务端日志和测试断言不变
 *
 * 词典：英文随代码打包；其他语言服务器启动时注册全部，浏览器只加载当前语言的那一份（/i18n/<语言>.js）。
 */
import { EN } from "./i18n-en";
import { Fragment, createElement, type ReactNode } from "react";

import { type Lang, LANG_COOKIE, DEFAULT_LANG } from "./i18n-detect";
export { type Lang, LANG_COOKIE, DEFAULT_LANG };

/** 每种语言：菜单里显示的名字、Intl 地区代码、暴雪接口的 locale、通知语言 */
export const LANGS: { id: Lang; label: string; intl: string; blizzard: string }[] = [
  { id: "en", label: "English", intl: "en-US", blizzard: "en_US" },
  { id: "zh", label: "简体中文", intl: "zh-CN", blizzard: "zh_CN" },
  { id: "zh-TW", label: "繁體中文", intl: "zh-TW", blizzard: "zh_TW" },
  { id: "ko", label: "한국어", intl: "ko-KR", blizzard: "ko_KR" },
  { id: "de", label: "Deutsch", intl: "de-DE", blizzard: "de_DE" },
  { id: "fr", label: "Français", intl: "fr-FR", blizzard: "fr_FR" },
  { id: "es", label: "Español", intl: "es-ES", blizzard: "es_ES" },
];
const IDS = LANGS.map((l) => l.id) as string[];
export const isLang = (v: unknown): v is Lang => typeof v === "string" && IDS.includes(v);
/** 用简体中文原文的语言（翻译键就是它）以外，都按「译文」处理 */
export const isZh = (l: Lang = lang()) => l === "zh" || l === "zh-TW";

export { pickLang, parseAcceptLanguage } from "./i18n-detect";
import { pickLang } from "./i18n-detect";

type Getter = () => Lang | null | undefined;
type Dict = Record<string, string>;
const g = globalThis as unknown as { __rcServerLang?: Getter; __rcDicts?: Partial<Record<Lang, Dict>> };

/** 注册一种语言的词典（服务器启动时注册全部；浏览器由 /i18n/<语言>.js 注册当前语言） */
export function registerDict(l: Lang, d: Dict) {
  (g.__rcDicts ??= {})[l] = d;
}
function dictFor(l: Lang): Dict | undefined {
  return l === "en" ? EN : g.__rcDicts?.[l];
}

let clientLang: Lang | null = null;
function readClientLang(): Lang {
  try {
    const m = document.cookie.match(/(?:^|;\s*)rc_lang=([A-Za-z-]+)/);
    if (m && isLang(m[1])) return m[1];
  } catch { /* 沙盒里可能读不了 cookie */ }
  try {
    const v = localStorage.getItem("rc-lang");
    if (isLang(v)) return v;
  } catch { /* 读不了就看浏览器语言 */ }
  try { return pickLang(navigator.languages ?? [navigator.language]); } catch { return DEFAULT_LANG; }
}

export function lang(): Lang {
  if (typeof window !== "undefined") return (clientLang ??= readClientLang());
  try {
    const v = g.__rcServerLang?.();
    return isLang(v) ? v : "zh";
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

/** 当前语言下这句话的译文（没有就退回：繁體→简体原文，其他→英文→原文） */
function look(zh: string, l: Lang = lang()): string {
  if (l === "zh") return zh;
  const v = dictFor(l)?.[zh];
  if (v !== undefined) return v;
  if (l === "zh-TW") return zh;
  return EN[zh] ?? zh;
}

/** 翻译一句话；args 依次填进 {0} {1}…（代码里用别名 tt，避免和局部变量 t 撞名） */
export function t(zh: string, ...args: unknown[]): string {
  return fill(look(zh), args);
}

export const tt = t;

/** 指定语言翻译（推送、邮件等按收件人的语言，不看当前页面语言） */
export function tl(l: Lang, zh: string, ...args: unknown[]): string {
  return fill(look(zh, l), args);
}

/** 句子里要嵌入链接、加粗等元素时用：tj("只显示 {0} 的区服和活动。", <Link…/>) */
export function tj(zh: string, ...nodes: ReactNode[]): ReactNode[] {
  const s = look(zh);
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
  // 只包普通对象和数组：RegExp、Date、Map 等内置对象被 Proxy 包住后方法会报错（手机号校验就因此崩溃过）
  const proto = Object.getPrototypeOf(v);
  if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) return v;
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
/** 大区在数据库里的英文名只是代码（US / EU…），外文界面用完整名称 */
const REGION_FULL: Record<string, string> = { us: "Americas & Oceania", eu: "Europe", cn: "China", kr: "Korea", tw: "Taiwan" };
function nmImpl(x: Named): string | undefined {
  if (!x) return undefined;
  const l = lang();
  if (l === "zh") return x.name_zh ?? x.name_en ?? "";
  const id = (x as { id?: string }).id;
  const region = !!id && "short_zh" in (x as object) ? REGION_FULL[id] : undefined;
  // 其他语言：先按简体名查词典（职业、种族、团本等官方译名），查不到用英文名
  const v = l !== "en" && x.name_zh ? dictFor(l)?.[x.name_zh] : undefined;
  if (v !== undefined) return v;
  if (l === "zh-TW") return x.name_zh ?? x.name_en ?? "";
  return region ?? (x.name_en || x.name_zh || "");
}
/** 副标题用的另一种名字：英文界面显示中文名；其他语言显示英文名（和主名字一样就不显示） */
export function alt(x: Named): string | undefined {
  if (!x) return undefined;
  if (lang() === "en") return x.name_zh ?? undefined;
  const main = nm(x);
  return x.name_en && x.name_en !== main ? x.name_en : undefined;
}
/** 大区简称：中文用 short_zh，其他用 name_en（US / EU …） */
type Short = { short_zh?: string | null; name_en?: string | null } | null | undefined;
export function nms<T extends Short>(x: T): NameOut<T> {
  if (!x) return undefined as NameOut<T>;
  if (isZh() && x.short_zh) return (lang() === "zh-TW" ? (dictFor("zh-TW")?.[x.short_zh] ?? x.short_zh) : x.short_zh) as NameOut<T>;
  return (x.name_en ?? x.short_zh ?? "") as NameOut<T>;
}

/** 给 Intl 用的地区代码 */
export function intlLocale(l: Lang = lang()) {
  return LANGS.find((x) => x.id === l)?.intl ?? "en-US";
}
/** 暴雪接口里多语言名字的取用顺序 */
export function blizzardLocales(l: Lang = lang()): string[] {
  const own = LANGS.find((x) => x.id === l)?.blizzard ?? "en_US";
  const extra = l === "zh" ? ["zh_TW"] : l === "zh-TW" ? ["zh_CN"] : l === "es" ? ["es_MX"] : [];
  return [own, ...extra, "en_US", "en_GB"];
}
