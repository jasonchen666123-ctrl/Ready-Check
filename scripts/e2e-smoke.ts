/**
 * 端到端冒烟测试：通过真实 HTTP 接口，用「团长」和「玩家」两个演示身份跑完整流程。
 * 需要服务以演示登录模式运行：
 *   AUTH_MODE=demo npm run dev            （或 build 后 DEMO_AUTH_ALLOW_PRODUCTION=true npm start）
 *   BASE_URL=http://localhost:3000 npm run e2e
 * 注意：会在数据库中新建活动和报名，建议对演示库运行（之后可 npm run db:reset）。
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const LEADER = "00000000-0000-4000-8000-000000000001";
const PLAYER = "00000000-0000-4000-8000-000000000002";
const PLAYER2 = "00000000-0000-4000-8000-000000000003";
const US_LEADER = "00000000-0000-4000-8000-000000000011";
const ASHE = "00000000-0000-4000-8000-000000000012";
const NEWBIE = "00000000-0000-4000-8000-000000000013";

class Client {
  cookie = "";
  constructor(public name: string) {}
  async req(path: string, init: { method?: string; body?: unknown } = {}) {
    const res = await fetch(BASE + path, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* HTML 页面 */ }
    return { status: res.status, json, text };
  }
  login(id: string) {
    return this.req("/api/auth/demo", { body: { userId: id } });
  }
}

let passed = 0;
function check(cond: unknown, label: string, detail?: unknown) {
  if (!cond) {
    console.error(`✗ ${label}`, detail ?? "");
    process.exit(1);
  }
  passed++;
  console.log(`✓ ${label}`);
}
const iso = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

