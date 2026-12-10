import { describe, expect, it } from "vitest";
import { EN } from "@/lib/i18n-en";
import { nm, t, tr } from "@/lib/i18n";
// @ts-expect-error 纯 JS 脚本
import { extract } from "../scripts/i18n/extract.mjs";

describe("界面翻译", () => {
  it("代码里每一句要翻译的中文都有英文", () => {
    const keys: string[] = extract();
    const missing = keys.filter((k) => !(k in EN));
    expect(missing).toEqual([]);
  });
  it("译文里的占位符和原文一致", () => {
    const bad = Object.entries(EN).filter(([zh, en]) => {
      const a = (zh.match(/\{\d+\}/g) ?? []).sort().join();
      const b = (en.match(/\{\d+\}/g) ?? []).sort().join();
      return a !== b;
    });
    expect(bad).toEqual([]);
  });
  it("请求之外（后台任务、测试）按中文，占位符会填入", () => {
    expect(t("缺 {0}", 3)).toBe("缺 3");
    expect(tr({ a: "坦克" }).a).toBe("坦克");
    expect(nm({ name_zh: "深穴", name_en: "Barrow Deeps" })).toBe("深穴");
  });
});

import "@/lib/i18n-all";
import { tl, pickLang, parseAcceptLanguage, LANGS } from "@/lib/i18n";
import zhTW from "@/lib/i18n-data/zh-TW.json";
import ko from "@/lib/i18n-data/ko.json";
import de from "@/lib/i18n-data/de.json";
import fr from "@/lib/i18n-data/fr.json";
import es from "@/lib/i18n-data/es.json";
import { renderNotification } from "@/lib/notify-templates";

describe("其他语言", () => {
  const dicts: Record<string, Record<string, string>> = { "zh-TW": zhTW, ko, de, fr, es };
  it("每种语言都翻译了代码里的每一句", () => {
    const keys: string[] = extract();
    for (const [l, d] of Object.entries(dicts)) expect([l, keys.filter((k) => !(k in d))]).toEqual([l, []]);
  });
  it("译文里的占位符和原文一致", () => {
    for (const [l, d] of Object.entries(dicts)) {
      const bad = Object.entries(d).filter(([zh, x]) => (zh.match(/\{\d+\}/g) ?? []).sort().join() !== (x.match(/\{\d+\}/g) ?? []).sort().join());
      expect([l, bad]).toEqual([l, []]);
    }
  });
  it("按指定语言翻译，没有的句子退回英文 / 简体", () => {
    expect(tl("ko", "{0} 分钟", 15)).toBe("15분");
    expect(tl("de", "报名")).toBe("Anmelden");
    expect(tl("zh-TW", "报名")).toBe("報名");
    expect(tl("fr", "这句话词典里没有")).toBe("这句话词典里没有");
    expect(tl("zh", "报名")).toBe("报名");
  });
  it("浏览器语言 → 网站语言", () => {
    expect(pickLang(parseAcceptLanguage("zh-TW,zh;q=0.9,en;q=0.8"))).toBe("zh-TW");
    expect(pickLang(parseAcceptLanguage("zh-HK"))).toBe("zh-TW");
    expect(pickLang(parseAcceptLanguage("zh-CN,zh;q=0.9"))).toBe("zh");
    expect(pickLang(parseAcceptLanguage("ko-KR,ko;q=0.9"))).toBe("ko");
    expect(pickLang(parseAcceptLanguage("fr;q=0.5,de-AT;q=0.9"))).toBe("de");
    expect(pickLang(parseAcceptLanguage("es-MX"))).toBe("es");
    expect(pickLang(parseAcceptLanguage("ja-JP,pt;q=0.8"))).toBe("en");
    expect(pickLang(parseAcceptLanguage(""))).toBe("en");
    expect(LANGS.map((l) => l.id)).toEqual(["en", "zh", "zh-TW", "ko", "de", "fr", "es"]);
  });
  it("通知按收件人的语言生成", () => {
    const p = { raid: "MC", order: 2 };
    expect(renderNotification({ kind: "benched", params: p }, "zh-CN").body).toBe("你已进入「MC」的替补名单（第 2 位）。");
    expect(renderNotification({ kind: "benched", params: p }, "zh-TW").body).toBe("你已進入「MC」的替補名單（第 2 位）。");
    expect(renderNotification({ kind: "benched", params: p }, "de").body).toBe("Du bist auf der Ersatzbank für „MC“ (Nr. 2).");
    expect(renderNotification({ kind: "benched", params: p }, "en").body).toBe("You're on the bench for “MC” (#2).");
    expect(renderNotification({ kind: "starting_soon", params: { raid: "MC", minutes: 30 } }, "ko").body).toBe("“MC”이(가) 30분 후 시작합니다.");
  });
});

describe("tr 不包内置对象", () => {
  it("带正则的配置（手机号区号）经过 tr 后还能直接用", async () => {
    const { tr } = await import("@/lib/i18n");
    const list = tr([{ code: "1", label: "+1 美国 / 加拿大", re: /^[2-9]\d{9}$/ }]);
    expect(list[0].re.test("6045550100")).toBe(true);
  });
});
