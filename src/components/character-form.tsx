"use client";
import { useState } from "react";
import { api, useDictionary } from "@/lib/client";
import { FACTION_LABEL, ROLE_LABEL, type Faction, type Role } from "@/lib/constants";
import { ErrorBox } from "./ui";
import { RealmPicker } from "./region";
import { useRegionId } from "./session";
import { nm, tt } from "@/lib/i18n";
import { alt } from "@/lib/i18n";

export type CharacterValue = {
  id?: string; name: string; surname?: string | null; realm_id: string; race_id: string; class_id: string; level: number;
  spec_id: string | null; off_spec_id: string | null; roles: Role[];
  bnet_synced_at?: string | null; bnet_item_level?: number | null;
};

const BLANK: CharacterValue = { name: "", surname: "", realm_id: "", race_id: "", class_id: "", level: 60, spec_id: null, off_spec_id: null, roles: [] };

type Found = { level: number | null; class_id: string | null; race_id: string | null; realm_id: string | null; ruleset_name: string | null; item_level: number | null; name: string; surname: string | null };

/**
 * 添加角色：大区（当前，自动带入）→ 区服（仅当前大区，可搜索）→ 种族（决定阵营）
 * → 职业（只列该种族在当前版本可选的职业）→ 名称、等级、专精、职责。
 */
