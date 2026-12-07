import { redirect } from "next/navigation";

/** 旧地址：消息中心已迁到 /notifications */
export default function MessagesPage() {
  redirect("/notifications");
}
