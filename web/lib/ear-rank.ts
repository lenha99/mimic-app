/**
 * 음감 게임 전체 랭킹 — 화면·서버가 같이 쓰는 모양과 규칙.
 *
 * 보여 주는 규칙(12/16 사용자 요청): 사람이 적으면 전부. 많아지면 1·2·3등 + 내 앞뒤 두 명씩만,
 * 사이는 "⋯ N명" 으로 접는다. 내가 몇 등인지와 바로 위 사람이 늘 보이게 — 그게 다시 하게 만든다.
 */
export type RankScope = "week" | "all";

export type RankRow = { rank: number; name: string; score: number; title: string; me: boolean; anon?: boolean; /** 코코 후원자 🍪 */ fan?: boolean; /** 황금 코코 — 이름이 금빛 */ gold?: boolean };
/** 줄 사이에 접힌 사람 수 */
export type RankGap = { gap: number };
export type RankLine = RankRow | RankGap;

export type Board = {
  scope: RankScope;
  week: string;
  total: number;
  lines: RankLine[];
  /** anon: 아직 이름을 안 정해 자동 이름(autoName)으로 보이는 중 */
  me: { rank: number; score: number; name: string; anon?: boolean } | null;
  /** 바로 위 사람(나를 빼고 나보다 높은 사람 중 가장 낮은) — "N등까지 M점" */
  next: { rank: number; name: string; score: number } | null;
  /** 판 도중 실시간 순위용 — 나를 뺀 다른 사람들 [점수, 이름], 높은 순(이번 주만, 앞쪽 300명) */
  others?: [number, string][];
  /** 방금 끝낸 판 점수면 몇 등인가(1/3). 내 최고보다 낮아 표에 안 올라가도 알려 준다. total 은 나를 포함한 수 */
  run?: { score: number; rank: number; total: number };
};

/** 전체 랭킹 둘러보기 — 한 쪽 */
export const LIST_PAGE = 50;
export const LIST_MAX_PAGE = 400;
export type RankPage = { total: number; page: number; rows: Omit<RankRow, "me">[] };

/** 전부 보여 줄 최대 인원 — 넘으면 접는다. */
export const SHOW_ALL_UP_TO = 10;
/** 상위 % 는 이 인원부터 — 열 명 중 1등을 "상위 10%"라고 하면 거짓말이 된다. */
export const PCT_MIN_PLAYERS = 30;

export const isGap = (l: RankLine): l is RankGap => "gap" in l;

/**
 * 높은 순으로 정렬된 전체 줄에서 보여 줄 줄만 고른다. 같은 점수는 같은 등수.
 * rows 의 rank 는 미리 매겨져 있어야 한다.
 */
export function pickLines(rows: RankRow[], total: number): RankLine[] {
  if (rows.length <= SHOW_ALL_UP_TO) return rows;
  const keep = new Set<number>([0, 1, 2]);
  const mi = rows.findIndex((r) => r.me);
  if (mi >= 0) for (let i = mi - 2; i <= mi + 2; i++) if (i >= 0 && i < rows.length) keep.add(i);
  const idx = [...keep].sort((a, b) => a - b);
  const out: RankLine[] = [];
  let prev = -1;
  for (const i of idx) {
    if (i - prev > 1) out.push({ gap: i - prev - 1 });
    out.push(rows[i]);
    prev = i;
  }
  // 받은 줄보다 사람이 더 있으면(아주 많을 때 앞쪽만 받음) 맨 아래에 남은 수
  const rest = total - (prev + 1);
  if (rest > 0) out.push({ gap: rest });
  return out;
}

/** 점수 높은 순 배열에 등수를 매긴다(같은 점수 = 같은 등수). */
export function ranked<T extends { score: number }>(sorted: T[]): (T & { rank: number })[] {
  let rank = 0;
  let last = Number.NaN;
  return sorted.map((r, i) => {
    if (r.score !== last) {
      rank = i + 1;
      last = r.score;
    }
    return { ...r, rank };
  });
}

/** 판 도중: 지금 점수면 이번 주 몇 등인가(나를 뺀 사람들 기준). */
export function liveRank(others: [number, string][], score: number): number {
  // others 는 높은 순 — 이분 탐색(답마다 불러도 가볍게).
  let lo = 0;
  let hi = others.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (others[mid][0] > score) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

/** 상위 % — 사람이 적으면 null. 1등도 "상위 1%" 이상으로는 안 올린다. */
export function topPct(rank: number, total: number): number | null {
  if (total < PCT_MIN_PLAYERS) return null;
  return Math.max(1, Math.ceil((rank / total) * 100));
}

const NAME_KEY = "mimic.ear.name";

/** 랭킹에 올릴 이름(기기). 로그인했으면 닉네임을 쓴다. */
export function loadRankName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveRankName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {}
}

