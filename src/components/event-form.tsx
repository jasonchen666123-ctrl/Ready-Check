"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, lookup, useDictionary, useTimeZone } from "@/lib/client";
import { FACTION_LABEL } from "@/lib/constants";
import { fromLocalInput, toLocalInput, tzAbbr } from "@/lib/time";
import { ClassName, ErrorBox } from "./ui";
import { EventCard } from "./event-card";
import { nm, tt } from "@/lib/i18n";
import { alt } from "@/lib/i18n";

export type EventFormValue = Record<string, any>;

const blank = (): EventFormValue => ({
  title: "", description: "", instance_id: "", leader_character_id: "", realm_id: "", faction: "", visibility: "public",
  style_id: "", loot_id: "", loot_note: "", gather_at: "", start_at: "", signup_deadline: "",
  max_size: 0, quota_tank: 0, quota_healer: 0, quota_dps: 0, group_size: 5, min_level: 60,
  class_preferences: "", gather_location: "", voice_requirement: "", progress_note: "", gear_requirements: "",
  discord_invite: "", rules: "", review_enabled: true, leader_joins: true,
});

/**
 * 建团 / 编辑表单。时间输入使用浏览器本地时区，提交时换算为 UTC，并记录创建时区。
 * actions 由调用方提供（保存草稿 / 发布 / 保存修改）。
 */
