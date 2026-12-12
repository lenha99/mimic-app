"use client";

/**
 * 애니 명대사 기록 — 이 기기에만(localStorage). 대사별 최고점 · 러시 최고점.
 * 12/13 채점식을 바꿔서(원점수가 같아도 표시 점수가 오른다) 키를 새로 판다 — 옛 기록과 섞지 않는다.
 */
import { ANIME_LINES, starsOf } from "@/lib/anime";

const KEY = "mimic.anime.v2";
type Store = { best: Record<string, number>; rush: number };

function read(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Store | null;
    if (v && typeof v === "object") return { best: v.best ?? {}, rush: v.rush ?? 0 };
  } catch {}
  return { best: {}, rush: 0 };
}

function write(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

export const bestOf = (id: string): number | null => read().best[id] ?? null;

/** 최고점 갱신 — 갱신 전 최고와 새로 딴 별 수를 돌려준다 */
export function saveBest(id: string, v: number): { before: number | null; newStars: number } {
  const s = read();
  const before = s.best[id] ?? null;
  const newStars = Math.max(0, starsOf(v) - starsOf(before ?? 0));
  if (before === null || v > before) {
    s.best[id] = v;
    write(s);
  }
  return { before, newStars };
}

export function allBest(): Record<string, number> {
  return read().best;
}

export function starTotal(best: Record<string, number>) {
  const got = ANIME_LINES.reduce((n, l) => n + starsOf(best[l.id] ?? 0), 0);
  return { got, max: ANIME_LINES.length * 3 };
}

export const rushBest = () => read().rush;
export function saveRush(v: number): number {
  const s = read();
  const before = s.rush;
  if (v > before) {
    s.rush = v;
    write(s);
  }
  return before;
}
