/**
 * 음감 챌린지 — 듣고 탭만 하는 게임. 마이크·로그인 없음.
 *
 * 난이도 원칙 (11/12 정함):
 *  - 처음이 너무 쉽지도, 갈수록 너무 어렵지도 않게. 정답률이 70% 근처에 머물게 "2번 맞히면 한 칸 어렵게,
 *    1번 틀리면 한 칸 쉽게"(2-down-1-up)로 사람마다 맞춘다.
 *  - 재능러만 돋보이지 않게. 어려운 문제 가산점은 반음의 1/3(33센트)에서 멈추고, 칸은 그 뒤로도 미세해져서
 *    누구나 자기 한계 근처에서 판이 끝난다. 점수 차이는 속도·콤보에서 난다 — 연습하면 느는 것. 재능은 칭호로 드러난다.
 *  - 기준음 없는 음 이름 맞히기(진짜 절대음감)는 타고나는 거라 뺐다. 이름 문제는 늘 "도"를 먼저 들려준다.
 *
 * 문제는 판마다 정하는 시드(seed)로 뽑는다. 도전장 링크는 시드를 실어 보내서 친구가 같은 순서의 문제를 받는다
 * (난이도는 그 사람 실력에 따라 따로 움직인다). "다시"는 매번 새 시드.
 *
 * 숫자는 전부 EAR_DEFAULTS 한 곳에 있다. /ear?tune=1 에서 바꿔 볼 수 있다(기기에만 저장).
 */

/** 기본 4종(늘 나옴) */
export type BaseType = "high" | "same" | "contour" | "name";
/**
 * 릴스에서 보여 준 문제들(12/20) — 가끔만 섞인다(extraRate). 로그는 종류 첫 글자로 남기므로 첫 글자가 겹치면 안 된다.
 *  judge  🎹 다음 🎤 목소리 — 낮아? 정확해? 높아? (심사위원 편)
 *  tune   다섯 음 멜로디 중 음 나간 음 찾기, 없을 수도 (조율 편)
 *  poly   동시에 몇 개 울렸어? (계이름 편 화음)
 *  melody '도' 다음 두 음 계이름 (계이름 편)
 * 기준음 없는 절대음감 문제는 여전히 뺀다(재능 판정이 된다).
 */
export type ExtraType = "judge" | "tune" | "poly" | "melody";
export type QType = BaseType | ExtraType;
const BASE_TYPES: BaseType[] = ["high", "same", "contour", "name"];
const EXTRA_TYPES: ExtraType[] = ["judge", "tune", "poly", "melody"];
/** 센트 차이가 진짜로 있는 종류 — 칭호(finest)와 "아까워요" 문구에 쓴다 */
export function pitched(q: Pick<Question, "type" | "answer">): boolean {
  if (q.type === "name" || q.type === "poly" || q.type === "melody") return false;
  // 함정(정확해요 · 없음)은 차이가 0이라 귀 크기를 재지 못한다
  if (q.type === "judge") return q.answer !== "ok";
  if (q.type === "tune") return q.answer !== "none";
  return true;
}

export type EarConfig = {
  /** 칸마다 두 음의 차이(센트). 0칸이 가장 쉽다. 마지막 칸이 가장 어렵다. */
  cents: number[];
  /** 어려운 칸 가산점은 이 칸에서 멈춘다. 그 뒤 칸은 판을 끝내는 역할만 한다(재능러도 자기 한계에서 끝나게) */
  bonusCapLevel: number;
  /** 시작 칸 */
  startLevel: number;
  /** 이 문제 수가 지나면 그 종류가 섞이기 시작한다 */
  unlock: Record<QType, number>;
  /** 열린 릴스 종류가 기본 문제 자리를 대신할 확률 — 작게(양념) */
  extraRate: number;
  /** 소리가 끝난 뒤 답할 시간(초) — 처음 / 가장 짧을 때 / 이 문제 수에 걸쳐 줄어든다 */
  timeStart: number;
  timeMin: number;
  timeRampQs: number;
  lives: number;
  /** 이 콤보마다 목숨 하나 회복 */
  lifeEvery: number;
  /** 이 콤보부터 피버(점수 ×2) */
  feverAt: number;
  /** 어려운 칸 가산점 상한 — 가장 어려운 칸도 쉬운 칸의 이 배수까지만 */
  levelBonusMax: number;
  /** 빨리 누르면 더 주는 몫 — 즉답이면 +이만큼(비율) */
  speedBonus: number;
  /** 한 음 길이·음 사이 쉼(초) */
  toneS: number;
  gapS: number;
};

