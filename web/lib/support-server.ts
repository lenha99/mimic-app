import { randomInt } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { isSkin, rollGift, type SkinId, type SupportStatus } from "@/lib/support";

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
  skins: r.skins.filter(isSkin) as SkinId[],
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

/** 운영자 승인 — 선물 하나 굴려 넣는다. 없는 코드면 null. */
export async function approve(code: string): Promise<{ owner: string; status: SupportStatus } | null> {
  const service = createServiceClient();
  const { data } = await service.from("supporters").select("owner, code, times, skins, lives, last_gift").eq("code", code).maybeSingle();
  if (!data) return null;
  const r = data as Row;
  const gift = rollGift(r.skins);
  const [kind, v] = gift.split(":");
  const next = {
    times: r.times + 1,
    approved_at: new Date().toISOString(),
    last_gift: gift,
    skins: kind === "skin" ? [...r.skins, v] : r.skins,
    lives: kind === "lives" ? r.lives + Number(v) : r.lives,
  };
  const { error } = await service.from("supporters").update(next).eq("code", code);
  if (error) return null;
  invalidateFans();
  return { owner: r.owner, status: toStatus({ ...r, ...next }) };
}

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

/* --- 랭킹 🍪 — 승인된 이름표 목록을 1분 동안 메모리에 ------------------------------ */

const FAN_TTL = 60_000;
let fans: { at: number; set: Set<string> } | null = null;

function invalidateFans() {
  fans = null;
}

export async function fanOwners(): Promise<Set<string>> {
  if (fans && Date.now() - fans.at < FAN_TTL) return fans.set;
  const { data, error } = await createServiceClient().from("supporters").select("owner").gt("times", 0).limit(5000);
  const set = new Set(error ? [] : (data ?? []).map((r) => (r as { owner: string }).owner));
  fans = { at: Date.now(), set };
  return set;
}

/** 로그인 전 기기로 후원했는데 지금 로그인했으면 줄을 계정으로 옮긴다 — 랭킹 🍪 가 계정 줄에 붙게. */
export async function claimGuest(guest: string, account: string): Promise<void> {
  const service = createServiceClient();
  const { data } = await service.from("supporters").select("owner").eq("owner", account).maybeSingle();
  if (data) return;
  const { error } = await service.from("supporters").update({ owner: account }).eq("owner", guest);
  if (!error) invalidateFans();
}
