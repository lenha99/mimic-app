import { isAdmin } from "@/lib/admin";
import { approve } from "@/lib/support-server";

/** 운영자 — 후원 코드 승인(입금 확인 뒤). 승인마다 랜덤 선물 하나. */
export async function POST(req: Request) {
  if (!(await isAdmin())) return Response.json({ error: "운영자만 쓸 수 있어요." }, { status: 403 });
  const { code } = (await req.json().catch(() => ({}))) as { code?: unknown };
  const clean = typeof code === "string" ? code.trim().toUpperCase().replace(/^코코/, "코코").replace(/\s+/g, "") : "";
  const full = clean.startsWith("코코") ? clean : `코코${clean}`;
  if (!/^코코[A-Z0-9]{4}$/.test(full)) return Response.json({ error: "코드 모양이 아니에요 (예: 코코7K3F)" }, { status: 400 });
  const done = await approve(full);
  if (!done) return Response.json({ error: `${full} 코드를 찾지 못했어요` }, { status: 404 });
  return Response.json(done);
}
