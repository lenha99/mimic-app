import type { Metadata } from "next";
import Link from "next/link";
import { Coco } from "@/components/brand/coco";
import { getLang } from "@/lib/i18n-server";
import { tr } from "@/lib/i18n";
import { cardQuery, readCard, titleById, TITLES, type EarCard } from "@/lib/ear";
import { Arrive } from "./arrive";
import styles from "../ear.module.css";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function params(searchParams: Props["searchParams"]): Promise<{ card: EarCard | null; from: string }> {
  const raw = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") q.set(k, v);
  return { card: readCard(q), from: (q.get("f") ?? "").slice(0, 16) };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const lang = await getLang();
  const t = tr(lang);
  const { card } = await params(searchParams);
  if (!card) return { title: t("음감 챌린지", "Ear Challenge"), robots: { index: false } };
  const title0 = titleById(card.title) ?? TITLES[0];
  const who = card.name || t("친구", "A friend");
  const title = t(
    `⚔️ ${who}의 도전장 — ${card.score.toLocaleString()}점 · ${title0.emoji} ${title0.ko}`,
    `⚔️ ${who}'s challenge — ${card.score.toLocaleString()} pts · ${title0.emoji} ${title0.en}`,
  );
  const description = t("같은 문제로 붙어요. 듣고 탭만 하면 돼요 · 1분", "Same questions, head to head. Just listen and tap · 1 min");
  const image = `/api/og/ear?${cardQuery(card)}&ui=${lang}`;
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { title, description, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/** 도전장 — 받은 사람이 보는 첫 화면. 점수를 보여 주고 "도전 수락" 하나. */
export default async function Challenge({ searchParams }: Props) {
  const lang = await getLang();
  const t = tr(lang);
  const { card, from } = await params(searchParams);
  const title = card ? (titleById(card.title) ?? TITLES[0]) : null;
  const who = card?.name || t("친구", "Your friend");
  const href = card ? `/ear?${new URLSearchParams({ d: String(card.seed), vs: String(card.score), ...(card.name ? { n: card.name } : {}) })}` : "/ear";
  return (
    <main className={`shell ${styles.page}`}>
      <Arrive from={from} />
      <section className={styles.result}>
        <Coco mood="wow" size={110} />
        <p className="eyebrow">{t("⚔️ 도전장이 왔어요", "⚔️ You've been challenged")}</p>
        {card && title ? (
          <>
            <p className={styles.sub}>{t(`${who}의 음감 챌린지 기록`, `${who}'s Ear Challenge score`)}</p>
            <p className={styles.bigScore}>{card.score.toLocaleString()}</p>
            <div className={styles.titleCard}>
              <span className={styles.titleEmoji}>{title.emoji}</span>
              <div>
                <b>{lang === "ko" ? title.ko : title.en}</b>
                <small>{t(`최고 콤보 ${card.combo}`, `Best combo ${card.combo}`)}</small>
              </div>
            </div>
          </>
        ) : (
          <h1 className={styles.title}>{t("음감 챌린지", "Ear Challenge")}</h1>
        )}
        <Link href={href} className={styles.start} style={{ textDecoration: "none" }}>
          {card ? t("도전 수락 ▶ 같은 문제로 붙기", "Accept ▶ same questions") : t("시작 ▶", "Start ▶")}
        </Link>
        <p className={styles.hint}>{t("듣고 탭만 하면 돼요 · 마이크 X · 로그인 X", "Just listen and tap · no mic · no login")}</p>
      </section>
    </main>
  );
}
