import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPool } from "@/server/db";
import { getSession } from "@/server/auth";
import { getEventForViewer } from "@/server/events";
import { AppError } from "@/server/errors";
import { RosterPage } from "./roster-page";

type Props = { params: Promise<{ id: string }> };

async function load(id: string) {
  const session = await getSession();
  try {
    return await getEventForViewer(getPool(), id, session ? { id: session.id, isAdmin: session.isAdmin } : null);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const d = await load(id);
  const n = d.roster?.snapshot.members.filter((m) => !m.left).length ?? 0;
  const description = d.roster ? `名单第 ${d.roster.version} 版：正式 ${n}/${d.event.max_size} 人，替补 ${d.roster.snapshot.bench.length} 人` : "名单尚未发布";
  return { title: `名单：${d.event.title}`, description, openGraph: { title: `${d.event.title} 名单 · Ready Check`, description } };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const d = await load(id);
  return <RosterPage event={JSON.parse(JSON.stringify(d.event))} roster={JSON.parse(JSON.stringify(d.roster))} />;
}
