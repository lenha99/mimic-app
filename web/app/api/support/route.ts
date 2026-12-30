import { createClient } from "@/lib/supabase/server";
import { claimGuest, codeFor, markSent, statusFor, spendLife } from "@/lib/support-server";
import { MAX_AMOUNT, MIN_AMOUNT } from "@/lib/support";
import { allow, clientIp, tooMany } from "@/lib/rate-limit";

/**
 * 코코 후원(12/27).
 * GET  ?client=…                     — 내 후원 상태(코드·승인 횟수·선물·남은 후원 목숨). 없으면 { status: null }
 * POST { client }                    — 후원 코드 받기(없으면 새로)
 * POST { client, action: "life" }    — 후원 목숨 하나 쓰기 → { left } (없으면 409)
 * POST { client, action: "sent", amount, more? } — "보냈어요" → 운영자 목록에 뜨고 폰에 알림. more 면 기다리던 금액에 더함
 * 표가 없으면(마이그레이션 42 전) 503 — 화면은 코드 없이 계좌만 보여 준다.
 */
const CLIENT = /^[a-z0-9]{8,40}$/;
const noStore = { "cache-control": "no-store" };

async function owners(client: string | null): Promise<string[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return [user ? `u:${user.id}` : null, client ? `g:${client}` : null].filter((x): x is string => Boolean(x));
}

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("client") ?? "";
  const all = await owners(CLIENT.test(raw) ? raw : null);
  if (all.length === 2) await claimGuest(all[1], all[0]).catch(() => {});
  const status = await statusFor(all);
  if (status === null) return Response.json({ error: "not-ready" }, { status: 503, headers: noStore });
  return Response.json({ status: status ?? null }, { headers: noStore });
}

export async function POST(req: Request) {
  if (!allow(`support:${clientIp(req)}`, 30, 3_600_000)) return tooMany("slow down");
  const body = (await req.json().catch(() => ({}))) as { client?: unknown; action?: unknown; amount?: unknown; more?: unknown };
  const client = typeof body.client === "string" && CLIENT.test(body.client) ? body.client : null;
  const all = await owners(client);
  if (!all.length) return Response.json({ error: "no owner" }, { status: 400 });

  if (body.action === "life") {
    const left = await spendLife(all);
    if (left < 0) return Response.json({ error: "no lives" }, { status: 409, headers: noStore });
    return Response.json({ left }, { headers: noStore });
  }

  if (body.action === "sent") {
    const amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) return Response.json({ error: "bad amount" }, { status: 400 });
    const noted = await markSent(all, amount, body.more === true);
    return Response.json({ amount: noted }, { status: noted === null ? 404 : 200, headers: noStore });
  }

  const status = await codeFor(all[0], all);
  if (!status) return Response.json({ error: "not-ready" }, { status: 503, headers: noStore });
  return Response.json({ status }, { headers: noStore });
}
