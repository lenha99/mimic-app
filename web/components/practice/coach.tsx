"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/components/lang";
import { TAIL_WEAK_DB, coach, judgeDrill, samePart, type CoachPart, type DrillResult, type FixKind } from "@/lib/coach";
import { REST_MIN_S } from "@/lib/pause-align";
import type { Target } from "@/lib/practice-feedback";
import type { Take } from "@/lib/take-store";
import { track } from "@/lib/track";
import { analyzeBlob, decodeMono } from "@/lib/voice-analysis";
import styles from "./coach.module.css";

/**
 * 구절 코칭 — 고칠 구절 하나를 골라 목표 시간까지 말해 주고, 그 구절만 다시 읽게 한다.
 *
 *  고칠 구절  들어 보기 → 그 구절만 다시 읽기 → 목표에 맞았는지 · 방금 것과 이어 듣기
 *  구절별     속도 막대 · 눌러서 그 부분만 듣기 · 첫 테이크와 이어 듣기
 *  군말       "음…" "어…"로 들린 자리. 틀릴 수 있어서 눌러 듣고 본인이 판단하게 한다
 *
 * 구절 연습 녹음은 저장도 전송도 안 한다 — 화면을 떠나면 사라진다.
 */
const DRILL_MAX_MS = 20_000;
type Clip = { blob: Blob; start: number; end: number };

/** 녹음의 한 부분만 이어서 튼다. webm 녹음은 길이 정보가 없어 <audio> 로는 중간부터 못 틀어서 풀어서 튼다. */
function useClips(busy: boolean) {
  const ctx = useRef<AudioContext | null>(null);
  const cache = useRef(new Map<Blob, Promise<{ data: Float32Array; rate: number }>>());
  const live = useRef<AudioBufferSourceNode[]>([]);
  const turn = useRef(0);
  const [now, setNow] = useState<string | null>(null);

  const stop = () => {
    turn.current += 1;
    live.current.forEach((s) => {
      try {
        s.onended = null;
        s.stop();
      } catch {}
    });
    live.current = [];
    setNow(null);
  };
  useEffect(
    () => () => {
      turn.current += 1;
      void ctx.current?.close().catch(() => {});
      ctx.current = null;
    },
    [],
  );

  // 본 녹음이 시작되면 틀던 구절을 바로 끊는다 — 스피커 소리가 새 녹음에 섞이지 않게.
  useEffect(() => {
    if (!busy) return;
    turn.current += 1;
    live.current.forEach((s) => {
      s.onended = null;
      try {
        s.stop();
      } catch {}
    });
    live.current = [];
    const id = window.setTimeout(() => setNow(null), 0);
    return () => window.clearTimeout(id);
  }, [busy]);

  const play = async (id: string, clips: Clip[]) => {
    const same = now === id;
    stop();
    if (same) return;
    const mine = turn.current;
    setNow(id);
    try {
      // 누른 순간에 만들어야 아이폰에서 소리가 난다
      ctx.current ??= new AudioContext();
      const c = ctx.current;
      void c.resume();
      const pcm = await Promise.all(
        clips.map((k) => {
          if (!cache.current.has(k.blob)) cache.current.set(k.blob, decodeMono(k.blob));
          return cache.current.get(k.blob)!;
        }),
      );
      if (mine !== turn.current) return;
      let at = c.currentTime + 0.05;
      clips.forEach((k, i) => {
        const { data, rate } = pcm[i];
        const a = Math.max(0, Math.floor((k.start - 0.08) * rate));
        const b = Math.min(data.length, Math.ceil((k.end + 0.12) * rate));
        if (b <= a) return;
        const buf = c.createBuffer(1, b - a, rate);
        buf.getChannelData(0).set(data.subarray(a, b));
        const s = c.createBufferSource();
        s.buffer = buf;
        s.connect(c.destination);
        s.start(at);
        at += buf.duration + 0.45;
        live.current.push(s);
      });
      const end = live.current.at(-1);
      if (end) end.onended = () => mine === turn.current && setNow(null);
      else setNow(null);
    } catch {
      if (mine === turn.current) setNow(null);
    }
  };
  return { now, play, stop };
}

