"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { ROLE_LABEL, type Role } from "@/lib/constants";
import { ClassName, LocalTime } from "./ui";
import { PlayerLink } from "./reputation";
import { tr, tt } from "@/lib/i18n";

type ActFn = (key: string, fn: () => Promise<unknown>, ok?: string) => Promise<void>;
type Member = {
  user_id: string; display_name: string; member_role: "leader" | "assistant" | "member"; combat_role: Role | null;
  char_snapshot: { name?: string; class_id?: string }; no_show: boolean; left_at: string | null; left_reason: string | null;
};
const ROLE_NAME = tr({ leader: "实际指挥", assistant: "副团长", member: "团员" });

/** 开团与评价：指定指挥/副团长 → 开始活动（快照参团成员）→ 标记未到场 → 结束活动（开放评价） */
export function RaidLifecycle({ ev, signups, dict, act, busy }: { ev: any; signups: any[]; dict: any; act: ActFn; busy: string | null }) {
  const [members, setMembers] = useState<Member[]>([]);
  const started = !!ev.started_at;
  const ended = ev.status === "completed";
  useEffect(() => {
    if (started) api<{ members: Member[] }>(`/api/events/${ev.id}/members`).then((d) => setMembers(d.members)).catch(() => {});
  }, [ev.id, ev.started_at, ev.status, started]);

  const life = (action: string, extra: Record<string, unknown> = {}, ok?: string) =>
    act(`life:${action}`, () => api(`/api/events/${ev.id}/lifecycle`, { body: { action, ...extra } }), ok);
  const accepted = signups.filter((s) => s.status === "accepted");
  const candidates = [{ user_id: ev.leader_id, label: tt("{0}（创建者本人）", ev.leader_name) },
    ...accepted.filter((s) => s.user_id !== ev.leader_id).map((s) => ({ user_id: s.user_id, label: `${s.char_snapshot.name} · ${s.display_name}` }))];
  const graceOver = started && Date.now() > Date.parse(ev.started_at) + 30 * 60000;

  return (
    <div className="stack">
      {ev.status === "published" && (
        <section className="panel spread">
          <div><div className="section-title">{tt("就绪确认（Ready Check）")}</div>
            <p className="small muted">{tt("开打前 2 小时内或活动进行中可以发起。成员会收到弹窗，可直接选择已就绪或未就绪。")}</p></div>
          <Link className="btn btn-primary btn-sm" href={`/raids/${ev.id}/ready-check`}>{tt("打开就绪确认")}</Link>
        </section>
      )}
      <section className="panel stack">
        <div className="section-title">{tt("团队身份")}</div>
        <p className="small muted">{tt("创建者负责管理；实际指挥会收到「团长评价」。指挥和副团长只能是你本人或已录取的成员，活动开始后不能更换。")}</p>
        <div className="grid2">
          <label className="field"><span>{tt("实际指挥")}</span>
            <select className="input" value={ev.commander_id} disabled={started || !!busy}
              onChange={(e) => life("leadership", { position: "commander", user_id: e.target.value }, tt("已更换实际指挥"))}>
              {candidates.map((c) => <option key={c.user_id} value={c.user_id}>{c.label}</option>)}
            </select>
          </label>
          <label className="field"><span>{tt("副团长（可选）")}</span>
            <select className="input" value={ev.assistant_id ?? ""} disabled={started || !!busy}
              onChange={(e) => life("leadership", { position: "assistant", user_id: e.target.value || null }, tt("已更新副团长"))}>
              <option value="">{tt("不设副团长")}</option>
              {candidates.filter((c) => c.user_id !== ev.commander_id).map((c) => <option key={c.user_id} value={c.user_id}>{c.label}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("开团")}</div>
        {!started && (
          <>
            <p className="small muted">{tt("开打前 2 小时内可以点「开始活动」。开始时，当前已录取的成员会被记为本场参团成员（平台确认参团，不是游戏内记录）。之后被移出或提前离队的人仍保留评价资格。")}</p>
            <div><button className="btn btn-primary" disabled={!!busy || ev.status !== "published"} onClick={() => life("start", {}, tt("活动已开始"))}>{tt("开始活动")}</button></div>
          </>
        )}
        {started && !ended && (
          <>
            <p className="small muted">{tt("开始于")}{" "}<LocalTime value={ev.started_at} />{tt("。开始后 30 分钟内可以把没来的人标为未到场；之后不能再改。")}</p>
            <div className="row">
              <button className="btn btn-primary" disabled={!!busy} onClick={() => confirm(tt("确定结束活动吗？结束后不能再修改成员。")) && life("end", {}, ev.review_enabled ? tt("活动已结束，评价已开放") : tt("活动已结束"))}>{tt("结束活动")}</button>
              <button className="btn" disabled={!!busy} onClick={() => confirm(tt("取消开始，回到开始前的状态？已记录的参团成员和未到场标记会清除。")) && life("unstart", {}, tt("已取消开始"))}>{tt("取消开始")}</button>
            </div>
          </>
        )}
        {ended && (
          <p className="small">{tt("活动已结束。")}{ev.review_enabled
              ? <>{tt("评价开放到")}{" "}<LocalTime value={ev.review_deadline} />{tt("，你也可以")}<Link href={`/raids/${ev.id}/review`} style={{ color: "var(--gold)" }}>{tt("评价本场成员")}</Link>{tt("。")}</>
              : tt("本场未开启评价。")}
          </p>
        )}
      </section>

      {started && (
        <section className="panel stack">
          <div className="section-title">{tt("参团成员")}{" "}<span className="small muted num">{members.filter((m) => !m.no_show).length}</span></div>
          {members.map((m) => (
            <div key={m.user_id} className="spread" style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
              <div>
                <b>{m.char_snapshot.name || m.display_name}</b>{" "}
                {m.char_snapshot.class_id && <ClassName dict={dict} classId={m.char_snapshot.class_id} />}{" "}
                <span className={`role-badge ${m.member_role !== "member" ? "lead" : ""}`}>{ROLE_NAME[m.member_role]}</span>{" "}
                {m.combat_role && <span className="small muted">{ROLE_LABEL[m.combat_role]}</span>}
                <div className="small muted">
                  <PlayerLink id={m.user_id} name={m.display_name} />
                  {m.no_show && tt(" · 未到场")}{m.left_reason === "removed" && tt(" · 已被移出（保留评价资格）")}{m.left_reason === "left" && tt(" · 提前离队（保留评价资格）")}
                </div>
              </div>
              {!ended && m.member_role !== "leader" && (
                <button className="btn btn-sm" disabled={!!busy || graceOver}
                  onClick={() => life(m.no_show ? "present" : "no_show", { user_id: m.user_id }, m.no_show ? tt("已恢复到场") : tt("已标为未到场"))}>
                  {m.no_show ? tt("恢复到场") : tt("未到场")}
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
