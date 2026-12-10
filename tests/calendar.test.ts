import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, reset, newPlayer, smallEvent, signupBody, LEADER } from "./helpers";
import { submitSignup, reviewSignup } from "@/server/signups";
import { publishRoster } from "@/server/roster";
import { calendarToken, eventIcs, feedIcs } from "@/server/calendar";
import { cancelEvent } from "@/server/events";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));

describe("团本日历", () => {
  it("名单发布后才出现在订阅里；团长自己的团也在；取消会标记 CANCELLED", async () => {
    const ev = await smallEvent(pool);
    const p = await newPlayer(pool, { class_id: "rogue", spec_id: "rogue-combat" });
    const s = await submitSignup(pool, p.userId, ev.id, signupBody(p.characterId, "rogue-combat", "dps"));
    const token = await calendarToken(pool, p.userId);
    expect(await calendarToken(pool, p.userId)).toBe(token);

    await reviewSignup(pool, LEADER, s.id, "accept");
    expect(await feedIcs(pool, token, "zh")).not.toContain(ev.id); // 还没发布名单
    await publishRoster(pool, LEADER, ev.id);
    const ics = await feedIcs(pool, token, "zh");
    expect(ics).toContain(`UID:${ev.id}@readycheckraids.com`);
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);

    const leaderIcs = await feedIcs(pool, await calendarToken(pool, LEADER), "en");
    expect(leaderIcs).toContain(ev.id);

    await cancelEvent(pool, LEADER, ev.id, "test");
    expect(await feedIcs(pool, token, "zh")).toContain("STATUS:CANCELLED");

    // 更换后旧地址失效
    await calendarToken(pool, p.userId, true);
    await expect(feedIcs(pool, token, "zh")).rejects.toThrow();
  });

  it("单个活动 .ics", async () => {
    const ev = await smallEvent(pool);
    const ics = await eventIcs(pool, ev.id, "en");
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain(`/raids/${ev.id}`);
  });
});
