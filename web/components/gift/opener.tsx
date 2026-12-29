"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Coco } from "@/components/brand/coco";
import { useLang, useT } from "@/components/lang";
import { buzz } from "@/components/weekly/use-weekly";
import { giftSound } from "@/lib/ear-audio";
import { giftInfo, giftTier } from "@/lib/support";
import { FxBurst } from "./fx";
import styles from "./gift.module.css";

/**
 * 선물 상자 열기 — 첫 상자는 세 번, 다음 상자부터는 한 번 두드린다.
 * 두드릴수록 빛이 새고, 마지막에 등급 색(금색 = 잭팟)으로 바뀐 뒤 0.6초 조용했다가 터진다.
 */
export function GiftOpener({ gifts, onDone }: { gifts: string[]; onDone: () => void }) {
  const t = useT();
  const lang = useLang();
  const [i, setI] = useState(0);
  const [taps, setTaps] = useState(0);
  const [stage, setStage] = useState<"box" | "hush" | "open" | "all">("box");
  const timer = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => button.current?.focus(), [stage]);

  const gift = gifts[i];
  const tier = giftTier(gift);
  const info = giftInfo(gift, lang);
  const need = i === 0 ? 3 : 1;

  const tap = () => {
    if (stage !== "box") return;
    const n = taps + 1;
    setTaps(n);
    buzz(12 * n);
    void giftSound("tap", i === 0 ? n - 1 : 2);
    if (n < need) return;
    setStage("hush");
    timer.current = window.setTimeout(() => {
      setStage("open");
      buzz(tier === "jackpot" ? 200 : tier === "big" ? 80 : 30);
      void giftSound(tier);
    }, 600);
  };
  const next = () => {
    if (i + 1 < gifts.length) {
      setI(i + 1);
      setTaps(0);
      setStage("box");
    } else if (gifts.length > 1 && stage !== "all") setStage("all");
    else onDone();
  };

  const lives = gifts.reduce((n, g) => n + (g.startsWith("lives:") ? Number(g.slice(6)) : 0), 0);

  return createPortal(
    <div className={`${styles.overlay} ${stage === "hush" || stage === "open" ? styles[tier] : ""}`} role="dialog" aria-modal="true" aria-label={t("선물 상자 열기", "Open your gift")}>
      {gifts.length > 1 && stage !== "all" && (
        <p className={styles.count}>
          {t("상자", "Box")} {i + 1} / {gifts.length}
        </p>
      )}

      {(stage === "box" || stage === "hush") && (
        <button ref={button} type="button" className={styles.boxBtn} onClick={tap} disabled={stage === "hush"}>
          <span key={`${i}.${taps}`} className={`${styles.box} ${taps > 0 ? styles.hit : styles.idle} ${stage === "hush" ? styles.hush : ""}`} style={{ "--leak": taps / need } as React.CSSProperties}>
            <span className={styles.lid} />
            <span className={styles.leak} />
            <span className={styles.body} />
          </span>
          <b className={styles.tapText}>{stage === "hush" ? "…" : taps === 0 ? t("상자를 두드려 보세요", "Tap the box") : t("한 번 더!", "Again!")}</b>
        </button>
      )}

      {stage === "open" && (
        <div className={styles.reveal} aria-live="assertive">
          {tier === "jackpot" && <span className={styles.rays} aria-hidden="true" />}
          <FxBurst kind={gift.startsWith("lives:") && tier !== "basic" ? "hearts" : tier === "jackpot" ? "money" : "fire"} count={tier === "jackpot" ? 44 : tier === "big" ? 24 : 10} wide />
          {tier !== "basic" && <p className={styles.tier}>{tier === "jackpot" ? t("🎰 잭팟!!!", "🎰 JACKPOT!!!") : t("✨ 대박!", "✨ Big win!")}</p>}
          <Prize gift={gift} />
          <p className={styles.prizeName}>{info.name}</p>
          <p className={styles.prizeSub}>{info.sub}</p>
          <button ref={button} type="button" className={styles.next} onClick={next}>
            {i + 1 < gifts.length ? t("다음 상자", "Next box") : gifts.length > 1 ? t("받은 선물 모아 보기", "See everything") : t("고마워요, 바로 쓰기", "Use it now")}
          </button>
        </div>
      )}

      {stage === "all" && (
        <div className={styles.reveal}>
          <p className={styles.prizeName}>{t(`선물 ${gifts.length}개를 받았어요!`, `You got ${gifts.length} gifts!`)}</p>
          <ul className={styles.list}>
            {gifts.map((g, k) => {
              const x = giftInfo(g, lang);
              return (
                <li key={k} className={styles[`row_${giftTier(g)}`]}>
                  <span>{x.emoji}</span> {x.name}
                </li>
              );
            })}
          </ul>
          {lives > 0 && <p className={styles.prizeSub}>{t(`목숨은 모두 ❤️ ${lives}개 늘었어요`, `❤️ ${lives} lives added in total`)}</p>}
          <button ref={button} type="button" className={styles.next} onClick={onDone}>
            {t("고마워요, 바로 쓰기", "Use them now")}
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

function Prize({ gift }: { gift: string }) {
  if (gift === "item:coco_gold") return <Coco mood="wow" size={170} look="gold" />;
  if (gift === "item:coco_rainbow") return <Coco mood="wow" size={170} look="rainbow" />;
  if (gift.startsWith("lives:"))
    return (
      <p className={styles.lives}>
        ❤️ <b>×{gift.slice(6)}</b>
      </p>
    );
  return <p className={styles.bigEmoji}>{giftInfo(gift, "ko").emoji}</p>;
}