async function main() {
  const leader = new Client("团长"), player = new Client("玩家"), player2 = new Client("玩家2"), guest = new Client("游客");
  check((await leader.login(LEADER)).status === 200, "团长演示登录");
  check((await player.login(PLAYER)).status === 200, "玩家演示登录");
  check((await player2.login(PLAYER2)).status === 200, "玩家2演示登录");

  // 1. 团长建团并发布：大区、区服、阵营从出团角色带入
  const leaderChars = (await leader.req("/api/characters")).json;
  const kaelis = leaderChars.find((c: any) => c.realm_id === "cn-pvp" && c.faction === "alliance");
  const created = await leader.req("/api/events", {
    body: {
      publish: true,
      event: {
        title: "E2E 黑石塔上层", instance_id: "ubrs", leader_character_id: kaelis.id,
        style_id: "progression", loot_id: "ms_os", timezone: "America/Vancouver",
        gather_at: iso(47), start_at: iso(48), signup_deadline: iso(24),
        max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3, gather_location: "斯坦索姆正门",
      },
    },
  });
  check(created.status === 200 && created.json.status === "published", "团长建团并发布", created.json);
  const eventId = created.json.id as string;

  // 2. 玩家在大厅找到它（按中文副本名搜索 + 缺治疗）
  const found = await player.req(`/api/events?q=${encodeURIComponent("斯坦索姆")}&roles=healer`);
  check(found.json.items.some((e: any) => e.id === eventId), "玩家按副本名与缺治疗筛选找到活动");

  // 3. 玩家报名（牧师 → 神圣 → 治疗，带私密备注）
  const chars = (await player.req("/api/characters")).json;
  const priest = chars.find((c: any) => c.class_id === "priest");
  const signup = await player.req(`/api/events/${eventId}/signups`, {
    body: { character_id: priest.id, spec_id: "priest-holy", role: "healer", attendance: "late",
      late_eta: iso(48.2), experience: "通关 5 次", private_note: "E2E-私密备注" },
  });
  check(signup.status === 200 && signup.json.status === "pending", "玩家报名后显示待审核", signup.json);
  const dup = await player.req(`/api/events/${eventId}/signups`, {
    body: { character_id: priest.id, spec_id: "priest-holy", role: "healer", attendance: "confirmed" },
  });
  check(dup.status === 409 && dup.json.code === "DUPLICATE_SIGNUP", "重复报名被拒绝（409）");
  const horde = chars.find((c: any) => c.faction === "horde");
  const wrong = await player.req(`/api/events/${eventId}/signups`, {
    body: { character_id: horde.id, spec_id: "shaman-resto", role: "healer", attendance: "confirmed" },
  });
  check(wrong.status === 400 && /区服|阵营/.test(wrong.json.error), "区服/阵营不符给出明确原因", wrong.json);
  const mine = (await player.req("/api/me/signups")).json;
  check(mine.some((s: any) => s.event_id === eventId && s.status === "pending"), "刷新后「我的活动」仍显示待审核");

  // 4. 越权：玩家调用团长接口
  check((await player.req(`/api/events/${eventId}/signups`)).status === 403, "玩家查看报名列表 → 403");
  check((await player.req(`/api/signups/${signup.json.id}/review`, { body: { action: "accept" } })).status === 403, "玩家录取 → 403");
  check((await player.req(`/api/events/${eventId}/roster/publish`, { method: "POST" })).status === 403, "玩家发布名单 → 403");
  check((await player.req(`/api/events/${eventId}/roster/draft`)).status === 403, "玩家读取名单草稿 → 403");
  check((await guest.req(`/api/events/${eventId}/signups`)).status === 401, "游客调用管理接口 → 401");

  // 5. 团长审核：玩家2 坦克也来报名；团长按职责筛选、录取、分队
  const c2 = (await player2.req("/api/characters")).json[0];
  const s2 = await player2.req(`/api/events/${eventId}/signups`, {
    body: { character_id: c2.id, spec_id: "warrior-prot", role: "tank", attendance: "confirmed" },
  });
  check(s2.status === 200, "玩家2 以坦克报名");
  const healers = (await leader.req(`/api/events/${eventId}/signups?role=healer`)).json;
  check(healers.length === 1 && healers[0].private_note === "E2E-私密备注", "团长按职责筛选，可见私密备注");
  check(!JSON.stringify(healers).includes("@"), "团长视图中也不含邮箱");
  check((await leader.req(`/api/signups/${signup.json.id}/review`, { body: { action: "accept" } })).json.status === "accepted", "团长录取治疗");
  check((await leader.req(`/api/signups/${s2.json.id}/review`, { body: { action: "accept" } })).json.status === "accepted", "团长录取坦克");
  check((await leader.req(`/api/signups/${s2.json.id}/group`, { body: { group_no: 1 } })).status === 200, "团长分队");

  // 6. 发布前：公开详情无名单、无私密字段
  let pub = await guest.req(`/api/events/${eventId}`);
  check(pub.json.roster === null, "名单未发布时，公开接口不返回名单");
  const v1 = await leader.req(`/api/events/${eventId}/roster/publish`, { method: "POST" });
  check(v1.json.version === 1, "团长发布名单 v1");

  // 7. 草稿改动不影响已发布名单；重新发布版本递增
  await leader.req(`/api/signups/${s2.json.id}/review`, { body: { action: "bench" } });
  pub = await guest.req(`/api/events/${eventId}/roster`);
  check(pub.json.roster.version === 1 && pub.json.roster.snapshot.members.length === 2, "修改草稿后公开名单仍为 v1");
  const v2 = await leader.req(`/api/events/${eventId}/roster/publish`, { method: "POST" });
  check(v2.json.version === 2, "重新发布名单 → v2");
  pub = await guest.req(`/api/events/${eventId}`);
  check(pub.json.roster.version === 2 && pub.json.roster.snapshot.bench.length === 1, "公开详情显示最新版本（含替补）");
  const raw = JSON.stringify(pub.json);
  check(!raw.includes("E2E-私密备注") && !raw.includes("@") && !raw.includes("private_note") && !raw.includes("user_id"),
    "游客拿不到邮箱、私密备注和账号 ID");
  check(Object.keys(pub.json.roster.snapshot.members[0]).sort().join() === "class_id,group_no,name,role,spec_id",
    "公开名单只含角色名、职业、专精、职责、分队");

  // 8. 玩家收到通知
  const notes = (await player.req("/api/notifications")).json;
  check(notes.some((n: any) => n.kind === "accepted") && notes.some((n: any) => n.kind === "roster_published"), "玩家收到录取与名单发布通知");

  // 9. 报名截止：直接调用接口也被拒绝
  const ev = (await leader.req(`/api/events/${eventId}`)).json.event;
  const upd = await leader.req(`/api/events/${eventId}`, { method: "PUT", body: { ...ev, signup_deadline: new Date(Date.now() - 60_000).toISOString() } });
  check(upd.status === 200, "团长把报名截止改到过去");
  const p2signups = (await player2.req("/api/me/signups")).json.find((s: any) => s.event_id === eventId);
  await player2.req(`/api/signups/${p2signups.id}/withdraw`, { method: "POST" });
  const late = await player2.req(`/api/events/${eventId}/signups`, {
    body: { character_id: c2.id, spec_id: "warrior-prot", role: "tank", attendance: "confirmed" },
  });
  check(late.status === 409 && late.json.code === "DEADLINE_PASSED", "截止后直接调用报名接口被拒绝");

  // 10. 页面渲染与 Discord 预览元数据
  const page = await guest.req(`/raids/${eventId}`);
  check(page.status === 200 && page.text.includes("E2E 黑石塔上层") && page.text.includes('property="og:description"'), "公开活动页可访问，带 Discord 预览信息");
  const rosterPage = await guest.req(`/raids/${eventId}/roster`);
  check(rosterPage.status === 200 && !rosterPage.text.includes("E2E-私密备注"), "公开名单页可访问且无私密字段");

  // 11. 大区 → 区服 → 角色
  const fresh = new Client("新玩家");
  check((await fresh.login(NEWBIE)).status === 200, "未选大区的新账号登录");
  const noRegion = await fresh.req("/api/events");
  check(noRegion.status === 428 && noRegion.json.code === "REGION_REQUIRED", "没选大区时找团接口要求先选大区");
  const lobbyGate = await fresh.req("/raids");
  check(lobbyGate.status === 200 && lobbyGate.text.includes("先选择你的大区"), "没选大区时进入大厅先显示大区选择");
  check((await fresh.req("/api/region", { body: { region_id: "us" } })).status === 200, "新账号选择美服");
  const fresh2 = new Client("新玩家·另一台设备");
  await fresh2.login(NEWBIE);
  const usOnly = (await fresh2.req("/api/events")).json.items;
  check(usOnly.length > 0 && usOnly.every((e: any) => e.realm_id.startsWith("us-")), "换设备登录仍是美服，只看到美服活动", usOnly);
  const sneaky = (await fresh2.req("/api/events?region=cn&realm=cn-pvp")).json.items;
  check(sneaky.length === 0, "URL 里塞国服大区和区服也看不到国服活动");

  const ashe = new Client("Ashe");
  await ashe.login(ASHE);
  const asheChars = (await ashe.req("/api/characters")).json;
  check(asheChars.length === 2 && new Set(asheChars.map((c: any) => c.realm_id)).size === 2, "Ashe 在美服两个区服各有一个角色，独立保存");
  const usLeader = new Client("Garrok");
  await usLeader.login(US_LEADER);
  const thalia = (await usLeader.req("/api/characters")).json.find((c: any) => c.realm_id === "us-normal");
  const evB = await usLeader.req("/api/events", {
    body: { publish: true, event: {
      title: "E2E 区服 B", instance_id: "ubrs", leader_character_id: thalia.id, style_id: "pug", loot_id: "roll",
      timezone: "America/Los_Angeles", gather_at: iso(47), start_at: iso(48), signup_deadline: iso(24),
      max_size: 5, quota_tank: 1, quota_healer: 1, quota_dps: 3 } },
  });
  check(evB.status === 200, "美服团长用区服 B 的角色建团", evB.json);
  const opts = (await ashe.req(`/api/events/${evB.json.id}/my-characters`)).json;
  check(opts.characters.length === 1 && opts.characters[0].realm_id === "us-normal" && opts.characters[0].class_id === "mage",
    "在区服 B 报名时只出现区服 B 的法师，不出现区服 A 的盗贼", opts);
  const rogue = asheChars.find((c: any) => c.class_id === "rogue");
  const wrongRealm = await ashe.req(`/api/events/${evB.json.id}/signups`, {
    body: { character_id: rogue.id, spec_id: "rogue-combat", role: "dps", attendance: "confirmed" },
  });
  check(wrongRealm.status >= 400 && wrongRealm.json.code === "CHARACTER_MISMATCH", "直接调用接口用区服 A 角色报名区服 B 被拒绝");
  const cross = await ashe.req("/api/characters", { body: { name: "跨区", realm_id: "cn-pvp", race_id: "human", class_id: "rogue", level: 60 } });
  check(cross.status === 400, "不能在当前大区以外登记角色");

  const g = new Client("游客·未选大区");
  check((await g.req("/api/events")).status === 428, "游客未选大区时找团接口要求先选大区");
  await g.req("/api/region", { body: { region_id: "kr" } });
  const krList = (await g.req("/api/events")).json.items;
  check(krList.every((e: any) => e.realm_id.startsWith("kr-")), "游客选韩服后只看到韩服活动");

  // 12. 玩家信用与双向评价
  const mi = new Client("米瑞尔·评价");
  await mi.login(PLAYER);
  const tasks = (await mi.req("/api/me/review-tasks")).json;
  const bwl = tasks.find((t: any) => t.title.includes("深穴"));
  check(!!bwl && bwl.pending > 0, "活动结束后自动生成评价任务", tasks);
  const sheet = (await mi.req(`/api/events/${bwl.id}/reviews`)).json;
  const lead = sheet.targets.find((t: any) => t.kind === "leader");
  const tankT = sheet.targets.find((t: any) => t.combat_role === "tank");
  check(lead.tags.every((t: any) => t.category === "leader") && tankT.tags.some((t: any) => t.category === "tank"),
    "评价页按对方身份和职责给出不同标签");
  const sub = await mi.req(`/api/events/${bwl.id}/reviews`, { body: { reviews: [
    { reviewee_id: lead.user_id, rating: 5, tag_ids: ["l_excellent"], comment: "开荒指挥很清楚" },
    { reviewee_id: tankT.user_id, rating: 5, tag_ids: ["t_wall"] },
  ] } });
  check(sub.status === 200 && sub.json.saved === 2, "批量提交两条独立评价", sub.json);
  const again = await mi.req(`/api/events/${bwl.id}/reviews`, { body: { reviews: [{ reviewee_id: lead.user_id, rating: 1 }] } });
  check(again.json.saved === 0, "同一活动不能重复评价同一人");
  const outsider = new Client("Ashe·评价");
  await outsider.login(ASHE);
  check((await outsider.req(`/api/events/${bwl.id}/reviews`, { body: { reviews: [{ reviewee_id: lead.user_id, rating: 1 }] } })).status === 403,
    "没参加的人不能评价");
  const prof = (await new Client("游客·主页").req(`/api/players/${LEADER}`)).json;
  check(prof.leader.count >= 9 && prof.leader.avg > 4 && prof.member.count === 0, "团长与团员信用分开统计，新身份显示暂无评价", prof.leader);
  check(prof.leader.recent.every((r: any) => !("reviewer_id" in r)), "公开评价不含评价者身份");
  const ashePage = (await new Client("游客·Ashe").req(`/api/players/${ASHE}`)).json;
  check(ashePage.member.visibility === "hidden" && !("avg" in ashePage.member), "隐藏的团员评分对外显示未公开，不给分数");
  const lobbyRep = (await leader.req("/api/events")).json.items;
  check(lobbyRep.every((e: any) => e.leader_rep && e.commander_name), "找团卡片带指挥身份和团长信用");
  const sorted = (await leader.req("/api/events?min_leader_score=4.5&sort=leader")).json.items;
  check(sorted.every((e: any) => e.leader_rep.avg >= 4.5), "按团长最低评分筛选");
  check((await mi.req("/api/admin/reviews")).status === 403, "普通玩家不能进入评价审核");
  check((await mi.req("/api/me/reputation-privacy", { method: "PUT", body: { leader_visibility: "all", member_visibility: "no_text" } })).status === 200,
    "玩家可以分别设置团长/团员评分隐私");

  console.log(`\n全部通过：${passed} 项。活动链接：${BASE}/raids/${eventId}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
