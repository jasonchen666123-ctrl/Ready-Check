"use client";
import { useEffect, useState } from "react";
import { useRegionId } from "./session";
import { api, lookup, toast, useDictionary } from "@/lib/client";
import { FACTION_LABEL, ROLE_LABEL } from "@/lib/constants";
import { CharacterForm, type CharacterValue } from "./character-form";
import { ClassName, ErrorBox } from "./ui";
import { intlLocale, nm, tt } from "@/lib/i18n";
import { CharHover } from "@/components/char-hover";

type Row = CharacterValue & { faction: "alliance" | "horde"; bnet_verified_at?: string | null };
type BnetChar = { character_id: string; name: string; slug: string; level: number | null; class_id: string | null; race_id: string | null; faction: string | null; added_id: string | null };
type Bnet = { linked: { battletag: string; linked_at: string } | null; characters: BnetChar[] };

/** 我的角色：在「我的」页里直接管理（与演示版一致），/my/characters 也复用 */
export function CharactersSection() {
  const dict = useDictionary();
  const L = lookup(dict);
  const [list, setList] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<CharacterValue | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api("/api/characters").then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const regionId = useRegionId();
  const canSync = !!regionId && (dict?.blizzardSync ?? []).includes(regionId);
  const [bnet, setBnet] = useState<Bnet | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const loadBnet = () => api("/api/bnet/account").then(setBnet).catch(() => setBnet(null));
  useEffect(() => { if (canSync) loadBnet(); }, [canSync, regionId]);
  // 从战网授权回来：地址里带结果，显示后从地址栏去掉
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const ok = q.get("bnet"), bad = q.get("bnet_error");
    if (!ok && !bad) return;
    if (bad) setError(bad);
    if (ok) {
      const [n, v] = ok.split(".").map(Number);
      setNotice(n ? tt("已连接暴雪账号：读到 {0} 个角色，其中 {1} 个已登记的角色标记为「暴雪认证」。", n, v || 0)
        : tt("已连接暴雪账号，但没读到这个大区「无限」里的角色。角色要 10 级以上并且下线过一次；也请确认大区选对了。"));
    }
    q.delete("bnet"); q.delete("bnet_error");
    history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}${location.hash}`);
  }, []);
  async function importChar(b: BnetChar) {
    setImporting(b.character_id); setError(null);
    try {
      const r = await api("/api/bnet/import", { body: { character_id: b.character_id } });
      toast(tt("已添加并认证 {0}", r.character.name));
      if (r.ruleset_guessed) setNotice(tt("没读到「{0}」的规则类型，暂时放在「普通」区服，不对的话点「编辑」改一下。", r.character.name));
      load(); loadBnet();
    } catch (e) { setError((e as Error).message); } finally { setImporting(null); }
  }
  async function unlink() {
    if (!confirm(tt("解除暴雪账号绑定？你的角色都会变回「未认证」。"))) return;
    try { await api("/api/bnet/account", { method: "DELETE" }); toast(tt("已解除绑定")); load(); loadBnet(); } catch (e) { setError((e as Error).message); }
  }
  const connectHref = `/api/bnet/login?next=${encodeURIComponent("/me#characters")}`;
  const [syncing, setSyncing] = useState<string | null>(null);
  async function resync(c: Row) {
    setSyncing(c.id!); setError(null);
    try {
      await api(`/api/characters/${c.id}/sync`, { body: {} });
      toast(tt("已从暴雪更新"));
      load();
    } catch (e) { setError((e as Error).message); } finally { setSyncing(null); }
  }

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
      {notice && <p className="small ok-text" role="status">{notice}</p>}
      {canSync && bnet && (
        <div className="bnet-box">
          {bnet.linked ? (
            <>
              <div className="spread">
                <span className="small"><span className="tag tag-bnet">{tt("暴雪账号")}</span> <b>{bnet.linked.battletag}</b></span>
                <span className="row">
                  <a className="btn btn-sm" href={connectHref} title={tt("重新读取战网账号里的角色")}>{tt("刷新角色")}</a>
                  <button className="btn btn-sm" onClick={unlink}>{tt("解除绑定")}</button>
                </span>
              </div>
              {bnet.characters.filter((b) => !b.added_id).length > 0 && (
                <ul className="bnet-chars">
                  {bnet.characters.filter((b) => !b.added_id).map((b) => (
                    <li key={b.character_id}>
                      <span><b>{b.name}</b>{b.slug.includes("-") ? ` ${b.slug.slice(b.slug.indexOf("-") + 1).replace(/^./, (x) => x.toUpperCase())}` : ""}
                        <span className="small muted">{" "}{b.level ? tt("{0} 级", b.level) : ""}{b.class_id ? ` · ${nm(L.cls[b.class_id])}` : ""}</span></span>
                      <button className="btn btn-sm btn-primary" disabled={importing === b.character_id} onClick={() => importChar(b)}>
                        {importing === b.character_id ? tt("添加中…") : tt("添加")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="spread">
              <span className="small">{tt("连接暴雪账号后，你的角色会标记为「暴雪认证」，别人无法冒用你的角色。我们只读取角色列表，拿不到你的密码。")}</span>
              <a className="btn btn-primary btn-sm" href={connectHref}>{tt("连接暴雪账号")}</a>
            </div>
          )}
        </div>
      )}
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
              <div className="row" style={{ gap: 6 }}>
                <b><CharHover characterId={c.id} synced={!!c.bnet_synced_at} verified={!!c.bnet_verified_at}>{c.surname ? `${c.name} ${c.surname}` : c.name}</CharHover></b><ClassName dict={dict} classId={c.class_id} specId={c.spec_id ?? undefined} />
                {c.bnet_verified_at
                  ? <span className="tag tag-bnet" title={c.bnet_synced_at ? tt("已通过暴雪账号认证；资料更新于 {0}", new Date(c.bnet_synced_at).toLocaleString(intlLocale())) : tt("已通过暴雪账号认证")}>{tt("暴雪认证")}</span>
                  : <span className="tag tag-self" title={tt("没有通过暴雪账号认证，资料由玩家自己填写")}>{tt("未认证")}</span>}
              </div>
              <div className="small muted">
                {c.level}{" "}{tt("级 ·")}{" "}{nm(L.realm[c.realm_id])} · {nm(dict?.races.find((r) => r.id === c.race_id)) ?? tt("未填种族")}
                {c.roles.length > 0 && tt(" · 可打 {0}", c.roles.map((r) => ROLE_LABEL[r]).join("、"))}
                {c.off_spec_id && tt(" · 备用 {0}", nm(L.spec[c.off_spec_id]))}
                {c.bnet_item_level ? tt(" · 装备等级 {0}", c.bnet_item_level) : ""}
              </div>
            </div>
            <div className="row">
              <span className={`tag tag-${c.faction}`}>{FACTION_LABEL[c.faction]}</span>
              {canSync && c.bnet_verified_at && (
                <button className="btn btn-sm" disabled={syncing === c.id} onClick={() => resync(c)} title={tt("用暴雪的最新资料更新等级和装备等级")}>
                  {syncing === c.id ? tt("同步中…") : tt("同步")}
                </button>
              )}
              <button className="btn btn-sm" onClick={() => setEditing(c)}>{tt("编辑")}</button>
              <button className="btn btn-sm btn-danger" onClick={() => remove(c)}>{tt("删除")}</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
