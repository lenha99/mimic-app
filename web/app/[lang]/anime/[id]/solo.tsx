"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/lang";
import { Judging, LineCard, MicError, OriginalPlayer, ScoreFail, ScoreView, ShoutButton } from "@/components/anime/parts";
import { useTake } from "@/components/anime/use-take";
import { scoreWithOriginal, useOriginal, useWarmScorer } from "@/components/anime/original";
import { animeLine, animeRefId, ANIME_LINES, silentScore, starsOf, type HypeScore } from "@/lib/anime";
import { bestOf, saveBest } from "@/lib/anime-progress";
import { readNickname } from "@/lib/nickname";
import { track } from "@/lib/track";
import s from "@/components/anime/anime.module.css";

type Result =
  | { kind: "score"; score: HypeScore; url: string; best: number | null; prev: number | null; newStars: number }
  | { kind: "fail"; url: string };

export type Vs = { score: number; by: string };

/**
 * 혼자 외치기 — 원본을 듣든 말든 외치면 원본과 견준 점수.
 * 하고 싶게 만드는 장치: 별 셋(60·75·88) · 방금보다 몇 점 올랐나 · "다음엔 이것만" 한 줄 ·
 * 도전장(링크에 내 점수 — 받은 사람은 그 점수를 이기러 온다. 같이 할 사람이 지금 없어도 된다).
 */
export default function Solo({ id, vs }: { id: string; vs: Vs | null }) {
  const t = useT();
  const line = animeLine(id)!;
  const take = useTake(line.span[1] + 3);
  const [result, setResult] = useState<Result | null>(null);
  const [judging, setJudging] = useState<number[] | null>(null);
  const [copied, setCopied] = useState(false);
  const last = useRef<number | null>(null);
  const refId = animeRefId(line);
  const original = useOriginal(refId);
  useWarmScorer();
  const idx = ANIME_LINES.findIndex((l) => l.id === id);
  const next = ANIME_LINES[(idx + 1) % ANIME_LINES.length];

  useEffect(() => {
    if (vs) track("anime_vs_view", { meme_id: id, via: String(vs.score) });
  }, [id, vs]);

  const go = async () => {
    setResult(null);
    setCopied(false);
    const r = await take.start();
    if (!r) return;
    if (r.silent) {
      setResult({ kind: "score", score: silentScore(), url: r.url, best: null, prev: null, newStars: 0 });
      return;
    }
    setJudging(r.env);
    const score = await scoreWithOriginal(refId, r.blob);
    setJudging(null);
    if (!score) {
      setResult({ kind: "fail", url: r.url });
      track("anime_take", { meme_id: id, via: "fail" });
      return;
    }
    const { before, newStars } = saveBest(id, score.total);
    setResult({ kind: "score", score, url: r.url, best: before, prev: last.current, newStars });
    last.current = score.total;
    track("anime_take", { meme_id: id, via: `v2:${score.total}${vs ? ":vs" : ""}` });
  };

  const share = async () => {
    if (result?.kind !== "score") return;
    const mine = Math.max(result.score.total, bestOf(id) ?? 0);
    const by = readNickname() || t("친구", "A friend");
    const url = `${location.origin}/anime/${id}?vs=${mine}&by=${encodeURIComponent(by)}`;
    const text = t(
      `「${line.say}」 원본 싱크로 ${mine}점 ${"★".repeat(starsOf(mine))} — 이거 이길 수 있어?`,
      `"${line.en}" — ${mine} vs the original. Can you beat it?`,
    );
    track("anime_share", { meme_id: id, via: String(mine) });
    try {
      if (navigator.share) await navigator.share({ title: "MIMIC", text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
      }
    } catch {}
  };

  const scored = result?.kind === "score" && !result.score.silent ? result : null;
  const beat = vs && scored ? scored.score.total - vs.score : null;

  return (
    <main className={`shell ${s.page}`}>
      <Link href="/anime" className={s.back}>
        ‹ {t("애니 명대사", "Anime lines")}
      </Link>
      {vs && (
        <p className={s.vs}>
          ⚔️ <b>{vs.by}</b>
          {t(`님의 도전장 — ${vs.score}점을 넘겨 보세요`, ` challenged you — beat ${vs.score}`)}
        </p>
      )}
      <LineCard line={line} big />
      {!judging && !result && <OriginalPlayer url={original} hue={line.hue} />}
      {judging ? (
        <Judging env={judging} hue={line.hue} />
      ) : !result ? (
        <>
          <ShoutButton phase={take.phase} count={take.count} level={take.level} onStart={go} onStop={take.stop} />
          <MicError kind={take.error} />
        </>
      ) : result.kind === "fail" ? (
        <ScoreFail url={result.url} onRetry={go} />
      ) : (
        <>
          {beat !== null && vs && (
            <p className={s.vs} style={{ textAlign: "center" }}>
              {beat > 0
                ? t(`🏆 ${vs.by}님을 ${beat}점 차로 이겼어요! 이제 되갚아 줄 차례`, `🏆 You beat ${vs.by} by ${beat}! Send it back`)
                : beat === 0
                  ? t(`무승부! ${vs.by}님과 똑같이 ${vs.score}점`, `Tie with ${vs.by}!`)
                  : t(`${vs.by}님까지 ${-beat}점 남았어요 — 한 번 더!`, `${-beat} short of ${vs.by} — again!`)}
            </p>
          )}
          <ScoreView score={result.score} url={result.url} />
          {scored && scored.prev !== null && scored.score.total !== scored.prev && (
            <p className={`${s.delta} ${scored.score.total > scored.prev ? s.up : s.down}`}>
              {scored.score.total > scored.prev
                ? t(`방금보다 +${scored.score.total - scored.prev}점 ↑`, `+${scored.score.total - scored.prev} vs last take ↑`)
                : t(`방금보다 ${scored.score.total - scored.prev}점`, `${scored.score.total - scored.prev} vs last take`)}
            </p>
          )}
          {scored && scored.newStars > 0 && (
            <p className={`${s.delta} ${s.up}`}>{t(`★ ${scored.newStars}개 새로 땄어요!`, `★ ${scored.newStars} new star${scored.newStars > 1 ? "s" : ""}!`)}</p>
          )}
          {scored && scored.best !== null && (
            <p className={s.note} style={{ textAlign: "center", marginTop: 6 }}>
              {scored.score.total > scored.best
                ? t(`내 최고 기록 경신! (전에 ${scored.best}점)`, `New best! (was ${scored.best})`)
                : t(`내 최고 ${scored.best}점`, `Your best: ${scored.best}`)}
            </p>
          )}
          <OriginalPlayer url={original} hue={line.hue} />
          <div className={s.row}>
            <button type="button" className={s.btn} onClick={go}>
              {t("한 번 더", "Again")}
            </button>
            <button type="button" className={s.btnAlt} onClick={share} disabled={result.score.silent}>
              {copied ? t("링크 복사됨", "Link copied") : t("⚔️ 도전장 보내기", "⚔️ Challenge a friend")}
            </button>
            <Link href={`/anime/duel?line=${id}`} className={`${s.btnAlt} ${s.wide}`}>
              {t("옆에 친구 있으면 · 폰 하나로 대결 →", "Friends nearby? Battle on one phone →")}
            </Link>
          </div>
        </>
      )}
      <Link href={`/anime/${next.id}`} className={s.back} style={{ display: "block", marginTop: 18, textAlign: "center" }}>
        {t(`다음 대사: ${next.say} ›`, `Next: ${next.en} ›`)}
      </Link>
    </main>
  );
}
