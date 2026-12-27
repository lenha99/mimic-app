import { unstable_cache } from "next/cache";
import { config } from "./config";

export type Meme = {
  id: string;
  title: string;
  source: string;
  emoji: string;
  plays?: number;
  /** 따라 말할 대사. 말소리 밈에만 있다 — 동물 소리는 없다. */
  line?: string;
  /** 미공개. 목록에는 안 뜨고 직링크로만 열린다 (실기기 확인용). */
  draft?: boolean;
  /** 유튜브 영상을 구간으로 보여준다. 채점 기준이 아니라 화면 재생용이다. */
  youtube?: YoutubeClip;
};

export type YoutubeClip = { id: string; start: number; end: number };

/**
 * 서버가 응답하지 않을 때 쓰는 폴백. 카탈로그와 같은 내용이다.
 * 카탈로그가 Supabase 로 옮겨가면 (#18) 이 상수는 지운다.
 */
// <generated:catalog> — content/registry.json 에서 생성. 직접 고치지 말 것.
const FALLBACK: Meme[] = [
  { id: "muyaho", title: "무야호", source: "무한도전", emoji: "🎉", plays: 0, line: "무야호~!" },
  { id: "eoiga_eopne", title: "어이가 없네", source: "베테랑", emoji: "😑", plays: 0, line: "어이가 없네", youtube: {"id": "zASuuYQFht4", "start": 93, "end": 99} },
  { id: "geoje_yaho", title: "거제 야호", source: "원이 · 리센느 미나미", emoji: "🏝️", plays: 0, line: "거제! 야호!", youtube: {"id": "OrCOflk2QmQ", "start": 1325, "end": 1329} },
  { id: "galbi_tongdak", title: "이것은 갈비인가 통닭인가", source: "극한직업", emoji: "🍗", plays: 0, line: "지금까지 이런 맛은 없었다. 이것은 갈비인가, 통닭인가", youtube: {"id": "0gyXX7n5yK0", "start": 0, "end": 3} },
  { id: "mohito", title: "모히또 가서 몰디브 한 잔", source: "내부자들", emoji: "🍹", plays: 0, line: "모히또 가서 몰디브나 한 잔 할라니까", youtube: {"id": "OKr3Ay1tPHo", "start": 19, "end": 23} },
  { id: "choeseon", title: "이게 최선입니까?", source: "시크릿가든", emoji: "🧐", plays: 0, line: "이게 최선입니까? 확실해요?", youtube: {"id": "yxO-0H3ON94", "start": 0, "end": 4} },
  { id: "neona_jal", title: "너나 잘하세요", source: "친절한 금자씨", emoji: "💅", plays: 0, line: "너나 잘하세요", youtube: {"id": "-FJ6SmTuEsg", "start": 23, "end": 26} },
  { id: "huryeon", title: "속이 후련했냐", source: "해바라기", emoji: "🌻", plays: 0, line: "꼭 그렇게 다 가져가야만 속이 후련했냐!", youtube: {"id": "6YiptHanj8Q", "start": 0, "end": 7} },
  { id: "gyehoek", title: "너는 계획이 다 있구나", source: "기생충", emoji: "🪨", plays: 0, line: "너는 계획이 다 있구나", youtube: {"id": "YhaYoV9YXXU", "start": 14, "end": 17} },
  { id: "neugeu_seojang", title: "느그 서장 남천동 살제", source: "범죄와의 전쟁", emoji: "🚔", plays: 0, line: "느그 서장 남천동 살제?", youtube: {"id": "TJJWAe0xqVM", "start": 37, "end": 40} },
  { id: "idae", title: "나 이대 나온 여자야", source: "타짜", emoji: "💄", plays: 0, line: "나 이대 나온 여자야", youtube: {"id": "mmBUUHwx1gk", "start": 3, "end": 6} },
  { id: "sara_itne", title: "살아있네", source: "범죄와의 전쟁", emoji: "🔥", plays: 0, line: "살아있네~", youtube: {"id": "IPmazTWInbI", "start": 0, "end": 3} },
  { id: "deuruwa", title: "드루와", source: "신세계", emoji: "🚪", plays: 0, line: "드루와", youtube: {"id": "nZ5aZAyB4m4", "start": 0, "end": 2} },
  { id: "rooster", title: "꼬끼오", source: "수탉", emoji: "🐓", plays: 0 },
  { id: "cat", title: "야오옹", source: "고양이", emoji: "🐱", plays: 0 },
  { id: "goat", title: "메에에", source: "염소", emoji: "🐐", plays: 0 },
  { id: "wolf", title: "아우우", source: "늑대", emoji: "🐺", plays: 0 },
  { id: "cow", title: "음메에", source: "소", emoji: "🐄", plays: 0 },
  { id: "dolphin", title: "이이익", source: "돌고래", emoji: "🐬", plays: 0 },
];
// </generated:catalog>

/**
 * 제목과 겹치지 않을 때만 대사를 돌려준다.
 *
 * 말소리 밈은 제목이 대사에서 따온 경우가 많다("밥은 먹고 다니냐" / "무야호").
 * 그럴 때 둘을 나란히 찍으면 같은 말이 두 번 나와서, 대사가 정보가 아니라
 * 장식이 된다. 반대로 "동작 그만" → "동작 그만, 밑장 빼기냐"처럼 대사가 더
 * 길면 그게 실제로 뭘 외쳐야 하는지 알려주는 유일한 정보다.
 */