export function CharacterForm({
  initial,
  preset,
  lockRealm = false,
  faction,
  onSaved,
  onCancel,
}: {
  initial?: CharacterValue;
  preset?: Partial<CharacterValue>;
  /** 报名时补角色：区服锁定为活动区服 */
  lockRealm?: boolean;
  /** 只允许该阵营的种族（报名时补角色） */
  faction?: Faction;
  onSaved: (c: any) => void;
  onCancel?: () => void;
}) {
  const dict = useDictionary();
  const regionId = useRegionId();
  const [v, setV] = useState<CharacterValue>({ ...BLANK, ...preset, ...initial });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 从暴雪读到的资料；保存时让服务器再核对一次（用户不能伪造「暴雪同步」）
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const canSync = !!regionId && (dict?.blizzardSync ?? []).includes(regionId);
  const region = dict?.regions.find((g) => g.id === regionId);
  const races = (dict?.races ?? []).filter((r) => !faction || r.faction === faction);
  const race = dict?.races.find((r) => r.id === v.race_id);
  const allowed = new Set((dict?.raceClasses ?? []).filter((x) => x.race_id === v.race_id).map((x) => x.class_id));
  const classes = (dict?.classes ?? []).filter((c) => allowed.has(c.id));
  const specs = dict?.specs.filter((s) => s.class_id === v.class_id) ?? [];
  const classRoles = [...new Set(specs.flatMap((s) => s.roles))];
  const set = <K extends keyof CharacterValue>(k: K, val: CharacterValue[K]) => setV((x) => ({ ...x, [k]: val }));

  function pickRace(id: string) {
    const ok = new Set((dict?.raceClasses ?? []).filter((x) => x.race_id === id).map((x) => x.class_id));
    // 换种族后，若原职业不再可选就清空职业及专精
    setFound(null);
    setV((x) => (ok.has(x.class_id) ? { ...x, race_id: id } : { ...x, race_id: id, class_id: "", spec_id: null, off_spec_id: null, roles: [] }));
  }

  async function lookupBlizzard() {
    setLooking(true); setError(null);
    try {
      const b: Found = await api("/api/characters/lookup", { body: { name: v.name, surname: v.surname } });
      // 报名时补角色：阵营或区服对不上就只提示，不覆盖
      if (faction && b.race_id && dict?.races.find((r) => r.id === b.race_id)?.faction !== faction) {
        setFound(null);
        setError(tt("这个角色的阵营和这个团不一样。"));
        return;
      }
      setFound(b);
      setV((x) => ({
        ...x,
        name: b.name || x.name,
        surname: b.surname ?? x.surname,
        level: b.level ?? x.level,
        race_id: b.race_id ?? x.race_id,
        realm_id: !lockRealm && b.realm_id ? b.realm_id : x.realm_id,
        ...(b.class_id && b.class_id !== x.class_id ? { class_id: b.class_id, spec_id: null, off_spec_id: null, roles: [] } : {}),
      }));
    } catch (err) {
      setFound(null);
      setError((err as Error).message);
    } finally {
      setLooking(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { name: v.name, surname: v.surname || null, realm_id: v.realm_id, race_id: v.race_id, class_id: v.class_id, level: v.level, spec_id: v.spec_id, off_spec_id: v.off_spec_id, roles: v.roles, sync: !!found };
      const saved = v.id
        ? await api(`/api/characters/${v.id}`, { method: "PUT", body })
        : await api("/api/characters", { body });
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const factionGroups = (["alliance", "horde"] as const).filter((f) => races.some((r) => r.faction === f));

  return (
    <form className="stack" onSubmit={save}>
      <p className="small muted">{canSync
        ? tt("连接暴雪账号后，填好名字和姓氏点「从暴雪读取」，会自动带出资料并标记为「暴雪认证」（只能读你自己账号里的角色）。也可以手动填写，显示为「未认证」。")
        : tt("角色资料由你自行填写，会显示为「未认证」。")}</p>

      <div className="grid2">
        <label className="field"><span>{tt("名字")}</span>
          <input className="input" required maxLength={24} value={v.name} onChange={(e) => { set("name", e.target.value); setFound(null); }} />
        </label>
        <label className="field"><span>{tt("姓氏")}</span>
          <input className="input" maxLength={24} value={v.surname ?? ""} onChange={(e) => { set("surname", e.target.value); setFound(null); }} />
        </label>
      </div>
      {canSync && (
        <div className="bnet-sync">
          <button type="button" className="btn" disabled={looking || v.name.trim().length < 2} onClick={lookupBlizzard}>
            {looking ? tt("正在读取…") : found ? tt("重新读取") : tt("从暴雪读取")}
          </button>
          {found ? (
            <span className="small ok-text">
              {tt("已从暴雪读到：{0} 级", found.level ?? "?")}
              {found.item_level ? tt("，装备等级 {0}", found.item_level) : ""}
              {found.ruleset_name ? tt("，{0}", found.ruleset_name) : ""}
              {tt("。保存时会标记为「暴雪认证」。")}
            </span>
          ) : (
            <span className="small faint">{tt("角色要 10 级以上，并且下线过一次后才能读到。")}</span>
          )}
        </div>
      )}
      <div className="grid2">
        <div className="field"><span>{tt("大区")}</span>
          <div className="readonly-value">{region ? tt("{0}（{1}）", nm(region), alt(region)) : tt("未选择大区")}</div>
        </div>
        <RealmPicker dict={dict} regionId={regionId} value={v.realm_id} locked={lockRealm} onChange={(x) => { set("realm_id", x); setFound(null); }} />
      </div>

      <div className="field"><span>{tt("种族")}{race && <span className={`tag tag-${race.faction}`} style={{ marginLeft: 8 }}>{FACTION_LABEL[race.faction]}</span>}</span>
        {factionGroups.map((f) => (
          <div key={f} className="row small" style={{ alignItems: "flex-start" }}>
            <span className={`tag tag-${f}`} style={{ minWidth: 40, justifyContent: "center" }}>{FACTION_LABEL[f]}</span>
            <div className="chips" role="radiogroup" aria-label={tt("{0}种族", FACTION_LABEL[f])} style={{ flex: 1 }}>
              {races.filter((r) => r.faction === f).map((r) => (
                <button type="button" key={r.id} role="radio" className="chip" aria-checked={v.race_id === r.id} aria-pressed={v.race_id === r.id}
                  onClick={() => pickRace(r.id)}>
                  {nm(r)}
                </button>
              ))}
            </div>
          </div>
        ))}
        {faction && <span className="small faint">{tt("这个团是{0}团，只显示{0}种族。", FACTION_LABEL[faction])}</span>}
      </div>

      <div className="field"><span>{tt("职业")}</span>
        {!v.race_id ? <span className="small faint">{tt("先选种族，再选职业。")}</span> : (
          <div className="chips">
            {classes.map((c) => (
              <button type="button" key={c.id} className="chip" aria-pressed={v.class_id === c.id}
                style={v.class_id === c.id ? { background: c.color, borderColor: c.color, color: "#111" } : { color: c.color }}
                onClick={() => { setFound(null); setV((x) => ({ ...x, class_id: c.id, spec_id: null, off_spec_id: null, roles: [] })); }}>
                {nm(c)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid2">
        <label className="field"><span>{tt("等级")}</span>
          <input className="input num" type="number" min={1} max={60} required value={v.level} onChange={(e) => { set("level", Number(e.target.value)); setFound(null); }} />
        </label>
      </div>
      {v.class_id && (
        <>
          <div className="grid2">
            <label className="field"><span>{tt("主专精（可选）")}</span>
              <select className="input" value={v.spec_id ?? ""} onChange={(e) => set("spec_id", e.target.value || null)}>
                <option value="">{tt("未设置")}</option>
                {specs.map((s) => <option key={s.id} value={s.id}>{tt("{0}（{1}）", nm(s), s.roles.map((r) => ROLE_LABEL[r]).join("/"))}</option>)}
              </select>
            </label>
            <label className="field"><span>{tt("备用专精（可选）")}</span>
              <select className="input" value={v.off_spec_id ?? ""} onChange={(e) => set("off_spec_id", e.target.value || null)}>
                <option value="">{tt("未设置")}</option>
                {specs.map((s) => <option key={s.id} value={s.id}>{nm(s)}</option>)}
              </select>
            </label>
          </div>
          <div className="field"><span>{tt("可打职责（可选，不填则按专精推导）")}</span>
            <div className="chips">
              {classRoles.map((r) => (
                <button type="button" key={r} className="chip" aria-pressed={v.roles.includes(r)}
                  onClick={() => set("roles", v.roles.includes(r) ? v.roles.filter((x) => x !== r) : [...v.roles, r])}>
                  {ROLE_LABEL[r]}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <ErrorBox error={error} />
      <div className="row">
        <button className="btn btn-primary" disabled={busy || !regionId || !v.realm_id || !v.race_id || !v.class_id}>
          {v.id ? tt("保存角色") : tt("添加角色")}
        </button>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{tt("取消")}</button>}
      </div>
    </form>
  );
}
