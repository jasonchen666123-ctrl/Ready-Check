"use client";
import type { Dictionary } from "@/lib/constants";
import { nm } from "@/lib/i18n";

/** 服务器名；正式服务器名不含规则集时，附带规则集标签 */
export function RealmTag({ dict, realmId }: { dict: Dictionary | null; realmId: string }) {
  const r = dict?.realms.find((x) => x.id === realmId);
  if (!r) return <span>{realmId}</span>;
  const rs = dict?.rulesets.find((x) => x.id === r.ruleset_id);
  return (
    <span>
      {nm(r)}
      {rs && !nm(r).includes(nm(rs)) && <span className="tag tag-quiet" style={{ marginLeft: 6 }}>{nm(rs)}</span>}
    </span>
  );
}
