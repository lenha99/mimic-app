import { createClient } from "@/lib/supabase/server";
import { cleanName } from "@/lib/ear-rank";
import { renameOwner } from "@/lib/ear-rank-server";
import { allow, clientIp, tooMany } from "@/lib/rate-limit";

/** 랭킹 이름 바꾸기 — 이 사람(계정 또는 기기)의 모든 줄. 빈 이름은 "익명 #번호"로 돌아간다. */
const CLIENT = /^[a-z0-9]{8,40}$/;

export async function POST(req: Request) {
  if (!allow(`ear-name:${clientIp(req)}`, 20, 3_600_000)) return tooMany("slow down");
  const body = (await req.json().catch(() => ({}))) as { client?: unknown; name?: unknown };
  const client = typeof body.client === "string" && CLIENT.test(body.client) ? body.client : null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const owner = user ? `u:${user.id}` : client ? `g:${client}` : null;
  if (!owner) return Response.json({ error: "no owner" }, { status: 400 });
  const ok = await renameOwner(owner, cleanName(body.name));
  return Response.json({ ok }, { status: ok ? 200 : 503 });
}
