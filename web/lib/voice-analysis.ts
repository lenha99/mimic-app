/**
 * 녹음 한 테이크를 브라우저에서 잰다 — 연습실 대본용 (기준 음성이 없다).
 *
 * 재는 것: 말 속도(초당 음절) · 쉼 · 억양 폭(반음) · 문장 끝 처짐 · 음량.
 * 전부 "들어보면 아는 것"을 숫자로 바꾼 것이다. 성우·아나운서 학원에서 가장 자주
 * 듣는 지적이 이 넷이다: 빠르다, 숨을 안 쉰다, 평평하다, 끝이 죽는다.
 *
 * 채점 서버(librosa pyin)와 같은 걸 흉내 내지 않는다. 기준 음성이 없으니 "얼마나
 * 닮았나"는 못 재고, 대신 대본에 적힌 기준(속도 범위·억양 폭)과 견준다.
 *
 * 비용: 12kHz 로 낮춰서 소리 나는 프레임에만 피치를 찾는다. 1분 녹음이 폰에서
 * 1초 안쪽. 중간중간 쉬어서 화면이 굳지 않게 한다.
 */

const RATE = 12_000;
const HOP_S = 0.02;
const WIN = 360; // 30ms @ 12kHz — 70Hz 두 주기
const F0_MIN = 70;
const F0_MAX = 420;
/** 이보다 긴 침묵을 "쉼"으로 센다. 단어 사이 틈(0.1~0.2초)은 쉼이 아니다. */
const PAUSE_S = 0.3;
/** 말소리 본체보다 이만큼 작으면 숨소리·잔향으로 본다(쉼 자리 찾기에서만) */
const BREATH_DB = 24;
/** 문장 경계로 볼 침묵. 끝 처짐은 문장마다 잰다. */
const SENTENCE_GAP_S = 0.45;

export type Analysis = {
  /** 녹음 전체 길이(초) */
  duration: number;
  /** 처음 소리 ~ 마지막 소리(초) */
  span: number;
  /** 초당 음절. 음절 수를 모르면 null */
  pace: number | null;
  pauses: number;
  longestPause: number;
  /** 억양 폭(반음, 10~90%). 유성음이 너무 적으면 null */
  pitchRange: number | null;
  pitchHz: number | null;
  /** 문장 끝 음량 - 문장 본체 음량 (dB, 음수일수록 처짐). 문장이 없으면 null */
  endDrop: number | null;
  /** 소리 덩어리 수 — 끊어 외친 음절에 가깝다(이어 말하면 덜 센다) */
  bursts: number;
  /** 가장 큰 소리 (dBFS) */
  peakDb: number;
  clipped: boolean;
  /** 화면용 파형 — 0~1, 고정 개수 */
  bars: number[];
  /** 화면용 — 쉼 구간 [시작, 끝] (span 기준 0~1) */
  gaps: [number, number][];
  /** 조용한 구간 [시작, 끝] — 처음 소리부터 잰 초. 쉼 자리 맞추기(lib/pause-align)용. 1/3 전 테이크엔 없다 */
  rests?: [number, number][];
  /** 첫 소리가 나는 시각(초) — 녹음에서 구절만 잘라 들려줄 때 */
  lead?: number;
  /** "음…" "어…"처럼 입 모양이 안 변하는 외딴 소리 [시작, 끝] (첫 소리부터 초). 받아쓰기는 이걸 지워 버려서 소리로 찾는다 */
  hums?: [number, number][];
  /** 20ms 마다 음량(dB) — 구절마다 말끝이 죽는지 */
  level?: Int8Array;
};

export async function analyzeBlob(blob: Blob, syllableCount: number | null): Promise<Analysis> {
  const pcm = await decodeMono(blob);
  return analyze(pcm.data, pcm.rate, syllableCount);
}

