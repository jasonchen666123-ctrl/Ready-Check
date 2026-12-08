import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getPool } from "@/server/db";
import { getSession } from "@/server/auth";
import { getEventForViewer } from "@/server/events";
import { loadDictionary } from "@/server/dictionary";
import { AppError } from "@/server/errors";
import { formatLocal, tzAbbr } from "@/lib/time";
import { EventDetail } from "./detail";
import { tt } from "@/lib/i18n";
import { nm } from "@/lib/i18n";
import { alt } from "@/lib/i18n";

type Props = { params: Promise<{ id: string }> };

async function load(id: string) {
  const session = await getSession();
  try {
    return { session, data: await getEventForViewer(getPool(), id, session ? { id: session.id, isAdmin: session.isAdmin } : null) };
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

/** Discord 链接预览（Open Graph）：用创建者时区显示时间并标明时区 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  try {
    const { data } = await load(id);
    const ev = data.event;
    const dict = await loadDictionary(getPool());
    const inst = dict.instances.find((i) => i.id === ev.instance_id);
    const when = `${formatLocal(ev.start_at, ev.timezone)} ${tzAbbr(new Date(ev.start_at), ev.timezone)}`;
    const need = [
      ev.quota_tank - ev.accepted_tank > 0 ? tt("坦克 {0}/{1}", ev.accepted_tank, ev.quota_tank) : null,
      ev.quota_healer - ev.accepted_healer > 0 ? tt("治疗 {0}/{1}", ev.accepted_healer, ev.quota_healer) : null,
      ev.quota_dps - ev.accepted_dps > 0 ? `DPS ${ev.accepted_dps}/${ev.quota_dps}` : null,
    ].filter(Boolean).join(tt("，"));
    const description = tt("{0}（{1}），{2} 开打。{3}", nm(inst) ?? "", alt(inst) ?? "", when, need ? tt("招募中：{0}", need) : tt("正式席位已满"));
    return {
      title: ev.title,
      description,
      openGraph: { title: `${ev.title} · Ready Check`, description, type: "website" },
      robots: ev.visibility === "unlisted" ? { index: false } : undefined,
    };
  } catch {
    return { title: tt("活动") };
  }
}

export default async function EventPage({ params }: Props) {
  const { id } = await params;
  const { data } = await load(id);
  return (
    <Suspense>
      <EventDetail initial={JSON.parse(JSON.stringify(data))} />
    </Suspense>
  );
}
