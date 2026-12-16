"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { useT } from "@/components/lang";
import { arrival } from "@/lib/arrival";
import { track } from "@/lib/track";
import styles from "./reels-welcome.module.css";

/**
 * 릴스에서 온 사람에게만 홈 맨 위에 — "바로 해 보기". 첫 미션 시트(녹음) 대신 이게 뜬다.
 * 마이크가 필요 없는 음감 게임을 크게, 나머지는 작게. 고를 게 많으면 안 고른다.
 */
export function ReelsWelcome() {
  const t = useT();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (arrival() !== "ig") return;
    // 홈은 정적 페이지라 누가 왔는지는 브라우저에서만 안다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(true);
    try {
      if (sessionStorage.getItem("mimic.arrival.home")) return;
      sessionStorage.setItem("mimic.arrival.home", "1");
    } catch {}
    track("arrive_ig", { via: "home" });
  }, []);

  if (!show) return null;
  return (
    <section className={styles.wrap} aria-label={t("바로 해 보기", "Try it now")}>
      <div className={styles.head}>
        <Coco mood="happy" size={52} />
        <p>
          <b>{t("릴스 보고 왔죠? 바로 해 봐요", "Came from Reels? Jump right in")}</b>
          <small>{t("가입 없이 · 1분이면 끝", "No sign-up · takes a minute")}</small>
        </p>
      </div>
      <Link href="/ear" className={styles.main} onClick={() => track("arrive_ig", { via: "home_ear" })}>
        <span aria-hidden="true">🦜</span>
        <span>
          <b>{t("음감 게임 시작", "Play the Ear Game")}</b>
          <small>{t("듣고 탭만 · 마이크 X · 너의 귀는 몇 등급?", "Listen & tap · no mic · how sharp are your ears?")}</small>
        </span>
        <i aria-hidden="true">▶</i>
      </Link>
      <div className={styles.row}>
        <Link href="/anime" className={styles.sub} onClick={() => track("arrive_ig", { via: "home_anime" })}>
          🌀 {t("애니 명대사 외치기", "Anime line shout")}
        </Link>
        <Link href="/practice" className={styles.sub} onClick={() => track("arrive_ig", { via: "home_practice" })}>
          🎙️ {t("내 목소리 진단", "Voice check")}
        </Link>
      </div>
    </section>
  );
}
