// 界面语言的识别（中间件也用，所以单独一个小文件，不带词典）
export type Lang = "en" | "zh" | "zh-TW" | "ko" | "de" | "fr" | "es";
export const LANG_COOKIE = "rc_lang";
export const DEFAULT_LANG: Lang = "en";

/** 浏览器语言（Accept-Language 或 navigator.languages）→ 本站语言；都不认识就英文 */
export function pickLang(prefs: readonly string[]): Lang {
  for (const raw of prefs) {
    const p = raw.trim().toLowerCase();
    if (!p) continue;
    if (/^zh-(tw|hk|mo|hant)/.test(p)) return "zh-TW";
    if (p.startsWith("zh")) return "zh";
    for (const l of ["ko", "de", "fr", "es", "en"] as const) if (p === l || p.startsWith(l + "-")) return l;
  }
  return DEFAULT_LANG;
}
/** 解析 Accept-Language 头，按 q 值从高到低 */
export function parseAcceptLanguage(h: string | null | undefined): string[] {
  return (h ?? "").split(",").map((part) => {
    const [tag, ...params] = part.trim().split(";");
    const q = params.map((x) => x.trim()).find((x) => x.startsWith("q="));
    return { tag, q: q ? Number(q.slice(2)) || 0 : 1 };
  }).filter((x) => x.tag && x.q > 0).sort((a, b) => b.q - a.q).map((x) => x.tag);
}

