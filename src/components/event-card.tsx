"use client";
import Link from "next/link";
import type { Dictionary, Role, SignupStatus } from "@/lib/constants";
import { ROLE_LABEL } from "@/lib/constants";
import { lookup, useTimeZone } from "@/lib/client";
import { formatDate, formatLocal, tzAbbr } from "@/lib/time";
import { FactionTag, PhaseTag, StatusTag } from "./ui";
import { RealmTag } from "./realm-select";
import { PlayerLink, RepLine, type RepSummary, type ReviewTag } from "./reputation";
import { RaidIcon, Scene, hasArt } from "./art";
import { useSession } from "./session";
import { nm, tt } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { openRaid, warmRaid, warmWhenSeen } from "@/lib/raid-transition";
import { voiceLabel } from "@/lib/voice";
import { alt } from "@/lib/i18n";

export type EventRow = {
  id: string; title: string; instance_id: string; realm_id: string; faction: "alliance" | "horde";
  style_id: string; loot_id: string; leader_name: string; start_at: string; gather_at: string; signup_deadline: string;
  status: string; max_size: number; quota_tank: number; quota_healer: number; quota_dps: number;
  accepted_tank: number; accepted_healer: number; accepted_dps: number; candidate_count: number;
  my_status?: SignupStatus | null; cancel_reason?: string; visibility?: string;
  leader_id?: string; commander_id?: string; commander_name?: string; review_enabled?: boolean; started_at?: string | null;
  leader_rep?: RepSummary | null; voice_lang?: string | null;
};

type GapEv = {
  quota_tank: number; quota_healer: number; quota_dps: number;
  accepted_tank?: number; accepted_healer?: number; accepted_dps?: number;
};

/** 团队配置框：每个职责还缺几人（已录取人数 / 团长要的人数）；没有录取数据时只显示需要人数 */
export function Gaps({ ev, head = true, state }: { ev: GapEv; head?: boolean; state?: React.ReactNode }) {
  const rows: [Role, number, number | undefined][] = [
    ["tank", ev.quota_tank, ev.accepted_tank],
    ["healer", ev.quota_healer, ev.accepted_healer],
    ["dps", ev.quota_dps, ev.accepted_dps],
  ];
  const known = rows.every(([, , a]) => typeof a === "number");
  return (
    <div className={`gaps setup ${head ? "" : "plain"}`} aria-label={tt("团队配置")}>
      {head && <div className="gh"><span>{known ? tt("还缺") : tt("团队配置")}</span>{state}</div>}
      {rows.filter(([, q]) => q > 0).map(([r, q, a]) => {
        if (!known) return (
          <div key={r} className={`gap r-${r}`}><span className="k"><i className="pip" />{ROLE_LABEL[r]}</span><span className="n num"><em>{q}</em></span></div>
        );
        const miss = Math.max(0, q - (a ?? 0));
        return (
          <div key={r} className={`gap r-${r} ${miss === 0 ? "full" : ""}`} title={tt("{0}：已定 {1} / 需要 {2}", ROLE_LABEL[r], a, q)}>
            <span className="k"><i className="pip" />{ROLE_LABEL[r]}</span>
            <span className="n num">{miss === 0 ? <b className="ok">{tt("已满")}</b> : <>{tt("缺")}{" "}<em>{miss}</em></>}<small>/{q}</small></span>
          </div>
        );
      })}
    </div>
  );
}

