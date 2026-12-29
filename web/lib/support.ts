/**
 * 코코 후원(12/27, 12/30 잭팟 개편) — 브라우저·서버가 같이 쓰는 것. 서버 전용은 support-server.ts.
 *
 * 후원 코드를 입금자명에 적어 보내면 운영자가 금액을 골라 승인하고, 금액만큼 선물 상자가 간다.
 *   잭팟  — 목숨 100개 · 황금 코코 · 돈벼락
 *   대박  — 목숨 30개 · 무지개 코코 · 불꽃놀이
 *   기본  — 목숨 10개 · 목숨 5개            (꽝은 없다)
 * 꾸미기(코코 모습·정답 효과)는 게임하는 내내 내 화면에 보인다 — 랭킹에 못 드는 사람도 매 문제 느끼게.
 * 목숨은 한 판에 하나만(랭킹 replayLog 규칙). 점수를 돈으로 올리는 선물은 만들지 않는다.
 *
 * 확률은 화면의 "확률 보기"가 이 파일 숫자를 그대로 읽어 보여 준다 — 문구에 숫자를 따로 적지 말 것.
 */

export type Tier = "jackpot" | "big" | "basic";

/** 예전 선물(12/27~29)로 나간 헤드셋 색 — 이제 안 나오지만 받은 사람은 계속 쓴다. */
export const SKINS = {
  pink: { ko: "핑크 헤드셋", en: "Pink headset", color: "#FF5FA2" },
  mint: { ko: "민트 헤드셋", en: "Mint headset", color: "#22C3A6" },
  purple: { ko: "보라 헤드셋", en: "Purple headset", color: "#8B5CF6" },
  gold: { ko: "황금 헤드셋", en: "Gold headset", color: "#E9A800" },
} as const;
type SkinId = keyof typeof SKINS;

/** 새 꾸미기. supporters.skins 칸에 헤드셋과 같이 담는다(표를 안 바꾸려고). */
export const ITEMS = {
  coco_gold: { slot: "look", tier: "jackpot", emoji: "👑", ko: "황금 코코", en: "Golden Coco", subKo: "코코가 온몸 황금으로! 랭킹 이름도 금빛", subEn: "Coco turns solid gold, and so does your rank name" },
  fx_money: { slot: "fx", tier: "jackpot", emoji: "💰", ko: "돈벼락", en: "Money rain", subKo: "맞힐 때마다 금화가 쏟아져요", subEn: "Coins burst on every right answer" },
  coco_rainbow: { slot: "look", tier: "big", emoji: "🌈", ko: "무지개 코코", en: "Rainbow Coco", subKo: "코코 색이 계속 바뀌어요", subEn: "Coco keeps changing color" },
  fx_fire: { slot: "fx", tier: "big", emoji: "🎆", ko: "불꽃놀이", en: "Fireworks", subKo: "맞힐 때마다 폭죽이 터져요", subEn: "Fireworks on every right answer" },
} as const;
export type ItemId = keyof typeof ITEMS;
export type OwnedId = SkinId | ItemId;

const isSkin = (s: unknown): s is SkinId => typeof s === "string" && Object.hasOwn(SKINS, s);
const isItem = (s: unknown): s is ItemId => typeof s === "string" && Object.hasOwn(ITEMS, s);
export const isOwned = (s: unknown): s is OwnedId => isSkin(s) || isItem(s);

/* --- 금액 → 상자 · 확률 ------------------------------------------------------ */

/** 상자 하나의 확률(%). first = 첫 후원일 때의 잭팟. sure = 잭팟이 하나도 없으면 마지막 상자를 잭팟으로. */
export type Plan = { min: number; boxes: number; jackpot: number; first: number; big: number; sure: boolean };
export const PLANS: Plan[] = [
  { min: 100, boxes: 1, jackpot: 10, first: 30, big: 30, sure: false },
  { min: 1000, boxes: 3, jackpot: 20, first: 40, big: 40, sure: false },
  { min: 5000, boxes: 5, jackpot: 40, first: 60, big: 40, sure: true },
];
export const MIN_AMOUNT = PLANS[0].min;
export const MAX_AMOUNT = 1_000_000;

