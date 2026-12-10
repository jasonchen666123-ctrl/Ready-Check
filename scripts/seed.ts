/**
 * 演示数据（仅用于验证流程，不代表实时开团或当前游戏规则）。
 *
 *   npm run db:seed                 本地演示登录模式：写入固定 ID 的演示账号
 *   npm run db:seed -- --supabase   通过 Supabase Admin API 创建已验证邮箱的测试账号
 *                                   （需要 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY）
 */
import { Pool } from "pg";
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./env";
import { createCharacter } from "../src/server/characters";
import { createEvent, publishEvent } from "../src/server/events";
import { submitSignup, reviewSignup } from "../src/server/signups";
import { seedReputation } from "./seed-reputation";

const DEMO = {
  leader: { id: "00000000-0000-4000-8000-000000000001", name: "团长·凯丽丝", email: "leader@demo.readycheck.app", region: "cn" },
  player: { id: "00000000-0000-4000-8000-000000000002", name: "玩家·米瑞尔", email: "player@demo.readycheck.app", region: "cn" },
  player2: { id: "00000000-0000-4000-8000-000000000003", name: "玩家·托尔根", email: "player2@demo.readycheck.app", region: "cn" },
  admin: { id: "00000000-0000-4000-8000-000000000009", name: "管理员", email: "admin@demo.readycheck.app", region: "cn" },
  usLeader: { id: "00000000-0000-4000-8000-000000000011", name: "团长·Garrok", email: "us-leader@demo.readycheck.app", region: "us" },
  usPlayer: { id: "00000000-0000-4000-8000-000000000012", name: "玩家·Ashe", email: "us-player@demo.readycheck.app", region: "us" },
  newbie: { id: "00000000-0000-4000-8000-000000000013", name: "新玩家（未选大区）", email: "new@demo.readycheck.app", region: null as string | null },
};
export const DEMO_PASSWORD = "ReadyCheck-2026!";

async function supabaseUsers() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("--supabase 需要 NEXT_PUBLIC_SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of Object.values(DEMO)) {
    const existing = list?.users.find((x) => x.email === u.email);
    if (existing) {
      u.id = existing.id;
      continue;
    }
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: u.name },
    });
    if (error) throw error;
    u.id = data.user.id;
  }
}

/** 以「今天」为基准生成相对时间，保证演示活动总在未来 */
function at(daysFromNow: number, hour: number, minute = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}
const hoursFromNow = (h: number) => new Date(Math.ceil((Date.now() + h * 3600_000) / 900_000) * 900_000);
const iso = (d: Date) => d.toISOString();

