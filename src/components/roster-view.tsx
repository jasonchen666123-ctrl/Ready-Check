"use client";
import type { Dictionary, Role, RosterSnapshot } from "@/lib/constants";
import { ROLE_LABEL } from "@/lib/constants";
import { ClassName } from "./ui";
import { tt } from "@/lib/i18n";

/** 名单：正式成员按分队、再按坦克/治疗/DPS 排列；替补按顺位 */
export function RosterView({ snapshot, dict }: { snapshot: RosterSnapshot; dict: Dictionary | null }) {
  const groups = new Map<number | null, RosterSnapshot["members"]>();
  for (const m of snapshot.members) {
    const k = m.group_no ?? null;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const keys = [...groups.keys()].sort((a, b) => (a ?? 999) - (b ?? 999));
  const hasGroups = keys.some((k) => k !== null);
  return (
    <div>
      {snapshot.members.length === 0 && <p className="muted small">{tt("正式名单为空。")}</p>}
      {keys.map((k) => (
        <div className="roster-group" key={String(k)}>
          <h4>{k === null ? (hasGroups ? tt("未分队") : tt("正式成员")) : tt("第 {0} 队", k)}</h4>
          {groups.get(k)!.map((m, i) => (
            <div key={i} className={`member role-${m.role} ${m.left ? "left" : ""}`}>
              <span className="r" aria-hidden />
              <span className="name">{m.name}</span>
              <ClassName dict={dict} classId={m.class_id} specId={m.spec_id} />
              <span className="small muted" style={{ marginLeft: "auto" }}>{ROLE_LABEL[m.role as Role]}</span>
              {m.left && <span className="tag tag-left">{tt("已退出")}</span>}
            </div>
          ))}
        </div>
      ))}
      {snapshot.bench.length > 0 && (
        <div className="roster-group">
          <h4>{tt("替补")}</h4>
          {snapshot.bench.map((b, i) => (
            <div key={i} className={`member role-${b.role} ${b.left ? "left" : ""}`}>
              <span className="r" aria-hidden />
              <span className="num faint">{b.bench_order}</span>
              <span className="name">{b.name}</span>
              <ClassName dict={dict} classId={b.class_id} specId={b.spec_id} />
              <span className="small muted" style={{ marginLeft: "auto" }}>{ROLE_LABEL[b.role as Role]}</span>
              {b.left && <span className="tag tag-left">{tt("已退出")}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
