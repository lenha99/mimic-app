"use client";

import Link from "next/link";
import { useState } from "react";
import { useLang, useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { buzz } from "@/components/weekly/use-weekly";
import { clientId } from "@/lib/client-id";
import { cardQuery, centsLabel, titleById, titleFor, TITLES, type Run } from "@/lib/ear";
import { isGap, saveRankName, topPct, type Board, type RankLine } from "@/lib/ear-rank";
import { track } from "@/lib/track";
import styles from "./ear.module.css";

/** 한 판 올린 결과. "pending" = 보내는 중, null = 실패(랭킹 안 보임). */
export type Submitted = "pending" | { score: number; week: Board | null; all: { rank: number | null; total: number } | null } | null;

export async function loadBoard(scope: "week" | "all" = "week", others = true): Promise<Board | null> {
  try {
    const r = await fetch(`/api/ear/rank?scope=${scope}&client=${clientId()}${others ? "&others=1" : ""}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as Board) : null;
  } catch {
    return null;
  }
}

export async function submitRun(run: Run, name: string): Promise<Submitted> {
  try {
    const r = await fetch("/api/ear/rank", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client: clientId(), seed: run.seed, log: run.log, name }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.score === "number" ? j : null;
  } catch {
    return null;
  }
}

/* --- 시작 화면 한 줄 ------------------------------------------------------ */

export function IntroRank({ board }: { board: Board }) {
  const t = useT();
  const first = board.lines.find((l) => !isGap(l) && l.rank === 1);
  return (
    <Link href="/ear/rank" className={styles.introRank}>
      <span>🏆 {t("이번 주 1등", "This week's #1")}</span>
      <b>{first && !isGap(first) ? `${first.name} · ${first.score.toLocaleString()}` : "—"}</b>
      <small>{board.me ? t(`내 순위 ${board.me.rank}등 / ${board.total}명`, `You: #${board.me.rank} of ${board.total}`) : t(`${board.total}명 도전 중 · 랭킹 보기 →`, `${board.total} players · see ranking →`)}</small>
    </Link>
  );
}

/* --- 다음 칭호 ------------------------------------------------------------ */

export function NextTitle({ finest }: { finest: number | null }) {
  const t = useT();
  const lang = useLang();
  const now = titleFor(finest);
  const i = TITLES.findIndex((x) => x.id === now.id);
  const next = TITLES[i + 1];
  if (!next) return <p className={styles.nextTitle}>{t("🏁 최고 칭호 — 이제 순위로 증명할 차례", "🏁 Top title — now prove it on the ranking")}</p>;
  return (
    <p className={styles.nextTitle}>
      {t("다음 칭호", "Next title")} <b>{next.emoji} {lang === "ko" ? next.ko : next.en}</b>
      <br />
      <small>{t(`${centsLabel(next.maxCents, "ko")} 차이를 맞히면`, `Get ${centsLabel(next.maxCents, "en")} right`)}</small>
    </p>
  );
}

/* --- 랭킹 목록 ------------------------------------------------------------ */

export function RankList({ lines }: { lines: RankLine[] }) {
  const t = useT();
  return (
    <ol className={styles.rankList}>
      {lines.map((l, i) =>
        isGap(l) ? (
          <li key={`g${i}`} className={styles.rankGap}>
            ⋯ {t(`${l.gap}명`, `${l.gap} more`)} ⋯
          </li>
        ) : (
          <li key={`r${i}`} className={`${styles.rankRow} ${l.me ? styles.rankMe : ""}`}>
            <span className={styles.rankNo}>{l.rank <= 3 ? ["🥇", "🥈", "🥉"][l.rank - 1] : l.rank}</span>
            <span className={styles.rankName}>
              {titleById(l.title)?.emoji ?? ""} {l.name}
              {l.me && <em> {t("나", "me")}</em>}
            </span>
            <b>{l.score.toLocaleString()}</b>
          </li>
        ),
      )}
    </ol>
  );
}

/* --- 결과 화면 랭킹 ------------------------------------------------------- */

export function RankCard({ submitted, board, run, rankBefore }: { submitted: Submitted; board: Board | null; run: Run; rankBefore: number | null }) {
  const t = useT();
  const lang = useLang();
  const viewer = useViewer();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [nameNow, setNameNow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (submitted === "pending") return <section className={styles.rankCard}><p className={styles.rankWait}>🏆 {t("순위 계산 중…", "Ranking…")}</p></section>;
  if (!submitted?.week?.me) return null;
  const week = submitted.week;
  const me = week.me!;
  const pct = topPct(me.rank, week.total);
  const up = rankBefore !== null && me.rank < rankBefore ? rankBefore - me.rank : 0;
  const debut = rankBefore === null && board?.me == null;
  const myName = nameNow ?? me.name;

  const saveName = async () => {
    const clean = name.trim().slice(0, 12);
    setBusy(true);
    const r = await fetch("/api/ear/rank/name", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client: clientId(), name: clean }),
    }).catch(() => null);
    setBusy(false);
    if (r?.ok) {
      saveRankName(clean);
      setNameNow(clean || null);
      setEditing(false);
    }
  };

  const story = async () => {
    const title = titleFor(run.finest);
    const q = cardQuery({ score: me.score, title: title.id, combo: run.bestCombo, seed: run.seed, name: myName, lang });
    const url = `/api/og/ear?${q}&story=1&r=${me.rank}&tot=${week.total}${pct ? `&p=${pct}` : ""}${run.finest ? `&fc=${run.finest}` : ""}&ui=${lang}`;
    track("ear_share", { via: "story" });
    buzz(10);
    try {
      const blob = await fetch(url).then((r) => r.blob());
      const file = new File([blob], "mimic-ear.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
    }
    window.open(url, "_blank");
  };

  return (
    <section className={styles.rankCard}>
      <div className={styles.rankHead}>
        <p>
          {t("이번 주", "This week")} <b>{t(`${me.rank}등`, `#${me.rank}`)}</b>
          <small> / {t(`${week.total}명`, `${week.total}`)}</small>
        </p>
        {pct !== null && <span className={styles.pct}>{t(`상위 ${pct}%`, `Top ${pct}%`)}</span>}
      </div>
      {(up > 0 || debut) && <p className={styles.rankUp}>{debut ? t("🎉 랭킹 첫 등록!", "🎉 You're on the board!") : t(`▲ ${up}계단 올라갔어요`, `▲ Up ${up}`)}</p>}
      {run.score < me.score && <p className={styles.rankNote}>{t(`이번 주 내 최고 ${me.score.toLocaleString()}점 기준`, `Based on your best: ${me.score.toLocaleString()}`)}</p>}
      {week.next && (
        <p className={styles.rankChase}>
          {t(`${week.next.rank}등 ${week.next.name}까지 `, `${(week.next.score - me.score + 1).toLocaleString()} more to pass #${week.next.rank} ${week.next.name}`)}
          {lang === "ko" && <b>{(week.next.score - me.score + 1).toLocaleString()}점</b>}
        </p>
      )}
      <RankList lines={week.lines} />
      <div className={styles.rankFoot}>
        {!viewer?.loggedIn &&
          (editing ? (
            <span className={styles.nameEdit}>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={12} placeholder={t("랭킹 이름 (12자)", "Name (12 chars)")} autoFocus />
              <button type="button" onClick={() => void saveName()} disabled={busy}>
                {t("저장", "Save")}
              </button>
            </span>
          ) : (
            <button type="button" className={styles.linkBtn} onClick={() => { setName(nameNow ?? ""); setEditing(true); }}>
              ✏️ {t(`이름: ${myName}`, `Name: ${myName}`)}
            </button>
          ))}
        <Link href="/ear/rank" className={styles.linkBtn}>
          {t("전체 랭킹 →", "Full ranking →")}
        </Link>
      </div>
      {submitted.all?.rank && <p className={styles.rankNote}>{t(`역대 ${submitted.all.rank}등 / ${submitted.all.total}명`, `All-time #${submitted.all.rank} of ${submitted.all.total}`)}</p>}
      <button type="button" className={styles.story} onClick={() => void story()}>
        📸 {t("스토리에 자랑하기", "Share to your story")}
      </button>
    </section>
  );
}
