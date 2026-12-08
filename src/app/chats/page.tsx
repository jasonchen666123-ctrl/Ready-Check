import { tt } from "@/lib/i18n";
export default function ChatsHome() {
  return <div className="dm-placeholder"><p className="muted">{tt("选一个会话，或发起新的私聊、群聊。")}</p></div>;
}
