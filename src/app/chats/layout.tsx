"use client";
import { usePathname } from "next/navigation";
import { ChatList } from "@/components/dm";

/** 电脑：左边会话列表、右边聊天；手机：列表和聊天各占一屏 */
export default function ChatsLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const inConv = path !== "/chats";
  return (
    <div className={`dm-shell ${inConv ? "in-conv" : ""}`}>
      <div className="dm-side"><ChatList /></div>
      <div className="dm-pane">{children}</div>
    </div>
  );
}
