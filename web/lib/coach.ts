import { alignPauses, realHums, type Part } from "./pause-align";
import { pausesOf, type Target } from "./practice-feedback";
import type { Analysis } from "./voice-analysis";

/**
 * 구절 코칭(1/3) — "전체가 조금 빨라요" 대신 "이 구절을 1.6초에 읽었어요. 2.1초가 목표예요".
 *
 * 쉼 자리 맞추기(pause-align)가 구절마다 시작·끝 시각을 알려 주니, 그 구절만 잘라 속도·말끝을 재고
 * 그 부분만 다시 들려줄 수 있다. 전부 브라우저에서 돈다(비용 0).
 */

/** 짧은 구절은 한 음절만 길어져도 속도가 출렁여서 말하지 않는다 */
const MIN_SYL = 8;
/** 구절 끝은 자연스럽게 늘어진다 — 목표의 긴 쪽에 더한다(초) */
const FINAL_S = 0.3;
/** 말끝이 본체보다 이만큼 작으면 잘 안 들린다(dB) */
export const TAIL_WEAK_DB = -12;
/** 쉼 하나에 쓰는 시간 — 대본의 기준 속도(쉼 포함)를 말하는 동안의 속도로 바꿀 때 */
const REST_S = 0.5;
/** 전체가 기준보다 이만큼 빠르면 빨리 읽은 게 아니라 일부만 읽은 것이다 — 구절을 엉뚱하게 짚으니 말하지 않는다 */
const PARTIAL = 1.45;

export type CoachPart = Part & {
  /** 말하는 동안의 초당 음절 */
  pace: number;
  speed: "fast" | "slow" | "ok" | null;
  /** 이 구절의 목표 시간(초) [짧아도, 길어도] */
  goal: [number, number];
  /** 문장 끝 음량 - 본체 음량(dB). 문장이 끝나는 구절만 */
  tail: number | null;
  /** 이어 읽느라 지나친 쉼 표시 수 */
  skipped: number;
};
export type FixKind = "fast" | "slow" | "tail" | "pause";
export type Coaching = {
  /** 비었으면 대본을 다 읽지 않은 것 같아 구절을 못 나눈 것 */
  parts: CoachPart[];
  /** 다음에 고칠 것 하나 */
  fix: { kind: FixKind; at: number } | null;
  hums: [number, number][];
};

/** 대본 기준 속도(쉼 포함) → 말하는 동안의 속도 [느림 끝, 빠름 끝] */
function talkPace(pace: number[], syl: number, marks: number): [number, number] {
  const f = (v: number) => {
    const all = syl / v;
    return syl / Math.max(all * 0.65, all - marks * REST_S);
  };
  return [f(pace[0]), f(pace[1])];
}

export function tailOf(level: ArrayLike<number>, start: number, end: number): number | null {
  const a = Math.round(start * 50);
  const b = Math.min(level.length, Math.round(end * 50));
  const n = b - a;
  if (n < 30) return null;
  const cut = b - 15; // 마지막 0.3초
  const loud = (from: number, to: number) => {
    const v = Array.prototype.slice.call(level, from, to).sort((p: number, q: number) => q - p) as number[];
    const top = v.slice(0, Math.max(1, Math.ceil(v.length / 2)));
    return top.reduce((s, x) => s + x, 0) / top.length;
  };
  return loud(cut, b) - loud(a, cut);
}

export function coach(a: Analysis | null, t: Target): Coaching | null {
  if (!a?.level || !a.rests || !t.text || !t.pace) return null;
  const r = pausesOf(a, t);
  if (!r) return null;
  const syl = r.parts.reduce((s, p) => s + p.syl, 0);
  const [lo, hi] = talkPace(t.pace, syl, r.marks.length);
  if (syl / r.parts.reduce((s, p) => s + p.talk, 0) > hi * PARTIAL) return { parts: [], fix: null, hums: [] };
  const hums = a.hums ? realHums(a.hums, r) : [];
  const parts = r.parts.map((p): CoachPart => {
    // 구절 안에 낀 군말은 말한 시간에서 뺀다
    const hum = hums.filter(([s, e]) => s >= p.start - 0.05 && e <= p.end + 0.05).reduce((s, [x, y]) => s + y - x, 0);
    const talk = Math.max(0.1, p.talk - hum);
    const pace = p.syl / talk;
    const goal: [number, number] = [p.syl / hi, p.syl / lo + FINAL_S];
    return {
      ...p,
      talk,
      pace,
      speed: p.syl < MIN_SYL ? null : talk < goal[0] * 0.9 ? "fast" : talk > goal[1] * 1.15 ? "slow" : "ok",
      goal,
      tail: /[.!?…]["'”’]*$/.test(p.text) ? tailOf(a.level!, p.start, p.end) : null,
      skipped: p.to - p.from,
    };
  });

  // 가장 크게 벗어난 것 하나. 셋을 한 번에 고치라고 하면 아무것도 못 고친다.
  let fix: Coaching["fix"] = null;
  let worst = 0;
  const offer = (kind: FixKind, at: number, w: number) => {
    if (w > worst) {
      worst = w;
      fix = { kind, at };
    }
  };
  parts.forEach((p, i) => {
    if (p.speed === "fast") offer("fast", i, p.goal[0] / p.talk - 1);
    if (p.speed === "slow") offer("slow", i, p.talk / p.goal[1] - 1);
    if (p.skipped > 0) offer("pause", i, 0.14 + 0.05 * p.skipped);
    if (p.tail !== null && p.tail < TAIL_WEAK_DB) offer("tail", i, 0.1 + (TAIL_WEAK_DB - p.tail) * 0.03);
  });
  return { parts, fix, hums };
}

/** 다른 테이크에서 같은 구절을 찾는다. 그때는 더 잘게 쉬었어도 시작과 끝이 맞으면 이어 붙인다 */
export function samePart(c: Coaching | null, p: CoachPart): { start: number; end: number; talk: number } | null {
  const a = c?.parts.findIndex((q) => q.from === p.from) ?? -1;
  const b = c?.parts.findIndex((q) => q.to === p.to) ?? -1;
  if (!c || a < 0 || b < a) return null;
  return { start: c.parts[a].start, end: c.parts[b].end, talk: c.parts.slice(a, b + 1).reduce((s, q) => s + q.talk, 0) };
}

export type DrillResult = { ok: boolean; seconds: number; tail: number | null; hits: number; marks: number };

/** 한 구절만 다시 읽은 것 — 그 구절의 목표 하나만 본다. 소리가 거의 없으면 null */
export function judgeDrill(a: Analysis, p: CoachPart, kind: FixKind): DrillResult | null {
  if (a.span < 0.4 || !a.level) return null;
  const talk = a.span - (a.rests ?? []).reduce((s, [x, y]) => s + y - x, 0);
  const tail = tailOf(a.level, 0, a.span);
  const r = kind === "pause" ? alignPauses(p.text, a.rests ?? [], a.span) : null;
  // 구절을 절반만 읽고 "목표 달성"이 되면 안 된다 — 목표보다 한참 짧으면 다 안 읽은 것이다.
  const whole = talk >= p.goal[0] * 0.7;
  const ok =
    whole &&
    (kind === "pause"
      ? r !== null && r.hits === r.marks.length
      : kind === "tail"
        ? tail !== null && tail >= TAIL_WEAK_DB
        : talk >= p.goal[0] * 0.93 && talk <= p.goal[1] * 1.1);
  return { ok, seconds: talk, tail, hits: r?.hits ?? 0, marks: p.skipped };
}
