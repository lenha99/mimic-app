import { createServiceClient } from "@/lib/supabase/service";
import { currentWeek, guestName } from "@/lib/weekly";
import { pickLines, ranked, type Board, type RankRow, type RankScope } from "@/lib/ear-rank";

/** 한 번에 읽는 줄 수 — 이보다 많아지면 아래쪽은 등수만 센다(count). */
const READ_MAX = 2000;

export const weekKey = () => currentWeek().id;

const display = (name: string, owner: string) => name || guestName(owner).replace("익명의 목소리", "익명");

/** 랭킹판. owners = 내 이름표들(로그인이면 u:계정 과 g:기기 둘 다 — 로그인 전 기록도 내 것). 표가 없으면 null. */
export async function boardFor(scope: RankScope, owners: string[], withOthers = false): Promise<Board | null> {
  const service = createServiceClient();
  const week = scope === "week" ? weekKey() : "all";
  const [{ data, error }, { count }] = await Promise.all([
    service.from("ear_scores").select("owner, name, score, title, updated_at").eq("week", week).order("score", { ascending: false }).order("updated_at", { ascending: true }).limit(READ_MAX),
    service.from("ear_scores").select("owner", { count: "exact", head: true }).eq("week", week),
  ]);
  if (error || !data) return null;
  // 같은 사람(로그인 전후 두 이름표)이 두 줄이면 높은 쪽만.
  const mine = new Set(owners);
  let seenMe = false;
  const rows = data.filter((r) => {
    if (!mine.has(r.owner)) return true;
    if (seenMe) return false;
    seenMe = true;
    return true;
  });
  const all: RankRow[] = ranked(rows.map((r) => ({ name: display(r.name, r.owner), score: r.score, title: r.title, me: mine.has(r.owner) })));
  const total = Math.max(count ?? all.length, all.length) - (data.length - rows.length);
  const me = all.find((r) => r.me) ?? null;
  const above = me ? all.filter((r) => !r.me && r.score > me.score) : [];
  const nextUp = above.length ? above[above.length - 1] : null;
  const board: Board = {
    scope,
    week,
    total,
    lines: pickLines(all, total),
    me: me ? { rank: me.rank, score: me.score, name: me.name } : null,
    next: nextUp ? { rank: nextUp.rank, name: nextUp.name, score: nextUp.score } : null,
  };
  if (withOthers) board.others = all.filter((r) => !r.me).slice(0, 300).map((r) => [r.score, r.name]);
  return board;
}

/** 한 판 올리기 — 그 주·역대 둘 다 "더 높을 때만". 표가 없으면 false. */
export async function submitRun(owner: string, run: { score: number; title: string; combo: number }, name: string): Promise<boolean> {
  const service = createServiceClient();
  const { error } = await service.rpc("ear_submit", {
    p_owner: owner,
    p_week: weekKey(),
    p_score: run.score,
    p_title: run.title,
    p_name: name,
    p_combo: run.combo,
  });
  return !error;
}

/** 이름 바꾸기 — 이 사람의 모든 줄. */
export async function renameOwner(owner: string, name: string): Promise<boolean> {
  const { error } = await createServiceClient().from("ear_scores").update({ name }).eq("owner", owner);
  return !error;
}
