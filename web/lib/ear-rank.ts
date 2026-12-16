/**
 * 음감 게임 전체 랭킹 — 화면·서버가 같이 쓰는 모양과 규칙.
 *
 * 보여 주는 규칙(12/16 사용자 요청): 사람이 적으면 전부. 많아지면 1·2·3등 + 내 앞뒤 두 명씩만,
 * 사이는 "⋯ N명" 으로 접는다. 내가 몇 등인지와 바로 위 사람이 늘 보이게 — 그게 다시 하게 만든다.
 */
export type RankScope = "week" | "all";

export type RankRow = { rank: number; name: string; score: number; title: string; me: boolean };
/** 줄 사이에 접힌 사람 수 */
export type RankGap = { gap: number };
export type RankLine = RankRow | RankGap;

export type Board = {
  scope: RankScope;
  week: string;
  total: number;
  lines: RankLine[];
  me: { rank: number; score: number; name: string } | null;
  /** 바로 위 사람(나를 빼고 나보다 높은 사람 중 가장 낮은) — "N등까지 M점" */
  next: { rank: number; name: string; score: number } | null;
  /** 판 도중 실시간 순위용 — 나를 뺀 다른 사람들 [점수, 이름], 높은 순(이번 주만, 앞쪽 300명) */
  others?: [number, string][];
};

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
  let n = 0;
  for (const [s] of others) if (s > score) n++;
  return n + 1;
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
