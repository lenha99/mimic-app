import { createServiceClient } from "@/lib/supabase/service";
import { currentWeek } from "@/lib/weekly";
import { fanOwners } from "@/lib/support-server";
import { autoName, mergeRows, pickLines, ranked, type Board, type RankRow, type RankScope } from "@/lib/ear-rank";

/** 한 번에 읽는 줄 수 — 이보다 많아지면 아래쪽은 등수만 센다(count). */
const READ_MAX = 2000;

export const weekKey = () => currentWeek().id;

const display = (name: string, owner: string) => name || autoName(owner);

type ScoreRow = { owner: string; name: string; score: number; title: string; updated_at: string };

/**
 * 판 전체 줄은 30초 동안 이 서버(인스턴스) 메모리에 둔다(12/27). 판이 끝날 때마다·랭킹을 열 때마다
 * 2000줄을 새로 받아 정렬하던 것이 Vercel 무료 CPU 를 가장 많이 썼다.
 * 내 줄은 캐시와 상관없이 매번 새로 받아 끼워 넣으므로 방금 올린 내 점수·순위는 바로 맞다.
 * 남의 점수만 길어야 30초 늦다.
 */
const TABLE_TTL = 30_000;
const tables = new Map<string, { at: number; rows: ScoreRow[]; count: number }>();

async function tableFor(week: string, service: ReturnType<typeof createServiceClient>) {
  const hit = tables.get(week);
  if (hit && Date.now() - hit.at < TABLE_TTL) return hit;
  const [{ data, error }, { count }] = await Promise.all([
    service.from("ear_scores").select("owner, name, score, title, updated_at").eq("week", week).order("score", { ascending: false }).order("updated_at", { ascending: true }).limit(READ_MAX),
    service.from("ear_scores").select("owner", { count: "exact", head: true }).eq("week", week),
  ]);
  if (error || !data) return null;
  const t = { at: Date.now(), rows: data as ScoreRow[], count: count ?? data.length };
  tables.set(week, t);
  return t;
}

const byRank = (a: ScoreRow, b: ScoreRow) => b.score - a.score || (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0);

/** 랭킹판. owners = 내 이름표들(로그인이면 u:계정 과 g:기기 둘 다 — 로그인 전 기록도 내 것). 표가 없으면 null. */
export async function boardFor(scope: RankScope, owners: string[], withOthers = false): Promise<Board | null> {
  const service = createServiceClient();
  const week = scope === "week" ? weekKey() : "all";
  const [table, fresh, fans] = await Promise.all([
    tableFor(week, service),
    owners.length
      ? service.from("ear_scores").select("owner, name, score, title, updated_at").eq("week", week).in("owner", owners)
      : Promise.resolve({ data: [] as ScoreRow[], error: null }),
    fanOwners().catch(() => new Map<string, boolean>()),
  ]);
  if (!table || fresh.error) return null;
  // 캐시 속 내 줄(옛 점수)은 빼고 방금 받은 내 줄을 넣는다.
  const mine = new Set(owners);
  const myRows = (fresh.data ?? []) as ScoreRow[];
  const cachedMine = table.rows.filter((r) => mine.has(r.owner)).length;
  const data = [...table.rows.filter((r) => !mine.has(r.owner)), ...myRows].sort(byRank);
  // 판 전체를 다 받아 뒀으면 센 그대로가 정확하다. 2000줄을 넘으면 대략(내 줄만 갈아 끼운 수).
  const count = table.rows.length < READ_MAX ? data.length : table.count - cachedMine + myRows.length;
  // 같은 사람(로그인 전후 두 이름표)이 두 줄이면 높은 쪽만.
  let seenMe = false;
  const rows = data.filter((r) => {
    if (!mine.has(r.owner)) return true;
    if (seenMe) return false;
    seenMe = true;
    return true;
  });
  const all: RankRow[] = ranked(rows.map((r) => ({ name: display(r.name, r.owner), score: r.score, title: r.title, me: mine.has(r.owner), anon: !r.name, ...(fans.has(r.owner) ? { fan: true, ...(fans.get(r.owner) ? { gold: true } : {}) } : {}) })));
  const total = Math.max(count, all.length) - (data.length - rows.length);
  const me = all.find((r) => r.me) ?? null;
  const above = me ? all.filter((r) => !r.me && r.score > me.score) : [];
  const nextUp = above.length ? above[above.length - 1] : null;
  const board: Board = {
    scope,
    week,
    total,
    lines: pickLines(all, total),
    me: me ? { rank: me.rank, score: me.score, name: me.name, anon: me.anon } : null,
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

/**
 * 한 사람의 두 이름표를 하나로(12/20). from 의 줄을 to 로 옮기고 from 은 지운다.
 * - 인스타 안(g:A) → 크롬·설치한 앱(g:B): 크롬에 이미 기기값이 있으면 넘어온 값을 못 쓰니 기록을 합친다.
 * - 로그인 전(g:기기) → 계정(u:계정).
 * 같은 주가 겹치면 점수·칭호·콤보는 높은 쪽, 판 수는 더하고, 이름은 to 에 있으면 to, 없으면 from.
 * 옮길 줄이 없으면 아무것도 안 한다. 표가 없거나 실패하면 false.
 */
export async function mergeOwners(from: string, to: string): Promise<boolean> {
  if (from === to) return true;
  const service = createServiceClient();
  const cols = "week, score, title, name, combo, plays, updated_at";
  const { data: src, error } = await service.from("ear_scores").select(cols).eq("owner", from).limit(500);
  if (error) return false;
  if (!src?.length) return true;
  const { data: dst, error: e2 } = await service
    .from("ear_scores")
    .select(cols)
    .eq("owner", to)
    .in("week", src.map((r) => r.week));
  if (e2) return false;
  const rows = mergeRows(src, dst ?? [], to);
  const fromName = src.find((r) => r.name)?.name ?? "";
  const { error: e3 } = await service.from("ear_scores").upsert(rows, { onConflict: "week,owner" });
  if (e3) return false;
  await service.from("ear_scores").delete().eq("owner", from);
  if (fromName) await service.from("ear_scores").update({ name: fromName }).eq("owner", to).eq("name", "");
  return true;
}
