import { pageFor, weekKey } from "@/lib/ear-rank-server";
import { LIST_MAX_PAGE, type RankPage } from "@/lib/ear-rank";

/**
 * 전체 랭킹 둘러보기(1/3) — 50명씩. GET ?board=<이번 주 id>|all&page=0…
 *
 * 누가 보든 같은 내용이라 CDN 이 5분 동안 들고 있는다(Vercel CPU 아끼기) — 많은 사람이 넘겨 봐도
 * 서버는 한 쪽에 5분에 한 번쯤만 일한다. 그래서 여기엔 "나"를 넣지 않는다. 내 줄은 화면이 등수·이름으로 찾는다.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const board = q.get("board") ?? "";
  const page = Number(q.get("page") ?? "0");
  if ((board !== "all" && board !== weekKey()) || !Number.isInteger(page) || page < 0 || page > LIST_MAX_PAGE)
    return Response.json({ error: "bad request" }, { status: 400, headers: { "cache-control": "no-store" } });
  const out: RankPage | null = await pageFor(board, page);
  if (!out) return Response.json({ error: "not-ready" }, { status: 503, headers: { "cache-control": "no-store" } });
  return Response.json(out, { headers: { "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } });
}
