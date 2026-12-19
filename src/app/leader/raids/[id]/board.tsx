"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, lookup, toast, useTimeZone } from "@/lib/client";
import { ATTENDANCE_LABEL, ROLE_LABEL, type Role } from "@/lib/constants";
import { formatDate, formatLocal } from "@/lib/time";
import { RaidIcon, WowIcon, specIconKey } from "@/components/art";
import { nm, tt } from "@/lib/i18n";
import { lang, isZh } from "@/lib/i18n";
import { intlLocale } from "@/lib/i18n";
import { CharHover } from "@/components/char-hover";

type ActFn = (key: string, fn: () => Promise<unknown>, ok?: string) => Promise<void>;
type Pos = "tank" | "healer" | "ranged" | "melee";

/** 远程输出专精（其余输出专精算近战），用于报名表的职责统计 */
const RANGED = new Set(["priest-shadow", "mage-frost", "mage-arcane", "mage-fire", "warlock-destro", "warlock-aff", "warlock-demo",
  "hunter-mm", "hunter-bm", "hunter-surv", "shaman-ele", "druid-balance"]);
const posOf = (s: any): Pos => (s.role === "dps" ? (RANGED.has(s.spec_id) ? "ranged" : "melee") : s.role);

function SpecMark({ s }: { s: any }) {
  return <span className="wiw"><WowIcon k={specIconKey(s.spec_id, s.char_snapshot.class_id, s.role)} /></span>;
}

function relTime(iso: string) {
  const ms = Date.parse(iso) - Date.now();
  const rf = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
  return Math.abs(ms) < 864e5 ? rf.format(Math.round(ms / 36e5), "hour") : rf.format(Math.round(ms / 864e5), "day");
}

