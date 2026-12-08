"use client";
import { useEffect, useMemo, useState } from "react";
import { api, getActiveCharacterId, lookup, useDictionary, useTimeZone, toast } from "@/lib/client";
import { ATTENDANCES, ATTENDANCE_LABEL, FACTION_LABEL, ROLE_LABEL, type Attendance, type Role } from "@/lib/constants";
import { useRegionId } from "./session";
import { fromLocalInput, toLocalInput } from "@/lib/time";
import { CharacterForm } from "./character-form";
import { ClassName, ErrorBox } from "./ui";
import { nm, tt } from "@/lib/i18n";

type Ev = { id: string; realm_id: string; faction: "alliance" | "horde"; min_level: number; start_at: string; title: string };
type Character = {
  id: string; name: string; realm_id: string; faction: string; class_id: string; level: number;
  spec_id: string | null; off_spec_id: string | null; roles: Role[]; reason?: string | null;
};
export type ExistingSignup = {
  id: string; character_id: string | null; spec_id: string; role: Role; alt_role: Role | null; attendance: Attendance;
  late_eta: string | null; experience: string; progress: string; private_note: string;
};

/** 报名面板：选角色 → 专精与职责 → 出勤意向 → 备注。资格不符时提交前就给出原因。 */
export function SignupSheet({ ev, existing, onClose, onDone }: { ev: Ev; existing?: ExistingSignup | null; onClose: () => void; onDone: () => void }) {
  const dict = useDictionary();
  const tz = useTimeZone();
  const L = lookup(dict);
  const regionId = useRegionId();
  const [evRegion, setEvRegion] = useState<string | null>(null);
  const [chars, setChars] = useState<Character[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [charId, setCharId] = useState<string | null>(existing?.character_id ?? null);
  const [specId, setSpecId] = useState<string | null>(existing?.spec_id ?? null);
  const [role, setRole] = useState<Role | null>(existing?.role ?? null);
  const [altRole, setAltRole] = useState<Role | null>(existing?.alt_role ?? null);
  const [attendance, setAttendance] = useState<Attendance>(existing?.attendance ?? "confirmed");
  const [lateEta, setLateEta] = useState<string>("");
  const [experience, setExperience] = useState(existing?.experience ?? "");
  const [progress, setProgress] = useState(existing?.progress ?? "");
  const [note, setNote] = useState(existing?.private_note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 服务器只返回同大区、同区服、同阵营的角色；这里只剩等级提示
  const ineligible = (c: Character) => c.reason ?? (c.level < ev.min_level ? tt("等级不足（需 {0} 级）", ev.min_level) : null);

  const pickChar = (c: Character) => {
    setCharId(c.id);
    const specs = dict?.specs.filter((s) => s.class_id === c.class_id) ?? [];
    const spec = specs.find((s) => s.id === c.spec_id) ?? specs[0];
    setSpecId(spec?.id ?? null);
    const preferred = c.roles?.find((r) => spec?.roles.includes(r));
    setRole(preferred ?? spec?.roles[0] ?? null);
    setAltRole(null);
  };

  useEffect(() => {
    api<{ event: { region_id: string }; characters: Character[] }>(`/api/events/${ev.id}/my-characters`)
      .then((r) => { setChars(r.characters); setEvRegion(r.event.region_id); })
      .catch((e) => setError(e.message));
  }, [ev.id]);
  useEffect(() => {
    if (!chars || !dict || charId) return;
    const saved = getActiveCharacterId();
    const first = chars.find((c) => c.id === saved && !ineligible(c)) ?? chars.find((c) => !ineligible(c));
    if (first) pickChar(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chars, dict]);
  useEffect(() => {
    if (tz && !lateEta) setLateEta(toLocalInput(existing?.late_eta ?? ev.start_at, tz));
  }, [tz, lateEta, existing, ev.start_at]);

  const ch = chars?.find((c) => c.id === charId) ?? null;
  const classSpecs = useMemo(() => (ch ? dict?.specs.filter((s) => s.class_id === ch.class_id) ?? [] : []), [ch, dict]);
  const spec = classSpecs.find((s) => s.id === specId);
  const classRoles = [...new Set(classSpecs.flatMap((s) => s.roles))];

  async function submit() {
    if (!ch || !specId || !role) return;
    setBusy(true);
    setError(null);
    const body = {
      character_id: ch.id, spec_id: specId, role, alt_role: altRole, attendance,
      late_eta: attendance === "late" && tz ? fromLocalInput(lateEta, tz) : null,
      experience, progress, private_note: note,
    };
    try {
      if (existing) await api(`/api/signups/${existing.id}`, { method: "PATCH", body });
      else await api(`/api/events/${ev.id}/signups`, { body });
      toast(existing ? tt("报名已更新") : tt("已提交，等待团长审核"));
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={tt("报名")} onClick={(e) => e.stopPropagation()}>
        <div className="spread" style={{ marginBottom: 14 }}>
          <h2>{existing ? tt("修改报名") : tt("报名")}{tt("：")}{ev.title}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label={tt("关闭")}>{tt("关闭")}</button>
        </div>

        <section className="sheet-step">
          <h3>{tt("角色")}</h3>
          {chars === null && <p className="muted small">{tt("加载角色…")}</p>}
          {chars && !adding && (
            <div className="char-pick">
              <p className="small muted">{tt("只显示")}{" "}{nm(L.realm[ev.realm_id]) ?? ev.realm_id} · {FACTION_LABEL[ev.faction]}{" "}{tt("的角色。")}</p>
              {chars.map((c) => {
                const why = ineligible(c);
                return (
                  <button key={c.id} type="button" className="char-opt" aria-pressed={c.id === charId} disabled={!!why} onClick={() => pickChar(c)}>
                    <span>
                      <b>{c.name}</b> <ClassName dict={dict} classId={c.class_id} />
                      <span className="small muted"> {c.level}{" "}{tt("级")}</span>
                    </span>
                    {why ? <span className="small error-text">{why}</span> : c.id === charId ? <span className="small" style={{ color: "var(--gold)" }}>{tt("已选")}</span> : null}
                  </button>
                );
              })}
              {chars.length === 0 && (
                <p className="small muted">{tt("你在 {0} 还没有{1}角色。添加一个就能继续报名，已填的内容会保留。", nm(L.realm[ev.realm_id]) ?? ev.realm_id, FACTION_LABEL[ev.faction])}</p>
              )}
              {evRegion && regionId && evRegion !== regionId ? (
                <p className="notice small">{tt("这个团不在你当前的大区。先在「我的」里切换大区，再添加该区服角色。")}</p>
              ) : (
                <button type="button" className={chars.length === 0 ? "btn btn-primary" : "btn btn-ghost btn-sm"} onClick={() => setAdding(true)}>{tt("添加该区服角色")}</button>
              )}
            </div>
          )}
          {adding && (
            <div className="panel panel-tight">
              <CharacterForm
                preset={{ realm_id: ev.realm_id, level: 60 }}
                lockRealm
                faction={ev.faction}
                onCancel={() => setAdding(false)}
                onSaved={(c) => { setChars((x) => [...(x ?? []), c]); setAdding(false); pickChar(c); }}
              />
            </div>
          )}
        </section>

        {ch && (
          <>
            <section className="sheet-step">
              <h3>{tt("本次专精")}</h3>
              <div className="chips">
                {classSpecs.map((s) => (
                  <button key={s.id} type="button" className="chip" aria-pressed={s.id === specId}
                    onClick={() => { setSpecId(s.id); if (!role || !s.roles.includes(role)) setRole(s.roles[0]); }}>
                    {nm(s)}
                  </button>
                ))}
              </div>
            </section>
            <section className="sheet-step">
              <h3>{tt("职责")}</h3>
              <div className="seg">
                {(["tank", "healer", "dps"] as Role[]).map((r) => (
                  <button key={r} type="button" className="chip" aria-pressed={role === r} disabled={!spec?.roles.includes(r)} onClick={() => setRole(r)}>
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </div>
              {classRoles.length > 1 && (
                <div className="row small">
                  <span className="muted">{tt("备用职责（可选）")}</span>
                  <div className="chips">
                    {classRoles.filter((r) => r !== role).map((r) => (
                      <button key={r} type="button" className="chip" aria-pressed={altRole === r} onClick={() => setAltRole(altRole === r ? null : r)}>
                        {ROLE_LABEL[r]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
            <section className="sheet-step">
              <h3>{tt("出勤意向")}</h3>
              <div className="seg" style={{ gridAutoFlow: "row", gridTemplateColumns: "1fr 1fr" }}>
                {ATTENDANCES.map((a) => (
                  <button key={a} type="button" className="chip" aria-pressed={attendance === a} onClick={() => setAttendance(a)}>
                    {ATTENDANCE_LABEL[a]}
                  </button>
                ))}
              </div>
              {attendance === "late" && (
                <label className="field"><span>{tt("预计到场时间（你的本地时间）")}</span>
                  <input className="input" type="datetime-local" value={lateEta} onChange={(e) => setLateEta(e.target.value)} required />
                </label>
              )}
            </section>
            <section className="sheet-step">
              <h3>{tt("补充信息（可选）")}</h3>
              <label className="field"><span>{tt("副本经验")}</span>
                <input className="input" maxLength={300} value={experience} onChange={(e) => setExperience(e.target.value)} placeholder={tt("例：奥妮克希亚全通 3 次")} />
              </label>
              <label className="field"><span>{tt("开门进度")}</span>
                <input className="input" maxLength={300} value={progress} onChange={(e) => setProgress(e.target.value)} placeholder={tt("例：已完成钥匙任务")} />
              </label>
              <label className="field"><span>{tt("给团长的备注")}</span>
                <textarea className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                <small>{tt("仅团长可见，不会出现在公开名单里。")}</small>
              </label>
            </section>
          </>
        )}

        <ErrorBox error={error} />
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn btn-primary btn-block" disabled={!ch || !specId || !role || busy} onClick={submit}>
            {busy ? tt("提交中…") : existing ? tt("保存修改") : tt("提交报名")}
          </button>
        </div>
      </div>
    </div>
  );
}