export const EAR_DEFAULTS: EarConfig = {
  // 400(장3도)에서 시작 — 누구나 들리지만 생각은 해야 한다.
  // 33(반음의 1/3) 뒤 칸들은 점수를 더 주지 않는다. 거기서 멈추면 귀 좋은 사람은 끝없이 버텨서
  // 보통 사람의 9배 점수가 났다(시뮬레이션). 계속 미세해지면 누구나 자기 한계 근처(정답률 ~75%)에서 판이 끝난다.
  cents: [400, 300, 200, 150, 100, 75, 60, 50, 40, 33, 25, 20, 15, 10],
  bonusCapLevel: 9,
  startLevel: 0,
  unlock: { high: 0, same: 5, contour: 10, name: 18, judge: 7, tune: 13, poly: 15, melody: 22 },
  extraRate: 0.2,
  timeStart: 5,
  timeMin: 2.6,
  timeRampQs: 40,
  lives: 3,
  lifeEvery: 10,
  feverAt: 6,
  levelBonusMax: 1.6,
  speedBonus: 0.5,
  toneS: 0.5,
  gapS: 0.18,
};

const TUNE_KEY = "mimic.ear.tune";

export function loadConfig(): EarConfig {
  try {
    const raw = localStorage.getItem(TUNE_KEY);
    if (!raw) return EAR_DEFAULTS;
    return sanitize({ ...EAR_DEFAULTS, ...JSON.parse(raw) });
  } catch {
    return EAR_DEFAULTS;
  }
}

export function saveConfig(c: Partial<EarConfig> | null): void {
  try {
    if (!c) localStorage.removeItem(TUNE_KEY);
    else localStorage.setItem(TUNE_KEY, JSON.stringify(c));
  } catch {}
}

