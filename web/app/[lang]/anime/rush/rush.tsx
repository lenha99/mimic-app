"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useT } from "@/components/lang";
import { Judging, LineCard, MicError, OriginalPlayer, ScoreFail, ScoreView, ShoutButton, Stars } from "@/components/anime/parts";
import { useTake } from "@/components/anime/use-take";
import { prefetchOriginals, scoreWithOriginal, useOriginal, useWarmScorer } from "@/components/anime/original";
import { animeRefId, ANIME_LINES, silentScore, starsOf, type AnimeLine, type HypeScore } from "@/lib/anime";
import { rushBest, saveBest, saveRush } from "@/lib/anime-progress";
import { readNickname } from "@/lib/nickname";
import { track } from "@/lib/track";
import s from "@/components/anime/anime.module.css";

const ROUNDS = 5;

/** 시드로 섞기 — 같은 시드 = 같은 다섯 줄(도전장 받은 친구도 같은 문제) */
function pick(seed: number): AnimeLine[] {
  let x = seed || 1;
  const rnd = () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  const a = [...ANIME_LINES];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, ROUNDS);
}

type Shot = { score: HypeScore; url: string };

/**
 * 러시 — 혼자 하는 아케이드. 다섯 줄을 쉬지 않고 외쳐 총점(500점 만점).
 * 한 줄 한 번씩만(구제: 채점 실패·무음은 다시). 끝나면 같은 다섯 줄로 도전장.
 */
