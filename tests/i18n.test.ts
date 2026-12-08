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
