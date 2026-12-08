"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, lookup, toast, useDictionary } from "@/lib/client";
import { ROLE_LABEL, type Role } from "@/lib/constants";
import { ClassName, Empty, ErrorBox, LocalTime } from "@/components/ui";
import { StarPicker, type ReviewTag } from "@/components/reputation";
import { useSession } from "@/components/session";
import { nm, tr, tt } from "@/lib/i18n";

type Target = {
  user_id: string; display_name: string; character: { name: string; class_id: string | null };
  member_role: "leader" | "assistant" | "member"; combat_role: Role | null; kind: "leader" | "member";
  left: string | null; tags: ReviewTag[]; submitted: { rating: number; status: string } | null;
};
type Sheet = {
  event: { id: string; title: string; instance_id: string; review_deadline: string | null; open: boolean };
  targets: Target[]; pending: number; done: number;
};
type Draft = { rating: number; tag_ids: string[]; comment: string; skip: boolean };
const ROLE_NAME = tr({ leader: "实际指挥", assistant: "副团长", member: "团员" });

/** 活动结束后的评价页：一次看到所有可评价的人，逐个打分、选标签，可跳过，一次提交 */
export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const dict = useDictionary();
  const L = lookup(dict);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Sheet>(`/api/events/${id}/reviews`).then(setSheet).catch((e) => setError(e.message)), [id]);
  useEffect(() => { if (session) load(); }, [session, load]);

  if (!session) return <Empty action={<Link className="btn btn-primary" href={`/login?next=/raids/${id}/review`}>{tt("登录")}</Link>}>{tt("登录后才能评价。")}</Empty>;
  if (error && !sheet) return <Empty action={<Link className="btn" href={`/raids/${id}`}>{tt("回到活动")}</Link>}>{error}</Empty>;
  if (!sheet) return <p className="muted">{tt("加载中…")}</p>;

  const d = (uid: string): Draft => drafts[uid] ?? { rating: 0, tag_ids: [], comment: "", skip: false };
  const set = (uid: string, patch: Partial<Draft>) => setDrafts((x) => ({ ...x, [uid]: { ...d(uid), ...patch } }));
  const ready = sheet.targets.filter((t) => !t.submitted && !d(t.user_id).skip && d(t.user_id).rating > 0);

  async function submit() {
    setBusy(true);
    setErrors({});
    try {
      const res = await api<{ results: { reviewee_id: string; ok: boolean; error?: string; status?: string }[]; saved: number }>(
        `/api/events/${id}/reviews`,
        { body: { reviews: ready.map((t) => ({ reviewee_id: t.user_id, ...d(t.user_id) })) } },
      );
      const errs = Object.fromEntries(res.results.filter((r) => !r.ok).map((r) => [r.reviewee_id, r.error ?? tt("提交失败")]));
      setErrors(errs);
      toast(res.saved ? tt("已提交 {0} 条评价{1}", res.saved, Object.keys(errs).length ? tt("，{0} 条需要修改", Object.keys(errs).length) : "") : tt("没有提交成功的评价"), !res.saved);
      await load();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-head">
        <div className="stack" style={{ gap: 6 }}>
          <h1>{tt("评价队友")}</h1>
          <p>
            <Link href={`/raids/${id}`}>{sheet.event.title}</Link>{tt("，")}{nm(L.inst[sheet.event.instance_id])}
            {sheet.event.review_deadline && <>{tt("，评价截止")}{" "}<LocalTime value={sheet.event.review_deadline} showTz={false} /></>}
          </p>
          <p className="small muted">{tt("待评价")}{" "}<b className="num">{sheet.pending}</b>{" "}{tt("人，已完成")}{" "}<b className="num">{sheet.done}</b>{" "}{tt("人。评价自愿，可以跳过任何人。 为减少报复性评分，你的评价会在对方也评价你、或评价窗口结束后才公开，公开时不显示你的身份。")}</p>
        </div>
      </header>
      {!sheet.event.open && <div className="notice" style={{ marginBottom: 12 }}>{tt("评价窗口已关闭或本场未开启评价。")}</div>}

      <div className="stack">
        {sheet.targets.map((t) => {
          const v = d(t.user_id);
          const pos = t.tags.filter((g) => g.polarity === "positive"), neg = t.tags.filter((g) => g.polarity === "improve");
          const done = !!t.submitted;
          return (
            <article key={t.user_id} className={`review-card ${done ? "done" : v.skip ? "skipped" : ""}`}>
              <div className="spread">
                <div>
                  <b>{t.character.name || t.display_name}</b>{" "}
                  {t.character.class_id && <ClassName dict={dict} classId={t.character.class_id} />}{" "}
                  <span className={`role-badge ${t.kind === "leader" ? "lead" : ""}`}>{ROLE_NAME[t.member_role]}</span>{" "}
                  {t.combat_role && <span className="small muted">{ROLE_LABEL[t.combat_role]}</span>}
                  {t.left && <span className="small faint"> · {t.left === "removed" ? tt("中途被移出") : tt("提前离队")}</span>}
                </div>
                {done ? <span className="small muted">{tt("已评")}{" "}{t.submitted!.rating}{" "}{tt("星 ·")}{" "}{t.submitted!.status === "published" ? tt("已公开") : tt("等待公开")}</span>
                  : sheet.event.open && <button className="btn btn-sm btn-ghost" onClick={() => set(t.user_id, { skip: !v.skip })}>{v.skip ? tt("取消跳过") : tt("跳过")}</button>}
              </div>
              {!done && !v.skip && sheet.event.open && (
                <>
                  <StarPicker value={v.rating} onChange={(r) => set(t.user_id, { rating: r })} label={tt("给 {0} 打分", t.character.name || t.display_name)} />
                  <div className="chips">
                    {pos.map((g) => (
                      <button key={g.id} type="button" className="rtag" aria-pressed={v.tag_ids.includes(g.id)} title={g.name_en}
                        onClick={() => set(t.user_id, { tag_ids: v.tag_ids.includes(g.id) ? v.tag_ids.filter((x) => x !== g.id) : [...v.tag_ids, g.id].slice(0, 8) })}>
                        {nm(g)}
                      </button>
                    ))}
                  </div>
                  <details>
                    <summary className="small muted">{tt("可以改进的地方")}</summary>
                    <div className="chips" style={{ marginTop: 6 }}>
                      {neg.map((g) => (
                        <button key={g.id} type="button" className="rtag rtag-improve" aria-pressed={v.tag_ids.includes(g.id)} title={g.name_en}
                          onClick={() => set(t.user_id, { tag_ids: v.tag_ids.includes(g.id) ? v.tag_ids.filter((x) => x !== g.id) : [...v.tag_ids, g.id].slice(0, 8) })}>
                          {nm(g)}
                        </button>
                      ))}
                    </div>
                  </details>
                  <textarea className="input" rows={2} maxLength={500} placeholder={tt("文字评价（选填，就事论事；不要留联系方式）")}
                    value={v.comment} onChange={(e) => set(t.user_id, { comment: e.target.value })} />
                  {errors[t.user_id] && <div className="error-text small">{errors[t.user_id]}</div>}
                </>
              )}
            </article>
          );
        })}
      </div>
      <ErrorBox error={error} />
      {sheet.event.open && sheet.pending > 0 && (
        <div className="sticky-submit">
          <button className="btn btn-primary" disabled={busy || ready.length === 0} onClick={submit}>{tt("提交 {0} 条评价", ready.length)}</button>
          <span className="small muted">{tt("提交后不能修改")}</span>
        </div>
      )}
    </>
  );
}
