"use client";
import Link from "next/link";
import { Empty } from "@/components/ui";
import { useSession } from "@/components/session";
import { CharactersSection } from "@/components/characters";

export default function CharactersPage() {
  const session = useSession();
  if (!session) return <Empty action={<Link className="btn btn-primary" href="/login?next=/my/characters">登录</Link>}>登录后管理你的角色。</Empty>;
  return (
    <>
      <header className="page-head"><div><h1>我的角色</h1><p className="sub">也可以在「我的」里直接管理。</p></div></header>
      <CharactersSection />
    </>
  );
}
