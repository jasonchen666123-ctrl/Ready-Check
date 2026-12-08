import Link from "next/link";
import { tt } from "@/lib/i18n";

export default function NotFound() {
  return (
    <div className="empty">
      <h1>{tt("找不到这个页面")}</h1>
      <p>{tt("活动可能已被删除、仍是草稿，或链接有误。")}</p>
      <Link className="btn btn-primary" href="/raids">{tt("回到找团")}</Link>
    </div>
  );
}
