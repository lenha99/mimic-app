import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { animeLine } from "@/lib/anime";
import { getT } from "@/lib/i18n-server";
import Solo from "./solo";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ vs?: string; by?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const line = animeLine((await params).id);
  const t = await getT();
  if (!line) return { title: t("없는 대사예요", "Line not found"), robots: { index: false } };
  const title = t(`「${line.say}」 따라 외치기`, `Shout "${line.en}"`);
  const description = t(`${line.series} ${line.who}의 명대사. 원본이랑 견준 점수 받고 친구랑 대결해요.`, `${line.seriesEn} · ${line.whoEn}. Get scored against the original and battle friends.`);
  return { title, description, openGraph: { title, description } };
}

export default async function AnimeLinePage({ params, searchParams }: Props) {
  const line = animeLine((await params).id);
  if (!line) notFound();
  const q = await searchParams;
  const n = Number(q.vs);
  // 도전장 링크 — ?vs=점수&by=이름. 이상한 값은 버린다
  const vs = Number.isFinite(n) && n > 0 && n <= 100 ? { score: Math.round(n), by: (q.by ?? "").slice(0, 20) || "친구" } : null;
  return <Solo id={line.id} vs={vs} />;
}