function sanitize(c: EarConfig): EarConfig {
  const cents = Array.isArray(c.cents) && c.cents.length >= 2 ? c.cents.map((x) => Math.max(5, Number(x) || 100)) : EAR_DEFAULTS.cents;
  return {
    ...c,
    cents,
    startLevel: clamp(Math.round(Number(c.startLevel) || 0), 0, cents.length - 1),
    bonusCapLevel: clamp(Math.round(Number(c.bonusCapLevel) || cents.length - 1), 1, cents.length - 1),
    unlock: { ...EAR_DEFAULTS.unlock, ...(c.unlock ?? {}) },
    extraRate: clamp(Number.isFinite(Number(c.extraRate)) ? Number(c.extraRate) : EAR_DEFAULTS.extraRate, 0, 1),
  };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/* --- 시드 난수 ------------------------------------------------------------ */

/** mulberry32 — 시드 하나로 같은 수열. 도전장 친구가 같은 문제를 받게 한다. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}

/* --- 문제 ----------------------------------------------------------------- */

/** 들려줄 음 — MIDI 번호(소수 = 센트). */
export type Tone = number;

export type Choice = { id: string; ko: string; en: string; emoji?: string };

export type Question = {
  index: number;
  type: QType;
  level: number;
  cents: number;
  /** 들려줄 순서. ref 가 있으면 먼저 "기준음 도" */
  tones: Tone[];
  ref?: Tone;
  /** tones 를 한꺼번에(화음) */
  chord?: boolean;
  /** tones 중 이 번째는 사람 목소리로 */
  voiceAt?: number;
  choices: Choice[];
  answer: string;
};

/** 도레미 — C 장조 음계. 반음 위치 */
const SCALE = [
  { st: 0, ko: "도", en: "C" },
  { st: 2, ko: "레", en: "D" },
  { st: 4, ko: "미", en: "E" },
  { st: 5, ko: "파", en: "F" },
  { st: 7, ko: "솔", en: "G" },
  { st: 9, ko: "라", en: "A" },
  { st: 11, ko: "시", en: "B" },
  { st: 12, ko: "높은 도", en: "High C" },
];

const C4 = 60;

/** 소리 한 칸 — 같이 울릴 음들, 목소리인지, 화면 점에 쓸 글자 */
export type Step = { m: Tone[]; voice?: boolean; label: [string, string] };

export function stepsOf(q: Question): Step[] {
  const out: Step[] = [];
  if (q.ref !== undefined) out.push({ m: [q.ref], label: ["도", "C"] });
  if (q.chord) {
    out.push({ m: q.tones, label: ["?", "?"] });
    return out;
  }
  q.tones.forEach((m, i) => {
    if (q.voiceAt === i) out.push({ m: [m], voice: true, label: ["🎤", "🎤"] });
    else if (q.type === "judge") out.push({ m: [m], label: ["🎹", "🎹"] });
    else out.push({ m: [m], label: q.ref !== undefined ? ["?", "?"] : [String(i + 1), String(i + 1)] });
  });
  return out;
}

/**
 * index 번째 문제. 종류·기본 음은 시드에서(index 마다 따로 뽑아서 같은 시드면 같은 순서),
 * 차이는 지금 칸(level)에서.
 */
export function makeQuestion(seed: number, index: number, level: number, cfg: EarConfig): Question {
  const r = rng(seed * 7919 + index * 104729);
  const lv0 = clamp(level, 0, cfg.cents.length - 1);
  // 릴스 종류는 따로 굴린 난수로만 정한다 — 기본 문제의 수열(r)은 그대로라 예전 시드와 같은 문제가 나온다.
  const rx = rng(seed * 31337 + index * 7907 + 11);
  const extras = EXTRA_TYPES.filter((k) => index >= (cfg.unlock[k] ?? Infinity));
  if (extras.length && rx() < cfg.extraRate) {
    // 막 열린 종류가 먼저 — "새 문제다"를 느끼게
    const fresh = extras.filter((k) => index - cfg.unlock[k] < 6);
    const pool = fresh.length && rx() < 0.6 ? fresh : extras;
    return makeExtra(pool[Math.floor(rx() * pool.length)], index, lv0, cfg, rx);
  }
  const open = BASE_TYPES.filter((k) => index >= cfg.unlock[k]);
  // 막 열린 종류는 조금 더 자주 — 새 문제가 나왔다는 걸 느끼게.
  const fresh = open.filter((k) => index - cfg.unlock[k] < 4 && cfg.unlock[k] > 0);
  const pool = fresh.length && r() < 0.5 ? fresh : open;
  const type = pool[Math.floor(r() * pool.length)] ?? "high";
  const lv = clamp(level, 0, cfg.cents.length - 1);
  const cents = cfg.cents[lv];
  const d = cents / 100; // 반음 단위
  const base = 50 + r() * 18; // 대략 레(D3)~라(A4) — 너무 높거나 낮으면 귀가 아프거나 안 들린다

  if (type === "high") {
    const firstHigher = r() < 0.5;
    const a = base;
    const b = firstHigher ? base - d : base + d;
    return {
      index,
      type,
      level: lv,
      cents,
      tones: [a, b],
      choices: [
        { id: "1", ko: "첫 번째", en: "First", emoji: "1️⃣" },
        { id: "2", ko: "두 번째", en: "Second", emoji: "2️⃣" },
      ],
      answer: firstHigher ? "1" : "2",
    };
  }

  if (type === "same") {
    const same = r() < 0.45;
    const up = r() < 0.5;
    return {
      index,
      type,
      level: lv,
      cents,
      tones: [base, same ? base : base + (up ? d : -d)],
      choices: [
        { id: "same", ko: "같아요", en: "Same", emoji: "🟰" },
        { id: "diff", ko: "달라요", en: "Different", emoji: "↕️" },
      ],
      answer: same ? "same" : "diff",
    };
  }

  if (type === "contour") {
    // 세 음 — 쭉 올라감 / 쭉 내려감 / 꺾임(올랐다 내려감·내렸다 올라감). 칸 차이를 조금 넉넉히(×1.3).
    const s = d * 1.3;
    const kind = Math.floor(r() * 3);
    const bend = r() < 0.5 ? 1 : -1;
    const tones =
      kind === 0 ? [base - s, base, base + s] : kind === 1 ? [base + s, base, base - s] : [base, base + bend * s, base];
    return {
      index,
      type,
      level: lv,
      cents,
      tones,
      choices: [
        { id: "up", ko: "올라가요", en: "Going up", emoji: "📈" },
        { id: "down", ko: "내려가요", en: "Going down", emoji: "📉" },
        { id: "bend", ko: "꺾여요", en: "Turns", emoji: "〰️" },
      ],
      answer: kind === 0 ? "up" : kind === 1 ? "down" : "bend",
    };
  }

  // name — "도"를 먼저 들려주고 이 음은 뭘까. 쉬운 칸일수록 보기들이 서로 멀다.
  const target = 1 + Math.floor(r() * (SCALE.length - 1)); // 도 자체는 안 낸다(기준음이니까)
  const minGap = lv < 3 ? 3 : lv < 6 ? 2 : 1;
  const others = SCALE.map((_, i) => i).filter((i) => i !== target && Math.abs(i - target) >= minGap);
  shuffle(others, r);
  const picks = [target, ...others.slice(0, 2)].sort((a, b) => a - b);
  // 어려운 칸에선 바로 옆 음을 꼭 넣는다 — "레랑 미가 헷갈린다"가 이 문제의 재미다.
  if (minGap === 1 && !picks.some((i) => Math.abs(i - target) === 1)) {
    const near = target + (target + 1 < SCALE.length ? 1 : -1);
    picks[picks.findIndex((i) => i !== target)] = near;
    picks.sort((a, b) => a - b);
  }
  return {
    index,
    type: "name",
    level: lv,
    cents,
    ref: C4,
    tones: [C4 + SCALE[target].st],
    choices: picks.map((i) => ({ id: String(i), ko: SCALE[i].ko, en: SCALE[i].en })),
    answer: String(target),
  };
}

function makeExtra(type: ExtraType, index: number, lv: number, cfg: EarConfig, r: () => number): Question {
  const levelCents = cfg.cents[lv];

  if (type === "judge") {
    // 피아노 다음 목소리. 음색이 달라서 같은 차이도 더 어렵다 → ×1.25. 온음보다 크게 틀리면 "음치"지 판정 문제가 아니라 200 에서 멈춘다.
    const cents = Math.round(Math.min(200, levelCents * 1.25));
    const roll = r();
    const ans = roll < 0.3 ? "ok" : roll < 0.65 ? "low" : "high";
    const base = 55 + r() * 10;
    const sung = base + (ans === "low" ? -cents / 100 : ans === "high" ? cents / 100 : 0);
    return {
      index,
      type,
      level: lv,
      cents,
      tones: [base, sung],
      voiceAt: 1,
      choices: [
        { id: "low", ko: "낮아요", en: "Flat", emoji: "⬇️" },
        { id: "ok", ko: "정확해요", en: "In tune", emoji: "🎯" },
        { id: "high", ko: "높아요", en: "Sharp", emoji: "⬆️" },
      ],
      answer: ans,
    };
  }

  if (type === "tune") {
    // 다섯 음 도레미 멜로디 중 한 음이 나갔다(위·아래). 15%는 다 정확한 함정.
    // 반음보다 크게 나가면 다른 음계 음에 딱 맞아 "정확하게" 들릴 수 있다 → 100 에서 멈춘다.
    const cents = Math.round(Math.min(100, levelCents * 1.3));
    const MELS = [
      [0, 1, 2, 3, 4],
      [4, 3, 2, 1, 0],
      [0, 2, 4, 2, 0],
      [2, 3, 4, 5, 6],
      [7, 6, 5, 4, 3],
      [0, 1, 2, 1, 0],
      [4, 5, 6, 7, 6],
      [4, 2, 0, 2, 4],
    ];
    const mel = MELS[Math.floor(r() * MELS.length)];
    const trap = r() < 0.15;
    const off = trap ? -1 : Math.floor(r() * mel.length);
    const dir = r() < 0.5 ? -1 : 1;
    const shift = Math.floor(r() * 5) - 2; // 조를 조금씩 옮긴다(늘 같은 도레미가 아니게)
    const tones = mel.map((i, k) => C4 + shift + SCALE[i].st + (k === off ? (dir * cents) / 100 : 0));
    return {
      index,
      type,
      level: lv,
      cents,
      tones,
      choices: [
        ...mel.map((_, k) => ({ id: String(k + 1), ko: `${k + 1}번`, en: `#${k + 1}` })),
        { id: "none", ko: "없음", en: "None", emoji: "🙆" },
      ],
      answer: trap ? "none" : String(off + 1),
    };
  }

  if (type === "poly") {
    // 화음 — 쉬운 칸은 2·3개, 어려운 칸부터 4개도. 음은 도레미 위에서 3도씩 쌓아 어울리게.
    const n = lv < 4 ? 2 + Math.floor(r() * 2) : 2 + Math.floor(r() * 3);
    const root = Math.floor(r() * 5); // 도~솔
    const steps = Array.from({ length: n }, (_, k) => root + k * 2);
    const tones = steps.map((s) => C4 - 5 + Math.floor(s / 7) * 12 + SCALE[s % 7].st);
    return {
      index,
      type,
      level: lv,
      cents: levelCents,
      tones,
      chord: true,
      choices: [
        { id: "2", ko: "2개", en: "2" },
        { id: "3", ko: "3개", en: "3" },
        { id: "4", ko: "4개", en: "4" },
      ],
      answer: String(n),
    };
  }

  // melody — '도' 다음 두 음. 보기 셋 = 정답 + 한 음만 다른 것 둘. 쉬운 칸은 두 칸 떨어진 음으로 바꾼다.
  const pickIdx = () => 1 + Math.floor(r() * 6); // 레~시
  const ans = [pickIdx(), pickIdx()];
  const gap = lv < 4 ? 2 : 1;
  const key = (m: number[]) => m.join("-");
  const opts = new Map<string, number[]>([[key(ans), ans]]);
  for (let guard = 0; opts.size < 3 && guard < 40; guard += 1) {
    const at = Math.floor(r() * 2);
    const sign = r() < 0.5 ? -1 : 1;
    const alt = [...ans];
    alt[at] = ans[at] + sign * gap;
    if (alt[at] < 1 || alt[at] > 7) continue;
    opts.set(key(alt), alt);
  }
  const list = [...opts.values()];
  shuffle(list, r);
  const nm = (m: number[], en: boolean) => m.map((i) => (en ? SCALE[i].en : SCALE[i].ko === "높은 도" ? "높은도" : SCALE[i].ko)).join(" · ");
  return {
    index,
    type: "melody",
    level: lv,
    cents: levelCents,
    ref: C4,
    tones: ans.map((i) => C4 + SCALE[i].st),
    choices: list.map((m) => ({ id: key(m), ko: nm(m, false), en: nm(m, true) })),
    answer: key(ans),
  };
}

function shuffle<T>(a: T[], r: () => number): void {
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/* --- 진행 · 점수 ---------------------------------------------------------- */

export type Run = {
  seed: number;
  index: number;
  level: number;
  /** 지금 칸에서 연속으로 맞힌 수(2개면 한 칸 올림) */
  streakAtLevel: number;
  combo: number;
  bestCombo: number;
  lives: number;
  score: number;
  correct: number;
  /** 맞힌 문제 중 가장 작은 차이(센트) — 이름 문제는 빼고 */
  finest: number | null;
  /** 맞힌 문제 중 가장 높은 칸 */
  topLevel: number;
  /** 기록 — 문제마다 [종류 첫 글자, 칸, 맞음 1/0, 반응 ms] */
  log: [string, number, number, number][];
};

export function newRun(seed: number, cfg: EarConfig): Run {
  return {
    seed,
    index: 0,
    level: cfg.startLevel,
    streakAtLevel: 0,
    combo: 0,
    bestCombo: 0,
    lives: cfg.lives,
    score: 0,
    correct: 0,
    finest: null,
    topLevel: -1,
    log: [],
  };
}

export function fever(run: Run, cfg: EarConfig): boolean {
  return run.combo >= cfg.feverAt;
}

/** 이 문제에 주는 시간(초) — 문제가 쌓일수록 조금씩 짧아진다. */
export function timeFor(index: number, cfg: EarConfig): number {
  const k = clamp(index / Math.max(1, cfg.timeRampQs), 0, 1);
  return cfg.timeStart + (cfg.timeMin - cfg.timeStart) * k;
}

export type Outcome = {
  run: Run;
  ok: boolean;
  points: number;
  lifeBack: boolean;
  levelUp: boolean;
  feverOn: boolean;
};

/** 답 하나를 반영한다. ms = 소리가 끝나고 누르기까지(시간 초과면 null). */
export function answer(run: Run, q: Question, pick: string | null, ms: number | null, cfg: EarConfig): Outcome {
  const ok = pick !== null && pick === q.answer;
  const next: Run = { ...run, index: run.index + 1, log: [...run.log, [q.type[0], q.level, ok ? 1 : 0, ms ?? -1]] };
  let points = 0;
  let lifeBack = false;
  let levelUp = false;
  const wasFever = fever(run, cfg);
  if (ok) {
    next.correct += 1;
    next.combo += 1;
    next.bestCombo = Math.max(next.bestCombo, next.combo);
    next.topLevel = Math.max(next.topLevel, q.level);
    if (pitched(q)) next.finest = next.finest === null ? q.cents : Math.min(next.finest, q.cents);
    const top = cfg.cents.length - 1;
    const levelMult = 1 + (cfg.levelBonusMax - 1) * Math.min(1, q.level / cfg.bonusCapLevel);
    const limit = timeFor(run.index, cfg) * 1000;
    const quick = ms === null ? 0 : clamp(1 - ms / limit, 0, 1);
    const speedMult = 1 + cfg.speedBonus * quick;
    points = Math.round(100 * levelMult * speedMult * (fever(next, cfg) ? 2 : 1));
    next.score += points;
    // 2번 연속이면 한 칸 어렵게
    next.streakAtLevel += 1;
    if (next.streakAtLevel >= 2 && next.level < top) {
      next.level += 1;
      next.streakAtLevel = 0;
      levelUp = true;
    }
    if (next.combo % cfg.lifeEvery === 0 && next.lives < cfg.lives) {
      next.lives += 1;
      lifeBack = true;
    }
  } else {
    next.combo = 0;
    next.lives -= 1;
    next.streakAtLevel = 0;
    next.level = Math.max(0, next.level - 1);
  }
  return { run: next, ok, points, lifeBack, levelUp, feverOn: !wasFever && fever(next, cfg) };
}

/* --- 칭호 ----------------------------------------------------------------- */

export type Title = { id: string; emoji: string; ko: string; en: string; subKo: string; subEn: string };

/**
 * 귀 칭호 — 맞혀 본 가장 작은 차이로. 연습하면 올라가는 사다리다(재능 판정이 아니라 "지금 내 귀").
 * 12/18 개편: 20·30대가 스토리에 올려도 안 민망하게 — 유치한 자랑("절대음감") 대신 음악 하는 사람들의
 * 실제 자리(코노 → 밴드부 → 세션 → 엔지니어)로 오르는 담백한 농담. id 는 랭킹 표에 저장돼 있어 그대로 둔다.
 */
export const TITLES: (Title & { maxCents: number })[] = [
  { id: "t0", maxCents: Infinity, emoji: "🔇", ko: "음소거 모드", en: "Muted", subKo: "귀가 아직 출근 전", subEn: "Ears haven't clocked in yet" },
  { id: "t1", maxCents: 300, emoji: "🎧", ko: "에어팟 한쪽", en: "One AirPod In", subKo: "큰 차이는 구분함", subEn: "Hears the big gaps" },
  { id: "t2", maxCents: 150, emoji: "🎤", ko: "코노 고인물", en: "Karaoke Regular", subKo: "도랑 레 정도는 거뜬", subEn: "Whole steps, easy" },
  { id: "t3", maxCents: 100, emoji: "🎸", ko: "밴드부 출신", en: "Ex-Band Kid", subKo: "반음까지 들림", subEn: "Hears a half step" },
  { id: "t4", maxCents: 60, emoji: "🎛️", ko: "인디밴드 세션", en: "Session Player", subKo: "반음보다 작은 것도 들림", subEn: "Hears below a half step" },
  { id: "t5", maxCents: 40, emoji: "🎚️", ko: "녹음실 엔지니어", en: "Studio Engineer", subKo: "피치 나간 거 바로 앎", subEn: "Spots off-pitch instantly" },
  { id: "t6", maxCents: 33, emoji: "📡", ko: "인간 튜너", en: "Human Tuner", subKo: "반음의 1/3까지 들림", subEn: "Hears a third of a half step" },
  { id: "t7", maxCents: 15, emoji: "💿", ko: "골든 이어", en: "Golden Ears", subKo: "반음의 1/7 · 장비급", subEn: "1/7 of a half step · studio-grade" },
];

export function titleFor(finest: number | null): Title {
  let t: Title = TITLES[0];
  if (finest === null) return t;
  for (const x of TITLES) if (finest <= x.maxCents) t = x;
  return t;
}

export function titleById(id: string | null | undefined): Title | null {
  return TITLES.find((x) => x.id === id) ?? null;
}

/** 센트를 사람 말로 */
export function centsLabel(c: number, lang: "ko" | "en"): string {
  if (c >= 400) return lang === "ko" ? "장3도(도-미)" : "a major third";
  if (c >= 300) return lang === "ko" ? "단3도" : "a minor third";
  if (c >= 200) return lang === "ko" ? "온음(도-레)" : "a whole step";
  if (c >= 150) return lang === "ko" ? "반음 1.5개" : "1.5 half steps";
  if (c >= 100) return lang === "ko" ? "반음(도-도#)" : "a half step";
  if (c >= 75) return lang === "ko" ? "반음의 3/4" : "3/4 of a half step";
  if (c >= 50) return lang === "ko" ? "반음의 절반" : "half a half step";
  if (c >= 40) return lang === "ko" ? "반음의 2/5" : "2/5 of a half step";
  if (c >= 33) return lang === "ko" ? "반음의 1/3" : "1/3 of a half step";
  if (c >= 25) return lang === "ko" ? "반음의 1/4" : "1/4 of a half step";
  if (c >= 20) return lang === "ko" ? "반음의 1/5" : "1/5 of a half step";
  if (c >= 15) return lang === "ko" ? "반음의 1/7" : "1/7 of a half step";
  return lang === "ko" ? "반음의 1/10" : "1/10 of a half step";
}

/* --- 결과 카드 · 도전장 --------------------------------------------------- */

export type EarCard = { score: number; title: string; combo: number; seed: number; name: string; lang: "ko" | "en" };

export function cardQuery(c: EarCard, from?: string): string {
  const q = new URLSearchParams({ s: String(c.score), t: c.title, c: String(c.combo), d: String(c.seed), l: c.lang });
  if (c.name) q.set("n", c.name.slice(0, 16));
  if (from) q.set("f", from);
  return q.toString();
}

export function readCard(q: URLSearchParams): EarCard | null {
  const score = Number(q.get("s"));
  const seed = Number(q.get("d"));
  if (!Number.isFinite(score) || score < 0 || score > 10_000_000 || !Number.isInteger(seed) || seed <= 0) return null;
  const t = titleById(q.get("t"));
  return {
    score: Math.round(score),
    title: t?.id ?? TITLES[0].id,
    combo: clamp(Math.round(Number(q.get("c")) || 0), 0, 9999),
    seed,
    name: (q.get("n") ?? "").slice(0, 16),
    lang: q.get("l") === "en" ? "en" : "ko",
  };
}

/* --- 내 기록 (기기) -------------------------------------------------------- */

const STATS_KEY = "mimic.ear.stats";

export type EarStats = { plays: number; best: number; last: number | null; first: number | null; bestTitle: string | null };

export function loadStats(): EarStats {
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY) ?? "null");
    if (s && typeof s.plays === "number") return s;
  } catch {}
  return { plays: 0, best: 0, last: null, first: null, bestTitle: null };
}

