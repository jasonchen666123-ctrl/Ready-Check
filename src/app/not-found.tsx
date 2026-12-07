import Link from "next/link";

export default function NotFound() {
  return (
    <div className="empty">
      <h1>找不到这个页面</h1>
      <p>活动可能已被删除、仍是草稿，或链接有误。</p>
      <Link className="btn btn-primary" href="/raids">回到找团</Link>
    </div>
  );
}
