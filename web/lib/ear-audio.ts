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
