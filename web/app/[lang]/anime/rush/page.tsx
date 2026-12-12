import type { Metadata } from "next";
import { getT } from "@/lib/i18n-server";
import Rush from "./rush";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  const title = t("애니 명대사 러시 — 5연속 외치기", "Anime line rush — 5 in a row");
  const description = t("명대사 다섯 개를 쉬지 않고 외치고 총점으로 겨뤄요. 같은 다섯 줄로 친구에게 도전장.", "Shout five anime lines back to back and challenge a friend with the same five.");
  return { title, description, openGraph: { title, description } };
}

type Props = { searchParams: Promise<{ seed?: string; vs?: string; by?: string }> };

export default async function RushPage({ searchParams }: Props) {
  const q = await searchParams;
  const seed = /^[0-9]{1,9}$/.test(q.seed ?? "") ? Number(q.seed) : null;
  const n = Number(q.vs);
  const vs = seed !== null && Number.isFinite(n) && n > 0 && n <= 500 ? { score: Math.round(n), by: (q.by ?? "").slice(0, 20) || "친구" } : null;
  return <Rush seed={seed} vs={vs} />;
}