export async function decodeMono(blob: Blob): Promise<{ data: Float32Array; rate: number }> {
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new Error("no-audio-context");
  const ctx = new Ctor();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const ch0 = buf.getChannelData(0);
    if (buf.numberOfChannels === 1) return { data: ch0, rate: buf.sampleRate };
    const ch1 = buf.getChannelData(1);
    const mix = new Float32Array(ch0.length);
    for (let i = 0; i < mix.length; i += 1) mix[i] = (ch0[i] + ch1[i]) / 2;
    return { data: mix, rate: buf.sampleRate };
  } finally {
    void ctx.close().catch(() => {});
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export async function analyze(
  input: Float32Array,
  rate: number,
  syllableCount: number | null,
): Promise<Analysis> {
  // 1) 12kHz 로 낮춘다 (구간 평균 — 피치 대역 70~420Hz 엔 충분하다).
  const step = Math.max(1, Math.round(rate / RATE));
  const sr = rate / step;
  const n = Math.floor(input.length / step);
  const x = new Float32Array(n);
  let peak = 0;
  let clipCount = 0;
  for (let i = 0, k = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < step; j += 1, k += 1) {
      const v = input[k];
      s += v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a > 0.985) clipCount += 1;
    }
    x[i] = s / step;
  }
  const duration = input.length / rate;

  // 2) 프레임 음량 (dB).
  const hop = Math.max(1, Math.round(sr * HOP_S));
  const frames = Math.max(0, Math.floor((n - WIN) / hop));
  const db = new Float32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let e = 0;
    const o = f * hop;
    for (let j = 0; j < WIN; j += 1) e += x[o + j] * x[o + j];
    db[f] = 10 * Math.log10(e / WIN + 1e-10);
  }

  // 3) 말소리 프레임 — 바닥 소음 위 10dB, 그리고 가장 큰 소리 아래 40dB 안.
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? -100;
  const top = sorted[Math.floor(sorted.length * 0.98)] ?? 0;
  const thr = Math.max(floor + 10, top - 40);
  const speech = new Uint8Array(frames);
  for (let f = 0; f < frames; f += 1) speech[f] = db[f] > thr ? 1 : 0;
  fillShort(speech, 0, Math.round(0.12 / HOP_S)); // 단어 사이 틈은 메운다
  fillShort(speech, 1, Math.round(0.06 / HOP_S)); // 툭 튄 잡음은 지운다

  let first = speech.indexOf(1);
  let last = speech.lastIndexOf(1);
  if (first < 0) {
    first = 0;
    last = -1;
  }
  const span = last >= first ? (last - first + 1) * HOP_S : 0;

  // 4) 쉼 · 문장.
  const gaps: [number, number][] = [];
  const sentences: [number, number][] = [];
  let pauses = 0;
  let longestPause = 0;
  let segStart = first;
  for (let f = first; f <= last; ) {
    if (speech[f]) {
      f += 1;
      continue;
    }
    let g = f;
    while (g <= last && !speech[g]) g += 1;
    const len = (g - f) * HOP_S;
    if (len >= PAUSE_S) {
      pauses += 1;
      longestPause = Math.max(longestPause, len);
      gaps.push([(f - first) / (last - first + 1), (g - first) / (last - first + 1)]);
    }
    if (len >= SENTENCE_GAP_S) {
      sentences.push([segStart, f - 1]);
      segStart = g;
    }
    f = g;
  }
  if (last >= first) sentences.push([segStart, last]);

  const rests = findRests(db, first, last, thr);

  const hums = findHums(x, sr, hop, db, first, last, rests);

  // 5) 피치 (YIN) — 말소리 프레임에서만.
  const tauMin = Math.floor(sr / F0_MAX);
  const tauMax = Math.ceil(sr / F0_MIN);
  const d = new Float32Array(tauMax + 1);
  const cm = new Float32Array(tauMax + 1);
  const f0: number[] = [];
  for (let f = first; f <= last; f += 1) {
    if (!speech[f]) continue;
    const o = f * hop;
    if (o + WIN + tauMax >= n) break;
    for (let tau = 1; tau <= tauMax; tau += 1) {
      let s = 0;
      for (let j = 0; j < WIN; j += 1) {
        const diff = x[o + j] - x[o + j + tau];
        s += diff * diff;
      }
      d[tau] = s;
    }
    // 누적 평균으로 정규화한 차이(CMNDF). 문턱 아래 첫 골짜기가 주기다.
    // 영화 음성처럼 배경음이 섞이면 문턱(0.15)을 못 넘는 프레임이 많아서, 그땐
    // 전체 최솟값이 충분히 깊을 때(0.35)만 받아준다 — 무성음까지 피치로 세면 폭이 부푼다.
    let run = 0;
    let found = -1;
    let bestTau = -1;
    let bestC = 1;
    for (let tau = 1; tau <= tauMax; tau += 1) {
      run += d[tau];
      cm[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    for (let tau = tauMin; tau <= tauMax; tau += 1) {
      const c = cm[tau];
      if (c < bestC) {
        bestC = c;
        bestTau = tau;
      }
      if (c < 0.15) {
        let t = tau;
        while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t += 1;
        found = t;
        break;
      }
    }
    if (found < 0 && bestC < 0.35) found = bestTau;
    if (found > 0) {
      f0.push(sr / found);
    }
    if (f % 150 === 0) await tick();
  }

  let pitchRange: number | null = null;
  let pitchHz: number | null = null;
  if (f0.length >= 12) {
    const fs = [...f0].sort((a, b) => a - b);
    const p10 = fs[Math.floor(fs.length * 0.1)];
    const p90 = fs[Math.floor(fs.length * 0.9)];
    pitchRange = 12 * Math.log2(p90 / p10);
    pitchHz = fs[Math.floor(fs.length / 2)];
  }

  // 6) 문장 끝 처짐 — 문장마다 마지막 25% 음량과 앞 75% 음량의 차이를 평균.
  const drops: number[] = [];
  for (const [a, b] of sentences) {
    const len = b - a + 1;
    if (len * HOP_S < 0.8) continue; // 한두 마디짜리는 끝이랄 게 없다
    const cut = a + Math.floor(len * 0.75);
    const body = meanDb(db, speech, a, cut - 1);
    const tail = meanDb(db, speech, cut, b);
    if (body !== null && tail !== null) drops.push(tail - body);
  }
  const endDrop = drops.length ? drops.reduce((s, v) => s + v, 0) / drops.length : null;

  // 6.5) 소리 덩어리 — 말소리 구간에서 양옆 골짜기보다 4dB 넘게 솟은 봉우리.
  //      "라센가앙"을 끊어 외치면 3~4, "아아악" 한 덩어리면 1 이다.
  const bursts = countBursts(db, first, last, thr);

  // 7) 화면용 파형.
  const BARS = 64;
  const bars: number[] = [];
  const lo = first;
  const hi = Math.max(first + 1, last + 1);
  const range = Math.max(1, top - thr + 10);
  for (let i = 0; i < BARS; i += 1) {
    const a = lo + Math.floor(((hi - lo) * i) / BARS);
    const b = Math.max(a + 1, lo + Math.floor(((hi - lo) * (i + 1)) / BARS));
    let m = -100;
    for (let f = a; f < b && f < frames; f += 1) m = Math.max(m, db[f]);
    bars.push(Math.max(0, Math.min(1, (m - (thr - 10)) / range)));
  }

  return {
    duration,
    span,
    pace: syllableCount && span > 0.5 ? syllableCount / span : null,
    pauses,
    longestPause,
    pitchRange,
    pitchHz,
    endDrop,
    bursts,
    peakDb: 20 * Math.log10(peak + 1e-9),
    clipped: clipCount > rate * 0.01,
    bars,
    gaps,
    rests,
    lead: first * HOP_S,
    hums,
    level: Int8Array.from(db.subarray(first, last + 1), (v) => Math.max(-100, Math.round(v))),
  };
}

/** 단어 사이 틈보다 긴 조용한 구간. 들숨은 말소리보다 한참 작으니 쉼에 넣는다 — 숨을 크게 쉬면 쉼이 안 잡히던 문제. */
function findRests(db: Float32Array, first: number, last: number, thr: number): [number, number][] {
  if (last <= first) return [];
  const loud: number[] = [];
  for (let f = first; f <= last; f += 1) if (db[f] > thr) loud.push(db[f]);
  loud.sort((a, b) => a - b);
  const body = loud[Math.floor(loud.length * 0.6)] ?? thr;
  const quiet = Math.max(thr, body - BREATH_DB);
  const on = new Uint8Array(last - first + 1);
  for (let i = 0; i < on.length; i += 1) on[i] = db[first + i] > quiet ? 1 : 0;
  fillShort(on, 1, Math.round(0.1 / HOP_S)); // 쉼 한가운데 짧은 숨·침 소리
  const out: [number, number][] = [];
  for (let i = 0; i < on.length; ) {
    if (on[i]) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < on.length && !on[j]) j += 1;
    if (i > 0 && j < on.length && (j - i) * HOP_S >= 0.14) out.push([i * HOP_S, j * HOP_S]);
    i = j;
  }
  return out;
}