export default function Rush({ seed: given, vs }: { seed: number | null; vs: { score: number; by: string } | null }) {
  const t = useT();
  const [seed, setSeed] = useState<number | null>(given);
  const lines = useMemo(() => (seed === null ? [] : pick(seed)), [seed]);
  const [i, setI] = useState(0);
  const [shots, setShots] = useState<Shot[]>([]);
  const [shot, setShot] = useState<Shot | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [judging, setJudging] = useState<number[] | null>(null);
  const [best, setBest] = useState(0);
  const [prevBest, setPrevBest] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [vsLive, setVsLive] = useState(vs);
  const line = lines[i];
  const take = useTake((line?.span[1] ?? 5) + 3);
  const original = useOriginal(line ? animeRefId(line) : null);
  useWarmScorer();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBest(rushBest());
    if (vs) track("anime_vs_view", { via: `rush:${vs.score}` });
  }, [vs]);

  const start = () => {
    const sd = seed ?? Math.floor(Math.random() * 900_000_000) + 1;
    setSeed(sd);
    prefetchOriginals(pick(sd).map(animeRefId));
    setI(0);
    setShots([]);
    setShot(null);
    setPrevBest(null);
    setPlaying(true);
    track("anime_rush_start", { via: vsLive ? "vs" : given ? "seed" : "new" });
  };

  const shoot = async () => {
    if (!line) return;
    setFailed(null);
    const r = await take.start();
    if (!r) return;
    if (r.silent) {
      setShot({ score: silentScore(), url: r.url });
      return;
    }
    setJudging(r.env);
    const score = await scoreWithOriginal(animeRefId(line), r.blob);
    setJudging(null);
    if (!score) {
      setFailed(r.url);
      return;
    }
    saveBest(line.id, score.total);
    track("anime_take", { meme_id: line.id, via: `rush:${score.total}` });
    setShot({ score, url: r.url });
  };

  const next = () => {
    if (!shot) return;
    const all = [...shots, shot];
    setShots(all);
    setShot(null);
    take.reset();
    if (all.length >= ROUNDS) {
      const total = all.reduce((a, x) => a + x.score.total, 0);
      setPrevBest(saveRush(total));
      setBest(Math.max(best, total));
      track("anime_rush_done", { via: String(total) });
    } else setI(all.length);
  };

  const total = shots.reduce((a, x) => a + x.score.total, 0);
  const done = shots.length >= ROUNDS;

  const share = async () => {
    const by = readNickname() || t("친구", "A friend");
    const url = `${location.origin}/anime/rush?seed=${seed}&vs=${total}&by=${encodeURIComponent(by)}`;
    const text = t(`애니 명대사 러시 ${total}/500점 🔥 같은 다섯 줄로 붙자`, `Anime line rush: ${total}/500 🔥 Same five lines, your turn`);
    track("anime_share", { via: `rush:${total}` });
    try {
      if (navigator.share) await navigator.share({ title: "MIMIC", text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
      }
    } catch {}
  };

  // 시작 화면
  if (!playing || !line) {
    return (
      <main className={`shell ${s.page}`}>
        <Link href="/anime" className={s.back}>
          ‹ {t("애니 명대사", "Anime lines")}
        </Link>
        {vsLive && (
          <p className={s.vs}>
            ⚔️ <b>{vsLive.by}</b>
            {t(`님의 러시 도전장 — 같은 다섯 줄, ${vsLive.score}점을 넘겨 보세요`, ` sent a rush challenge — same five lines, beat ${vsLive.score}`)}
          </p>
        )}
        <p className={s.kicker}>ANIME RUSH · 5 LINES</p>
        <h1 className={s.h1}>
          {t("명대사 러시,", "Line rush,")} <em>{t("다섯 줄 연속", "five in a row")}</em>
        </h1>
        <p className={s.sub}>
          {t(
            "랜덤 명대사 다섯 개를 한 번씩만 외쳐요. 총점 500점 만점 — 끝나면 같은 다섯 줄로 친구에게 도전장을 보낼 수 있어요.",
            "Five random lines, one take each. Max 500 — then challenge a friend with the same five.",
          )}
        </p>
        {best > 0 && <p className={s.rushTotal}>{t("내 러시 최고", "Your rush best")} <b>{best}</b> / 500</p>}
        <div className={s.row}>
          <button type="button" className={`${s.btn} ${s.wide}`} onClick={start}>
            {vsLive ? t("도전 받기 🔥", "Accept 🔥") : t("러시 시작 🔥", "Start rush 🔥")}
          </button>
        </div>
      </main>
    );
  }
  return (
    <main className={`shell ${s.page}`}>
      <Link href="/anime" className={s.back}>
        ‹ {t("애니 명대사", "Anime lines")}
      </Link>
      {vsLive && (
        <p className={s.vs}>
          ⚔️ <b>{vsLive.by}</b>
          {t(`님의 러시 도전장 — 같은 다섯 줄, ${vsLive.score}점을 넘겨 보세요`, ` sent a rush challenge — same five lines, beat ${vsLive.score}`)}
        </p>
      )}
      {!done && (
        <>
          <div className={s.rushBar} aria-label={`${i + 1}/${ROUNDS}`}>
            {Array.from({ length: ROUNDS }, (_, k) => (
              <span key={k} className={k < shots.length ? s.rushDone : k === i ? s.rushNow : ""} />
            ))}
          </div>
          <p className={s.rushTotal}>
            {t("총점", "Total")} <b>{total + (shot?.score.total ?? 0)}</b> / 500
            {vsLive && ` · ${t("목표", "Target")} ${vsLive.score}`}
          </p>
          <LineCard line={line} big />
          {judging ? (
            <Judging env={judging} hue={line.hue} />
          ) : failed ? (
            <ScoreFail url={failed} onRetry={shoot} />
          ) : shot ? (
            <>
              <ScoreView score={shot.score} url={shot.url} />
              <div className={s.row}>
                {shot.score.silent ? (
                  <button type="button" className={`${s.btn} ${s.wide}`} onClick={shoot}>
                    {t("다시 외치기", "Try again")}
                  </button>
                ) : (
                  <button type="button" className={`${s.btn} ${s.wide}`} onClick={next}>
                    {shots.length + 1 >= ROUNDS ? t("결과 보기 →", "See result →") : t(`다음 줄 (${shots.length + 2}/${ROUNDS}) →`, `Next (${shots.length + 2}/${ROUNDS}) →`)}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <OriginalPlayer url={original} hue={line.hue} />
              <ShoutButton phase={take.phase} count={take.count} level={take.level} onStart={shoot} onStop={take.stop} />
              <MicError kind={take.error} />
            </>
          )}
        </>
      )}
      {done && (
        <div className={s.score}>
          <p className={s.kicker}>RUSH CLEAR</p>
          <p className={`${s.total} ${s.totalLand}`}>
            <b>{total}</b>
            <small>/ 500</small>
          </p>
          <p className={s.tier}>{rushTier(total, t)}</p>
          {vsLive && (
            <p className={s.vs} style={{ textAlign: "center" }}>
              {total > vsLive.score
                ? t(`🏆 ${vsLive.by}님(${vsLive.score}점)을 이겼어요!`, `🏆 You beat ${vsLive.by} (${vsLive.score})!`)
                : total === vsLive.score
                  ? t("무승부!", "Tie!")
                  : t(`${vsLive.by}님까지 ${vsLive.score - total}점 모자라요`, `${vsLive.score - total} short of ${vsLive.by}`)}
            </p>
          )}
          {prevBest !== null && (
            <p className={`${s.delta} ${total > prevBest ? s.up : s.down}`}>
              {total > prevBest ? t(`러시 최고 기록! (전에 ${prevBest}점)`, `New rush best! (was ${prevBest})`) : t(`러시 최고 ${best}점`, `Rush best: ${best}`)}
            </p>
          )}
          <ul className={s.rushList}>
            {shots.map((x, k) => (
              <li key={k}>
                <span>{lines[k].say}</span>
                <span>
                  {x.score.total} <Stars n={starsOf(x.score.total)} small />
                </span>
              </li>
            ))}
          </ul>
          <div className={s.row}>
            <button type="button" className={s.btn} onClick={share}>
              {copied ? t("링크 복사됨", "Link copied") : t("⚔️ 같은 줄로 도전장", "⚔️ Challenge with these")}
            </button>
            <button
              type="button"
              className={s.btnAlt}
              onClick={() => {
                setSeed(null);
                setShots([]);
                setI(0);
                setPlaying(false);
                setVsLive(null);
              }}
            >
              {t("새 다섯 줄", "New five")}
            </button>
          </div>
        </div>
      )}
    </main>
  );

  function rushTier(v: number, tt: typeof t) {
    if (v >= 430) return tt("전설의 성우", "Legendary VA");
    if (v >= 380) return tt("극장판 주연", "Movie lead");
    if (v >= 320) return tt("레귤러 성우", "Regular cast");
    if (v >= 250) return tt("신인 성우", "Rookie VA");
    return tt("연습생", "Trainee");
  }
}
