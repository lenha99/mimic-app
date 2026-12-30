import { randomInt } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { once, ownerTarget, pushTo, quietHours, subsOf } from "@/lib/notify-server";
import { addBatch, isOwned, MAX_AMOUNT, rollGift, type SupportStatus } from "@/lib/support";

/**
 * 코코 후원 — 서버 전용(12/27). 표: supporters (마이그레이션 42). 표가 없으면 전부 null/빈 값을 돌려
 * 화면은 코드 없이 계좌만 보여 준다.
 */

/** 헷갈리는 글자(0·O·1·I·L) 뺀 것. 입금자명 칸이 짧아 "코코"+4글자 = 6글자 */
const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => "코코" + Array.from({ length: 4 }, () => ALPHA[randomInt(ALPHA.length)]).join("");

type Row = { owner: string; code: string; times: number; skins: string[]; lives: number; last_gift: string; created_at?: string; approved_at?: string | null };

const toStatus = (r: Row): SupportStatus => ({
  code: r.code,
  times: r.times,
  skins: r.skins.filter(isOwned),
  lives: r.lives,
  gift: r.last_gift,
});

/** 내 이름표들 중 후원 줄 — 승인된 줄이 있으면 그쪽(로그인 전 기기로 후원했어도 보이게). */
async function rowFor(owners: string[]): Promise<Row | null | undefined> {
  if (!owners.length) return undefined;
  const { data, error } = await createServiceClient()
    .from("supporters")
    .select("owner, code, times, skins, lives, last_gift")
    .in("owner", owners);
  if (error) return null;
  const rows = (data ?? []) as Row[];
  return rows.sort((a, b) => b.times - a.times || b.lives - a.lives)[0];
}

export async function statusFor(owners: string[]): Promise<SupportStatus | null | undefined> {
  const r = await rowFor(owners);
  return r ? toStatus(r) : r;
}

/** 후원 코드 — 있으면 그대로, 없으면 새로. 표가 없으면 null. */
export async function codeFor(owner: string, owners: string[]): Promise<SupportStatus | null> {
  const have = await rowFor(owners);
  if (have === null) return null;
  if (have) return toStatus(have);
  const service = createServiceClient();
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const { error } = await service.from("supporters").insert({ owner, code });
    if (!error) return { code, times: 0, skins: [], lives: 0, gift: "" };
    // 같은 owner 가 동시에 만들었으면 그 줄을 쓴다. 코드가 겹쳤으면 다시 굴린다.
    const again = await rowFor([owner]);
    if (again) return toStatus(again);
  }
  return null;
}

/**
 * 운영자 승인 — 받은 금액의 확률로 선물을 굴려 넣고 후원자에게 알린다.
 * expect = 운영자 화면이 보고 있던 승인 횟수. 그 사이 이미 승인됐으면(두 번 누름) 아무것도 안 준다.
 */
export async function approve(
  code: string,
  amount: number,
  expect: number | null,
): Promise<{ gifts: string[]; status: SupportStatus; pushed: boolean } | "missing" | "stale" | "failed"> {
  const service = createServiceClient();
  const { data, error: e1 } = await service.from("supporters").select("owner, code, times, skins, lives, last_gift").eq("code", code).maybeSingle();
  if (e1) return "failed";
  if (!data) return "missing";
  const r = data as Row;
  if (expect !== null && expect !== r.times) return "stale";
  const gifts = [rollGift(amount, r.times === 0, r.skins, () => randomInt(1_000_000) / 1_000_000)];
  const of = (kind: string) => gifts.filter((g) => g.startsWith(`${kind}:`)).map((g) => g.slice(kind.length + 1));
  const next = {
    times: r.times + 1,
    approved_at: new Date().toISOString(),
    last_gift: addBatch(r.last_gift, gifts),
    skins: [...r.skins, ...of("item")],
    lives: r.lives + of("lives").reduce((n, v) => n + Number(v), 0),
  };
  // times·lives 가 읽은 그대로일 때만 — 동시에 두 번 승인하거나, 그 순간 목숨을 써도 어긋나지 않게.
  const { data: saved, error } = await service.from("supporters").update(next).eq("code", code).eq("times", r.times).eq("lives", r.lives).select("code");
  if (error) return "failed";
  if (!saved?.length) return "stale";
  invalidateFans();
  await once(`${PAID}${code}:${next.times}:${amount}`, service);
  const to = ownerTarget(r.owner, r.owner.startsWith("u:") ? r.owner.slice(2) : null);
  const subs = quietHours() ? [] : await subsOf(to, service).catch(() => []);
  await pushTo(subs, { title: "🎁 코코 선물 상자가 도착했어요!", body: "뭐가 들었을까요? 지금 열어 보세요", url: "/ear", tag: "support-gift" }, service).catch(() => {});
  return { gifts, status: toStatus({ ...r, ...next }), pushed: subs.length > 0 };
}

