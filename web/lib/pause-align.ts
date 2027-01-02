/**
 * 쉼 자리 맞추기 — 대본의 "/"(쉼)·빈 줄(단락)마다 실제로 쉬었는지 짚는다.
 *
 * 예전엔 "쉼 5곳인데 3번 쉬었어요"처럼 개수만 셌다. 어디를 말하는지 몰라 애매하다는 의견이 많았다(1/3).
 * 지금은 녹음의 조용한 구간(rests)을 대본 구절과 줄 세운다: 쉼과 쉼 사이에 말한 시간이 그 구절의
 * 음절 수와 맞아야 그 자리다. 받아쓰기 없이 브라우저에서만 돈다(비용 0).
 */

/** 이만큼은 조용해야 쉰 것으로 친다(초) — 화면 안내 문구와 같은 숫자. */
export const REST_MIN_S = 0.3;
/** 이보다 짧으면 그냥 단어 사이 틈 */
const SHORT_MIN_S = 0.16;
/** 대본에 없는 자리에서 이만큼 넘게 멈추면 "끊겼다"고 말한다 */
const EXTRA_MIN_S = 0.4;

export type MarkResult = {
  /** 이 어절 뒤의 쉼(0부터, script-match 의 scriptWords 와 같은 번호) */
  after: number;
  /** 쉼 앞뒤 말 — "어디"를 말해 주려고 */
  before: string;
  next: string;
  paragraph: boolean;
  /** hit 잘 쉼 · short 너무 짧음 · miss 안 쉼 */
  status: "hit" | "short" | "miss";
  seconds: number;
};
export type ExtraRest = { after: number; before: string; next: string; seconds: number };
/** 쉬지 않고 이어 읽은 한 덩어리 — 쉼을 빼먹었으면 구절 여러 개가 한 덩어리다 */
export type Part = {
  /** 대본 그대로(문장부호 포함). 구절이 여럿이면 " / " 로 잇는다 */
  text: string;
  syl: number;
  /** 첫 소리부터 잰 초 */
  start: number;
  end: number;
  /** 중간에 멈춘 시간을 뺀, 실제로 말한 시간 */
  talk: number;
  /** 대본 구절 번호 [처음, 끝] — 테이크끼리 같은 구절을 찾을 때 */
  from: number;
  to: number;
};
export type PauseReport = {
  parts: Part[]; 
  marks: MarkResult[]; extras: ExtraRest[]; hits: number };

type Word = { raw: string; text: string; syl: number; punct: boolean; /** 화면(ScriptText)의 어절 번호 — "*최고*지?"는 두 칸으로 센다 */ id: number };
type Phrase = { words: Word[]; syl: number; first: number; paragraphAfter: boolean };

const sylCount = (s: string) => (s.match(/[가-힣]/g) ?? []).length;