/** 군말 소리의 길이(초) */
const HUM_MIN_S = 0.16;
const HUM_MAX_S = 1.3;
/** 60ms 사이 소리 빛깔 변화(dB) 평균이 이보다 작으면 입 모양이 멈춘 소리다 */
const HUM_STILL_DB = 7.5;
/** 길게 이어지면 진짜 말일 때가 많아 더 엄하게 본다 */
const HUM_LONG_S = 0.65;
const HUM_STILL_LONG_DB = 5.5;
const HUM_BANDS = [250, 450, 750, 1100, 1600, 2300, 3200];

/**
 * 쉼과 쉼 사이에 혼자 떨어져 있고, 소리 빛깔이 거의 안 변하는 짧은 소리 = "음…" "어…".
 * 말소리는 자음·모음이 바뀌며 빛깔이 계속 변한다. 앞뒤 말에 붙은 군말은 못 잡는다(그래서 화면에 "뚜렷한"이라고 쓴다).
 */
function findHums(x: Float32Array, sr: number, hop: number, db: Float32Array, first: number, last: number, rests: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  const edges: [number, number][] = [[0, 0], ...rests, [(last - first + 1) * HOP_S, 0]];
  for (let i = 0; i + 1 < edges.length; i += 1) {
    const s = edges[i][1];
    const e = edges[i + 1][0];
    if (e - s < HUM_MIN_S || e - s > HUM_MAX_S) continue;
    // 낱말 안의 받침·된소리 틈(0.14~0.2초)에 갇힌 음절은 군말이 아니다. 녹음 맨 앞뒤는 조용한 것으로 친다.
    const before = i === 0 ? 1 : edges[i][1] - edges[i][0];
    const after = i + 2 === edges.length ? 1 : edges[i + 1][1] - edges[i + 1][0];
    if (Math.max(before, after) < 0.26 || Math.min(before, after) < 0.18) continue;
    const a = first + Math.round(s / HOP_S);
    const b = Math.min(db.length - 1, first + Math.round(e / HOP_S) - 1);
    let top = -100;
    for (let f = a; f <= b; f += 1) top = Math.max(top, db[f]);
    const bands: number[][] = [];
    for (let f = a; f <= b; f += 1) {
      if (db[f] < top - 14) continue; // 시작·끝의 작아지는 곳은 뺀다
      const o = f * hop;
      const v = HUM_BANDS.map((hz) => {
        const w = (2 * Math.PI * hz) / sr;
        let re = 0;
        let im = 0;
        for (let j = 0; j < WIN; j += 1) {
          const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / WIN);
          re += x[o + j] * h * Math.cos(w * j);
          im += x[o + j] * h * Math.sin(w * j);
        }
        return 10 * Math.log10(re * re + im * im + 1e-7);
      });
      const mean = v.reduce((p, q) => p + q, 0) / v.length;
      bands.push(v.map((q) => q - mean));
    }
    if (bands.length * HOP_S < HUM_MIN_S * 0.75) continue;
    let diff = 0;
    let n = 0;
    for (let k = 3; k < bands.length; k += 1) {
      for (let q = 0; q < HUM_BANDS.length; q += 1) diff += Math.abs(bands[k][q] - bands[k - 3][q]);
      n += HUM_BANDS.length;
    }
    if (n && diff / n < (e - s > HUM_LONG_S ? HUM_STILL_LONG_DB : HUM_STILL_DB)) out.push([s, e]);
  }
  return out;
}

