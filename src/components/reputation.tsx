"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { nm, tr, tt } from "@/lib/i18n";

export type ReviewTag = { id: string; target: "leader" | "member"; category: string; polarity: "positive" | "improve"; name_zh: string; name_en: string };
export type RepSummary =
  | { visibility: "hidden" }
  | { visibility: "all" | "no_text"; avg: number | null; count: number; weighted: number; raids: number; top_tags: { id: string; n: number }[]; is_new: boolean };

let tagPromise: Promise<ReviewTag[]> | null = null;
/** 标签字典来自后端（管理员可增改），前端不硬编码 */
export function useReviewTags() {
  const [tags, setTags] = useState<Record<string, ReviewTag>>({});
  useEffect(() => {
    tagPromise ??= api<ReviewTag[]>("/api/review-tags").catch(() => {
      tagPromise = null;
      return [];
    });
    tagPromise.then((list) => setTags(Object.fromEntries(list.map((t) => [t.id, t]))));
  }, []);
  return tags;
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className="stars" style={{ fontSize: size }} aria-label={`${value.toFixed(1)} / 5`} role="img">
      <span className="stars-bg" aria-hidden>★★★★★</span>
      <span className="stars-fg" aria-hidden style={{ width: `${pct}%` }}>★★★★★</span>
    </span>
  );
}

export function TagChip({ tag, n, id }: { tag?: ReviewTag; id: string; n?: number }) {
  const improve = tag?.polarity === "improve";
  return (
    <span className={`rtag ${improve ? "rtag-improve" : ""}`} title={tag?.name_en}>
      {nm(tag) ?? id}{n != null && <b className="num"> ×{n}</b>}
    </span>
  );
}

/** 列表里的一行信用：★4.9 · 128 条 · 代表标签；新玩家 / 评分未公开 */
export function RepLine({ rep, kind, tags, showTags = true }: { rep: RepSummary | null | undefined; kind: "leader" | "member"; tags: Record<string, ReviewTag>; showTags?: boolean }) {
  if (!rep) return null;
  if (rep.visibility === "hidden") return <span className="rep-line small muted">{kind === "leader" ? tt("团长") : tt("团员")}{tt("评分未公开")}</span>;
  if (rep.is_new || rep.avg == null)
    return <span className="rep-line small"><span className="rtag rtag-new">{kind === "leader" ? tt("新团长 · 暂无评价") : tt("新玩家 · 暂无评价")}</span></span>;
  return (
    <span className="rep-line small">
      <Stars value={rep.avg} />
      <b className="num">{rep.avg.toFixed(1)}</b>
      <span className="muted">{rep.count}{" "}{tt("条 ·")}{" "}{kind === "leader" ? tt("带团") : tt("参团")} {rep.raids}{" "}{tt("次")}</span>
      {showTags && rep.top_tags.map((t) => <TagChip key={t.id} id={t.id} tag={tags[t.id]} n={t.n} />)}
    </span>
  );
}

/** 玩家名链接到个人信用主页 */
export function PlayerLink({ id, name, className }: { id: string | null | undefined; name: string | null | undefined; className?: string }) {
  if (!id) return <span>{name ?? "—"}</span>;
  return <Link href={`/players/${id}`} className={className ?? "player-link"}>{name}</Link>;
}

export function Avatar({ name, color }: { name: string; color?: string | null }) {
  return (
    <span className="avatar" aria-hidden style={{ borderColor: color ?? "var(--line)", color: color ?? "var(--text)" }}>
      {Array.from(name || "?")[0]}
    </span>
  );
}

export function Distribution({ dist }: { dist: number[] }) {
  const max = Math.max(1, ...dist);
  return (
    <div className="dist" aria-label={tt("星级分布")}>
      {[5, 4, 3, 2, 1].map((s) => (
        <div key={s} className="dist-row">
          <span className="small muted">{s}{" "}{tt("星")}</span>
          <span className="dist-bar"><i style={{ width: `${(dist[s - 1] / max) * 100}%` }} /></span>
          <span className="num small">{dist[s - 1]}</span>
        </div>
      ))}
    </div>
  );
}

export const STAR_TEXT = tr(["", "体验较差", "有待改善", "符合预期", "表现良好", "非常优秀"]);

/** 选择星级：大按钮，手机上一次点中 */
export function StarPicker({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="star-pick" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} aria-label={tt("{0} 星 {1}", s, STAR_TEXT[s])}
          className={s <= value ? "on" : ""} onClick={() => onChange(s)}>★</button>
      ))}
      <span className="small muted">{value ? STAR_TEXT[value] : tt("点星星评分")}</span>
    </div>
  );
}

export const FLAG_LABEL: Record<string, string> = tr({
  short_event: "活动时长过短",
  mutual_five_star_repeat: "同一对玩家反复互评五星",
  frequent_same_group: "短时间反复同组",
  concentrated_negative: "集中差评",
});
