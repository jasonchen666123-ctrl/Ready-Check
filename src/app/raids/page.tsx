import type { Metadata } from "next";
import { Lobby } from "./lobby";

export const metadata: Metadata = { title: "找团" };

export default function RaidsPage() {
  return <Lobby />;
}