/** 한 판을 기록하고 직전 기록(비교용)을 돌려준다. */
export function recordPlay(score: number, title: string): { before: EarStats; after: EarStats } {
  const before = loadStats();
  const rank = (id: string | null) => TITLES.findIndex((x) => x.id === id);
  const after: EarStats = {
    plays: before.plays + 1,
    best: Math.max(before.best, score),
    last: score,
    first: before.first ?? score,
    bestTitle: rank(title) > rank(before.bestTitle) ? title : before.bestTitle,
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(after));
  } catch {}
  return { before, after };
}

/** 노력·성장 칭호 — 점수가 낮아도 자랑할 거리가 있게. */
export function effortBadge(before: EarStats, after: EarStats, lang: "ko" | "en"): string | null {
  const t = (ko: string, en: string) => (lang === "ko" ? ko : en);
  if (before.plays > 0 && before.best > 0 && (after.last ?? 0) > before.best * 1.5) return t("🚀 급성장 — 최고 기록 1.5배", "🚀 Glow-up — 1.5× your best");
  if (after.plays === 10) return t("🐛 연습벌레 — 10판 달성", "🐛 Grinder — 10 runs");
  if (after.plays === 30) return t("🏋️ 귀 헬스 30판", "🏋️ 30 ear workouts");
  if (before.first !== null && after.plays >= 3 && (after.last ?? 0) >= before.first * 2) return t("📈 첫 판보다 2배", "📈 2× your first run");
  return null;
}

