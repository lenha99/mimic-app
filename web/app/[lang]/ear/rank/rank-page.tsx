"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { useT } from "@/components/lang";
import { loadRankName, topPct, type Board } from "@/lib/ear-rank";
import { loadBoard, NameEdit, RankList } from "../rank-card";
import styles from "../ear.module.css";

/** 전체 랭킹 — 이번 주(월요일 0시 새로 시작) / 역대. 1·2·3등 + 내 앞뒤만, 사이는 접는다. */
export function RankPage() {
  const t = useT();
  const [scope, setScope] = useState<"week" | "all">("week");
  const [boards, setBoards] = useState<Partial<Record<"week" | "all", Board | null>>>({});

  useEffect(() => {
    if (scope in boards) return;
    let on = true;
    void loadBoard(scope, false).then((b) => on && setBoards((x) => ({ ...x, [scope]: b })));
    return () => {
      on = false;
    };
  }, [scope, boards]);

  const b = boards[scope];
  const pct = b?.me ? topPct(b.me.rank, b.total) : null;
  return (
    <main className={`shell ${styles.page}`}>
      <nav className={styles.nav}>
        <Link href="/ear">← {t("음감 게임", "Ear Game")}</Link>
      </nav>
      <section className={styles.rankPage}>
        <Coco mood="wow" size={84} />
        <h1 className={styles.title}>{t("음감 랭킹", "Ear Ranking")}</h1>
        <div className={styles.tabs} role="tablist">
          {(["week", "all"] as const).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={scope === s} className={scope === s ? styles.tabOn : ""} onClick={() => setScope(s)}>
              {s === "week" ? t("이번 주", "This week") : t("역대", "All-time")}
            </button>
          ))}
        </div>
        {scope === "week" && <p className={styles.hint}>{t("매주 월요일 0시에 새로 시작해요", "Resets every Monday")}</p>}
        {b === undefined ? (
          <p className={styles.rankWait}>{t("불러오는 중…", "Loading…")}</p>
        ) : !b || b.total === 0 ? (
          <>
            <p className={styles.rankWait}>{t("아직 기록이 없어요 — 첫 1등이 돼 보세요!", "No scores yet — be the first!")}</p>
            {b && <NameEdit current={loadRankName() || "익명"} anon={!loadRankName()} />}
          </>
        ) : (
          <>
            {b.me ? (
              <p className={styles.rankHeadLine}>
                {t(`내 순위 ${b.me.rank}등 / ${b.total}명`, `You: #${b.me.rank} of ${b.total}`)}
                {pct !== null && <span className={styles.pct}>{t(`상위 ${pct}%`, `Top ${pct}%`)}</span>}
              </p>
            ) : (
              <p className={styles.rankHeadLine}>{t(`${b.total}명 도전 중`, `${b.total} players`)}</p>
            )}
            {b.next && b.me && (
              <p className={styles.rankChase}>
                {t(`${b.next.rank}등 ${b.next.name}까지 `, `${(b.next.score - b.me.score + 1).toLocaleString()} to pass #${b.next.rank}`)}
                <b>{t(`${(b.next.score - b.me.score + 1).toLocaleString()}점`, "")}</b>
              </p>
            )}
            <RankList lines={b.lines} />
            {b.me && <NameEdit current={b.me.name} anon={b.me.anon} />}
          </>
        )}
        <Link href="/ear" className={styles.start} style={{ textAlign: "center", textDecoration: "none" }}>
          {b?.me ? t("순위 올리러 가기 ▶", "Climb the ranking ▶") : t("나도 도전 ▶", "Play ▶")}
        </Link>
      </section>
    </main>
  );
}