export function planFor(amount: number): Plan {
  return [...PLANS].reverse().find((p) => amount >= p.min) ?? PLANS[0];
}

/** 이 금액이면 잭팟이 하나라도 나올 확률(%). */
export function jackpotChance(amount: number, first: boolean): number {
  const p = planFor(amount);
  if (p.sure) return 100;
  return Math.round((1 - Math.pow(1 - (first ? p.first : p.jackpot) / 100, p.boxes)) * 100);
}

const POOL: Record<Tier, string[]> = {
  jackpot: ["lives:100", "item:coco_gold", "item:fx_money"],
  big: ["lives:30", "item:coco_rainbow", "item:fx_fire"],
  basic: ["lives:10", "lives:5"],
};

/** 상자들을 굴린다. 이미 가진 꾸미기는 빼고 같은 확률로. 좋은 게 마지막에 나오게 늘어놓는다. */
export function rollGifts(amount: number, first: boolean, owned: string[], rnd: () => number): string[] {
  const plan = planFor(amount);
  const jackpot = first ? plan.first : plan.jackpot;
  const tiers: Tier[] = Array.from({ length: plan.boxes }, () => {
    const r = rnd() * 100;
    return r < jackpot ? "jackpot" : r < jackpot + plan.big ? "big" : "basic";
  });
  if (plan.sure && !tiers.includes("jackpot")) tiers[tiers.length - 1] = "jackpot";
  const have = new Set(owned);
  const gifts = tiers.map((tier) => {
    const pool = POOL[tier].filter((g) => !g.startsWith("item:") || !have.has(g.slice(5)));
    const g = pool[Math.floor(rnd() * pool.length)];
    if (g.startsWith("item:")) have.add(g.slice(5));
    return g;
  });
  const order: Tier[] = ["basic", "big", "jackpot"];
  return gifts.sort((a, b) => order.indexOf(giftTier(a)) - order.indexOf(giftTier(b)));
}

/* --- 선물 이름 --------------------------------------------------------------- */

/** 선물 한 개: "lives:100" · "item:coco_gold" · 예전 "skin:pink" */
export function giftTier(gift: string): Tier {
  const [kind, v] = gift.split(":");
  if (kind === "item" && isItem(v)) return ITEMS[v].tier;
  if (kind === "lives") return Number(v) >= 100 ? "jackpot" : Number(v) >= 30 ? "big" : "basic";
  return "basic";
}

export function giftInfo(gift: string, lang: string): { emoji: string; name: string; sub: string } {
  const ko = lang === "ko";
  const [kind, v] = gift.split(":");
  if (kind === "item" && isItem(v)) return { emoji: ITEMS[v].emoji, name: ko ? ITEMS[v].ko : ITEMS[v].en, sub: ko ? ITEMS[v].subKo : ITEMS[v].subEn };
  if (kind === "skin" && isSkin(v)) return { emoji: "🎧", name: ko ? SKINS[v].ko : SKINS[v].en, sub: "" };
  if (kind === "lives") return { emoji: "❤️", name: ko ? `목숨 ${v}개` : `${v} lives`, sub: ko ? "목숨이 다 떨어지면 한 판에 하나씩 이어하기" : "Keep going when you run out, one per run" };
  return { emoji: "🎁", name: ko ? "선물" : "Gift", sub: "" };
}

export const giftLabel = (gift: string, lang: string) => {
  const g = giftInfo(gift, lang);
  return `${g.emoji} ${g.name}`;
};

/* --- 상태 -------------------------------------------------------------------- */

export type SupportStatus = {
  code: string;
  /** 승인된 횟수. 0 이면 아직 확인 전 */
  times: number;
  skins: OwnedId[];
  lives: number;
  /** 최근 승인들의 선물 — 승인은 ";", 상자는 "," 로 잇는다. 마지막이 times 번째 승인. */
  gift: string;
};