/* --- 랭킹 검증 (서버) ------------------------------------------------------ */

/** 이보다 빨리 맞힌 건 사람 손이 아니다(소리가 끝난 뒤부터 잰 반응 시간). */
export const MIN_HUMAN_MS = 60;
export const MAX_LOG = 400;

/**
 * 브라우저가 보낸 문제 기록으로 판을 처음부터 다시 돌린다 — 점수는 믿지 않고 여기서 나온 값만 랭킹에 올린다.
 * 같은 시드면 같은 문제가 나오므로 종류(type)·칸(level)이 실제 진행과 맞는지도 본다.
 * 목숨이 다 떨어진 뒤의 기록은 이어하기(한 번)로만 인정한다. 안 맞으면 null.
 */
export function replayLog(seed: number, log: unknown, cfg: EarConfig = EAR_DEFAULTS): Run | null {
  if (!Number.isInteger(seed) || seed <= 0 || !Array.isArray(log) || log.length === 0 || log.length > MAX_LOG) return null;
  let run = newRun(seed, cfg);
  let continued = false;
  for (const row of log) {
    if (!Array.isArray(row) || row.length !== 4) return null;
    const [ty, lv, ok, ms] = row as unknown[];
    if (typeof ty !== "string" || typeof lv !== "number" || (ok !== 0 && ok !== 1) || typeof ms !== "number") return null;
    if (run.lives <= 0) {
      if (continued) return null;
      continued = true;
      run = { ...run, lives: 1 };
    }
    const q = makeQuestion(seed, run.index, run.level, cfg);
    if (q.type[0] !== ty || q.level !== lv) return null;
    if (ok === 1 && ms < MIN_HUMAN_MS) return null;
    if (ok === 0 && ms !== -1 && ms < 0) return null;
    const pick = ok === 1 ? q.answer : ms === -1 ? null : `~${q.answer}`;
    run = answer(run, q, pick, ms === -1 ? null : ms, cfg).run;
  }
  return run;
}
