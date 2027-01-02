import { createClient } from "@/lib/supabase/server";
import { EAR_DEFAULTS, replayLog, titleFor } from "@/lib/ear";
import { cleanName, type RankScope } from "@/lib/ear-rank";
import { boardFor, mergeOwners, submitRun } from "@/lib/ear-rank-server";
import { allow, clientIp, tooMany } from "@/lib/rate-limit";

/**
 * 음감 게임 전체 랭킹(12/16).
 * GET  ?scope=week|all&client=…&others=1 — 랭킹판(1·2·3등 + 내 앞뒤). others=1 이면 판 도중 실시간 순위용 점수 목록도.
 * POST { client, seed, log, name } — 한 판 기록. 점수는 받지 않고 log 를 다시 돌려(replayLog) 계산한다.
 * 표가 없으면(마이그레이션 41 전) 503 — 화면은 랭킹만 숨긴다.
 */
const CLIENT = /^[a-z0-9]{8,40}$/;
const noStore = { "cache-control": "no-store" };

async function owners(client: string | null): Promise<{ owner: string | null; all: string[] }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const all = [user ? `u:${user.id}` : null, client ? `g:${client}` : null].filter((x): x is string => Boolean(x));
  return { owner: all[0] ?? null, all };
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const scope: RankScope = q.get("scope") === "all" ? "all" : "week";
  const client = CLIENT.test(q.get("client") ?? "") ? q.get("client") : null;
  const { all } = await owners(client);
  const board = await boardFor(scope, all, { others: q.get("others") === "1" && scope === "week" });
  if (!board) return Response.json({ error: "not-ready" }, { status: 503, headers: noStore });
  return Response.json(board, { headers: noStore });
}

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!allow(`ear-rank:${ip}`, 60, 3_600_000)) return tooMany("slow down");
  const body = (await req.json().catch(() => ({}))) as { client?: unknown; seed?: unknown; log?: unknown; name?: unknown };
  const client = typeof body.client === "string" && CLIENT.test(body.client) ? body.client : null;
  const { owner, all } = await owners(client);
  if (!owner) return Response.json({ error: "no owner" }, { status: 400 });

  // 로그인했는데 이 기기에 로그인 전 기록이 남아 있으면 계정으로 옮긴다(12/20) — 다른 폰에서 로그인해도 보이게.
  if (all.length === 2) await mergeOwners(all[1], all[0]).catch(() => false);

  const run = replayLog(Number(body.seed), body.log, EAR_DEFAULTS);
  if (!run) return Response.json({ error: "bad log" }, { status: 422 });
  // 0점은 표에 안 올리지만 몇 등인지는 알려 준다.
  if (run.score <= 0) {
    const week = await boardFor("week", all, { runScore: 0 });
    return Response.json({ score: 0, week, all: null }, { headers: noStore });
  }

  const ok = await submitRun(owner, { score: run.score, title: titleFor(run.finest).id, combo: run.bestCombo }, cleanName(body.name));
  if (!ok) return Response.json({ error: "not-ready" }, { status: 503 });
  const [week, ever] = await Promise.all([boardFor("week", all, { runScore: run.score }), boardFor("all", all)]);
  return Response.json({ score: run.score, week, all: ever ? { rank: ever.me?.rank ?? null, total: ever.total } : null }, { headers: noStore });
}
