"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/lang";
import { LineCard, Stars } from "@/components/anime/parts";
import { ANIME_LINES, starsOf } from "@/lib/anime";
import { allBest, rushBest, starTotal } from "@/lib/anime-progress";
import { track } from "@/lib/track";
import s from "@/components/anime/anime.module.css";

/**
 * 애니 명대사 — 혼자(러시·별 모으기)든 같이(폰 하나 대결·도전장 링크)든 바로 고를 수 있게.
 * 별은 대사마다 60·75·88 — "다 모으기"가 혼자 할 때 다시 올 이유다.
 */
export default function AnimeHub() {
  const t = useT();
  const [best, setBest] = useState<Record<string, number>>({});
  const [rush, setRush] = useState(0);
  useEffect(() => {
    track("anime_view");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBest(allBest());
    setRush(rushBest());
  }, []);
  const { got, max } = starTotal(best);
  return (
    <main className={`shell ${s.page}`}>
      <Link href="/" className={s.back}>
        ‹ {t("홈", "Home")}
      </Link>
      <p className={s.kicker}>ANIME LINES · HYPE BATTLE</p>
      <h1 className={s.h1}>
        {t("애니 명대사,", "Anime lines,")} <em>{t("외치면 점수", "shout for points")}</em>
      </h1>
      <p className={s.sub}>
        {t(
          "원어 그대로 외치면 원본이랑 얼마나 닮았나로 점수를 매겨요. 잘하면 멋지고, 못해도 웃겨요.",
          "Shout it in the original language — scored on how close you get. Nail it and look cool, miss and it's hilarious.",
        )}
      </p>

      <div className={s.progress}>
        <b>★ {got}</b>
        <span>/ {max}</span>
        <i>
          <em style={{ width: `${(got / max) * 100}%` }} />
        </i>
        {rush > 0 && <span>{t(`러시 ${rush}`, `Rush ${rush}`)}</span>}
      </div>

      <div className={s.modes}>
        <Link href="/anime/rush" className={`${s.mode} ${s.modeHot}`}>
          <i aria-hidden="true">🔥</i>
          <b>{t("혼자 러시", "Solo rush")}</b>
          <span>{t("랜덤 다섯 줄 연속 · 500점 만점 · 같은 줄로 도전장", "Five random lines · max 500 · challenge a friend")}</span>
        </Link>
        <Link href="/anime/duel" className={s.mode}>
          <i aria-hidden="true">⚔️</i>
          <b>{t("친구랑 대결", "Battle friends")}</b>
          <span>{t("폰 하나 돌려 가며 2~8명 · 진 사람이 쏘기", "Pass one phone · 2–8 players")}</span>
        </Link>
      </div>

      <ul className={s.grid}>
        {ANIME_LINES.map((l) => (
          <li key={l.id}>
            <Link href={`/anime/${l.id}`}>
              <LineCard
                line={l}
                foot={
                  <span className={s.cardBest}>
                    <Stars n={starsOf(best[l.id] ?? 0)} small />
                    <span>{best[l.id] ? t(`최고 ${best[l.id]}`, `Best ${best[l.id]}`) : t("도전 전", "New")}</span>
                  </span>
                }
              />
            </Link>
          </li>
        ))}
      </ul>
      <p className={s.note} style={{ marginTop: 16, textAlign: "center" }}>
        {t("별 ★ 60점 · ★★ 75점 · ★★★ 88점. 녹음은 채점에만 쓰고 저장하지 않아요", "★ 60 · ★★ 75 · ★★★ 88. Takes are only used for scoring, never stored")}
      </p>
    </main>
  );
}
