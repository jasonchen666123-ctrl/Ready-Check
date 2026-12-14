import { tt } from "@/lib/i18n";

/** 语音语言（团里 YY/Discord 用什么语言沟通）。「any」= 不开语音或语言不限 */
export const VOICE_LANGS = ["zh", "en", "ko", "de", "fr", "es", "ru", "pt", "any"] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number];

/** 语言名用各自的写法，谁都认得出自己的语言 */
export function voiceLabel(v: string | null | undefined): string {
  switch (v) {
    case "zh": return "中文";
    case "en": return "English";
    case "ko": return "한국어";
    case "de": return "Deutsch";
    case "fr": return "Français";
    case "es": return "Español";
    case "ru": return "Русский";
    case "pt": return "Português";
    case "any": return tt("不限语言/不开语音");
    default: return "";
  }
}