/** 최근 몇 번의 승인까지 남겨 둘지 — 안 열고 쌓여도 다 열리게. */
const KEEP_BATCHES = 10;
export const addBatch = (log: string, gifts: string[]) =>
  [...log.split(";").filter(Boolean), gifts.join(",")].slice(-KEEP_BATCHES).join(";");

/** 아직 안 연 선물들 — seen 번째 승인까지는 열었다. */
export function unopened(s: SupportStatus, seen: number): string[] {
  const n = Math.max(0, s.times - seen);
  return n === 0 ? [] : s.gift.split(";").filter(Boolean).slice(-n).flatMap((b) => b.split(","));
}

/* --- 브라우저 저장 ------------------------------------------------------------ */

const STATE = "mimic:support.state";
/** 열어 본 승인 수 — times 가 이보다 크면 아직 안 연 선물이 있다 */
const SEEN = "mimic:support.seen";
const LOOK = "mimic:support.skin";
const FX = "mimic:support.fx";
/** "보냈어요"를 누른 기록 — 그때의 승인 횟수(times)보다 늘면 도착한 것 */
const SENT = "mimic:support.sent";
/** 꾸미기가 바뀌면 화면의 코코들이 다시 읽는다 */
export const LOOK_EVENT = "mimic:look";

const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
};

export function loadSupport(): (SupportStatus & { at: number }) | null {
  try {
    const s = JSON.parse(read(STATE) || "null");
    return s && typeof s.code === "string" ? s : null;
  } catch {
    return null;
  }
}
export function saveSupport(s: SupportStatus) {
  write(STATE, JSON.stringify({ ...s, at: Date.now() }));
}
export const seenGifts = () => Number(read(SEEN) || 0);

/** 선물을 다 열었다 — 새 꾸미기는 바로 쓴다(좋은 게 뒤에 있으니 마지막 것이 남는다). */
export function markGiftSeen(times: number, gifts: string[]) {
  write(SEEN, String(times));
  for (const g of gifts) {
    const [kind, id] = g.split(":");
    if ((kind === "item" || kind === "skin") && isOwned(id)) equip(id, true);
  }
}

export type Sent = { amount: number; at: number; times: number };
export function loadSent(): Sent | null {
  try {
    const s = JSON.parse(read(SENT) || "null");
    return s && typeof s.at === "number" ? s : null;
  } catch {
    return null;
  }
}
export const saveSent = (s: Sent | null) => write(SENT, s ? JSON.stringify(s) : null);

const slotOf = (id: OwnedId) => (isItem(id) ? ITEMS[id].slot : "look");
export function equip(id: OwnedId, on: boolean) {
  write(slotOf(id) === "fx" ? FX : LOOK, on ? id : null);
  try {
    window.dispatchEvent(new Event(LOOK_EVENT));
  } catch {}
}
export const isEquipped = (id: OwnedId) => read(slotOf(id) === "fx" ? FX : LOOK) === id;

export type CocoLook = { look?: "gold" | "rainbow"; headsetColor?: string };
/** 지금 쓰는 코코 모습 — 받은 것만(저장값만 믿지 않는다). */
export function cocoLook(): CocoLook {
  const id = read(LOOK);
  if (!isOwned(id) || !loadSupport()?.skins.includes(id)) return {};
  if (id === "coco_gold") return { look: "gold" };
  if (id === "coco_rainbow") return { look: "rainbow" };
  return isSkin(id) ? { headsetColor: SKINS[id].color } : {};
}
export type FxKind = "money" | "fire";
export function answerFx(): FxKind | null {
  const id = read(FX);
  if (!isOwned(id) || !loadSupport()?.skins.includes(id)) return null;
  return id === "fx_money" ? "money" : id === "fx_fire" ? "fire" : null;
}
