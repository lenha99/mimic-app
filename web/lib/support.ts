/**
 * 코코 후원(12/27) — 브라우저·서버가 같이 쓰는 것. 서버 전용은 support-server.ts.
 *
 * 후원 코드를 입금자명에 적어 보내면 운영자가 승인하고, 승인마다 랜덤 선물 하나:
 *   - 코코 헤드셋 색(skin) — 결과·이어하기 화면의 코코가 그 색 헤드셋을 쓴다
 *   - 후원 목숨 3개(lives) — 목숨이 다 떨어졌을 때 도전장 없이 이어하기(한 판에 한 번, 랭킹 검증과 같은 규칙)
 * 후원자는 랭킹 이름 옆에 🍪 가 붙는다.
 */

export const SKINS = {
  pink: { ko: "핑크 헤드셋", en: "Pink headset", color: "#FF5FA2" },
  mint: { ko: "민트 헤드셋", en: "Mint headset", color: "#22C3A6" },
  purple: { ko: "보라 헤드셋", en: "Purple headset", color: "#8B5CF6" },
  gold: { ko: "황금 헤드셋", en: "Gold headset", color: "#E9A800" },
} as const;
export type SkinId = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];
export const isSkin = (s: unknown): s is SkinId => typeof s === "string" && s in SKINS;

export const LIFE_PACK = 3;

/** 승인 한 번에 굴리는 선물. 아직 없는 헤드셋이 있으면 반반, 다 모았으면 목숨. */
export function rollGift(owned: string[], rnd: () => number = Math.random): string {
  const left = SKIN_IDS.filter((s) => !owned.includes(s));
  if (left.length && rnd() < 0.5) return `skin:${left[Math.floor(rnd() * left.length)]}`;
  return `lives:${LIFE_PACK}`;
}

export type SupportStatus = {
  code: string;
  /** 승인된 횟수. 0 이면 아직 확인 전 */
  times: number;
  skins: SkinId[];
  lives: number;
  /** 마지막 승인 때 받은 선물 — "skin:pink" · "lives:3" */
  gift: string;
};

export function giftLabel(gift: string, lang: string): string {
  const [kind, v] = gift.split(":");
  if (kind === "skin" && isSkin(v)) return `🎧 ${lang === "ko" ? SKINS[v].ko : SKINS[v].en}`;
  if (kind === "lives") return lang === "ko" ? `❤️ 후원 목숨 ${v}개` : `❤️ ${v} bonus lives`;
  return "";
}

/* --- 브라우저 저장 ---------------------------------------------------------- */

const STATE = "mimic:support.state";
/** 열어 본 선물 수 — times 가 이보다 크면 아직 안 연 선물이 있다 */
const SEEN = "mimic:support.seen";
const SKIN = "mimic:support.skin";

export function loadSupport(): (SupportStatus & { at: number }) | null {
  try {
    const s = JSON.parse(localStorage.getItem(STATE) || "null");
    return s && typeof s.code === "string" ? s : null;
  } catch {
    return null;
  }
}
export function saveSupport(s: SupportStatus) {
  try {
    localStorage.setItem(STATE, JSON.stringify({ ...s, at: Date.now() }));
    // 새 헤드셋을 받았으면 바로 쓴다.
    const [kind, v] = s.gift.split(":");
    if (kind === "skin" && isSkin(v) && s.times > seenGifts()) localStorage.setItem(SKIN, v);
  } catch {}
}
export function seenGifts(): number {
  try {
    return Number(localStorage.getItem(SEEN) || 0);
  } catch {
    return 0;
  }
}
export function markGiftSeen(times: number) {
  try {
    localStorage.setItem(SEEN, String(times));
  } catch {}
}
export function cocoSkinColor(): string | undefined {
  try {
    const s = localStorage.getItem(SKIN);
    const st = loadSupport();
    return isSkin(s) && st?.skins.includes(s) ? SKINS[s].color : undefined;
  } catch {
    return undefined;
  }
}
