"use client";
import { useEffect, useState } from "react";
import { api, lookup, toast, useDictionary } from "@/lib/client";
import { FACTION_LABEL, ROLE_LABEL } from "@/lib/constants";
import { CharacterForm, type CharacterValue } from "./character-form";
import { ClassName, ErrorBox } from "./ui";
import { nm, tt } from "@/lib/i18n";

type Row = CharacterValue & { faction: "alliance" | "horde" };

/** 我的角色：在「我的」页里直接管理（与演示版一致），/my/characters 也复用 */
export function CharactersSection() {
  const dict = useDictionary();
  const L = lookup(dict);
  const [list, setList] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<CharacterValue | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api("/api/characters").then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function remove(c: Row) {
    if (!confirm(tt("删除角色「{0}」？", c.name))) return;
    try {
      const r = await api(`/api/characters/${c.id}`, { method: "DELETE" });
      toast(r.archived ? tt("角色已归档（历史报名保留）") : tt("角色已删除"));
      load();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <section className="panel" id="characters">
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="section-title" style={{ margin: 0 }}>{tt("我的角色")}</div>
          <p className="small muted">{tt("每个区服的角色独立保存，添加新角色不会覆盖旧角色。报名时会保存角色当时的资料。")}</p>
        </div>
        {editing === null && <button className="btn btn-primary btn-sm" onClick={() => setEditing("new")}>{tt("添加角色")}</button>}
      </div>
      <ErrorBox error={error} />
      {editing && (
        <div className="char-edit">
          <CharacterForm
            initial={editing === "new" ? undefined : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => { toast(editing === "new" ? tt("角色已添加") : tt("角色已保存")); setEditing(null); load(); }}
          />
        </div>
      )}
      {list?.length === 0 && !editing && <p className="muted small" style={{ marginTop: 12 }}>{tt("还没有角色。添加后就能快速报名。")}</p>}
      <div className="charlist">
        {list?.map((c) => (
          <div key={c.id} className="charrow">
            <div className="stack" style={{ gap: 2 }}>
              <div className="row" style={{ gap: 6 }}><b>{c.name}</b><ClassName dict={dict} classId={c.class_id} specId={c.spec_id ?? undefined} /></div>
              <div className="small muted">
                {c.level}{" "}{tt("级 ·")}{" "}{nm(L.realm[c.realm_id])} · {nm(dict?.races.find((r) => r.id === c.race_id)) ?? tt("未填种族")}
                {c.roles.length > 0 && tt(" · 可打 {0}", c.roles.map((r) => ROLE_LABEL[r]).join("、"))}
                {c.off_spec_id && tt(" · 备用 {0}", nm(L.spec[c.off_spec_id]))}
              </div>
            </div>
            <div className="row">
              <span className={`tag tag-${c.faction}`}>{FACTION_LABEL[c.faction]}</span>
              <button className="btn btn-sm" onClick={() => setEditing(c)}>{tt("编辑")}</button>
              <button className="btn btn-sm btn-danger" onClick={() => remove(c)}>{tt("删除")}</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
