import { isAdmin } from "@/lib/admin";
import { MAX_AMOUNT, MIN_AMOUNT } from "@/lib/support";
import { approve, clearSent } from "@/lib/support-server";

/**
 * 운영자 — 후원 승인(입금 확인 뒤).
 * POST { code, amount, times? } — 금액의 확률로 선물을 보낸다. times 는 화면이 보던 승인 횟수(두 번 누름 막기)
 * POST { code, action: "clear" } — 입금이 없던 "보냈어요" 치우기
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return Response.json({ error: "운영자만 쓸 수 있어요." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; amount?: unknown; times?: unknown; action?: unknown };
  const clean = typeof body.code === "string" ? body.code.toUpperCase().replace(/\s+/g, "") : "";
  const full = clean.startsWith("코코") ? clean : `코코${clean}`;
  if (!/^코코[A-Z0-9]{4}$/.test(full)) return Response.json({ error: "코드 모양이 아니에요 (예: 코코7K3F)" }, { status: 400 });
  if (body.action === "clear") {
    await clearSent(full);
    return Response.json({ ok: true });
  }
  const amount = Number(body.amount);
  if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) return Response.json({ error: "금액을 확인해 주세요 (100원 이상)" }, { status: 400 });
  const done = await approve(full, amount, typeof body.times === "number" ? body.times : null);
  if (done === "missing") return Response.json({ error: `${full} 코드를 찾지 못했어요` }, { status: 404 });
  if (done === "stale") return Response.json({ error: "방금 바뀌었어요 — 새로고침하고 확인해 주세요" }, { status: 409 });
  if (done === "failed") return Response.json({ error: "저장이 안 됐어요 — 다시 눌러 주세요" }, { status: 503 });
  return Response.json(done);
}
