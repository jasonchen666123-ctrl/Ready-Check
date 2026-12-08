"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, toast } from "@/lib/client";
import { LocalTime } from "./ui";
import { tr, tt } from "@/lib/i18n";

type Vis = "all" | "no_text" | "hidden";
const OPTS: [Vis, string, string][] = tr([
  ["all", "公开全部", "星级、标签和文字评价都公开"],
  ["no_text", "仅公开星级和标签", "文字评价只有你自己能看到"],
  ["hidden", "隐藏", "别人看到「评分未公开」；历史评价保留，别人仍可以评价你"],
]);

/** 个人评分隐私：团长信用和团员信用分别设置 */
export function ReputationPrivacy() {
  const [p, setP] = useState<{ leader_visibility: Vis; member_visibility: Vis } | null>(null);
  useEffect(() => { api("/api/me/reputation-privacy").then(setP).catch(() => {}); }, []);
  if (!p) return null;
  const save = async (next: typeof p) => {
    setP(next);
    try {
      await api("/api/me/reputation-privacy", { method: "PUT", body: next });
      toast(tt("已保存"));
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  return (
    <section id="reputation" className="panel stack">
      <div className="section-title">{tt("评分隐私")}</div>
      {(["leader", "member"] as const).map((k) => (
        <div key={k} className="field">
          <span>{k === "leader" ? tt("团长信用") : tt("团员信用")}</span>
          <div className="chips">
            {OPTS.map(([v, label, hint]) => (
              <button key={v} className="chip" title={hint} aria-pressed={p[`${k}_visibility`] === v}
                onClick={() => save({ ...p, [`${k}_visibility`]: v })}>{label}</button>
            ))}
          </div>
          <small>{OPTS.find(([v]) => v === p[`${k}_visibility`])?.[2]}</small>
        </div>
      ))}
      <p className="small faint">{tt("你创建或指挥的团，身份始终公开，不受这里的设置影响。")}</p>
    </section>
  );
}

/** 待评价的活动 */
export function ReviewTasks() {
  const [tasks, setTasks] = useState<any[] | null>(null);
  useEffect(() => { api<any[]>("/api/me/review-tasks").then(setTasks).catch(() => setTasks([])); }, []);
  if (!tasks || tasks.length === 0) return null;
  return (
    <section className="panel stack">
      <div className="section-title">{tt("待评价")}</div>
      {tasks.map((t) => (
        <Link key={t.id} href={`/raids/${t.id}/review`} className="spread">
          <span>{t.title} <span className="small muted">{tt("已评")}{" "}{t.done}/{t.total}</span></span>
          <span className="small muted">{tt("截止")}{" "}<LocalTime value={t.review_deadline} showTz={false} /></span>
        </Link>
      ))}
    </section>
  );
}
