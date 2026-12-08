"use client";
import type { ReactNode } from "react";
import {
  ATTENDANCE_LABEL, FACTION_LABEL, PHASE_LABEL, ROLE_LABEL, STATUS_LABEL, eventPhase,
  type Attendance, type Dictionary, type Faction, type Role, type SignupStatus,
} from "@/lib/constants";
import { formatLocal, tzAbbr } from "@/lib/time";
import { lookup, useTimeZone, useToast } from "@/lib/client";
import { SpecIcon } from "./art";
import { nm, tt, lang } from "@/lib/i18n";

export function StatusTag({ status }: { status: SignupStatus }) {
  return <span className={`tag tag-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function AttendanceTag({ value }: { value: Attendance }) {
  return <span className="tag tag-quiet">{ATTENDANCE_LABEL[value]}</span>;
}

export function PhaseTag({ ev }: { ev: { status: string; signup_deadline: string; start_at: string; started_at?: string | null } }) {
  const p = eventPhase(ev);
  return <span className={`tag tag-${p}`}>{PHASE_LABEL[p]}</span>;
}

export function FactionTag({ faction }: { faction: Faction }) {
  return <span className={`tag tag-${faction}`}>{FACTION_LABEL[faction]}</span>;
}

export function RoleText({ role }: { role: Role }) {
  return <span className={`role-${role}`} style={{ color: "var(--c)", fontWeight: 600 }}>{ROLE_LABEL[role]}</span>;
}

export function ClassName({ dict, classId, specId }: { dict: Dictionary | null; classId: string; specId?: string }) {
  const L = lookup(dict);
  const c = L.cls[classId];
  const s = specId ? L.spec[specId] : null;
  return (
    <span className="cls" style={{ color: c?.color }}>
      <SpecIcon specId={specId} classId={classId} inline />
      {s ? nm(s) + (lang() === "en" ? " " : "") : ""}{nm(c) ?? classId}
    </span>
  );
}

/** 按访问者本地时区显示时间，并标明时区 */
export function LocalTime({ value, withDate = true, showTz = true }: { value: string; withDate?: boolean; showTz?: boolean }) {
  const tz = useTimeZone();
  if (!tz) return <span className="num">…</span>;
  return (
    <time dateTime={value} className="num" title={new Date(value).toISOString()}>
      {formatLocal(value, tz, { withDate })}
      {showTz && <span className="faint small"> {tzAbbr(new Date(value), tz)}</span>}
    </time>
  );
}

/** 席位点：每个席位一个点，按职责着色，已录取为实心 */
export function Seats({
  ev,
  dense,
}: {
  ev: { quota_tank: number; quota_healer: number; quota_dps: number; accepted_tank: number; accepted_healer: number; accepted_dps: number };
  dense?: boolean;
}) {
  const rows: [Role, number, number][] = [
    ["tank", ev.accepted_tank, ev.quota_tank],
    ["healer", ev.accepted_healer, ev.quota_healer],
    ["dps", ev.accepted_dps, ev.quota_dps],
  ];
  return (
    <div className="seats" aria-label={tt("正式席位")}>
      {rows.map(([role, have, quota]) => (
        <div key={role} className={`seat-row role-${role}`}>
          <span className="label">{ROLE_LABEL[role]}</span>
          <span className={`pips ${dense || quota > 16 ? "dense" : ""}`} aria-hidden>
            {Array.from({ length: quota }, (_, i) => <i key={i} className={`pip ${i < have ? "on" : ""}`} />)}
          </span>
          <span className="count">
            {have}/{quota}
            {quota - have > 0 && <span className="need small">{" "}{tt("缺")}{quota - have}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** 公开展示：团长要求的团队配置。不显示报名或录取进度，团长按配置挑人，选完再发布名单 */
export function TeamSetup({ ev, rosterOut }: { ev: { quota_tank: number; quota_healer: number; quota_dps: number }; rosterOut?: boolean }) {
  const rows: [Role, number][] = [["tank", ev.quota_tank], ["healer", ev.quota_healer], ["dps", ev.quota_dps]];
  return (
    <div className="team-setup" aria-label={tt("团队配置")}>
      <div className="spread small"><span className="muted">{tt("团队配置")}</span>
        {rosterOut !== undefined && <span className={`tag ${rosterOut ? "tag-open" : ""}`}>{rosterOut ? tt("名单已出") : tt("团长挑人中")}</span>}
      </div>
      <div className="setup-row">
        {rows.filter(([, q]) => q > 0).map(([role, q]) => (
          <span key={role} className={`setup-item role-${role}`}><i aria-hidden />{ROLE_LABEL[role]} <b className="num">{q}</b></span>
        ))}
      </div>
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {action}
    </div>
  );
}

export function ToastHost() {
  const t = useToast();
  if (!t) return null;
  return <div role="status" className={`toast ${t.bad ? "bad" : ""}`}>{t.text}</div>;
}

export function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="notice bad" role="alert">{error}</div>;
}
