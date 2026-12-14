import { describe, it, expect } from "vitest";
import { parseRaidStats } from "../src/server/blizzard";

describe("parseRaidStats", () => {
  it("从统计里的首领击杀数汇总团本", () => {
    const j = { categories: [{ name: "Dungeons & Raids", sub_categories: [{ name: "Classic", statistics: [
      { id: 1, name: "Onyxia kills (Onyxia's Lair)", quantity: 3, last_updated_timestamp: 1765000000000 },
      { id: 2, name: "Ragnaros kills", quantity: 2, last_updated_timestamp: 1764000000000 },
      { id: 3, name: "Lucifron kills", quantity: 2 },
      { id: 4, name: "Deaths from Ragnaros", quantity: 5 },
      { id: 5, name: "Nefarian kills", quantity: 0 },
    ] }] }] };
    const r = parseRaidStats(j);
    expect(r.map((x) => x.name)).toEqual(["Molten Core", "Onyxia's Lair"]);
    expect(r[0]).toMatchObject({ bosses_killed: 2, bosses_total: 10, boss_kills: 4, full_clears: 0 });
    expect(r[1]).toMatchObject({ bosses_killed: 1, bosses_total: 1, full_clears: 3 });
  });
  it("没有统计就是空", () => expect(parseRaidStats({})).toEqual([]));
});
