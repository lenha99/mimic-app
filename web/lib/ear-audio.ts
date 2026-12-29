/**
 * 음감 챌린지 소리 — 파일 없이 브라우저에서 바로 만든다(비용 0, 로딩 0).
 *
 * 피아노 비슷하게: 배음 몇 개 + 빠른 어택 + 지수 감쇠. 사인파 하나는 귀가 금방 피곤하고 높낮이가 오히려 덜 들린다.
 *
 * 아이폰 무음 스위치: 웹 오디오는 무음 모드면 소리가 안 난다(벨소리 취급). Safari 17+ 는
 * navigator.audioSession.type = "playback" 으로 미디어 취급을 받는다. 그보다 낮으면 무음 <audio> 를
 * 한 번 재생해 두면 같은 효과가 난다.
 */

let ctx: AudioContext | null = null;
let wave: PeriodicWave | null = null;

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

/** 첫 탭에서 부른다 — 사용자 동작 안에서만 소리를 켤 수 있다. */
export async function unlockAudio(): Promise<AudioContext | null> {
  try {
    const nav = navigator as AudioSessionNav;
    if (nav.audioSession) nav.audioSession.type = "playback";
    else {
      const a = new Audio(SILENT_WAV);
      a.setAttribute("playsinline", "");
      void a.play().catch(() => {});
    }
  } catch {}
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      const real = new Float32Array([0, 1, 0.55, 0.32, 0.18, 0.1, 0.06, 0.03]);
      wave = ctx.createPeriodicWave(real, new Float32Array(real.length));
    }
    if (ctx.state !== "running") await ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** 음 하나를 at(초, ctx 시각)에 len 초 동안. */
function note(c: AudioContext, midi: number, at: number, len: number, vol = 0.32) {
  const o = c.createOscillator();
  const g = c.createGain();
  if (wave) o.setPeriodicWave(wave);
  o.frequency.setValueAtTime(hz(midi), at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(vol * 0.45, at + 0.12);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + len + 0.02);
}

/**
 * 사람 목소리 비슷한 "아—" — 톱니파를 모음 '아' 포먼트(730·1090·2440Hz)로 거르고, 살짝 늦게 들어오는 작은 비브라토.
 * 비브라토는 위아래로 같은 폭이라 평균 음높이는 그대로다(심사위원 문제의 정답이 흔들리지 않게).
 */
function voiceNote(c: AudioContext, midi: number, at: number, len: number, vol = 0.5) {
  const o = c.createOscillator();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(hz(midi), at);
  const lfo = c.createOscillator();
  const depth = c.createGain();
  lfo.frequency.setValueAtTime(5.2, at);
  depth.gain.setValueAtTime(0, at);
  depth.gain.linearRampToValueAtTime(0, at + 0.25);
  depth.gain.linearRampToValueAtTime(hz(midi) * 0.0035, at + 0.5); // ±6센트쯤
  lfo.connect(depth).connect(o.frequency);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.07);
  g.gain.setValueAtTime(vol, at + len - 0.12);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(3200, at);
  for (const [f, q, v] of [
    [730, 9, 1],
    [1090, 10, 0.55],
    [2440, 12, 0.25],
  ] as const) {
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(f, at);
    bp.Q.setValueAtTime(q, at);
    const fg = c.createGain();
    fg.gain.setValueAtTime(v, at);
    o.connect(bp).connect(fg).connect(lp);
  }
  lp.connect(g).connect(c.destination);
  o.start(at);
  lfo.start(at);
  o.stop(at + len + 0.02);
  lfo.stop(at + len + 0.02);
}

export type Step = { m: number[]; voice?: boolean };

/**
 * 소리 칸들을 차례로 — 한 칸에 음이 여럿이면 화음, voice 면 목소리(조금 길게).
 * 끝나는 시각(performance.now 기준 ms)을 돌려준다.
 */