/** 团长的其他活动：横向切换（与演示版一致） */
export function EventPicker({ currentId }: { currentId: string }) {
  const tz = useTimeZone();
  const [list, setList] = useState<any[]>([]);
  useEffect(() => { api("/api/me/events").then((l) => setList(l.filter((e: any) => e.status === "published" || e.id === currentId))).catch(() => {}); }, [currentId]);
  if (list.length < 2) return null;
  return (
    <div className="evpick" role="list" aria-label={tt("我组织的活动")}>
      {list.map((e) => (
        <Link key={e.id} role="listitem" href={`/leader/raids/${e.id}`} aria-current={e.id === currentId ? "page" : undefined}>
          <RaidIcon instanceId={e.instance_id} />
          <span className="stack" style={{ gap: 0 }}>
            <b className="small">{e.title}</b>
            <span className="small muted">{tz ? `${formatDate(e.start_at, tz)} ${formatLocal(e.start_at, tz, { withDate: false })}` : ""}{tt(" · 待定 {0}", e.candidate_count ?? 0)}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}

/** 报名表：按职业排开所有报名，点名字录取，再点一次移到替补 */
export function Board({ ev, signups, dict, act, busy, onEdit, onCompose }: {
  ev: any; signups: any[]; dict: any; act: ActFn; busy: string | null; onEdit: () => void; onCompose: () => void;
}) {
  const tz = useTimeZone();
  const L = lookup(dict);
  const live = signups.filter((s) => s.status !== "withdrawn");
  const order = useMemo(() => {
    const m = new Map<string, number>();
    [...signups].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).forEach((s, i) => m.set(s.id, i + 1));
    return m;
  }, [signups]);
  const picked = live.filter((s) => s.status === "accepted");
  const pc = (k: Pos) => picked.filter((s) => posOf(s) === k).length;
  const ac = (k: Pos) => live.filter((s) => posOf(s) === k).length;
  const dpsPicked = pc("ranged") + pc("melee");
  const editable = ev.status === "published";

  const toggle = (s: any) => {
    if (!editable) return;
    if (s.status === "accepted") return act(`${s.id}:bench`, () => api(`/api/signups/${s.id}/review`, { body: { action: "bench" } }), tt("{0} 移到替补", s.char_snapshot.name));
    return act(`${s.id}:accept`, () => api(`/api/signups/${s.id}/review`, { body: { action: "accept" } }), tt("已选 {0}", s.char_snapshot.name));
  };

  const RoleBox = ({ k, label, quota }: { k: Pos; label: string; quota?: number }) => {
    const n = pc(k);
    return (
      <div className={`lbrole r-${k === "ranged" || k === "melee" ? "dps" : k}`}>
        <WowIcon k={`role-${k}`} className="wi role" />{label}
        <b className={quota != null && n > quota ? "over" : ""}>{n}{quota != null ? `/${quota}` : ""}</b>
        <span className="faint">({ac(k)})</span>
      </div>
    );
  };

  const Entry = ({ s }: { s: any }) => (
    <button className={`lbe ${s.status === "accepted" ? "on" : ""} ${s.status === "bench" ? "bn" : ""} ${s.status === "rejected" ? "rj" : ""}`}
      aria-pressed={s.status === "accepted"} disabled={!editable || !!busy} onClick={() => toggle(s)}
      aria-label={`${s.char_snapshot.name} · ${nm(L.spec[s.spec_id]) ?? ""}${isZh() ? "" : " "}${nm(L.cls[s.char_snapshot.class_id]) ?? ""} · ${ROLE_LABEL[s.role as Role]}`}>
      <SpecMark s={s} />
      <span className="no num">{order.get(s.id)}</span>
      <span className="nm"><CharHover characterId={s.character_id} synced={!!s.bnet_synced_at} verified={!!s.bnet_verified_at} inButton>{s.char_snapshot.name}</CharHover></span>
      {s.status === "bench" && <span className="at">{tt("替补")}</span>}
      {s.status === "rejected" && <span className="at">{tt("未录取")}</span>}
      {s.status !== "bench" && s.status !== "rejected" && s.attendance !== "confirmed" && <span className="at">{ATTENDANCE_LABEL[s.attendance as "late"]}</span>}
    </button>
  );

  const Col = ({ title, color, list, icon }: { title: string; color: string; list: any[]; icon: string }) =>
    list.length ? (
      <div className="lbcol">
        <h4 style={{ color }}><WowIcon k={icon} />{title} <span className="faint">({list.length})</span></h4>
        {list.map((s) => <Entry key={s.id} s={s} />)}
      </div>
    ) : null;

  return (
    <div className="lboard">
      <div className="lbhead">
        <div>
          <h2>{ev.title}</h2>
          <div className="lbmeta">
            <span>{tt("团长")}{" "}<b>{ev.leader_name}</b></span>
            <span>{live.length}{" "}{tt("人报名")}</span>
            <span>{tz ? `${formatDate(ev.start_at, tz)} ${formatLocal(ev.start_at, tz, { withDate: false })}` : ""}</span>
            <span>{relTime(ev.start_at)}</span>
            <span>{nm(L.realm[ev.realm_id])} · {ev.faction === "alliance" ? tt("联盟") : tt("部落")}</span>
          </div>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={onEdit}>{tt("编辑团信息")}</button>
          <span className="lbpick">{tt("已选")}{" "}<span className="num">{picked.length}/{ev.max_size}</span></span>
        </div>
      </div>
      <div className="lbroles">
        <RoleBox k="tank" label={tt("坦克")} quota={ev.quota_tank} />
        <RoleBox k="healer" label={tt("治疗")} quota={ev.quota_healer} />
        <RoleBox k="ranged" label={tt("远程")} />
        <RoleBox k="melee" label={tt("近战")} />
        <span className="small muted">DPS <b className={dpsPicked > ev.quota_dps ? "over" : ""}>{dpsPicked}/{ev.quota_dps}</b></span>
      </div>
      <p className="small muted" style={{ margin: "0 0 14px" }}>
        {editable ? tt("点名字录取，再点一次移到替补。玩家会收到录取或替补通知；名单要到「发布名单」发布后才公开。") : tt("活动不在招募状态，报名表只能查看。")}
      </p>
      {live.length === 0 ? <p className="muted">{tt("还没有人报名。把活动链接发到 Discord 招人吧。")}</p> : (
        <div className="lbcols">
          <Col title={tt("坦克")} color="var(--text)" list={live.filter((s) => s.role === "tank")} icon="role-tank" />
          {dict?.classes.map((c: any) => (
            <Col key={c.id} title={nm(c)} color={c.color} list={live.filter((s) => s.role !== "tank" && s.char_snapshot.class_id === c.id)} icon={`cls-${c.id}`} />
          ))}
        </div>
      )}
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn btn-primary" onClick={onCompose}>{tt("编组 ·")}{" "}{picked.length}/{ev.max_size}</button>
      </div>
    </div>
  );
}

/** 编组：拖动成员到小队（电脑和手机都行），也可以先点成员再点空位；拖到或点「未分队」移回。
 *  拖到别人身上：那一队满了就两人对调。改动先进草稿，发布名单后才公开 */
export function Composer({ ev, signups, dict, act, busy, onBoard, onPublish }: {
  ev: any; signups: any[]; dict: any; act: ActFn; busy: string | null; onBoard: () => void; onPublish: () => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const L = lookup(dict);
  const G = Math.ceil(ev.max_size / ev.group_size);
  const acc = signups.filter((s) => s.status === "accepted").sort((a, b) => a.slot_order - b.slot_order);
  const pool = acc.filter((s) => !s.group_no);
  const inGroup = (g: number) => acc.filter((s) => s.group_no === g);
  const picked = acc.find((s) => s.id === pick);

  const place = async (g: number | null, who = picked) => {
    if (!who) return;
    const s = who;
    setPick(null);
    if ((s.group_no ?? null) === g) return;
    await act(`${s.id}:group`, () => api(`/api/signups/${s.id}/group`, { body: { group_no: g } }));
  };

  /** 拖到某个成员身上：对方那队还有空位就直接放进去，满了就两人对调 */
  const dropOn = async (s: any, target: any) => {
    if (s.id === target.id) return;
    const g = target.group_no ?? null;
    if (g === null || inGroup(g).length < ev.group_size) return place(g, s);
    const from = s.group_no ?? null;
    setPick(null);
    await act(`${s.id}:swap`, async () => {
      await api(`/api/signups/${s.id}/group`, { body: { group_no: null } });
      await api(`/api/signups/${target.id}/group`, { body: { group_no: from } });
      await api(`/api/signups/${s.id}/group`, { body: { group_no: g } });
    }, tt("已对调"));
  };

  // ---- 拖动（鼠标和手指都用 Pointer 事件；移动超过几像素才算拖，不然就是点选） ----
  const drag = useRef<{ id: string; x: number; y: number; moved: boolean; pid: number } | null>(null);
  const justDragged = useRef(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const targetAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-drop]") ?? null;
  const onDown = (e: React.PointerEvent, s: any) => {
    if (busy || e.button !== 0) return;
    drag.current = { id: s.id, x: e.clientX, y: e.clientY, moved: false, pid: e.pointerId };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pid) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      if (!d.moved) { d.moved = true; setDragId(d.id); setPick(null); }
      e.preventDefault();
      setGhost({ x: e.clientX, y: e.clientY });
      setOver(targetAt(e.clientX, e.clientY)?.dataset.drop ?? null);
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pid) return;
      drag.current = null;
      if (!d.moved) return;
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 0);
      const t = e.type === "pointerup" ? targetAt(e.clientX, e.clientY)?.dataset.drop : undefined;
      setDragId(null); setGhost(null); setOver(null);
      const s = acc.find((x) => x.id === d.id);
      if (!s || !t) return;
      if (t === "pool") void place(null, s);
      else if (t.startsWith("g:")) void place(Number(t.slice(2)), s);
      else if (t.startsWith("m:")) { const target = acc.find((x) => x.id === t.slice(2)); if (target) void dropOn(s, target); }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  });
  const dragging = dragId ? acc.find((x) => x.id === dragId) : null;

  /** 自动编组：每队先放坦克和治疗，再平均分配输出 */
  const auto = async () => {
    const byRole = (r: string) => acc.filter((s) => s.role === r);
    const order = [...byRole("tank"), ...byRole("healer"), ...byRole("dps")];
    const target = new Map<string, number>();
    const used = Math.max(1, Math.min(G, Math.ceil(acc.length / ev.group_size)));
    const fill = Array(G).fill(0);
    order.forEach((s, i) => {
      let g = i % used;
      for (let k = 0; k < G && fill[g] >= ev.group_size; k++) g = (g + 1) % G;
      fill[g]++; target.set(s.id, g + 1);
    });
    await act("auto", async () => {
      // 先清空再分配，避免中途某队暂时超员
      for (const s of acc) if (s.group_no) await api(`/api/signups/${s.id}/group`, { body: { group_no: null } });
      for (const s of order) await api(`/api/signups/${s.id}/group`, { body: { group_no: target.get(s.id) } });
    }, tt("已自动编组"));
  };
  const clear = () => act("clear", async () => { for (const s of acc) if (s.group_no) await api(`/api/signups/${s.id}/group`, { body: { group_no: null } }); }, tt("已清空分队"));

  const ChipFace = ({ s }: { s: any }) => (
    <>
      <SpecMark s={s} /><span className="nm" style={{ color: L.cls[s.char_snapshot.class_id]?.color }}><CharHover characterId={s.character_id} synced={!!s.bnet_synced_at} verified={!!s.bnet_verified_at} inButton>{s.char_snapshot.name}</CharHover></span>
      <span className={`r-${s.role} gr`} aria-label={ROLE_LABEL[s.role as Role]} />
    </>
  );
  const Chip = ({ s }: { s: any }) => (
    <button className={`gch ${pick === s.id ? "picked" : ""} ${dragId === s.id ? "dragging" : ""} ${over === `m:${s.id}` && dragId !== s.id ? "over" : ""}`}
      data-drop={s.group_no ? `m:${s.id}` : undefined}
      disabled={!!busy} onPointerDown={(e) => onDown(e, s)} onDragStart={(e) => e.preventDefault()}
      onClick={(e) => { e.stopPropagation(); if (justDragged.current) return; setPick(pick === s.id ? null : s.id); }}>
      <ChipFace s={s} />
    </button>
  );

  if (!acc.length) return (
    <div className="lboard"><p className="muted">{tt("先在报名表里选人，再来编组。")}</p><button className="btn btn-primary" style={{ marginTop: 12 }} onClick={onBoard}>{tt("回到报名表")}</button></div>
  );
  return (
    <div className="lboard">
      <div className="lbhead">
        <div><h2>{ev.title}</h2><p className="small muted" style={{ margin: "4px 0 0" }}>{tt("拖动成员到小队，或先点成员再点空位；拖到别人身上可以对调，拖回「未分队」移出。每队 {0} 人。", ev.group_size)}</p></div>
        <div className="row">
          <button className="btn btn-sm" disabled={!!busy} onClick={auto}>{tt("自动编组")}</button>
          <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={clear}>{tt("清空")}</button>
        </div>
      </div>
      <div className={`gpool ${picked?.group_no || dragging?.group_no ? "ready" : ""} ${over === "pool" ? "over" : ""}`} data-drop="pool" onClick={() => picked?.group_no && place(null)}>
        <b className="small">{tt("未分队（{0}）", pool.length)}</b>
        {pool.length ? <div className="gpl">{pool.map((s) => <Chip key={s.id} s={s} />)}</div> : <span className="small faint">{tt("所有正式成员都已分队。")}</span>}
      </div>
      <div className="ggrid">
        {Array.from({ length: G }, (_, gi) => {
          const g = gi + 1;
          const list = inGroup(g);
          return (
            <div key={g} className={`gbox ${over === `g:${g}` && list.length < ev.group_size ? "over" : ""}`} data-drop={`g:${g}`}>
              <h4>{tt("第 {0} 队", g)}</h4>
              {list.map((s) => <div key={s.id} className="gslot full"><Chip s={s} /></div>)}
              {Array.from({ length: Math.max(0, ev.group_size - list.length) }, (_, i) => (
                <button key={i} className={`gslot ${picked || dragging ? "ready" : ""}`} disabled={!picked || !!busy} onClick={() => place(g)} aria-label={tt("第 {0} 队 · 空位", g)}>–</button>
              ))}
            </div>
          );
        })}
      </div>
      {dragging && ghost && (
        <div className="gch gghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true"><ChipFace s={dragging} /></div>
      )}
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn btn-primary" onClick={onPublish}>{tt("去发布名单")}</button>
        <span className="small muted">{tt("编组先存在草稿里，发布名单后玩家才看到。")}</span>
      </div>
    </div>
  );
}