export function extraLine(meme: Meme): string | null {
  if (!meme.line) return null;
  const bare = (s: string) => s.replace(/[\s~!?.,·'"“”‘’]/g, "");
  return bare(meme.line) === bare(meme.title) ? null : meme.line;
}

/**
 * 도전한 사람 수 — 보여줄 만할 때만.
 *
 * 숫자는 서버가 실제 채점 기록으로 센 사람 수다(modal_app.memes). "2명 도전"은
 * 사회적 증거가 아니라 반대 신호라, 그보다 적으면 아예 숨긴다.
 */
const SHOW_PLAYS_FROM = 10;

export function playCount(meme: Meme): number | null {
  return typeof meme.plays === "number" && meme.plays >= SHOW_PLAYS_FROM ? meme.plays : null;
}

export type MemeListResult = {
  memes: Meme[];
  /** 폴백을 썼는지 — 화면에 서버 상태를 정직하게 표시하기 위해 필요하다. */
  stale: boolean;
};

/**
 * 서버 응답은 UGC 업로드까지 섞인 남의 입력이다. 캐스팅으로 믿지 말고 거른다.
 * 어긋난 항목은 렌더 때 undefined 로 터지는 대신 조용히 빠진다.
 */
function normalizeMeme(raw: unknown): Meme | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);

  const id = str(r.id);
  const title = str(r.title);
  if (!id || !title) return null;

  const plays = typeof r.plays === "number" && Number.isFinite(r.plays) ? r.plays : undefined;
  const youtube = normalizeYoutube(r.youtube);
  return {
    id,
    title,
    source: str(r.source) ?? "",
    emoji: str(r.emoji) ?? "🎙",
    ...(plays !== undefined ? { plays } : {}),
    ...(str(r.line) ? { line: str(r.line) } : {}),
    ...(r.draft === true ? { draft: true as const } : {}),
    ...(youtube ? { youtube } : {}),
  };
}

/** 영상 ID는 11자 고정, 구간은 0 이상 정수이고 끝이 시작보다 뒤여야 한다. */
function normalizeYoutube(raw: unknown): YoutubeClip | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const y = raw as Record<string, unknown>;
  const id = typeof y.id === "string" && /^[A-Za-z0-9_-]{11}$/.test(y.id) ? y.id : null;
  const start = Number.isInteger(y.start) && (y.start as number) >= 0 ? (y.start as number) : null;
  const end = Number.isInteger(y.end) && (y.end as number) > (start ?? Infinity) ? (y.end as number) : null;
  if (!id || start === null || end === null) return undefined;
  return { id, start, end };
}

/**
 * Modal 에서 목록을 받는다. 실패하면 던진다 — 그래야 아래 캐시가 지난 목록을 지킨다.
 *
 * fetch 의 `next.revalidate` 를 쓰면 안 된다. Next 는 만료된 캐시를 새로 받을 때
 * signal 을 떼어 버려서(patch-fetch 의 isStale) 8초 제한이 사라지고, Modal 이 느린 날
 * 페이지 함수가 300초까지 매달렸다. 캐시는 unstable_cache 가, 제한은 이 fetch 가 맡는다.
 */
async function fetchMemes(includeDraft: boolean): Promise<Meme[]> {
  const url = includeDraft
    ? `${config.memesUrl}${config.memesUrl.includes("?") ? "&" : "?"}include_draft=1`
    : config.memesUrl;

  // Modal 은 콜드 스타트가 있으므로 넉넉히 기다리되, 무한정 매달리지는 않는다.
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`memes ${res.status}`);

  const body: unknown = await res.json();
  const list = Array.isArray(body) ? body : (body as { memes?: unknown })?.memes;
  if (!Array.isArray(list)) throw new Error("memes: 목록이 아니다");

  const memes = list.map(normalizeMeme).filter((m): m is Meme => m !== null);
  if (memes.length === 0) throw new Error("memes: 비었다");
  return memes;
}

// 1시간 캐시(12/27, 5분 → 1시간). 이 값이 이걸 쓰는 페이지의 revalidate 를 끌어내린다 — 5분이면 홈 등이 5분마다 다시 그려졌다. 매 요청 Modal 을 부르면 홈이 정적 페이지가 될 수 없고,
// 목록은 하루에 몇 번 바뀌지도 않는다.
const cachedMemes = unstable_cache(fetchMemes, ["memes"], { revalidate: 3600 });

/**
 * @param includeDraft 미공개(draft) 밈까지 받는다. 개별 챌린지 페이지는 직링크로
 *   미리 확인할 수 있어야 하므로 켜고, 홈 목록은 끈다.
 */
export async function getMemes(
  { includeDraft = false }: { includeDraft?: boolean } = {},
): Promise<MemeListResult> {
  try {
    return { memes: await cachedMemes(includeDraft), stale: false };
  } catch {
    return { memes: FALLBACK, stale: true };
  }
}
