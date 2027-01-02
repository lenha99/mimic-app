"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLang, useT } from "@/components/lang";
import { useViewer } from "@/components/viewer";
import { clientId, mergeCarriedId } from "@/lib/client-id";
import { detectInstallEnv } from "@/lib/install";
import { track } from "@/lib/track";
import { centsLabel, titleById, titleFor, TITLES, type Run } from "@/lib/ear";
import { cleanName, isGap, loadRankName, saveRankName, topPct, type Board, type RankLine } from "@/lib/ear-rank";
import styles from "./ear.module.css";

/** 한 판 올린 결과. "pending" = 보내는 중, null = 실패(랭킹 안 보임). */
export type Submitted = "pending" | { score: number; week: Board | null; all: { rank: number | null; total: number } | null } | null;

export async function loadBoard(scope: "week" | "all" = "week", others = true): Promise<Board | null> {
  try {
    // 인스타에서 막 넘어왔으면 그쪽 기록을 먼저 합친다 — 안 그러면 처음 보는 판에 "다른 사람"으로 나온다.
    await mergeCarriedId();
    const r = await fetch(`/api/ear/rank?scope=${scope}&client=${clientId()}${others ? "&others=1" : ""}`, { cache: "no-store" });
    if (!r.ok) return null;
    const b = (await r.json()) as Board;
    // 다른 브라우저(인스타 안 등)에서 정한 이름이 서버에 있으면 이 기기에도 둔다 — 도전장·스토리에 그 이름이 실리게.
    if (b.me && !b.me.anon && !isAnonName(b.me.name) && !loadRankName()) saveRankName(b.me.name);
    return b;
  } catch {
    return null;
  }
}

export async function submitRun(run: Run, name: string): Promise<Submitted> {
  try {
    await mergeCarriedId();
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
    <div className={styles.introRankWrap}>
      <Link href="/ear/rank" className={styles.introRank}>
        <span>🏆 {t("이번 주 1등", "This week's #1")}</span>
        <b>{first && !isGap(first) ? `${first.name} · ${first.score.toLocaleString()}` : "—"}</b>
        <small>{board.me ? t(`내 순위 ${board.me.rank}등 / ${board.total}명`, `You: #${board.me.rank} of ${board.total}`) : t(`${board.total}명 도전 중 · 랭킹 보기 →`, `${board.total} players · see ranking →`)}</small>
      </Link>
      {/* 다시 들어와도 판을 안 끝내고 바로 이름을 바꿀 수 있게(12/20) */}
      {/* 아직 한 판도 안 했어도 미리 이름을 정해 둘 수 있다 — 첫 기록부터 그 이름으로 오른다. */}
      <NameEdit current={board.me?.name ?? (loadRankName() || "익명")} anon={board.me ? Boolean(board.me.anon) : !loadRankName()} />
    </div>
  );
}

/* --- 랭킹 이름 ------------------------------------------------------------ */

export const isAnonName = (name: string) => /^익명|^Anon/i.test(name);

/**
 * 랭킹 이름 바꾸기(12/20) — 결과 화면·시작 화면·전체 랭킹 어디서나 같은 것.
 * 예전엔 결과 화면 맨 아래 작은 글자 하나뿐이라 다시 들어오면 못 바꿨다.
 * 손님: 이름이 아직 "익명 #…"이면 prompt 일 때 입력칸을 펼쳐 둔다. 로그인: 이름 = 계정 닉네임(프로필에서).
 */
