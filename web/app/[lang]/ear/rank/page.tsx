import type { Metadata } from "next";
import { getLang } from "@/lib/i18n-server";
import { tr } from "@/lib/i18n";
import { RankPage } from "./rank-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = tr(await getLang());
  const title = t("음감 게임 랭킹 · 이번 주 귀 제일 좋은 사람", "Ear Game ranking");
  return { title, openGraph: { title, images: [{ url: "/api/og/ear", width: 1200, height: 630 }] } };
}

export default function Page() {
  return <RankPage />;
}
