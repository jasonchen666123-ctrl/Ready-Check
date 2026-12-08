import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ supabaseServer: async () => ({ auth: { exchangeCodeForSession: async () => ({ error: null }) } }) }));
import { GET } from "@/app/auth/callback/route";
import { safeNext } from "@/lib/safe-next";

describe("邮件回调跳转", () => {
  it("只允许站内路径", () => {
    expect(safeNext("/my/characters")).toBe("/my/characters");
    expect(safeNext("//evil.com")).toBe("/raids");
    expect(safeNext("/\\evil.com")).toBe("/raids");
    expect(safeNext("https://evil.com")).toBe("/raids");
    expect(safeNext(null)).toBe("/raids");
  });
  it("跳转用相对地址，不带容器内部主机名", async () => {
    const res = await GET(new Request("http://0.0.0.0:3000/auth/callback?next=%2Fme"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/me");
  });
});
