import { describe, expect, it } from "vitest";
import { normalizeWebhook } from "@/server/discord-webhook";

const T = "a".repeat(68);
describe("Discord Webhook 地址", () => {
  it("空的就是没设置", () => expect(normalizeWebhook("  ")).toBeNull());
  it("官方地址统一成 discord.com", () => {
    expect(normalizeWebhook(`https://discordapp.com/api/webhooks/123456789012345678/${T}`)).toBe(`https://discord.com/api/webhooks/123456789012345678/${T}`);
    expect(normalizeWebhook(`https://ptb.discord.com/api/webhooks/123456789012345678/${T}`)).toBe(`https://discord.com/api/webhooks/123456789012345678/${T}`);
  });
  it("别的网站一律拒绝", () => {
    expect(normalizeWebhook(`https://evil.com/api/webhooks/123456789012345678/${T}`)).toBe("");
    expect(normalizeWebhook(`https://discord.com.evil.com/api/webhooks/123456789012345678/${T}`)).toBe("");
    expect(normalizeWebhook(`http://discord.com/api/webhooks/123456789012345678/${T}`)).toBe("");
    expect(normalizeWebhook("https://discord.gg/abc")).toBe("");
  });
});
