import { createClient } from "@/lib/supabase/server";
import { mergeOwners } from "@/lib/ear-rank-server";
import { claimGuest } from "@/lib/support-server";
import { allow, clientIp, tooMany } from "@/lib/rate-limit";

/**
 * 기기값 둘을 한 사람으로(12/20). 인스타 안 브라우저(from)에서 크롬·설치한 앱(client)으로 넘어왔는데
 * 크롬에 이미 다른 기기값이 있을 때 부른다 — 안 부르면 앱에서 "다른 사람"이 된다.
 * 로그인했으면 계정으로 모은다. from 은 넘어온 주소(?cid=)에만 있던 값이라 그 사람만 안다.
 */
const CLIENT = /^[a-z0-9]{8,40}$/;

export async function POST(req: Request) {
  if (!allow(`ear-merge:${clientIp(req)}`, 10, 3_600_000)) return tooMany("slow down");
  const body = (await req.json().catch(() => ({}))) as { client?: unknown; from?: unknown };
  const client = typeof body.client === "string" && CLIENT.test(body.client) ? body.client : null;
  const from = typeof body.from === "string" && CLIENT.test(body.from) ? body.from : null;
  if (!client || !from) return Response.json({ error: "bad request" }, { status: 400 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const to = user ? `u:${user.id}` : `g:${client}`;
  const ok = await mergeOwners(`g:${from}`, to);
  // 인스타 안에서 후원했으면 선물도 따라온다.
  await claimGuest(`g:${from}`, to).catch(() => {});
  return Response.json({ ok }, { status: ok ? 200 : 503 });
}