export async function seed(pool: Pool, opts: { quiet?: boolean; reputation?: boolean } = {}) {
  const log = (...a: unknown[]) => !opts.quiet && console.log(...a);
  await pool.query(
    "truncate notifications, audit_logs, reports, roster_versions, signups, events, characters, profiles, promo_codes cascade",
  );
  for (const u of Object.values(DEMO))
    await pool.query("insert into profiles (id, display_name, is_admin, region_id) values ($1,$2,$3,$4)", [u.id, u.name, u === DEMO.admin, u.region]);

  const L = DEMO.leader.id, P = DEMO.player.id, P2 = DEMO.player2.id, UL = DEMO.usLeader.id, UP = DEMO.usPlayer.id;
  // 国服：区服用「国服 · PvP服」「国服 · 普通服」
  const kaelis = await createCharacter(pool, L, "cn", { name: "凯丽丝", realm_id: "cn-pvp", race_id: "human", class_id: "paladin", level: 60, spec_id: "paladin-holy", roles: ["healer"] });
  const kaelisH = await createCharacter(pool, L, "cn", { name: "夜刃", realm_id: "cn-normal", race_id: "undead", class_id: "rogue", level: 60, spec_id: "rogue-combat", roles: ["dps"] });
  await createCharacter(pool, P, "cn", { name: "米瑞尔", realm_id: "cn-pvp", race_id: "nightelf", class_id: "priest", level: 60, spec_id: "priest-holy", off_spec_id: "priest-shadow", roles: ["healer", "dps"] });
  await createCharacter(pool, P, "cn", { name: "影刃", realm_id: "cn-pvp", race_id: "human", class_id: "rogue", level: 60, spec_id: "rogue-combat", roles: ["dps"] });
  await createCharacter(pool, P, "cn", { name: "雷鸣之怒", realm_id: "cn-normal", race_id: "tauren", class_id: "shaman", level: 60, spec_id: "shaman-resto", roles: ["healer"] });
  const tor = await createCharacter(pool, P2, "cn", { name: "托尔根", realm_id: "cn-pvp", race_id: "dwarf", class_id: "warrior", level: 60, spec_id: "warrior-prot", off_spec_id: "warrior-fury", roles: ["tank", "dps"] });
  // 美服：Garrok 在 PvP服、普通服各有一个出团角色；Ashe 在 PvP服（区服 A）有盗贼，在普通服（区服 B）有法师
  const garrok = await createCharacter(pool, UL, "us", { name: "Garrok", realm_id: "us-pvp", race_id: "dwarf", class_id: "warrior", level: 60, spec_id: "warrior-prot", roles: ["tank"] });
  const thalia = await createCharacter(pool, UL, "us", { name: "Thalia", realm_id: "us-normal", race_id: "nightelf", class_id: "priest", level: 60, spec_id: "priest-holy", roles: ["healer"] });
  await createCharacter(pool, UP, "us", { name: "Ashe", realm_id: "us-pvp", race_id: "human", class_id: "rogue", level: 60, spec_id: "rogue-combat", roles: ["dps"] });
  await createCharacter(pool, UP, "us", { name: "Ashfire", realm_id: "us-normal", race_id: "gnome", class_id: "mage", level: 60, spec_id: "mage-frost", roles: ["dps"] });

  const actor = { id: L, emailVerified: true, regionId: "cn" };
  const usActor = { id: UL, emailVerified: true, regionId: "us" };
  const base = {
    description: "", loot_note: "", class_preferences: "", progress_note: "", gear_requirements: "",
    discord_invite: "", rules: "", timezone: "America/Vancouver", min_level: 60, group_size: 5, visibility: "public",
  };
  const mc = await createEvent(pool, actor, {
    ...base, title: "周末 海加尔山巅 开荒", instance_id: "hyjal", leader_character_id: kaelis.id,
    style_id: "progression", loot_id: "ms_os", loot_note: "主天赋需求优先，副天赋需求次之；套装散件团长分配。",
    gather_at: iso(at(2, 2, 30)), start_at: iso(at(2, 3)), signup_deadline: iso(at(2, 1)),
    max_size: 20, quota_tank: 2, quota_healer: 5, quota_dps: 13,
    gather_location: "海加尔山 · 诺达希尔脚下", voice_requirement: "KOOK 语音，必须能听，指挥时少说话",
    progress_note: "首周开荒，先打前 6 个首领", gear_requirements: "自备合剂与药水",
    class_preferences: "缺圣骑士与德鲁伊", rules: "1. 准时集合，迟到超 15 分钟视为替补\n2. 拾取前勿私自 Roll\n3. 服从指挥",
    discord_invite: "https://discord.gg/readycheck",
  }, { publish: true });
  await createEvent(pool, actor, {
    ...base, title: "今晚黑龙速刷", instance_id: "ony", leader_character_id: kaelis.id,
    style_id: "farm", loot_id: "soft_res", gather_at: iso(hoursFromNow(4.5)), start_at: iso(hoursFromNow(5)),
    signup_deadline: iso(hoursFromNow(4)), max_size: 40, quota_tank: 3, quota_healer: 10, quota_dps: 27,
    gather_location: "尘泥沼泽 · 巢穴门口", voice_requirement: "无硬性要求",
  }, { publish: true });
  await createEvent(pool, actor, {
    ...base, title: "黑上 新人友好带团", instance_id: "ubrs", leader_character_id: kaelisH.id,
    style_id: "newbie", loot_id: "roll", gather_at: iso(at(1, 2)), start_at: iso(at(1, 2, 30)),
    signup_deadline: iso(at(1, 1)), max_size: 10, quota_tank: 1, quota_healer: 2, quota_dps: 7,
    gather_location: "黑石塔入口", rules: "新人优先，耐心讲解。",
  }, { publish: true });
  await createEvent(pool, actor, {
    ...base, title: "深穴 · 8 首领全通", instance_id: "barrow", leader_character_id: kaelis.id,
    style_id: "pug", loot_id: "roll", gather_at: iso(at(3, 1)), start_at: iso(at(3, 1, 15)),
    signup_deadline: iso(at(3, 0)), max_size: 10, quota_tank: 2, quota_healer: 2, quota_dps: 6,
    gather_location: "海加尔山 · 深穴入口",
  }, { publish: true });
  await createEvent(pool, usActor, {
    ...base, title: "NA Onyxia · PvP", instance_id: "ony", leader_character_id: garrok.id,
    style_id: "farm", loot_id: "soft_res", gather_at: iso(at(2, 3)), start_at: iso(at(2, 3, 30)),
    signup_deadline: iso(at(2, 1)), max_size: 40, quota_tank: 3, quota_healer: 10, quota_dps: 27,
    voice_requirement: "Discord voice, English", timezone: "America/Los_Angeles",
  }, { publish: true });
  await createEvent(pool, usActor, {
    ...base, title: "NA Hyjal Summit Weekly · Normal", instance_id: "hyjal", leader_character_id: thalia.id,
    style_id: "static", loot_id: "loot_council", gather_at: iso(at(4, 3)), start_at: iso(at(4, 3, 30)),
    signup_deadline: iso(at(4, 1)), max_size: 20, quota_tank: 2, quota_healer: 5, quota_dps: 13,
    voice_requirement: "Discord voice, English", timezone: "America/Los_Angeles",
  }, { publish: true });
  const draft = await createEvent(pool, actor, {
    ...base, title: "奥妮克希亚 固定团（草稿）", instance_id: "ony", leader_character_id: kaelis.id,
    style_id: "static", loot_id: "loot_council", gather_at: iso(at(6, 2)), start_at: iso(at(6, 3)),
    signup_deadline: iso(at(5, 3)), max_size: 40, quota_tank: 3, quota_healer: 10, quota_dps: 27,
  });
  void draft; void publishEvent;

  // 托尔根已报名海加尔山巅并被录取为坦克
  const s = await submitSignup(pool, P2, mc.id, {
    character_id: tor.id, spec_id: "warrior-prot", role: "tank", attendance: "confirmed",
    experience: "奥妮克希亚全通 3 次", progress: "已完成", private_note: "主坦，请安排拉 Boss",
  });
  await reviewSignup(pool, L, s.id, "accept");

  if (opts.reputation ?? !opts.quiet)
    await seedReputation(pool, { leader: L, leaderChar: kaelis.id, player: P, player2: P2, usLeader: UL, usLeaderChar: garrok.id, usPlayer: UP });

  log("✓ 演示数据已写入");
  log("  国服团长：", DEMO.leader.name, DEMO.leader.email);
  log("  国服玩家：", DEMO.player.name, DEMO.player.email);
  log("  美服团长：", DEMO.usLeader.name, DEMO.usLeader.email);
  log("  美服玩家：", DEMO.usPlayer.name, DEMO.usPlayer.email);
  log("  未选大区的新账号：", DEMO.newbie.name, DEMO.newbie.email);
  return { mcId: mc.id };
}

if (require.main === module) {
  (async () => {
    loadEnv();
    if (process.argv.includes("--supabase")) await supabaseUsers();
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined });
    // --if-empty：库里已经有玩家时什么都不做（测试版部署时用，避免重启清空大家的数据）
    if (process.argv.includes("--if-empty")) {
      const { rows } = await pool.query("select count(*)::int n from profiles");
      if (rows[0].n > 0) { console.log("已有数据，跳过示例数据"); await pool.end(); return; }
    }
    await seed(pool);
    if (process.argv.includes("--supabase")) console.log(`  测试账号密码：${DEMO_PASSWORD}`);
    await pool.end();
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
