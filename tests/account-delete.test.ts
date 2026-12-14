import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makePool, newPlayer, reset } from "./helpers";
import { deleteAccount } from "@/server/account";

const pool = makePool();
afterAll(() => pool.end());
beforeEach(() => reset(pool));

describe("注销账号", () => {
  it("要输入 DELETE 才能注销", async () => {
    const p = await newPlayer(pool, { class_id: "warrior", spec_id: "warrior-prot" });
    await expect(deleteAccount(pool, p.userId, "delete")).rejects.toThrow();
  });
  it("删掉私人数据、没报名的角色，资料改成已注销", async () => {
    const p = await newPlayer(pool, { class_id: "warrior", spec_id: "warrior-prot" });
    await pool.query("update profiles set calendar_token = 'tok-x' where id = $1", [p.userId]);
    await deleteAccount(pool, p.userId, "DELETE");
    const { rows } = await pool.query("select display_name, deleted_at, calendar_token from profiles where id = $1", [p.userId]);
    expect(rows[0].deleted_at).not.toBeNull();
    expect(rows[0].calendar_token).toBeNull();
    expect(rows[0].display_name).toBe("已注销玩家");
    const c = await pool.query("select count(*)::int n from characters where user_id = $1", [p.userId]);
    expect(c.rows[0].n).toBe(0);
  });
});
