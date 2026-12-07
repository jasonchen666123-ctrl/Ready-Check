"use client";
import type { Dictionary } from "@/lib/constants";

/** 服务器名；正式服务器名不含规则集时，附带规则集标签 */
export function RealmTag({ dict, realmId }: { dict: Dictionary | null; realmId: string }) {
  const r = dict?.realms.find((x) => x.id === realmId);
  if (!r) return <span>{realmId}</span>;
  const rs = dict?.rulesets.find((x) => x.id === r.ruleset_id);
  return (
    <span>
      {r.name_zh}
      {rs && !r.name_zh.includes(rs.name_zh) && <span className="tag tag-quiet" style={{ marginLeft: 6 }}>{rs.name_zh}</span>}
    </span>
  );
}