export function EventForm({
  initial,
  actions,
  error,
}: {
  initial?: EventFormValue;
  actions: { label: string; primary?: boolean; onClick: (payload: EventFormValue) => void | Promise<void> }[];
  error?: string | null;
}) {
  const dict = useDictionary();
  const tz = useTimeZone();
  const [v, setV] = useState<EventFormValue>(() => ({ ...blank(), ...initial }));
  const reviewLocked = !!initial && (!!initial.started_at || (initial.start_at && Date.parse(initial.start_at) <= Date.now()));
  const [local, setLocal] = useState({ gather_at: "", start_at: "", signup_deadline: "" });
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }));
  const L = lookup(dict);
  type LeaderChar = { id: string; name: string; realm_id: string; faction: "alliance" | "horde"; class_id: string; level: number };
  const [leaders, setLeaders] = useState<LeaderChar[] | null>(null);

  // 出团角色：只列当前大区的本人角色；大区、区服、阵营都从它带入
  useEffect(() => {
    api<LeaderChar[]>("/api/characters").then((list) => {
      setLeaders(list);
      setV((x) => {
        const pick = list.find((c) => c.id === x.leader_character_id) ?? (x.leader_character_id || initial ? null : list[0]);
        // 编辑已有活动时：出团角色已不在当前大区或已删除，则保留原区服显示，要求重新选择
        if (!pick && initial) return { ...x, leader_character_id: list.some((c) => c.id === x.leader_character_id) ? x.leader_character_id : "" };
        return pick ? { ...x, leader_character_id: pick.id, realm_id: pick.realm_id, faction: pick.faction } : x;
      });
    }).catch(() => setLeaders([]));
  }, []);
  const pickLeader = (id: string) => {
    const c = leaders?.find((x) => x.id === id);
    setV((x) => ({ ...x, leader_character_id: id, realm_id: c?.realm_id ?? "", faction: c?.faction ?? "" }));
  };

  useEffect(() => {
    if (!tz) return;
    if (initial?.start_at) {
      setLocal({
        gather_at: toLocalInput(initial.gather_at, tz),
        start_at: toLocalInput(initial.start_at, tz),
        signup_deadline: toLocalInput(initial.signup_deadline, tz),
      });
    } else {
      // 默认：明晚 20:00 开打，19:30 集合，当天 18:00 截止
      const d = new Date(Date.now() + 86400_000);
      const day = toLocalInput(d, tz).slice(0, 10);
      setLocal({ gather_at: `${day}T19:30`, start_at: `${day}T20:00`, signup_deadline: `${day}T18:00` });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tz]);

  function pickInstance(id: string) {
    const inst = dict?.instances.find((i) => i.id === id);
    if (!inst) return set("instance_id", "");
    setV((x) => ({
      ...x, instance_id: id, max_size: inst.default_size, quota_tank: inst.default_tank, quota_healer: inst.default_healer,
      quota_dps: inst.default_size - inst.default_tank - inst.default_healer, group_size: Math.min(5, inst.default_size),
    }));
  }

  const sum = Number(v.quota_tank) + Number(v.quota_healer) + Number(v.quota_dps);
  const inst = dict?.instances.find((i) => i.id === v.instance_id);
  const payload = (): EventFormValue => ({
    ...v,
    timezone: initial?.timezone && initial.timezone !== "UTC" ? initial.timezone : tz ?? "UTC",
    gather_at: tz && local.gather_at ? fromLocalInput(local.gather_at, tz) : "",
    start_at: tz && local.start_at ? fromLocalInput(local.start_at, tz) : "",
    signup_deadline: tz && local.signup_deadline ? fromLocalInput(local.signup_deadline, tz) : "",
  });
  const localError =
    leaders !== null && !v.leader_character_id ? tt("请选择出团角色") :
    sum !== Number(v.max_size) ? tt("坦克 + 治疗 + DPS（{0}）需要等于总容量（{1}）", sum, v.max_size) :
    local.start_at && local.signup_deadline > local.start_at ? tt("报名截止不能晚于开打时间") :
    local.start_at && local.gather_at > local.start_at ? tt("集合时间不能晚于开打时间") : null;

  const run = async (fn: (p: EventFormValue) => void | Promise<void>) => {
    setBusy(true);
    try { await fn(payload()); } finally { setBusy(false); }
  };

  const field = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <label className="field"><span>{label}</span>
      <input className="input" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} {...props} />
    </label>
  );
  const area = (k: string, label: string, hint?: string) => (
    <label className="field"><span>{label}</span>
      <textarea className="input" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
      {hint && <small>{hint}</small>}
    </label>
  );

  return (
    <div className="stack">
      <section className="panel stack">
        <div className="section-title">{tt("基本信息")}</div>
        {field("title", tt("团队名称"), { required: true, maxLength: 80, placeholder: tt("例：周五 海加尔山巅 开荒") })}
        <div className="grid2">
          <label className="field"><span>{tt("副本")}</span>
            <select className="input" value={v.instance_id} onChange={(e) => pickInstance(e.target.value)}>
              <option value="">{tt("选择副本")}</option>
              {dict?.instances.map((i) => <option key={i.id} value={i.id}>{tt("{0}（{1}，{2} 人）", nm(i), alt(i), i.default_size)}</option>)}
            </select>
          </label>
          <div className="field" style={{ gridColumn: "1 / -1" }}><span>{tt("出团角色")}</span>
            {leaders === null ? <span className="small muted">{tt("加载角色…")}</span> : leaders.length === 0 ? (
              <div className="notice small">{tt("建团需要先在当前大区有一个角色，团的区服和阵营会从这个角色带入。")}<Link href="/my/characters" style={{ color: "var(--gold)", marginLeft: 6 }}>{tt("添加角色")}</Link>
              </div>
            ) : (
              <div className="chips" role="radiogroup" aria-label={tt("出团角色")}>
                {leaders.map((c) => (
                  <button type="button" key={c.id} role="radio" className="chip" aria-checked={v.leader_character_id === c.id}
                    aria-pressed={v.leader_character_id === c.id} onClick={() => pickLeader(c.id)}>
                    {c.name} <ClassName dict={dict} classId={c.class_id} /> <span className="faint">{nm(L.realm[c.realm_id])}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {!initial && leaders && leaders.length > 0 && (
            <label className="check-line" style={{ gridColumn: "1 / -1" }}>
              <input type="checkbox" checked={v.leader_joins !== false} onChange={(e) => set("leader_joins", e.target.checked)} />
              <span>{tt("我也上：出团角色自动进入正式名单，占一个名额")}</span>
            </label>
          )}
          <div className="field"><span>{tt("区服")}</span>
            <div className="readonly-value">{v.realm_id ? nm(L.realm[v.realm_id]) ?? v.realm_id : tt("由出团角色带入")}</div>
          </div>
          <div className="field"><span>{tt("阵营")}</span>
            <div className="readonly-value">{v.faction ? <span className={`tag tag-${v.faction}`}>{FACTION_LABEL[v.faction as "alliance"]}</span> : tt("由出团角色带入")}</div>
          </div>
          <div className="field"><span>{tt("可见性")}</span>
            <div className="seg">
              <button type="button" className="chip" aria-pressed={v.visibility === "public"} onClick={() => set("visibility", "public")}>{tt("公开")}</button>
              <button type="button" className="chip" aria-pressed={v.visibility === "unlisted"} onClick={() => set("visibility", "unlisted")}>{tt("凭链接访问")}</button>
            </div>
          </div>
          <div className="field" style={{ gridColumn: "1 / -1" }}><span>{tt("团队评价")}</span>
            <div className="seg">
              <button type="button" className="chip" aria-pressed={v.review_enabled !== false} disabled={reviewLocked} onClick={() => set("review_enabled", true)}>{tt("开启评价")}</button>
              <button type="button" className="chip" aria-pressed={v.review_enabled === false} disabled={reviewLocked} onClick={() => set("review_enabled", false)}>{tt("本次不评价")}</button>
            </div>
            <span className="small faint">
              {reviewLocked ? tt("活动已开始，评价开关已锁定。") : tt("开启后，活动结束时参团成员可以互相评价（团员 ↔ 指挥、团员 ↔ 团员）。活动开始后不能再更改。")}
            </span>
          </div>
        </div>
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("时间")}{" "}<span className="small muted">{tt("按你的时区")}{" "}{tz ? tzAbbr(new Date(), tz) : ""}{tt("（")}{tz}{tt("）填写")}</span></div>
        <div className="grid2">
          <label className="field"><span>{tt("集合时间")}</span><input className="input" type="datetime-local" value={local.gather_at} onChange={(e) => setLocal((x) => ({ ...x, gather_at: e.target.value }))} /></label>
          <label className="field"><span>{tt("开打时间")}</span><input className="input" type="datetime-local" value={local.start_at} onChange={(e) => setLocal((x) => ({ ...x, start_at: e.target.value }))} /></label>
          <label className="field"><span>{tt("报名截止")}</span><input className="input" type="datetime-local" value={local.signup_deadline} onChange={(e) => setLocal((x) => ({ ...x, signup_deadline: e.target.value }))} /></label>
        </div>
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("团风格与分配")}</div>
        <div className="field"><span>{tt("团风格")}</span>
          <div className="chips">
            {dict?.raidStyles.map((s) => <button type="button" key={s.id} className="chip" aria-pressed={v.style_id === s.id} onClick={() => set("style_id", s.id)}>{nm(s)}</button>)}
          </div>
        </div>
        <div className="field"><span>{tt("战利品分配")}</span>
          <div className="chips">
            {dict?.lootMethods.map((s) => <button type="button" key={s.id} className="chip" aria-pressed={v.loot_id === s.id} onClick={() => set("loot_id", s.id)}>{nm(s)}</button>)}
          </div>
        </div>
        {field("loot_note", tt("分配说明（可选）"), { maxLength: 300 })}
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("招募")}</div>
        <div className="grid3">
          <label className="field"><span>{tt("总容量")}</span><input className="input num" type="number" min={1} max={inst?.max_size ?? 80} value={v.max_size} onChange={(e) => set("max_size", Number(e.target.value))} /></label>
          <label className="field"><span>{tt("小队人数")}</span><input className="input num" type="number" min={1} max={40} value={v.group_size} onChange={(e) => set("group_size", Number(e.target.value))} /></label>
          <label className="field"><span>{tt("最低等级")}</span><input className="input num" type="number" min={1} max={60} value={v.min_level} onChange={(e) => set("min_level", Number(e.target.value))} /></label>
          <label className="field"><span>{tt("坦克")}</span><input className="input num" type="number" min={0} value={v.quota_tank} onChange={(e) => set("quota_tank", Number(e.target.value))} /></label>
          <label className="field"><span>{tt("治疗")}</span><input className="input num" type="number" min={0} value={v.quota_healer} onChange={(e) => set("quota_healer", Number(e.target.value))} /></label>
          <label className="field"><span>DPS</span><input className="input num" type="number" min={0} value={v.quota_dps} onChange={(e) => set("quota_dps", Number(e.target.value))} /></label>
        </div>
        <p className={`small ${sum === Number(v.max_size) ? "muted" : "error-text"}`}>{tt("职责合计 {0} / 总容量 {1}", sum, v.max_size)}</p>
        {field("class_preferences", tt("职业偏好（可选）"), { maxLength: 300, placeholder: tt("例：缺圣骑士和德鲁伊") })}
        {field("voice_requirement", tt("语音要求"), { maxLength: 200 })}
        {field("progress_note", tt("开门说明（如适用）"), { maxLength: 300 })}
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("说明")}</div>
        {field("gather_location", tt("集合地点"), { maxLength: 120 })}
        {field("discord_invite", tt("Discord 邀请链接（可选）"), { placeholder: "https://discord.gg/xxxx" })}
        {area("gear_requirements", tt("装备与消耗品要求"))}
        {area("rules", tt("团规"))}
        {area("description", tt("其他说明"))}
      </section>

      <ErrorBox error={localError ?? error ?? null} />
      {preview && (
        <section className="stack">
          <div className="section-title">{tt("预览：找团列表中的样子")}</div>
          <EventCard dict={dict} showSignup={false} ev={{
            id: "preview", ...payload(), leader_name: tt("你"), status: "published", accepted_tank: 0, accepted_healer: 0, accepted_dps: 0,
            candidate_count: 0, max_size: Number(v.max_size), quota_tank: Number(v.quota_tank), quota_healer: Number(v.quota_healer), quota_dps: Number(v.quota_dps),
          } as any} />
        </section>
      )}
      <div className="row sticky-cta" style={{ background: "var(--bg)", padding: "8px 0" }}>
        <button type="button" className="btn btn-ghost" onClick={() => setPreview((p) => !p)}>{preview ? tt("收起预览") : tt("预览")}</button>
        {actions.map((a) => (
          <button key={a.label} type="button" className={`btn ${a.primary ? "btn-primary" : ""}`} disabled={busy || !!localError} onClick={() => run(a.onClick)}>
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}