export function Coach({ take, first, target, busy }: { take: Take; first: Take | null; target: Target; busy: boolean }) {
  const t = useT();
  const c = useMemo(() => coach(take.analysis, target), [take.analysis, target]);
  const was = useMemo(() => (first ? coach(first.analysis, target) : null), [first, target]);
  const clips = useClips(busy);
  const [picked, setPicked] = useState<number | null>(null);
  if (!c) return null;

  if (c.parts.length === 0)
    return (
      <section className={styles.coach} aria-label={t("구절 코칭", "Phrase coaching")}>
        <p className={styles.say}>{t("대본을 처음부터 끝까지 읽으면, 고칠 구절 하나를 골라서 몇 초에 읽으면 좋은지 알려 드려요.", "Read the whole script and we'll pick one phrase to fix, with a target time.")}</p>
      </section>
    );

  const lead = take.analysis?.lead ?? 0;
  const clip = (p: { start: number; end: number }): Clip => ({ blob: take.blob, start: lead + p.start, end: lead + p.end });
  /** 첫 테이크의 같은 구절 */
  const oldOf = (p: CoachPart) => samePart(was, p);
  const oldClip = (p: { start: number; end: number }): Clip => ({ blob: first!.blob, start: (first!.analysis?.lead ?? 0) + p.start, end: (first!.analysis?.lead ?? 0) + p.end });
  const listen = (id: string, list: Clip[], via: string) => {
    if (busy) return;
    if (clips.now !== id) track("coach_listen", { via });
    void clips.play(id, list);
  };

  const at = picked ?? c.fix?.at ?? null;
  const focus = at !== null ? c.parts[at] : null;
  const focusOld = focus ? oldOf(focus) : null;
  const kind: FixKind = picked === null || picked === c.fix?.at ? (c.fix?.kind ?? "slow") : kindOf(c.parts[picked]);
  const top = Math.max(...c.parts.map((p) => p.pace), ...c.parts.map((p) => p.syl / p.goal[0])) * 1.1;
  const sec = (v: number) => v.toFixed(1);

  return (
    <section className={styles.coach} aria-label={t("구절 코칭", "Phrase coaching")}>
      {focus ? (
        <>
          <p className={styles.kicker}>{picked === null ? t("다음에 이 구절 하나만", "Fix just this phrase next") : t("고른 구절", "Your pick")}</p>
          <p className={styles.phrase}>“{focus.text}”</p>
          <p className={styles.say}>{advice(focus, kind, t)}</p>
          <div className={styles.row}>
            <button type="button" className={styles.ghost} disabled={busy} onClick={() => listen("focus", [clip(focus)], "focus")}>
              {clips.now === "focus" ? t("■ 멈춤", "■ Stop") : t("▶ 내 소리 듣기", "▶ Hear mine")}
            </button>
            {focusOld && (
              <button type="button" className={styles.ghost} disabled={busy} onClick={() => listen("first", [oldClip(focusOld), clip(focus)], "first")}>
                {clips.now === "first" ? t("■ 멈춤", "■ Stop") : t("▶ 처음 → 지금", "▶ First → now")}
              </button>
            )}
          </div>
          <Drill key={`${at}-${kind}`} part={focus} kind={kind} busy={busy} before={clip(focus)} play={listen} now={clips.now} stop={clips.stop} />
        </>
      ) : (
        <p className={styles.say}>{t("구절마다 속도도 말끝도 고르게 읽었어요. 아래에서 구절별로 들어 보세요.", "Every phrase was steady in pace and ending. Listen phrase by phrase below.")}</p>
      )}

      <details className={styles.more}>
        <summary>{t(`구절별 속도 보기 (${c.parts.length})`, `Pace by phrase (${c.parts.length})`)}</summary>
        <ol className={styles.parts}>
          {c.parts.map((p, i) => {
            const old = oldOf(p);
            return (
              <li key={p.from} className={i === at ? styles.on : undefined}>
                <p>{p.text}</p>
                <span className={styles.bar} aria-hidden="true">
                  <i className={styles.goal} style={{ left: `${(p.syl / p.goal[1] / top) * 100}%`, width: `${((p.syl / p.goal[0] - p.syl / p.goal[1]) / top) * 100}%` }} />
                  <i className={p.speed === "ok" || p.speed === null ? styles.dot : styles.dotOff} style={{ left: `${(p.pace / top) * 100}%` }} />
                </span>
                <span className={styles.meta}>
                  {t(`${sec(p.talk)}초`, `${sec(p.talk)}s`)}
                  {p.speed === "fast" && <b>{t("빠름", "fast")}</b>}
                  {p.speed === "slow" && <b>{t("느림", "slow")}</b>}
                  {p.skipped > 0 && <b>{t("쉼 지나침", "missed pause")}</b>}
                  {p.tail !== null && p.tail < TAIL_WEAK_DB && <b>{t("말끝 작음", "weak ending")}</b>}
                  {old && Math.abs(old.talk - p.talk) >= 0.2 && <em>{t(`처음엔 ${sec(old.talk)}초`, `first take ${sec(old.talk)}s`)}</em>}
                </span>
                <span className={styles.row}>
                  <button type="button" className={styles.small} disabled={busy} onClick={() => listen(`p${i}`, [clip(p)], "part")}>
                    {clips.now === `p${i}` ? "■" : t("▶ 듣기", "▶ Play")}
                  </button>
                  {old && (
                    <button type="button" className={styles.small} disabled={busy} onClick={() => listen(`o${i}`, [oldClip(old), clip(p)], "first")}>
                      {clips.now === `o${i}` ? "■" : t("▶ 처음 → 지금", "▶ First → now")}
                    </button>
                  )}
                  {i !== at && (
                    <button type="button" className={styles.small} disabled={busy} onClick={() => setPicked(i)}>
                      {t("이 구절 연습", "Practice this")}
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <p className={styles.note}>{t("초록 칸이 이 대본에 맞는 빠르기예요. 쉰 시간은 빼고 쟀어요.", "The green band is the right pace for this script. Pauses are not counted.")}</p>
      </details>

      {c.hums.length > 0 && (
        <div className={styles.hums}>
          <p>
            <b>{t(`군말로 들린 소리 ${c.hums.length}곳`, `${c.hums.length} possible filler${c.hums.length > 1 ? "s" : ""}`)}</b>{" "}
            {t("“음…” “어…” 같아요. 눌러서 확인해 보세요. 군말이 맞다면 그 자리에서 소리 대신 숨을 쉬면 돼요.", "They sound like “um” or “uh”. Tap to check. If so, breathe there instead.")}
          </p>
          <span className={styles.row}>
            {c.hums.map(([s, e], i) => (
              <button key={s} type="button" className={styles.small} disabled={busy} onClick={() => listen(`h${i}`, [clip({ start: Math.max(0, s - 0.5), end: e + 0.5 })], "hum")}>
                {clips.now === `h${i}` ? "■" : "▶"} {t(`${sec(s)}초`, `${sec(s)}s`)}
              </button>
            ))}
          </span>
        </div>
      )}
    </section>
  );
}

const kindOf = (p: CoachPart): FixKind => (p.speed === "fast" ? "fast" : p.skipped > 0 ? "pause" : p.tail !== null && p.tail < TAIL_WEAK_DB ? "tail" : "slow");

function advice(p: CoachPart, kind: FixKind, t: ReturnType<typeof useT>): string {
  const [a, b] = p.goal.map((v) => v.toFixed(1));
  const s = p.talk.toFixed(1);
  if (kind === "fast") return t(`${s}초 만에 지나갔어요. ${a}~${b}초가 알맞아요. 첫 낱말을 또박또박 시작하면 뒤도 같이 느려져요.`, `You got through it in ${s}s. Aim for ${a}–${b}s. Start the first word clearly and the rest will slow down too.`);
  if (kind === "pause") return t(`/ 표시 ${p.skipped}곳을 쉬지 않고 이어 읽었어요. / 마다 ${REST_MIN_S}초 넘게, 입을 다물고 숨을 한 번 쉬어 보세요.`, `You ran straight through ${p.skipped} pause mark${p.skipped > 1 ? "s" : ""}. Close your mouth and take one breath (over ${REST_MIN_S}s) at each /.`);
  if (kind === "tail") return t("마지막 말이 작아져서 잘 안 들려요. 끝 두 글자를 앞과 같은 크기로, 끝까지 밀어 주세요.", "The last word fades away. Keep the final two syllables as loud as the start.");
  if (p.speed === "slow") return t(`${s}초 걸렸어요. ${a}~${b}초가 알맞아요. 낱말 사이를 붙여서 한 덩어리로 읽어 보세요.`, `It took ${s}s. Aim for ${a}–${b}s. Join the words into one group.`);
  return t(`${s}초에 읽었어요. ${a}~${b}초 안에 들면 좋아요.`, `You read it in ${s}s. Anywhere in ${a}–${b}s is good.`);
}

/** 한 구절만 다시 읽기 — 목표에 들 때까지 몇 번이고. 버튼을 누를 때만 마이크를 켠다. */
function Drill({ part, kind, busy, before, play, now, stop }: { part: CoachPart; kind: FixKind; busy: boolean; before: Clip; play: (id: string, c: Clip[], via: string) => void; now: string | null; stop: () => void }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "wait" | "rec" | "busy">("idle");
  const [res, setRes] = useState<{ r: DrillResult; clip: Clip; n: number } | null>(null);
  const [err, setErr] = useState("");
  const rec = useRef<MediaRecorder | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const timer = useRef(0);
  const gone = useRef(false);

  const release = () => {
    window.clearTimeout(timer.current);
    mic.current?.getTracks().forEach((x) => x.stop());
    mic.current = null;
  };
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (rec.current && rec.current.state !== "inactive") rec.current.stop();
      release();
    };
  }, []);
  // 아래 큰 녹음 버튼을 누르면 구절 연습은 버린다 — 마이크를 둘이 잡지 않게.
  useEffect(() => {
    if (busy && rec.current && rec.current.state !== "inactive") rec.current.stop();
  }, [busy]);

  const start = async () => {
    stop();
    setErr("");
    setState("wait");
    try {
      const live = await navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: true } });
      if (gone.current) return live.getTracks().forEach((x) => x.stop());
      mic.current = live;
      const r = new MediaRecorder(live);
      const chunks: Blob[] = [];
      rec.current = r;
      r.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      r.onstop = async () => {
        release();
        if (gone.current) return;
        setState("busy");
        try {
          const blob = new Blob(chunks, { type: r.mimeType || "audio/webm" });
          const a = await analyzeBlob(blob, part.syl);
          const out = judgeDrill(a, part, kind);
          if (gone.current) return;
          if (!out) setErr(t("소리가 거의 안 들렸어요. 폰을 조금 가까이 두고 다시 해 보세요", "We barely heard you. Move the phone closer and try again"));
          else {
            track("drill_take", { via: kind });
            if (out.ok) track("drill_hit", { via: kind });
            setRes((x) => ({ r: out, clip: { blob, start: a.lead ?? 0, end: (a.lead ?? 0) + a.span }, n: (x?.n ?? 0) + 1 }));
          }
        } catch {
          if (!gone.current) setErr(t("녹음을 읽지 못했어요. 다시 해 볼까요?", "Couldn't read the recording. Try again?"));
        }
        if (!gone.current) setState("idle");
      };
      r.start();
      setState("rec");
      timer.current = window.setTimeout(() => r.state !== "inactive" && r.stop(), DRILL_MAX_MS);
    } catch {
      release();
      if (gone.current) return;
      setState("idle");
      setErr(t("마이크를 허용해야 녹음할 수 있어요 🎙️", "Allow the mic to record 🎙️"));
    }
  };

  const s = res?.r.seconds.toFixed(1);
  const [a, b] = part.goal.map((v) => v.toFixed(1));
  return (
    <div className={styles.drill}>
      <button
        type="button"
        className={state === "rec" ? styles.stop : styles.cta}
        disabled={busy || state === "busy" || state === "wait"}
        onClick={() => (state === "rec" ? rec.current?.stop() : void start())}
      >
        {state === "rec" ? t("■ 다 읽었어요", "■ Done") : state === "busy" ? t("듣는 중…", "Listening…") : res ? t("🎙️ 한 번 더", "🎙️ Once more") : t("🎙️ 이 구절만 다시 읽기", "🎙️ Redo just this phrase")}
      </button>
      {err && (
        <p className={styles.note} role="alert">
          {err}
        </p>
      )}
      {res && state !== "rec" && (
        <div className={res.r.ok ? styles.good : styles.again} aria-live="polite">
          <p>
            {kind === "pause"
              ? res.r.ok
                ? t("✓ 쉼 표시마다 쉬었어요!", "✓ You paused at every mark!")
                : t(`쉼 ${res.r.marks}곳 중 ${res.r.hits}곳에서 쉬었어요. 조금만 더 길게!`, `Paused at ${res.r.hits} of ${res.r.marks}. Hold a little longer!`)
              : kind === "tail"
                ? res.r.ok
                  ? t("✓ 끝까지 또렷하게 들려요!", "✓ Clear right to the end!")
                  : t("끝이 아직 작아요. 마지막 두 글자에 힘을 남겨 두세요.", "The ending is still quiet. Save some breath for the last two syllables.")
                : res.r.ok
                  ? t(`✓ ${s}초, 딱 좋아요!`, `✓ ${s}s, just right!`)
                  : t(`${s}초 · 목표 ${a}~${b}초`, `${s}s · aim for ${a}–${b}s`)}
          </p>
          <button type="button" className={styles.small} disabled={busy} onClick={() => play(`d${res.n}`, [before, res.clip], "drill")}>
            {now === `d${res.n}` ? t("■ 멈춤", "■ Stop") : t("▶ 아까 → 방금 이어 듣기", "▶ Before → after")}
          </button>
        </div>
      )}
    </div>
  );
}
