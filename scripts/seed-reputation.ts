/**
 * 信用演示数据：几场「已结束」的历史团和互评，让信用主页、找团大厅和申请者列表有内容可看。
 * 只在 npm run db:seed 时写入（测试用的 seed 不写，以免影响断言）。
 * 历史团通过真实的服务端流程产生：报名 → 录取 → 开始 → 结束 → 评价，最后把时间平移到过去。
 */
import type { Pool } from "pg";
import { createCharacter } from "../src/server/characters";
import { createEvent } from "../src/server/events";
import { submitSignup, reviewSignup } from "../src/server/signups";
import { startEvent, endEvent, submitReviews, publishExpiredReviews, setPrivacy } from "../src/server/reputation";

const iso = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
type P = { id: string; char: string; spec: string; role: "tank" | "healer" | "dps" };

export async function seedReputation(pool: Pool, ids: { leader: string; leaderChar: string; player: string; player2: string; usLeader: string; usLeaderChar: string; usPlayer: string }) {
  // 额外几位国服玩家
  const extra: [string, string, string, string, string, P["role"]][] = [
    ["00000000-0000-4000-8000-000000000021", "玩家·晨风", "晨风", "nightelf", "druid-resto", "healer"],
    ["00000000-0000-4000-8000-000000000022", "玩家·铁炉", "铁炉", "dwarf", "hunter-mm", "dps"],
    ["00000000-0000-4000-8000-000000000023", "玩家·霜语", "霜语", "gnome", "mage-frost", "dps"],
    ["00000000-0000-4000-8000-000000000024", "玩家·圣光", "圣光", "human", "paladin-holy", "healer"],
  ];
  const cn: P[] = [];
  for (const [id, name, cname, race, spec, role] of extra) {
    await pool.query("insert into profiles (id, display_name, region_id) values ($1,$2,'cn') on conflict do nothing", [id, name]);
    const c = await createCharacter(pool, id, "cn", { name: cname, realm_id: "cn-pvp", race_id: race, class_id: spec.split("-")[0], level: 60, spec_id: spec, roles: [role] });
    cn.push({ id, char: c.id, spec, role });
  }
  const { rows: mine } = await pool.query(
    "select user_id, id, name from characters where user_id = any($1) and realm_id = 'cn-pvp' and archived_at is null",
    [[ids.player, ids.player2]],
  );
  const mirC = mine.find((x) => x.name === "米瑞尔"), torC = mine.find((x) => x.name === "托尔根");
  cn.unshift({ id: ids.player2, char: torC.id, spec: "warrior-prot", role: "tank" }, { id: ids.player, char: mirC.id, spec: "priest-holy", role: "healer" });

  const base = {
    description: "", loot_note: "", class_preferences: "", progress_note: "", gear_requirements: "", discord_invite: "", rules: "",
    timezone: "Asia/Shanghai", min_level: 60, group_size: 5, visibility: "public", style_id: "progression", loot_id: "ms_os",
    gather_at: iso(0.8), start_at: iso(1), signup_deadline: iso(0.5), max_size: 10, quota_tank: 2, quota_healer: 3, quota_dps: 5,
  };
  async function pastRaid(
    organizer: string, leaderChar: string, region: string, title: string, instance: string, members: P[],
    reviews: [string, string, number, string[], string?][], daysAgo: number, closeWindow = true,
  ) {
    const ev = await createEvent(pool, { id: organizer, emailVerified: true, regionId: region },
      { ...base, title, instance_id: instance, leader_character_id: leaderChar }, { publish: true });
    for (const m of members) {
      const s = await submitSignup(pool, m.id, ev.id, { character_id: m.char, spec_id: m.spec, role: m.role, attendance: "confirmed" });
      await reviewSignup(pool, organizer, s.id, "accept");
    }
    await startEvent(pool, organizer, ev.id);
    await pool.query("update events set started_at = now() - interval '3 hours' where id=$1", [ev.id]);
    await endEvent(pool, organizer, ev.id);
    const by: Record<string, { reviewee_id: string; rating: number; tag_ids: string[]; comment: string }[]> = {};
    for (const [from, to, rating, tags, comment] of reviews) (by[from] ??= []).push({ reviewee_id: to, rating, tag_ids: tags, comment: comment ?? "" });
    for (const [from, list] of Object.entries(by)) await submitReviews(pool, from, ev.id, { reviews: list });
    const shift = `${daysAgo} days`;
    await pool.query(
      `update events set gather_at = gather_at - $2::interval - interval '1 hour', start_at = start_at - $2::interval - interval '1 hour',
              signup_deadline = signup_deadline - $2::interval - interval '1 hour', started_at = started_at - $2::interval,
              ended_at = ended_at - $2::interval, published_at = published_at - $2::interval,
              review_deadline = case when $3 then now() - interval '1 minute' else review_deadline end
        where id = $1`,
      [ev.id, shift, closeWindow],
    );
    await pool.query("update raid_reviews set created_at = created_at - $2::interval where event_id=$1", [ev.id, shift]);
    return ev.id;
  }

  const L = ids.leader;
  const [tor, mi, chen, tie, shuang, sheng] = cn;
  await pastRaid(L, ids.leaderChar, "cn", "周三 海加尔山巅 熟练团", "hyjal", [tor, mi, chen, tie, shuang], [
    [tor.id, L, 5, ["l_excellent", "l_fair", "l_organized"], "节奏稳，讲解清楚"],
    [mi.id, L, 5, ["l_excellent", "l_teacher"]],
    [chen.id, L, 5, ["l_fair", "l_loot"], "分配透明，下次还来"],
    [tie.id, L, 4, ["l_efficient"]],
    [shuang.id, L, 5, ["l_excellent", "l_calm"]],
    [L, tor.id, 5, ["t_wall", "t_threat", "g_reliable"]],
    [L, mi.id, 5, ["h_angel", "h_mana"]],
    [L, tie.id, 4, ["d_steady", "g_punctual"]],
    [mi.id, tor.id, 5, ["t_safe", "g_team"]],
    [tor.id, mi.id, 5, ["h_angel", "g_iq"]],
    [chen.id, shuang.id, 4, ["d_switch"]],
  ], 9);
  await pastRaid(L, ids.leaderChar, "cn", "周六 奥妮克希亚", "ony", [tor, mi, sheng, tie, shuang], [
    [tor.id, L, 5, ["l_excellent", "l_mechanics"]],
    [mi.id, L, 4, ["l_organized"], "整体顺利，开团晚了十分钟"],
    [sheng.id, L, 5, ["l_newbie", "l_teacher"], "第一次来，讲得很耐心"],
    [tie.id, L, 5, ["l_fair", "l_again"]],
    [L, tor.id, 5, ["t_pace", "g_mechanics"]],
    [L, shuang.id, 5, ["d_carry", "d_kick"]],
    [L, sheng.id, 4, ["h_dispel"]],
    [tie.id, shuang.id, 5, ["d_carry", "g_iq"]],
    [shuang.id, tie.id, 3, ["d_x_output"]],
  ], 4);
  // 最近一场：评价窗口仍开放，米瑞尔还没有评价（演示评价页）
  await pastRaid(L, ids.leaderChar, "cn", "昨晚 深穴 练习", "barrow", [tor, mi, chen, tie], [
    [tor.id, L, 5, ["l_calm", "l_excellent"]],
  ], 1, false);

  // 美服：Garrok 有几条评价，Ashe 隐藏了团员评分
  const { rows: ashe } = await pool.query("select id from characters where user_id=$1 and realm_id='us-pvp'", [ids.usPlayer]);
  const usExtra: P[] = [];
  for (const [id, name, cname, race, spec, role] of [
    ["00000000-0000-4000-8000-000000000031", "Player·Brakka", "Brakka", "dwarf", "warrior-prot", "tank"],
    ["00000000-0000-4000-8000-000000000032", "Player·Seren", "Seren", "human", "priest-holy", "healer"],
  ] as const) {
    await pool.query("insert into profiles (id, display_name, region_id) values ($1,$2,'us') on conflict do nothing", [id, name]);
    const c = await createCharacter(pool, id, "us", { name: cname, realm_id: "us-pvp", race_id: race, class_id: spec.split("-")[0], level: 60, spec_id: spec, roles: [role] });
    usExtra.push({ id, char: c.id, spec, role });
  }
  const ash: P = { id: ids.usPlayer, char: ashe[0].id, spec: "rogue-combat", role: "dps" };
  await pastRaid(ids.usLeader, ids.usLeaderChar, "us", "Tuesday Onyxia", "ony", [...usExtra, ash], [
    [usExtra[0].id, ids.usLeader, 5, ["l_excellent", "l_punctual"]],
    [usExtra[1].id, ids.usLeader, 4, ["l_fair"]],
    [ash.id, ids.usLeader, 5, ["l_efficient", "l_again"]],
    [ids.usLeader, ash.id, 5, ["d_carry"]],
  ], 6);
  await setPrivacy(pool, ids.usPlayer, { leader_visibility: "all", member_visibility: "hidden" });
  await publishExpiredReviews(pool);
}
