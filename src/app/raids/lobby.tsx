"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, getActiveCharacterId, lookup, setActiveCharacterId, useDictionary, useTimeZone } from "@/lib/client";
import { localDayRange, tonightRange, tzAbbr } from "@/lib/time";
import { FACTION_LABEL, ROLE_LABEL, type Dictionary, type Role } from "@/lib/constants";
import { EventCard, type EventRow } from "@/components/event-card";
import { useReviewTags } from "@/components/reputation";
import { Empty, ErrorBox } from "@/components/ui";
import { SpecIcon } from "@/components/art";
import { useRegionId, useSession } from "@/components/session";
import { RealmPicker, RegionChooser } from "@/components/region";

type Character = {
  id: string; name: string; realm_id: string; faction: "alliance" | "horde"; class_id: string;
  spec_id: string | null; off_spec_id: string | null; roles: Role[]; level: number;
};

/** 角色可打职责：自填优先，否则按主/备专精推导，再否则按职业全部专精 */
export function characterRoles(ch: Character, dict: Dictionary | null): Role[] {
  if (ch.roles?.length) return ch.roles;
  const specs = dict?.specs ?? [];
  const from = specs.filter((s) => s.id === ch.spec_id || s.id === ch.off_spec_id);
  const src = from.length ? from : specs.filter((s) => s.class_id === ch.class_id);
  return [...new Set(src.flatMap((s) => s.roles))];
}

type Filters = {
  q: string; instance: string; realm: string; faction: string; style: string; loot: string;
  date: string; roles: Role[]; phase: string;
  /** 团长信用 */
  minScore: string; minRaids: string; leaderTags: string[]; review: string; leaderPublic: string; sort: string;
};
/** 大区不在筛选里：它来自账号资料，后端强制，清空筛选也不会跨大区 */
const EMPTY: Filters = { q: "", instance: "", realm: "", faction: "", style: "", loot: "", date: "", roles: [], phase: "upcoming",
  minScore: "", minRaids: "", leaderTags: [], review: "", leaderPublic: "", sort: "" };
/** 团员挑团时常用的团长标签（标签名来自后端字典） */
const LEADER_FILTER_TAGS = ["l_excellent", "l_fair", "l_newbie", "l_efficient"];

