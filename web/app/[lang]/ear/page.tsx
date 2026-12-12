import type { Metadata } from "next";
import { getLang } from "@/lib/i18n-server";
import { tr } from "@/lib/i18n";
import EarGame from "./game";

export async function generateMetadata(): Promise<Metadata> {
  const t = tr(await getLang());
  const title = t("음감 챌린지 · 너의 귀는 몇 등급?", "Ear Challenge · How sharp are your ears?");
  const description = t(
    "듣고 탭만 하면 돼요. 맞힐수록 미세해지는 소리 — 🙉 귀가 잠든 사람부터 📡 인간 튜너까지.",
    "Just listen and tap. It gets finer as you go — from 🙉 Sleeping Ears to 📡 Human Tuner.",
  );
  const image = "/api/og/ear";
  return { title, description, openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] } };
}

export default function EarPage() {
  return <EarGame />;
}
