"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Coco } from "@/components/brand/coco";
import { useT } from "@/components/lang";
import { LIST_PAGE, loadRankName, topPct, type Board, type RankPage as Page } from "@/lib/ear-rank";
import { track } from "@/lib/track";
import { loadBoard, NameEdit, RankList } from "../rank-card";
import styles from "../ear.module.css";

/** 전체 랭킹 — 이번 주(월요일 0시 새로 시작) / 역대. 처음엔 1·2·3등 + 내 앞뒤만, 누르면 모두 둘러본다. */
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
                {t(`${b.next.rank}등 되려면 `, `${(b.next.score - b.me.score + 1).toLocaleString()} to pass #${b.next.rank}`)}
                <b>{t(`${(b.next.score - b.me.score + 1).toLocaleString()}점`, "")}</b>
              </p>
            )}
            <Browse key={b.week} board={b} />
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

/**
 * 모든 사람 둘러보기(1/3) — 50명씩. 누를 때만 받고, 응답은 모두에게 같아 CDN 이 들고 있는다(서버 CPU 를 거의 안 쓴다).
 * 쿠키를 안 보내야 로그인한 사람도 proxy 를 거치지 않는다.
 */
function Browse({ board }: { board: Board }) {
  const t = useT();
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const me = board.me;
  const load = async (page: number, how: "reset" | "up" | "down") => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const r = await fetch(`/api/ear/rank/list?board=${board.week}&page=${page}`, { credentials: "omit" });
      if (!r.ok) throw new Error(String(r.status));
      const got = (await r.json()) as Page;
      setPages((cur) => (how === "reset" ? [got] : how === "up" ? [got, ...cur] : [...cur, got]));
      if (how === "reset") track("ear_rank_browse", { via: `${board.scope}.${page === 0 ? "top" : "me"}` });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const err = failed && (
    <p className={styles.nameErr} role="alert">
      {t("못 불러왔어요. 잠시 뒤 다시 눌러 주세요", "Couldn't load. Try again in a moment")}
    </p>
  );
  const jump = (
    <div className={styles.browseBar}>
      <button type="button" disabled={busy} onClick={() => void load(0, "reset")}>
        {pages.length ? t("⏫ 1등부터", "⏫ From #1") : t("👀 1등부터 모두 보기", "👀 Browse from #1")}
      </button>
      {me && (
        <button type="button" disabled={busy} onClick={() => void load(Math.floor((me.rank - 1) / LIST_PAGE), "reset")}>
          {t("📍 내 자리부터", "📍 Jump to me")}
        </button>
      )}
    </div>
  );
  if (!pages.length)
    return (
      <>
        <RankList lines={board.lines} />
        {board.total > board.lines.length && jump}
        {err}
      </>
    );
  const first = pages[0].page;
  const last = pages[pages.length - 1];
  const more = (last.page + 1) * LIST_PAGE < last.total && last.rows.length > 0;
  const lines = pages.flatMap((p) => p.rows).map((r) => ({ ...r, me: me !== null && r.rank === me.rank && r.name === me.name }));
  return (
    <>
      {jump}
      {first > 0 && (
        <button type="button" className={styles.browseMore} disabled={busy} onClick={() => void load(first - 1, "up")}>
          {t("↑ 앞 50명", "↑ Previous 50")}
        </button>
      )}
      <RankList lines={lines} />
      {more && (
        <button type="button" className={styles.browseMore} disabled={busy} onClick={() => void load(last.page + 1, "down")}>
          {busy ? "…" : t("↓ 다음 50명", "↓ Next 50")}
        </button>
      )}
      {err}
      <small className={styles.hint}>{t("둘러보기 순위는 몇 분 늦게 바뀔 수 있어요", "This list can lag by a few minutes")}</small>
      <button type="button" className={styles.linkBtn} onClick={() => setPages([])}>
        {t("접기", "Close")}
      </button>
    </>
  );
}