export function Lobby() {
  const dict = useDictionary();
  const tz = useTimeZone();
  const session = useSession();
  // 我组织的、还没结束的团：团长工具的入口不受大区筛选影响
  const [led, setLed] = useState<{ id: string }[] | null>(null);
  useEffect(() => {
    if (!session) { setLed(null); return; }
    api("/api/me/events")
      .then((rows: any[]) => setLed(rows.filter((e) => e.status !== "cancelled" && e.status !== "completed" && new Date(e.start_at).getTime() > Date.now() - 6 * 3600_000)))
      .catch(() => setLed(null));
  }, [session]);
  const regionId = useRegionId();
  const L = lookup(dict);
  const region = dict?.regions.find((g) => g.id === regionId);
  const rtags = useReviewTags();

  const [chars, setChars] = useState<Character[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [quick, setQuick] = useState({ tonight: false, sameRealm: false, myRole: false });
  const [f, setF] = useState<Filters>(EMPTY);
  const [showMore, setShowMore] = useState(false);
  const [items, setItems] = useState<EventRow[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || !regionId) return;
    api<Character[]>("/api/characters").then((list) => {
      setChars(list);
      const saved = getActiveCharacterId();
      setActiveId(list.find((c) => c.id === saved)?.id ?? list[0]?.id ?? null);
    }).catch(() => {});
  }, [session]);

  const active = chars.find((c) => c.id === activeId) ?? null;
  const myRoles = active ? characterRoles(active, dict) : [];

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (f.q) p.set("q", f.q);
    if (f.instance) p.set("instance", f.instance);
    if (f.style) p.set("style", f.style);
    if (f.loot) p.set("loot", f.loot);
    if (f.phase) p.set("phase", f.phase);
    if (f.minScore) p.set("min_leader_score", f.minScore);
    if (f.minRaids) p.set("min_leader_raids", f.minRaids);
    if (f.leaderTags.length) p.set("leader_tags", f.leaderTags.join(","));
    if (f.review) p.set("review", f.review);
    if (f.leaderPublic) p.set("leader_public", f.leaderPublic);
    if (f.sort) p.set("sort", f.sort);
    // 快捷筛选与手动筛选叠加；快捷筛选以当前角色为准
    const realm = quick.sameRealm && active ? active.realm_id : f.realm;
    const faction = quick.sameRealm && active ? active.faction : f.faction;
    if (realm) p.set("realm", realm);
    if (faction) p.set("faction", faction);
    const roles = quick.myRole && active ? myRoles : f.roles;
    if (roles.length) p.set("roles", roles.join(","));
    if (tz) {
      if (quick.tonight) {
        const r = tonightRange(new Date(), tz);
        p.set("from", r.from.toISOString());
        p.set("to", r.to.toISOString());
      } else if (f.date) {
        const r = localDayRange(f.date, tz);
        p.set("from", r.from.toISOString());
        p.set("to", r.to.toISOString());
      }
    }
    return p.toString();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, quick, activeId, tz, dict, chars]);

  const load = useCallback(async (pg: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ items: EventRow[]; total: number }>(`/api/events?${params}&page=${pg}`);
      setItems((prev) => (pg === 1 ? res.items : [...prev, ...res.items]));
      setTotal(res.total);
      setPage(pg);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    if (!tz || !regionId) return;
    const t = setTimeout(() => load(1), f.q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, tz, f.q, regionId]);

  const anyFilter = quick.tonight || quick.sameRealm || quick.myRole ||
    JSON.stringify({ ...f, phase: "" }) !== JSON.stringify({ ...EMPTY, phase: "" }) || f.phase !== "upcoming";
  const clearAll = () => { setQuick({ tonight: false, sameRealm: false, myRole: false }); setF(EMPTY); };
  const set = (k: keyof Filters, v: string | string[]) => setF((x) => ({ ...x, [k]: v }));
  const toggleRole = (r: Role) => setF((x) => ({ ...x, roles: x.roles.includes(r) ? x.roles.filter((y) => y !== r) : [...x.roles, r] }));

  if (!regionId) return <RegionChooser required />;

  const nMore = [f.q, f.realm, f.faction, f.instance, f.date, f.style, f.loot, f.minScore, f.minRaids, f.review, f.leaderPublic, f.sort].filter(Boolean).length
    + f.roles.length + f.leaderTags.length + (f.phase !== "upcoming" ? 1 : 0);
  const tzName = tz ? tzAbbr(new Date(), tz) : "";
  return (
    <>
      <header className="page-head lobby-head">
        <div>
          <h1>今晚打哪个团？</h1>
          <p className="sub">
            {active
              ? <>按你的角色 {active.name}（{L.realm[active.realm_id]?.name_zh ?? active.realm_id}，{FACTION_LABEL[active.faction]}，{myRoles.map((r) => ROLE_LABEL[r]).join("、")}）匹配可报名的团。</>
              : <>只显示 <Link href="/me#region" className="region-inline">{region?.name_zh ?? regionId.toUpperCase()}</Link> 的区服和活动。</>}
            {tzName && <>时间按你的时区 {tzName} 显示。</>}
          </p>
        </div>
        {session && (
          <div className="row" style={{ gap: 8, flex: "none" }}>
            {led && led.length > 0 && (
              <Link className="btn" href={led.length === 1 ? `/leader/raids/${led[0].id}` : "/my/events?tab=led"}>
                团长工具 <span className="num">{led.length}</span>
              </Link>
            )}
            <Link className="btn btn-primary" href="/leader/raids/new">建团</Link>
          </div>
        )}
      </header>

      <div className="stack" style={{ marginBottom: 18, gap: 10 }}>
        {session && chars.length > 0 && (
          <>
            <div className="small muted">当前角色</div>
            <div className="chips hs">
              {chars.map((c) => (
                <button key={c.id} className="chip" aria-pressed={c.id === activeId}
                  onClick={() => { setActiveId(c.id); setActiveCharacterId(c.id); }}>
                  <SpecIcon specId={c.spec_id} classId={c.class_id} inline />
                  {c.name} · {L.cls[c.class_id]?.name_zh ?? c.class_id}
                  <span className="faint">{L.realm[c.realm_id]?.name_zh ?? ""}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="spread" style={{ alignItems: "flex-start" }}>
          <div className="chips" role="group" aria-label="快捷筛选">
            <button className="chip" aria-pressed={quick.tonight} onClick={() => setQuick((q) => ({ ...q, tonight: !q.tonight }))}>今晚</button>
            <button className="chip" aria-pressed={quick.sameRealm} disabled={!active}
              onClick={() => setQuick((q) => ({ ...q, sameRealm: !q.sameRealm }))}>同服同阵营</button>
            <button className="chip" aria-pressed={quick.myRole} disabled={!active}
              onClick={() => setQuick((q) => ({ ...q, myRole: !q.myRole }))}>要我的职责</button>
            <button className="chip" aria-pressed={f.sort === "leader"} onClick={() => set("sort", f.sort === "leader" ? "" : "leader")}>团长信用优先</button>
            <button className="chip" aria-pressed={f.minScore === "4.5"} onClick={() => set("minScore", f.minScore === "4.5" ? "" : "4.5")}>团长 4.5 星以上</button>
            <button className="chip" aria-pressed={f.review === "on"} onClick={() => set("review", f.review === "on" ? "" : "on")}>开启评价</button>
            {anyFilter && <button className="chip" onClick={clearAll}>清除筛选</button>}
          </div>
          <button className="chip" aria-pressed={showMore} aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
            筛选{nMore > 0 && <span className="nbd num">{nMore}</span>}
          </button>
        </div>
        {!active && (
          <p className="small muted">
            {session ? <><Link href="/my/characters" style={{ color: "var(--lava)" }}>添加本大区角色</Link>后可用「同服同阵营」「要我的职责」快速筛选。</>
              : <><Link href="/login" style={{ color: "var(--lava)" }}>登录</Link>并添加角色后，可按角色快速筛选。游客可以浏览本大区全部公开活动。</>}
          </p>
        )}

        {showMore && (
          <div className="panel stack filters-panel">
            <input
              className="input" type="search" placeholder="搜索副本或标题，中英文都可以（如 海加尔、Hyjal、深穴）"
              value={f.q} onChange={(e) => set("q", e.target.value)} aria-label="搜索"
            />
            <div className="grid4">
              <RealmPicker dict={dict} regionId={regionId} label="区服" allLabel="全部区服" value={quick.sameRealm && active ? active.realm_id : f.realm}
                disabled={quick.sameRealm && !!active} onChange={(v) => set("realm", v)} />
              <Select label="阵营" value={quick.sameRealm && active ? active.faction : f.faction} onChange={(v) => set("faction", v)}
                disabled={quick.sameRealm && !!active} options={[["alliance", "联盟"], ["horde", "部落"]]} />
              <Select label="副本" value={f.instance} onChange={(v) => set("instance", v)}
                options={dict?.instances.map((i) => [i.id, `${i.name_zh}（${i.name_en}）`])} />
              <label className="field"><span>日期</span>
                <input className="input" type="date" value={f.date} disabled={quick.tonight} onChange={(e) => set("date", e.target.value)} />
              </label>
            </div>
            <div className="row small">
              <span className="muted">需要的职责</span>
              <div className="chips">
                {(["tank", "healer", "dps"] as Role[]).map((r) => (
                  <button key={r} className="chip" aria-pressed={quick.myRole && active ? myRoles.includes(r) : f.roles.includes(r)}
                    disabled={quick.myRole && !!active} onClick={() => toggleRole(r)}>{ROLE_LABEL[r]}</button>
                ))}
              </div>
            </div>
            <div className="grid2">
              <Select label="团风格" value={f.style} onChange={(v) => set("style", v)} options={dict?.raidStyles.map((s) => [s.id, s.name_zh])} />
              <Select label="分配方式" value={f.loot} onChange={(v) => set("loot", v)} options={dict?.lootMethods.map((s) => [s.id, s.name_zh])} />
              <Select label="活动状态" value={f.phase} onChange={(v) => set("phase", v || "upcoming")} allLabel="未开打（招募中与报名关闭）"
                options={[["open", "招募中"], ["closed", "报名关闭"], ["cancelled", "已取消"]]} />
              <Select label="排序" value={f.sort} onChange={(v) => set("sort", v)} allLabel="按开打时间"
                options={[["leader", "按团长信用（加权）"]]} />
            </div>
            <div className="section-title" style={{ marginTop: 6 }}>团长信用</div>
            <div className="grid2">
              <Select label="团长最低评分" value={f.minScore} onChange={(v) => set("minScore", v)} allLabel="不限"
                options={[["4.5", "4.5 星以上"], ["4", "4 星以上"], ["3.5", "3.5 星以上"]]} />
              <Select label="团长带团次数" value={f.minRaids} onChange={(v) => set("minRaids", v)} allLabel="不限"
                options={[["3", "3 次以上"], ["10", "10 次以上"], ["30", "30 次以上"]]} />
              <Select label="团队评价" value={f.review} onChange={(v) => set("review", v)} allLabel="不限"
                options={[["on", "开启评价"], ["off", "不评价"]]} />
              <Select label="团长评分公开" value={f.leaderPublic} onChange={(v) => set("leaderPublic", v)} allLabel="不限"
                options={[["1", "已公开"], ["0", "未公开"]]} />
            </div>
            <div className="chips" role="group" aria-label="团长标签">
              {LEADER_FILTER_TAGS.map((id) => (
                <button key={id} className="rtag" aria-pressed={f.leaderTags.includes(id)}
                  onClick={() => set("leaderTags", f.leaderTags.includes(id) ? f.leaderTags.filter((x) => x !== id) : [...f.leaderTags, id])}>
                  {rtags[id]?.name_zh ?? id}
                </button>
              ))}
            </div>
            <p className="small faint">评分未公开的团长不参与评分、次数和标签筛选。</p>
          </div>
        )}
        {!loading && items.length > 0 && <div className="small muted">{total} 个{f.phase === "upcoming" ? "未开打" : ""}活动</div>}
      </div>

      <ErrorBox error={error} />
      {!loading && items.length === 0 && !error && (
        <Empty action={anyFilter ? <button className="btn" onClick={clearAll}>清除筛选</button>
          : session ? <Link className="btn btn-primary" href="/leader/raids/new">发起一个团</Link> : null}>
          {anyFilter ? "没有符合条件的活动。换个条件试试。" : "现在还没有招募中的活动。"}
        </Empty>
      )}
      <div className="cards">
        {items.map((ev) => <EventCard key={ev.id} ev={ev} dict={dict} tags={rtags} />)}
      </div>
      <div className="row" style={{ justifyContent: "center", marginTop: 16 }}>
        {loading && <span className="muted small">加载中…</span>}
        {!loading && items.length < total && (
          <button className="btn" onClick={() => load(page + 1)}>加载更多（还有 {total - items.length} 个）</button>
        )}
      </div>
    </>
  );
}

function Select({ label, value, onChange, options, disabled, allLabel = "全部" }: {
  label: string; value: string; onChange: (v: string) => void; options?: [string, string][]; disabled?: boolean; allLabel?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options?.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}