function phrasesOf(text: string): { phrases: Phrase[]; words: Word[] } {
  const phrases: Phrase[] = [];
  const words: Word[] = [];
  let id = -1;
  const paras = text.split(/\n\s*\n/);
  for (const para of paras) {
    for (const chunk of para.split("/")) {
      const ws = chunk
        .split(/\s+/)
        .filter((w) => /[가-힣0-9]/.test(w))
        .map((w) => {
          id += w.split("*").filter((x) => /[가-힣0-9]/.test(x)).length;
          return { raw: w.replace(/\*/g, ""), text: w.replace(/[.,!?…·"'“”‘’*]/g, ""), syl: sylCount(w), punct: /[.,!?…]["'”’*]*$/.test(w), id };
        });
      if (!ws.length) continue;
      phrases.push({ words: ws, syl: Math.max(1, ws.reduce((s, w) => s + w.syl, 0)), first: words.length, paragraphAfter: false });
      words.push(...ws);
    }
    if (phrases.length) phrases[phrases.length - 1].paragraphAfter = true;
  }
  return { phrases, words };
}

/**
 * rests: 처음 소리부터 잰 조용한 구간 [시작, 끝](초). span: 처음~마지막 소리(초).
 * 대본을 끝까지 읽지 않았거나 전혀 다른 말이면 자리를 못 짚는다 — null.
 */
/** 대본에 원래 있는 짧은 말("열!", "그때")과 겹치는 소리를 뺀 군말 */
export function realHums(hums: [number, number][], r: PauseReport): [number, number][] {
  return hums.filter(([s, e]) => !r.parts.some((p) => Math.abs(p.start - s) < 0.06 && Math.abs(p.end - e) < 0.06));
}

export function alignPauses(text: string, rests: [number, number][], span: number): PauseReport | null {
  const { phrases, words } = phrasesOf(text);
  const M = phrases.length - 1;
  if (M < 1 || span <= 0.5) return null;
  const total = phrases.reduce((s, p) => s + p.syl, 0);
  const R = rests.filter(([a, b]) => b - a >= SHORT_MIN_S);
  const len = (g: number) => R[g][1] - R[g][0];
  const spoken = span - R.reduce((s, [a, b]) => s + b - a, 0);
  const rate = spoken / total;
  // 말한 시간으로 잰 한 음절 — 사람이 대본을 다 읽었다면 이 안에 든다.
  if (rate < 0.08 || rate > 0.4) return null;

  // 칸 0 = 녹음 시작, 1..M = 쉼 표시, M+1 = 끝. 쉼 0 = 시작, 1..G = R, G+1 = 끝.
  const G = R.length;
  const cumSyl = [0];
  for (const p of phrases) cumSyl.push(cumSyl[cumSyl.length - 1] + p.syl);
  const starts = (g: number) => (g > G ? span : R[g - 1][0]);
  const ends = (g: number) => (g === 0 ? 0 : R[g - 1][1]);
  const cumRest = [0];
  const cumSkip = [0];
  for (let g = 0; g < G; g += 1) {
    cumRest.push(cumRest[g] + len(g));
    // 긴 쉼일수록 그냥 지나치기 아깝다
    cumSkip.push(cumSkip[g] + 0.15 + 2.5 * Math.min(1, Math.max(0, len(g) - SHORT_MIN_S)));
  }
  const MISS = 1.1;
  const W = G + 2;
  const cost = new Float64Array((M + 2) * W).fill(Infinity);
  const from = new Int32Array((M + 2) * W).fill(-1);
  cost[0] = 0;
  for (let j = 1; j <= M + 1; j += 1) {
    for (let h = j > M ? G + 1 : 1; h <= (j > M ? G + 1 : G); h += 1) {
      for (let i = 0; i < j; i += 1) {
        for (let g = i === 0 ? 0 : 1; g < (i === 0 ? 1 : h); g += 1) {
          const base = cost[i * W + g];
          if (base === Infinity) continue;
          const syl = cumSyl[j] - cumSyl[i];
          const t = starts(h) - ends(g) - (cumRest[h - 1] - cumRest[g]);
          const off = Math.log(Math.max(0.02, t) / (syl * rate));
          const c = base + (off * off) / (2 * (0.012 + 0.16 / syl)) + MISS * (j - i - 1) + cumSkip[h - 1] - cumSkip[g];
          if (c < cost[j * W + h]) {
            cost[j * W + h] = c;
            from[j * W + h] = i * W + g;
          }
        }
      }
    }
  }
  const at = new Int32Array(M + 2).fill(-1);
  for (let s = (M + 1) * W + G + 1; s >= 0; s = from[s]) at[Math.floor(s / W)] = s % W;
  if (at[0] !== 0) return null;

  const marks: MarkResult[] = [];
  for (let j = 1; j <= M; j += 1) {
    const p = phrases[j - 1];
    const seconds = at[j] > 0 ? len(at[j] - 1) : 0;
    marks.push({
      after: p.words[p.words.length - 1].id,
      before: p.words[p.words.length - 1].text,
      next: phrases[j].words[0].text,
      paragraph: p.paragraphAfter,
      status: seconds >= REST_MIN_S ? "hit" : seconds > 0 ? "short" : "miss",
      seconds,
    });
  }

  // 짝 없는 긴 쉼 — 앞뒤로 짝지어진 자리 사이에서 말한 시간 비율로 어절을 찾는다.
  const extras: ExtraRest[] = [];
  const parts: Part[] = [];
  let i = 0;
  for (let j = 1; j <= M + 1; j += 1) {
    if (at[j] < 0) continue;
    const g0 = at[i];
    const talk = starts(at[j]) - ends(g0) - (cumRest[at[j] - 1] - cumRest[g0]);
    parts.push({
      text: phrases
        .slice(i, j)
        .map((p) => p.words.map((w) => w.raw).join(" "))
        .join(" / "),
      syl: cumSyl[j] - cumSyl[i],
      start: ends(g0),
      end: starts(at[j]),
      talk,
      from: i,
      to: j - 1,
    });
    for (let g = g0 + 1; g < at[j]; g += 1) {
      if (len(g - 1) < EXTRA_MIN_S) continue;
      const said = starts(g) - ends(g0) - (cumRest[g - 1] - cumRest[g0]);
      const want = cumSyl[i] + (said / Math.max(0.02, talk)) * (cumSyl[j] - cumSyl[i]);
      const a = phrases[i].first;
      const b = phrases[j - 1].first + phrases[j - 1].words.length - 1;
      let acc = cumSyl[i];
      let best = -1;
      let bestD = Infinity;
      for (let w = a; w < b; w += 1) {
        acc += words[w].syl;
        // 쉼표·마침표 뒤는 누구나 쉬는 자리다
        const d = Math.abs(acc - want) - (words[w].punct ? 2 : 0);
        if (d < bestD) {
          bestD = d;
          best = w;
        }
      }
      if (best < 0 || words[best].punct) continue;
      // 놓친 쉼 표시 바로 그 자리면 덧붙은 쉼이 아니라 그 표시에서 쉰 것이다.
      const missed = marks.find((m) => m.after === words[best].id && m.status === "miss");
      if (missed) {
        missed.status = "hit";
        missed.seconds = len(g - 1);
        continue;
      }
      extras.push({ after: words[best].id, before: words[best].text, next: words[best + 1].text, seconds: len(g - 1) });
    }
    i = j;
  }
  return { parts, marks, extras, hits: marks.filter((m) => m.status === "hit").length };
}