export async function playSteps(steps: Step[], toneS: number, gapS: number, onTone?: (i: number) => void): Promise<number> {
  const c = await unlockAudio();
  const lens = steps.map((s) => (s.voice ? toneS * 1.6 : s.m.length > 1 ? toneS * 1.8 : toneS));
  const total = lens.reduce((a, b) => a + b + gapS, 0) - gapS;
  if (!c) return performance.now() + total * 1000;
  const t0 = c.currentTime + 0.05;
  let at = 0;
  steps.forEach((s, i) => {
    const start = t0 + at;
    if (s.voice) s.m.forEach((m) => voiceNote(c, m, start, lens[i]));
    else s.m.forEach((m) => note(c, m, start, lens[i] + 0.25, s.m.length > 1 ? 0.32 / Math.sqrt(s.m.length) : 0.32));
    if (onTone) window.setTimeout(() => onTone(i), (0.05 + at) * 1000);
    at += lens[i] + gapS;
  });
  const endMs = performance.now() + (0.05 + total) * 1000;
  if (onTone) window.setTimeout(() => onTone(-1), endMs - performance.now());
  return endMs;
}

/**
 * 음들을 차례로. 끝나는 시각(performance.now 기준 ms)을 돌려준다 — 반응 시간은 여기서부터 잰다.
 * onTone(i) 로 지금 몇 번째 음인지 알려 준다(화면의 점 깜빡임).
 */
export async function playSeq(
  tones: number[],
  toneS: number,
  gapS: number,
  onTone?: (i: number) => void,
): Promise<number> {
  const c = await unlockAudio();
  const step = toneS + gapS;
  if (!c) return performance.now() + tones.length * step * 1000;
  const t0 = c.currentTime + 0.05;
  tones.forEach((m, i) => {
    note(c, m, t0 + i * step, toneS + 0.25);
    if (onTone) window.setTimeout(() => onTone(i), (0.05 + i * step) * 1000);
  });
  const endMs = performance.now() + (0.05 + tones.length * step - gapS) * 1000;
  if (onTone) window.setTimeout(() => onTone(-1), endMs - performance.now());
  return endMs;
}

/** 효과음 — 맞음(위로 두 음), 틀림(낮게 떨림), 피버. 짧게. */
/** 연속 정답마다 한 칸씩 오르는 5음계(도레미솔라) — 콤보가 쌓일수록 정답 소리가 올라간다. 어느 칸이든 어울린다. */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19];

export async function sfx(kind: "ok" | "bad" | "fever" | "life" | "over", combo = 1): Promise<void> {
  const c = await unlockAudio();
  if (!c) return;
  const t = c.currentTime + 0.01;
  if (kind === "ok") {
    const base = 76 + PENTA[Math.min(PENTA.length - 1, Math.max(0, combo - 1))];
    note(c, base, t, 0.12, 0.12);
    note(c, base + 7, t + 0.06, 0.18, 0.12);
  } else if (kind === "bad") {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + 0.3);
  } else if (kind === "fever") {
    [72, 76, 79, 84, 88].forEach((m, i) => note(c, m, t + i * 0.05, 0.2, 0.1));
  } else if (kind === "life") {
    [79, 84].forEach((m, i) => note(c, m, t + i * 0.08, 0.25, 0.12));
  } else {
    [67, 64, 60].forEach((m, i) => note(c, m, t + i * 0.16, 0.35, 0.14));
  }
}

/** 선물 상자 — 두드릴 때 한 음씩 오르고(tap), 열리면 등급만큼 풍성한 화음(basic < big < jackpot). */
export async function giftSound(kind: "tap" | "basic" | "big" | "jackpot", step = 0): Promise<void> {
  const c = await unlockAudio();
  if (!c) return;
  const t = c.currentTime + 0.01;
  if (kind === "tap") {
    note(c, 60 + PENTA[Math.min(PENTA.length - 1, step * 2)], t, 0.18, 0.14);
    return;
  }
  const run = kind === "basic" ? [72, 76, 79] : kind === "big" ? [67, 72, 76, 79, 84] : [60, 64, 67, 72, 76, 79, 84, 88, 91];
  const gap = kind === "jackpot" ? 0.055 : 0.06;
  run.forEach((m, i) => note(c, m, t + i * gap, 0.35, 0.1));
  if (kind !== "basic") {
    const at = t + run.length * gap + 0.04;
    const chord = kind === "big" ? [72, 76, 79] : [60, 67, 72, 76, 79, 84];
    chord.forEach((m) => note(c, m, at, kind === "big" ? 0.8 : 1.6, 0.09));
  }
}
