import type { Metadata } from "next";
import { getLang } from "@/lib/i18n-server";
import { tr } from "@/lib/i18n";
import EarGame from "./game";

export async function generateMetadata(): Promise<Metadata> {
  const t = tr(await getLang());
  const title = t("음감 게임 · 1분 청음 테스트", "Ear Game · a 1-minute ear test");
  const description = t(
    "두 음 중 높은 쪽만 고르면 끝. 갈수록 미세해져요 — 🔇 음소거 모드부터 💿 골든 이어까지.",
    "Pick the higher note. It gets finer as you go — from 🔇 Muted to 💿 Golden Ears.",
  );
  const image = "/api/og/ear";
  return { title, description, openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] } };
}

export default function EarPage() {
  return <EarGame />;
}