/** ask: 입력칸 위 문구(기본 "랭킹에 쓸 이름을 정해 주세요"). */
/** anon: 아직 자기 이름이 없다(자동 이름으로 보이는 중). 안 주면 "익명…"인지로 가린다. */
export function NameEdit({ current, anon: anonIn, prompt, onSaved, ask }: { current: string; anon?: boolean; prompt?: boolean; onSaved?: (name: string) => void; ask?: string }) {
  const t = useT();
  const viewer = useViewer();
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const now = shown ?? current;
  const anon = shown !== null ? !shown : (anonIn ?? isAnonName(now));

  useEffect(() => {
    // 손님이 아직 이름이 없으면 결과 화면에서 바로 펼친다 — 판을 몇 번 해도 정할 곳이 보이게.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (prompt && anon && !viewer?.loggedIn && !loadRankName()) setEditing(true);
  }, [prompt, anon, viewer?.loggedIn]);

  // 로그인했으면 랭킹 이름 = 계정 닉네임. 어디서 바꾸는지 보이게 늘 한 줄 둔다(12/20 — 앱에서 못 찾았다).
  if (viewer?.loggedIn) {
    return (
      <Link href="/profile" className={styles.nameChip}>
        ✏️{" "}
        {viewer.nickname
          ? t(`랭킹 이름: ${viewer.nickname} · 프로필에서 바꾸기 →`, `Ranking name: ${viewer.nickname} · change in profile →`)
          : t("닉네임을 정하면 랭킹에 그 이름으로 나와요 →", "Set a nickname to show it on the ranking →")}
      </Link>
    );
  }

  const save = async () => {
    const clean = cleanName(name);
    setBusy(true);
    setFailed(false);
    const r = await fetch("/api/ear/rank/name", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client: clientId(), name: clean }),
    }).catch(() => null);
    setBusy(false);
    if (!r?.ok) {
      setFailed(true);
      return;
    }
    saveRankName(clean);
    track("ear_name", { via: detectInstallEnv().kind });
    setShown(clean || null);
    setEditing(false);
    onSaved?.(clean);
  };

  if (editing) {
    return (
      <form
        className={styles.nameBox}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {anon && <p className={styles.nameAsk}>{ask ?? t("랭킹에 내 이름으로 올라가기", "Show up under your own name")}</p>}
        <span className={styles.nameEdit}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={12}
            placeholder={t("이름 (12자까지)", "Name (up to 12)")}
            enterKeyHint="done"
            aria-label={t("랭킹 이름", "Ranking name")}
          />
          <button type="submit" disabled={busy || !name.trim()}>
            {busy ? "…" : t("저장", "Save")}
          </button>
        </span>
        {failed && <small className={styles.nameErr}>{t("저장이 안 됐어요 — 잠시 뒤 다시 눌러 주세요", "Couldn't save — try again in a moment")}</small>}
        <button type="button" className={styles.linkBtn} onClick={() => setEditing(false)}>
          {t("나중에", "Later")}
        </button>
      </form>
    );
  }

  return (
    <button
      type="button"
      className={styles.nameChip}
      onClick={() => {
        setName(anon ? "" : now);
        setEditing(true);
      }}
    >
      ✏️ {anon && now === "익명" ? t("닉네임 정하기", "Pick a nickname") : anon ? t(`${now} · 닉네임 정하기`, `${now} · pick a nickname`) : t(`이름: ${now} · 바꾸기`, `Name: ${now} · change`)}
    </button>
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
              {titleById(l.title)?.emoji ?? ""} {l.gold ? <b className={styles.rankGold}>{l.name}</b> : l.name}
              {l.fan && <span title={t("코코 후원자", "Coco supporter")}> 🍪</span>}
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

export function RankCard({
  submitted,
  board,
  run,
  rankBefore,
  onName,
}: {
  submitted: Submitted;
  board: Board | null;
  run: Run;
  rankBefore: number | null;
  /** 이름을 정하면 — 결과 화면이 그 이름으로 "앱에 저장" 안내를 한다. */
  onName?: (name: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  const [named, setNamed] = useState<string | null>(null);

  if (submitted === "pending") return <section className={styles.rankCard}><p className={styles.rankWait}>🏆 {t("순위 계산 중…", "Ranking…")}</p></section>;
  if (!submitted?.week) return null;
  const week = submitted.week;
  const me = week.me;
  const now = week.run ?? (me ? { score: me.score, rank: me.rank, total: week.total } : null);
  if (!now) return null;
  const pct = topPct(now.rank, now.total);
  /** 내 최고보다 낮은 판 — 표는 그대로지만 이 점수의 순위는 보여 준다(1/3) */
  const lower = me !== null && run.score < me.score;
  const up = me && !lower && rankBefore !== null && me.rank < rankBefore ? rankBefore - me.rank : 0;
  const debut = me !== null && !lower && rankBefore === null && board?.me == null;
  /** 손님이 아직 이름이 없다 — 남들 판엔 안 보이니 맨 위에서 이름부터 */
  const unnamed = me !== null && Boolean(me.anon ?? isAnonName(me.name)) && !named;
  return (
    <section className={styles.rankCard}>
      <div className={styles.rankHead}>
        <p>
          {lower || !me ? t("이번 판은", "This run") : t("이번 주", "This week")} <b>{t(`${now.rank.toLocaleString()}등`, `#${now.rank.toLocaleString()}`)}</b>
          <small> / {t(`${now.total.toLocaleString()}명`, `${now.total.toLocaleString()}`)}</small>
        </p>
        {pct !== null && pct <= 50 && <span className={styles.pct}>{t(`상위 ${pct}%`, `Top ${pct}%`)}</span>}
      </div>
      {unnamed && me && (
        <NameEdit
          current={me.name}
          anon
          prompt
          ask={t(`${lower ? "내 최고" : "지금"} ${me.rank}등! 닉네임을 정해 주세요`, `#${me.rank}! Pick a nickname`)}
          onSaved={(n) => {
            setNamed(n || null);
            onName?.(n);
          }}
        />
      )}
      {(up > 0 || debut) && <p className={styles.rankUp}>{debut ? t("🎉 랭킹 첫 등록!", "🎉 You're on the board!") : t(`▲ ${up}계단 올라갔어요`, `▲ Up ${up}`)}</p>}
      {lower && me && (
        <p className={styles.rankBest}>
          {t(`내 최고 기록 ${me.rank.toLocaleString()}등 · ${me.score.toLocaleString()}점`, `Your best: #${me.rank.toLocaleString()} · ${me.score.toLocaleString()}`)}
          <small>{t(`${(me.score - run.score).toLocaleString()}점 더 내면 기록이 바뀌어요. 아래 표는 최고 기록 기준이에요`, `${(me.score - run.score).toLocaleString()} more to match it. The table below uses your best`)}</small>
        </p>
      )}
      {!me && <p className={styles.rankNote}>{t("1점부터 랭킹 표에 올라가요", "Score 1 or more to join the table")}</p>}
      {week.next && me && !lower && (
        <p className={styles.rankChase}>
          {t(`${week.next.rank}등 되려면 `, `${(week.next.score - me.score + 1).toLocaleString()} more for #${week.next.rank}`)}
          {lang === "ko" && <b>{(week.next.score - me.score + 1).toLocaleString()}점</b>}
        </p>
      )}
      <RankList lines={named ? week.lines.map((l) => (!isGap(l) && l.me ? { ...l, name: named } : l)) : week.lines} />
      {!unnamed && me && <NameEdit
        current={named ?? me.name}
        onSaved={(n) => {
          setNamed(n || null);
          onName?.(n);
        }}
      />}
      <div className={styles.rankFoot}>
        <Link href="/ear/rank" className={styles.linkBtn}>
          {t("모든 사람 랭킹 둘러보기 →", "Browse everyone →")}
        </Link>
      </div>
      {submitted.all?.rank && <p className={styles.rankNote}>{t(`역대 ${submitted.all.rank}등 / ${submitted.all.total}명`, `All-time #${submitted.all.rank} of ${submitted.all.total}`)}</p>}
    </section>
  );
}
