"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, lookup, useDictionary, useTimeZone } from "@/lib/client";
import { FACTION_LABEL, ROLE_LABEL } from "@/lib/constants";
import { fromLocalInput, toLocalInput, tzAbbr } from "@/lib/time";
import { ClassName, ErrorBox } from "./ui";
import { EventCard } from "./event-card";
import { nm, tt } from "@/lib/i18n";
import { alt, lang } from "@/lib/i18n";
import { VOICE_LANGS, voiceLabel } from "@/lib/voice";

/** 新建团默认用界面语言当语音语言 */
function defaultVoice(): string {
  const l = lang();
  if (l === "zh" || l === "zh-TW") return "zh";
  return (VOICE_LANGS as readonly string[]).includes(l) ? l : "";
}

export type EventFormValue = Record<string, any>;

const blank = (): EventFormValue => ({
  title: "", description: "", instance_id: "", leader_character_id: "", realm_id: "", faction: "", visibility: "public",
  style_id: "", loot_id: "", loot_note: "", gather_at: "", start_at: "", signup_deadline: "",
  max_size: 0, quota_tank: 0, quota_healer: 0, quota_dps: 0, group_size: 5, min_level: 60,
  class_preferences: "", gather_location: "", voice_requirement: "", voice_lang: defaultVoice(), progress_note: "", gear_requirements: "",
  discord_invite: "", discord_webhook: "", rules: "", review_enabled: true, leader_joins: true, signups_visible: false,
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
  // 要改的地方：按表单从上到下排，点提交时带用户去第一处并用红框标出来
  const problems: { f: string; msg: string }[] = [];
  const need = (bad: unknown, f: string, msg: string) => { if (bad && !problems.some((p) => p.f === f)) problems.push({ f, msg }); };
  need(String(v.title ?? "").trim().length < 2, "title", tt("标题至少 2 个字"));
  need(!v.instance_id, "instance_id", tt("请选择副本"));
  need(leaders !== null && !v.leader_character_id, "leader_character_id", tt("请选择出团角色"));
  need(!local.gather_at, "gather_at", tt("请填写集合时间"));
  need(!local.start_at, "start_at", tt("请填写开打时间"));
  need(!local.signup_deadline, "signup_deadline", tt("请填写报名截止时间"));
  need(local.start_at && local.gather_at > local.start_at, "gather_at", tt("集合时间不能晚于开打时间"));
  need(local.start_at && local.signup_deadline > local.start_at, "signup_deadline", tt("报名截止不能晚于开打时间"));
  need(!v.style_id, "style_id", tt("请选择团风格"));
  need(!v.loot_id, "loot_id", tt("请选择战利品分配方式"));
  need(!(Number(v.max_size) >= 1), "max_size", tt("总容量至少 1 人"));
  need(sum !== Number(v.max_size), "roles", tt("坦克 + 治疗 + DPS（{0}）需要等于总容量（{1}）", sum, v.max_size));
  need(v.discord_invite && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+$/.test(String(v.discord_invite).trim()),
    "discord_invite", tt("Discord 邀请链接格式应为 https://discord.gg/xxxx"));
  need(v.discord_webhook && !/^https:\/\/(ptb\.|canary\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(String(v.discord_webhook).trim()),
    "discord_webhook", tt("Discord Webhook 地址格式不对，应为 https://discord.com/api/webhooks/…"));
  const [shown, setShown] = useState(false);
  // 服务器退回的错误：认得是哪一项就同样标出来
  const SERVER_FIELD: Record<string, string> = {
    "标题至少 2 个字": "title", "请选择副本": "instance_id", "请选择出团角色": "leader_character_id",
    "Discord 邀请链接格式应为 https://discord.gg/xxxx": "discord_invite", "Discord Webhook 地址格式不对，应为 https://discord.com/api/webhooks/…": "discord_webhook", "报名截止不能晚于开打时间": "signup_deadline",
    "集合时间不能晚于开打时间": "gather_at",
  };
  const serverField = error ? Object.entries(SERVER_FIELD).find(([zh]) => error === zh || error === tt(zh))?.[1] : undefined;
  const live = shown ? problems : [];
  const msgOf = (f: string) => live.find((p) => p.f === f)?.msg ?? (f === serverField ? tt(error!) : undefined);
  const cls = (f: string) => (msgOf(f) ? "bad" : "");
  const root = useRef<HTMLDivElement>(null);
  const jump = (f: string) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-f="${f}"]`);
    if (!el) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    const inp = el.querySelector<HTMLElement>("input:not([type=checkbox]), select, textarea, button[aria-checked=false], button");
    setTimeout(() => inp?.focus({ preventScroll: true }), still ? 0 : 380);
  };
  useEffect(() => { if (serverField) jump(serverField); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [error]);
  const Msg = ({ f }: { f: string }) => { const m = msgOf(f); return m ? <small className="error-text field-msg" role="alert">{m}</small> : null; };

  const run = async (fn: (p: EventFormValue) => void | Promise<void>) => {
    if (problems.length) { setShown(true); jump(problems[0].f); return; }
    setBusy(true);
    try { await fn(payload()); } finally { setBusy(false); }
  };

  const field = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <label className={`field ${cls(k)}`} data-f={k}><span>{label}</span>
      <input className="input" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} aria-invalid={!!msgOf(k)} {...props} />
      <Msg f={k} />
    </label>
  );
  const area = (k: string, label: string, hint?: string) => (
    <label className="field"><span>{label}</span>
      <textarea className="input" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
      {hint && <small>{hint}</small>}
    </label>
  );
  const roleRows: ["tank" | "healer" | "dps", string][] = [["tank", "quota_tank"], ["healer", "quota_healer"], ["dps", "quota_dps"]];
  const bump = (k: string, d: number) => set(k, Math.max(0, Number(v[k] || 0) + d));
  const restToDps = Number(v.max_size) - Number(v.quota_tank) - Number(v.quota_healer);

  return (
    <div className="stack" ref={root}>
      <section className="panel stack">
        <div className="section-title">{tt("基本信息")}</div>
        {field("title", tt("团队名称"), { required: true, maxLength: 80, placeholder: tt("例：周五 海加尔山巅 开荒") })}
        <div className="grid2">
          <label className={`field ${cls("instance_id")}`} data-f="instance_id"><span>{tt("副本")}</span>
            <select className="input" value={v.instance_id} onChange={(e) => pickInstance(e.target.value)}>
              <option value="">{tt("选择副本")}</option>
              {dict?.instances.map((i) => <option key={i.id} value={i.id}>{tt("{0}（{1}，{2} 人）", nm(i), alt(i), i.default_size)}</option>)}
            </select>
            <Msg f="instance_id" />
          </label>
          <div className={`field ${cls("leader_character_id")}`} data-f="leader_character_id" style={{ gridColumn: "1 / -1" }}><span>{tt("出团角色")}</span>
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
            <Msg f="leader_character_id" />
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
          <div className="field" style={{ gridColumn: "1 / -1" }}><span>{tt("报名表")}</span>
            <div className="seg">
              <button type="button" className="chip" aria-pressed={!v.signups_visible} onClick={() => set("signups_visible", false)}>{tt("仅团长可见")}</button>
              <button type="button" className="chip" aria-pressed={!!v.signups_visible} onClick={() => set("signups_visible", true)}>{tt("已报名的玩家可见")}</button>
            </div>
            <span className="small faint">{tt("公开后，报了名的玩家能在活动页看到所有报名的人（角色、职业、职责）。备注、装备和录取情况仍然只有团长能看到。")}</span>
          </div>
        </div>
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("时间")}{" "}<span className="small muted">{tt("按你的时区")}{" "}{tz ? tzAbbr(new Date(), tz) : ""}{tt("（")}{tz}{tt("）填写")}</span></div>
        <div className="grid2">
          <label className={`field ${cls("gather_at")}`} data-f="gather_at"><span>{tt("集合时间")}</span><input className="input" type="datetime-local" value={local.gather_at} aria-invalid={!!msgOf("gather_at")} onChange={(e) => setLocal((x) => ({ ...x, gather_at: e.target.value }))} /><Msg f="gather_at" /></label>
          <label className={`field ${cls("start_at")}`} data-f="start_at"><span>{tt("开打时间")}</span><input className="input" type="datetime-local" value={local.start_at} aria-invalid={!!msgOf("start_at")} onChange={(e) => setLocal((x) => ({ ...x, start_at: e.target.value }))} /><Msg f="start_at" /></label>
          <label className={`field ${cls("signup_deadline")}`} data-f="signup_deadline"><span>{tt("报名截止")}</span><input className="input" type="datetime-local" value={local.signup_deadline} aria-invalid={!!msgOf("signup_deadline")} onChange={(e) => setLocal((x) => ({ ...x, signup_deadline: e.target.value }))} /><Msg f="signup_deadline" /></label>
        </div>
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("团风格与分配")}</div>
        <div className={`field ${cls("style_id")}`} data-f="style_id"><span>{tt("团风格")}</span>
          <div className="chips">
            {dict?.raidStyles.map((s) => <button type="button" key={s.id} className="chip" aria-pressed={v.style_id === s.id} onClick={() => set("style_id", s.id)}>{nm(s)}</button>)}
          </div>
          <Msg f="style_id" />
        </div>
        <div className={`field ${cls("loot_id")}`} data-f="loot_id"><span>{tt("战利品分配")}</span>
          <div className="chips">
            {dict?.lootMethods.map((s) => <button type="button" key={s.id} className="chip" aria-pressed={v.loot_id === s.id} onClick={() => set("loot_id", s.id)}>{nm(s)}</button>)}
          </div>
          <Msg f="loot_id" />
        </div>
        {field("loot_note", tt("分配说明（可选）"), { maxLength: 300 })}
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("招募")}</div>
        <div className="grid3">
          <label className={`field ${cls("max_size")}`} data-f="max_size"><span>{tt("总容量")}</span><input className="input num" type="number" min={1} max={inst?.max_size ?? 80} value={v.max_size} onChange={(e) => set("max_size", Number(e.target.value))} /><Msg f="max_size" /></label>
          <label className="field"><span>{tt("小队人数")}</span><input className="input num" type="number" min={1} max={40} value={v.group_size} onChange={(e) => set("group_size", Number(e.target.value))} /></label>
          <label className="field"><span>{tt("最低等级")}</span><input className="input num" type="number" min={1} max={60} value={v.min_level} onChange={(e) => set("min_level", Number(e.target.value))} /></label>
        </div>
        <div className={`field ${cls("roles")}`} data-f="roles">
          <span className="role-head">{tt("职责分配")}
            <b className={sum === Number(v.max_size) && sum > 0 ? "ok" : "off"}>{tt("合计 {0} / {1}", sum, v.max_size)}</b>
          </span>
          <div className="role-grid">
            {roleRows.map(([r, k]) => (
              <div key={r} className={`role-cell r-${r}`}>
                <span className="k"><i className="pip" />{ROLE_LABEL[r]}</span>
                <span className="stepper">
                  <button type="button" className="step" aria-label={tt("{0} 减 1", ROLE_LABEL[r])} disabled={Number(v[k]) <= 0} onClick={() => bump(k, -1)}>−</button>
                  <input type="number" min={0} inputMode="numeric" aria-label={ROLE_LABEL[r]} value={v[k]} onChange={(e) => set(k, Math.max(0, Number(e.target.value) || 0))} />
                  <button type="button" className="step" aria-label={tt("{0} 加 1", ROLE_LABEL[r])} onClick={() => bump(k, 1)}>+</button>
                </span>
              </div>
            ))}
          </div>
          {sum !== Number(v.max_size) && restToDps >= 0 && Number(v.quota_dps) !== restToDps && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ justifySelf: "start" }} onClick={() => set("quota_dps", restToDps)}>
              {tt("DPS 改成 {0}，正好填满", restToDps)}
            </button>
          )}
          <Msg f="roles" />
        </div>
        {field("class_preferences", tt("职业偏好（可选）"), { maxLength: 300, placeholder: tt("例：缺圣骑士和德鲁伊") })}
        <label className="field" data-f="voice_lang"><span>{tt("语音语言")}</span>
          <select className="input" value={v.voice_lang ?? ""} onChange={(e) => set("voice_lang", e.target.value)}>
            <option value="">{tt("未填")}</option>
            {VOICE_LANGS.map((l) => <option key={l} value={l}>{voiceLabel(l)}</option>)}
          </select>
        </label>
        {field("voice_requirement", tt("语音要求"), { maxLength: 200 })}
        {field("progress_note", tt("开门说明（如适用）"), { maxLength: 300 })}
      </section>

      <section className="panel stack">
        <div className="section-title">{tt("说明")}</div>
        {field("gather_location", tt("集合地点"), { maxLength: 120 })}
        {field("discord_invite", tt("Discord 邀请链接（可选）"), { placeholder: "https://discord.gg/xxxx" })}
        <DiscordWebhookField eventId={v.id} value={v.discord_webhook ?? ""} onChange={(x) => set("discord_webhook", x)}
          postedAt={v.discord_posted_at} lastError={v.discord_error} />
        {area("gear_requirements", tt("装备与消耗品要求"))}
        {area("rules", tt("团规"))}
        {area("description", tt("其他说明"))}
      </section>

      {shown && problems.length > 0 ? (
        <button type="button" className="notice bad jump" onClick={() => jump(problems[0].f)}>
          {problems[0].msg}<span className="small">{problems.length > 1 ? tt("还有 {0} 处要改 · 点这里查看", problems.length) : tt("点这里查看")}</span>
        </button>
      ) : <ErrorBox error={error ? tt(error) : null} />}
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
          <button key={a.label} type="button" className={`btn ${a.primary ? "btn-primary" : ""}`} disabled={busy} onClick={() => run(a.onClick)}>
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Discord 频道 Webhook：填了以后，每次发布名单自动发到频道；可以先发一条测试消息 */
function DiscordWebhookField({ eventId, value, onChange, postedAt, lastError }: {
  eventId?: string; value: string; onChange: (v: string) => void; postedAt?: string | null; lastError?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function test() {
    setBusy(true); setNote(null);
    try {
      await api(`/api/events/${eventId}/discord-test`, { body: { url: value.trim() } });
      setNote({ ok: true, text: tt("测试消息已发到频道，去 Discord 看看。") });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally { setBusy(false); }
  }
  return (
    <label className="field" data-f="discord_webhook"><span>{tt("自动发名单到 Discord 频道（可选）")}</span>
      <input className="input" type="url" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false}
        placeholder="https://discord.com/api/webhooks/…" />
      <small>{tt("在 Discord 频道设置 → 整合 → Webhook 里新建一个，复制网址粘贴到这里。每次发布名单都会自动发到这个频道。这个网址只有你能看到，别发给别人。")}</small>
      {eventId && value.trim() && (
        <div className="row" style={{ gap: 8, alignItems: "center" }}>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={test}>{busy ? tt("发送中…") : tt("发送测试消息")}</button>
          {note && <small className={note.ok ? "ok-text" : "danger-text"}>{note.text}</small>}
        </div>
      )}
      {!note && lastError && <small className="danger-text">{tt("上次发送失败：{0}", lastError)}</small>}
      {!note && !lastError && postedAt && <small className="muted">{tt("上次发到 Discord：{0}", new Date(postedAt).toLocaleString())}</small>}
    </label>
  );
}