/* --- "보냈어요" · 받은 금액 -------------------------------------------------------
 * 표를 새로 안 만들려고 한 번만 적히는 표(notif_sent)를 쓴다.
 *   support:sent:<코드>:<그때 승인 횟수>:<금액>  — 승인되면 횟수가 늘어 저절로 옛것이 된다
 *   support:paid:<코드>:<승인 번호>:<금액>       — 받은 금액 기록
 */
const SENT = "support:sent:";
const PAID = "support:paid:";

/**
 * 후원자가 "보냈어요"를 눌렀다 — 적어 두고 운영자 폰에 알린다. 적힌 금액을 돌려준다(줄이 없으면 null).
 * more = 확인을 기다리는 중에 또 보냈다 → 아직 승인 안 된 금액에 더한다(운영자 목록엔 합친 금액 한 줄).
 */
export async function markSent(owners: string[], add: number, more: boolean): Promise<number | null> {
  const r = await rowFor(owners);
  if (!r) return null;
  const service = createServiceClient();
  let amount = add;
  if (more) {
    const { data } = await service.from("notif_sent").select("key").like("key", `${SENT}${r.code}:${r.times}:%`);
    amount = Math.min(MAX_AMOUNT, add + Math.max(0, ...(data ?? []).map((n) => Number(n.key.split(":").pop()) || 0)));
  }
  // 같은 금액을 두 번 눌러도 한 번만 적히고 한 번만 울린다.
  if (!(await once(`${SENT}${r.code}:${r.times}:${amount}`, service))) return amount;
  if (quietHours()) return amount;
  const { data: admins } = await service.from("admins").select("user_id").limit(5);
  const subs = (await Promise.all((admins ?? []).map((a) => subsOf({ userId: a.user_id }, service)))).flat();
  await pushTo(subs, { title: `🍪 ${r.code} · ${amount.toLocaleString("ko-KR")}원 보냈대요`, body: "입금 확인하고 승인만 누르면 선물이 가요", url: "/admin/support", tag: `support-${r.code}` }, service).catch(() => {});
  return amount;
}

/** 입금이 없던 "보냈어요" 치우기 */
export async function clearSent(code: string): Promise<void> {
  await createServiceClient().from("notif_sent").delete().like("key", `${SENT}${code}:%`);
}

export type Note = { code: string; times: number; amount: number; at: string };
async function notes(prefix: string): Promise<Note[]> {
  const { data } = await createServiceClient().from("notif_sent").select("key, sent_at").like("key", `${prefix}%`).order("sent_at", { ascending: false }).limit(1000);
  return (data ?? []).map((n) => {
    const [code, times, amount] = n.key.slice(prefix.length).split(":");
    return { code, times: Number(times), amount: Number(amount), at: n.sent_at };
  });
}
export const sentNotes = () => notes(SENT);
export const paidNotes = () => notes(PAID);

/** 후원 목숨 하나 쓰기 — 남은 수, 없으면 -1. */
export async function spendLife(owners: string[]): Promise<number> {
  if (!owners.length) return -1;
  const { data, error } = await createServiceClient().rpc("support_use_life", { p_owners: owners });
  if (error || data === null || data === undefined) return -1;
  return Number(Array.isArray(data) ? data[0] : data);
}

export async function listSupporters(): Promise<Row[] | null> {
  const { data, error } = await createServiceClient()
    .from("supporters")
    .select("owner, code, times, skins, lives, last_gift, created_at, approved_at")
    .order("created_at", { ascending: false })
    .limit(200);
  return error ? null : ((data ?? []) as Row[]);
}

/* --- 랭킹 🍪 — 승인된 이름표(값 = 황금 코코를 가졌나)를 1분 동안 메모리에 ------------------------------ */

const FAN_TTL = 60_000;
let fans: { at: number; map: Map<string, boolean> } | null = null;

function invalidateFans() {
  fans = null;
}

export async function fanOwners(): Promise<Map<string, boolean>> {
  if (fans && Date.now() - fans.at < FAN_TTL) return fans.map;
  const { data, error } = await createServiceClient().from("supporters").select("owner, skins").gt("times", 0).limit(5000);
  const map = new Map((error ? [] : (data ?? [])).map((r) => [r.owner, r.skins.includes("coco_gold")] as const));
  fans = { at: Date.now(), map };
  return map;
}

/** 로그인 전 기기로 후원했는데 지금 로그인했으면 줄을 계정으로 옮긴다 — 랭킹 🍪 가 계정 줄에 붙게. */
export async function claimGuest(guest: string, account: string): Promise<void> {
  const service = createServiceClient();
  const { data } = await service.from("supporters").select("owner").eq("owner", account).maybeSingle();
  if (data) return;
  const { error } = await service.from("supporters").update({ owner: account }).eq("owner", guest);
  if (!error) invalidateFans();
}