/** 이름 다듬기 — 줄바꿈·제어문자 빼고 12자. 서버도 같은 걸 쓴다. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 12);
}

/* --- 판 도중 순위 알림 ----------------------------------------------------- */

/**
 * 판 도중 순위 알림을 언제 띄울지(12/17). 숫자는 늘 조용히 바뀌고(▲ 한 번 톡), 말풍선은 드물게:
 *  - 이 판 첫 추월 한 번("○○ 추월")
 *  - 이정표마다 한 번: 내 이번 주 최고 돌파 · TOP 10 진입(15명 이상일 때) · TOP 3 · 1등
 *  - 말풍선끼리는 최소 COOLDOWN_MS, 한 판에 최대 MAX_POPS 번 — 1등은 쿨다운을 무시한다
 * 매 답마다 부르는 순수 함수다. 화면은 결과가 있을 때만 다시 그린다.
 */
export type RankPop = { kind: "first" | "best" | "top10" | "top3" | "no1"; rank: number; name: string };
export type RankPopState = { pops: number; lastAt: number; done: Set<RankPop["kind"]> };

export const POP_COOLDOWN_MS = 7000;
export const MAX_POPS = 4;

export const newPopState = (): RankPopState => ({ pops: 0, lastAt: -Infinity, done: new Set() });

export function decidePop(
  st: RankPopState,
  others: [number, string][],
  before: number,
  after: number,
  myBest: number,
  now: number,
): RankPop | null {
  if (after <= before || st.pops >= MAX_POPS) return null;
  const was = liveRank(others, before);
  const rank = liveRank(others, after);
  const name = rank <= others.length ? (others[rank - 1]?.[1] ?? "") : "";
  // 우선순위: 1등 > TOP3 > 최고 돌파 > TOP10 > 첫 추월
  const cands: RankPop["kind"][] = [];
  if (rank === 1 && was > 1) cands.push("no1");
  if (rank <= 3 && was > 3 && others.length >= 4) cands.push("top3");
  if (myBest > 0 && after > myBest && before <= myBest) cands.push("best");
  if (rank <= 10 && was > 10 && others.length >= 15) cands.push("top10");
  if (rank < was) cands.push("first");
  const kind = cands.find((k) => !st.done.has(k));
  if (!kind) return null;
  if (kind !== "no1" && now - st.lastAt < POP_COOLDOWN_MS) return null;
  st.done.add(kind);
  st.pops += 1;
  st.lastAt = now;
  return { kind, rank, name };
}

/* --- 이름표 합치기 --------------------------------------------------------- */

export type ScoreRow = { week: string; score: number; title: string; name: string; combo: number; plays: number; updated_at: string };

/**
 * 한 사람의 두 이름표(from → to) 줄을 합친 결과(12/20). 같은 주가 겹치면 점수·칭호·콤보는 높은 쪽,
 * 판 수는 더하고, 이름은 to 에 있으면 to · 없으면 from. 시각은 이긴 점수 쪽(같은 점수 순서가 안 바뀌게).
 * 칭호 id 는 t0~t7 한 자리라 글자 비교가 곧 높낮이다.
 */
export function mergeRows(src: ScoreRow[], dst: ScoreRow[], to: string): (ScoreRow & { owner: string })[] {
  const have = new Map(dst.map((r) => [r.week, r]));
  return src.map((s) => {
    const d = have.get(s.week);
    if (!d) return { ...s, owner: to };
    return {
      owner: to,
      week: s.week,
      score: Math.max(s.score, d.score),
      title: s.title > d.title ? s.title : d.title,
      name: d.name || s.name,
      combo: Math.max(s.combo, d.combo),
      plays: s.plays + d.plays,
      updated_at: s.score > d.score ? s.updated_at : d.updated_at,
    };
  });
}

/* --- 자동 이름 ------------------------------------------------------------- */

/**
 * 이름을 안 정한 사람의 랭킹 이름 — "익명 #1859". 기기(owner)마다 늘 같다. 본인 화면엔 "닉네임 정하기"가 따로 뜬다.
 * (12/20 "새벽의 드러머 37" 같은 자동 이름을 잠깐 썼다가 너무 길어서 되돌렸다.)
 */
export function autoName(owner: string): string {
  let h = 2166136261;
  for (let i = 0; i < owner.length; i++) h = Math.imul(h ^ owner.charCodeAt(i), 16777619);
  return `익명 #${String((h >>> 0) % 10000).padStart(4, "0")}`;
}
