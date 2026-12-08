"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, toast } from "@/lib/client";
import { EventForm } from "@/components/event-form";
import { Empty } from "@/components/ui";
import { useSession } from "@/components/session";
import { tt } from "@/lib/i18n";

export default function NewRaidPage() {
  const session = useSession();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  if (!session) return <Empty action={<Link className="btn btn-primary" href="/login?next=/leader/raids/new">{tt("登录")}</Link>}>{tt("登录后才能建团。")}</Empty>;
  if (!session.emailVerified) return <Empty action={<Link className="btn" href="/me">{tt("去验证")}</Link>}>{tt("验证邮箱或手机号后才能建团。")}</Empty>;

  const save = (publish: boolean) => async (event: Record<string, unknown>) => {
    setError(null);
    try {
      const r = await api<{ id: string }>("/api/events", { body: { event, publish } });
      toast(publish ? tt("活动已发布") : tt("草稿已保存"));
      router.push(publish ? `/leader/raids/${r.id}?created=1` : `/leader/raids/${r.id}?tab=settings`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <header className="page-head"><div><h1>{tt("建团")}</h1><p>{tt("先存草稿也可以，发布后生成可分享的链接。")}</p></div></header>
      <EventForm error={error} actions={[
        { label: tt("保存草稿"), onClick: save(false) },
        { label: tt("发布活动"), primary: true, onClick: save(true) },
      ]} />
    </>
  );
}