/** 找团列表卡：与演示版一致，左侧信息、右侧团本场景 + 团队配置 */
export function EventCard({ ev, dict, showSignup = true, tags = {}, onOpen, selected }: {
  ev: EventRow; dict: Dictionary | null; showSignup?: boolean; tags?: Record<string, ReviewTag>;
  /** 宽屏分栏时：点卡片在右边显示详情，不跳页 */
  onOpen?: (id: string) => void; selected?: boolean;
}) {
  const tz = useTimeZone();
  const session = useSession();
  const L = lookup(dict);
  const inst = L.inst[ev.instance_id];
  const open = ev.status === "published" && Date.now() < Date.parse(ev.signup_deadline);
  const href = `/raids/${ev.id}`;
  const router = useRouter();
  const enter = (e: React.MouseEvent) => {
    if (onOpen && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); onOpen(ev.id); return; }
    openRaid(e, ev.id, href, router);
  };
  const warm = () => warmRaid(href, router);
  const box = useRef<HTMLElement>(null);
  // 触屏没有「鼠标移上去」：卡片在屏幕上停留一会儿就预先取好详情页
  useEffect(() => (box.current ? warmWhenSeen(box.current, href, router) : undefined), [href, router]);
  return (
    <article ref={box} className={`rc dim ${hasArt(ev.instance_id) ? "art" : ""} ${selected ? "sel" : ""}`} aria-current={selected || undefined} onPointerEnter={warm} onTouchStart={warm}>
      <div className="scene-wrap"><Scene instanceId={ev.instance_id} /></div>
      <Link href={href} className="cover" data-raid-open onClick={enter} aria-label={`${nm(inst) ?? ev.instance_id} · ${ev.title}`} />
      <div className="body">
        <div className="lft">
          <div className="row">
            <RaidIcon instanceId={ev.instance_id} />
            <div className="rname">{nm(inst) ?? ev.instance_id}<small>{[alt(inst), tt("{0} 人", ev.max_size)].filter(Boolean).join(" · ")}</small></div>
          </div>
          <div className="time">
            {tz ? formatLocal(ev.start_at, tz, { withDate: false }) : "…"}
            <small>{tz ? `${formatDate(ev.start_at, tz)} (${tzAbbr(new Date(ev.start_at), tz)})` : ""}</small>
          </div>
          <div className="meta">
            {ev.voice_lang && <span className={`vlang ${ev.voice_lang === "any" || ev.voice_lang === "none" ? "any" : ""}`} title={tt("语音语言")}>{ev.voice_lang === "none" ? "🔇" : "🎙"} {voiceLabel(ev.voice_lang)}</span>}
            <RealmTag dict={dict} realmId={ev.realm_id} />
            <FactionTag faction={ev.faction} />
            <span>{tt("团风格")}{" "}<b>{nm(L.style[ev.style_id])}</b></span>
            <span>{tt("分配")}{" "}<b>{nm(L.loot[ev.loot_id])}</b></span>
          </div>
          <div className="small muted">{ev.title}</div>
          <div className="small muted orgcmd">{tt("创建者")}{" "}<PlayerLink id={ev.leader_id} name={ev.leader_name} />
            {ev.commander_id && <>{" "}{tt("· 实际指挥")}{" "}<PlayerLink id={ev.commander_id} name={ev.commander_name} /></>}
            {ev.review_enabled !== undefined && <span className={`revb ${ev.review_enabled ? "on" : ""}`}>{ev.review_enabled ? tt("开启评价") : tt("不评价")}</span>}
          </div>
          {ev.leader_rep !== undefined && <RepLine rep={ev.leader_rep} kind="leader" tags={tags} />}
        </div>
        <div className="rgt">
          <Gaps ev={ev} state={<PhaseTag ev={ev} />} />
          {session && session.id === ev.leader_id ? (
            <Link className="btn btn-sm" href={`/leader/raids/${ev.id}`}>{tt("管理")}</Link>
          ) : ev.my_status ? (
            <StatusTag status={ev.my_status} />
          ) : showSignup && open ? (
            <Link className="btn btn-primary btn-sm" href={`${href}?signup=1`}>{tt("报名")}</Link>
          ) : (
            <Link className="btn btn-sm" href={href} data-raid-open onClick={enter}>{tt("查看详情")}</Link>
          )}
        </div>
      </div>
    </article>
  );
}