/** 봉우리 수 — 세 프레임 평균으로 편 뒤, 양옆 골짜기 중 높은 쪽보다 4dB 넘게 솟고 0.1초 넘게 떨어진 것 */
function countBursts(db: Float32Array, first: number, last: number, thr: number): number {
  if (last - first < 3) return last >= first ? 1 : 0;
  const n = last - first + 1;
  const e = new Float32Array(n + 2).fill(thr);
  for (let i = 0; i < n; i += 1) {
    const f = first + i;
    const a = db[Math.max(first, f - 1)];
    const b = db[f];
    const c = db[Math.min(last, f + 1)];
    e[i + 1] = Math.max(thr, (a + b + c) / 3);
  }
  const PROM = 4;
  const GAP = Math.round(0.1 / HOP_S);
  let count = 0;
  let lastPeak = -GAP;
  for (let i = 1; i <= n; i += 1) {
    if (e[i] < e[i - 1] || e[i] < e[i + 1] || e[i] <= thr) continue;
    let l = e[i];
    for (let j = i - 1; j >= 0 && e[j] <= e[i]; j -= 1) l = Math.min(l, e[j]);
    let r = e[i];
    for (let j = i + 1; j < e.length && e[j] <= e[i]; j += 1) r = Math.min(r, e[j]);
    if (e[i] - Math.max(l, r) < PROM || i - lastPeak < GAP) continue;
    count += 1;
    lastPeak = i;
  }
  return Math.max(1, count);
}

/** value 로 된 run 중 maxLen 보다 짧은 것을 반대 값으로 메운다 (양 끝은 건드리지 않는다). */
function fillShort(a: Uint8Array, value: 0 | 1, maxLen: number) {
  let i = 0;
  while (i < a.length) {
    if (a[i] !== value) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < a.length && a[j] === value) j += 1;
    if (i > 0 && j < a.length && j - i <= maxLen) a.fill(value ? 0 : 1, i, j);
    i = j;
  }
}

function meanDb(db: Float32Array, speech: Uint8Array, a: number, b: number): number | null {
  let s = 0;
  let c = 0;
  for (let f = a; f <= b; f += 1) {
    if (!speech[f]) continue;
    s += db[f];
    c += 1;
  }
  return c ? s / c : null;
}
