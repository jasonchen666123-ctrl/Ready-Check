import type { Metadata } from "next";
import { Lobby } from "./lobby";
import { tr } from "@/lib/i18n";

export const metadata: Metadata = tr({ title: "找团" });

export default function RaidsPage() {
  return <Lobby />;
}
