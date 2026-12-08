import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPool } from "@/server/db";
import { getSession } from "@/server/auth";
import { getEventForViewer } from "@/server/events";
import { AppError } from "@/server/errors";
import { RosterPage } from "./roster-page";
import { tt } from "@/lib/i18n";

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
  const description = d.roster ? tt("名单第 {0} 版：正式 {1}/{2} 人，替补 {3} 人", d.roster.version, n, d.event.max_size, d.roster.snapshot.bench.length) : tt("名单尚未发布");
  return { title: tt("名单：{0}", d.event.title), description, openGraph: { title: tt("{0} 名单 · Ready Check", d.event.title), description } };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const d = await load(id);
  return <RosterPage event={JSON.parse(JSON.stringify(d.event))} roster={JSON.parse(JSON.stringify(d.roster))} />;
}
