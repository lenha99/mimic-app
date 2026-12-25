import { mergeOwners } from "@/lib/ear-rank-server";
import { normalizeAvatar } from "@/lib/avatar";
import { kstStamp, notify } from "@/lib/notify-server";
import { afterFollow } from "@/lib/pass-server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * 목소리 구독 · 메시지 요청 — 서버 전용.
 *
 * 메시지는 인스타의 "메시지 요청"처럼: 구독한 사람만 말을 걸 수 있고, 상대가 받아주기(또는
 * 답장하기) 전엔 메시지 1개만 보낼 수 있다. 출전자가 아직 몇 명뿐이라 한 명이 질려서 떠나면
 * 전체의 큰 몫이 사라진다 — 칭찬은 전하고 도배는 막는 선이다.
 */
type Service = ReturnType<typeof createServiceClient>;

export async function currentUserId(): Promise<string | null> {
  try {
    const {
      data: { user },
    } = await (await createClient()).auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

export type PublicProfile = { id: string; nickname: string; avatar: ReturnType<typeof normalizeAvatar>; dmPolicy: "followers" | "off" };

export async function profileById(id: string, service: Service = createServiceClient()): Promise<PublicProfile | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await service.from("profiles").select("id, nickname, avatar, dm_policy").eq("id", id).maybeSingle();
  return data ? { id: data.id, nickname: data.nickname, avatar: normalizeAvatar(data.avatar), dmPolicy: data.dm_policy ?? "followers" } : null;
}

export async function profileByNickname(nickname: string, service: Service = createServiceClient()): Promise<PublicProfile | null> {
  const { data, error } = await service.from("profiles").select("id, nickname, avatar, dm_policy").eq("nickname", nickname).maybeSingle();
  if (error) throw new Error("profiles 를 못 읽었다", { cause: error }); // 404 로 보이면 안 된다
  return data ? { id: data.id, nickname: data.nickname, avatar: normalizeAvatar(data.avatar), dmPolicy: data.dm_policy ?? "followers" } : null;
}

export async function nicknames(ids: string[], service: Service = createServiceClient()): Promise<Map<string, PublicProfile>> {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return new Map();
  const { data } = await service.from("profiles").select("id, nickname, avatar, dm_policy").in("id", uniq);
  return new Map(
    (data ?? []).map((p) => [p.id, { id: p.id, nickname: p.nickname, avatar: normalizeAvatar(p.avatar), dmPolicy: p.dm_policy ?? "followers" }]),
  );
}

/**
 * 구독 이름표 — weekly_entries.owner 와 같다: 'u:<계정 id>' 또는 'g:<기기 id>'.
 * 손님도 구독하고 구독받는다(로그인 문턱이 곧 이탈). 로그인하면 claimGuest 로 계정에 옮긴다.
 */
const CLIENT = /^[a-z0-9]{8,40}$/;
const UUID = /^[0-9a-f-]{36}$/i;
export const userKey = (id: string) => `u:${id}`;
export function whoOf(userId: string | null, client: unknown): string | null {
  if (userId) return userKey(userId);
  return typeof client === "string" && CLIENT.test(client) ? `g:${client}` : null;
}
export function validKey(k: unknown): k is string {
  if (typeof k !== "string") return false;
  if (k.startsWith("u:")) return UUID.test(k.slice(2));
  if (k.startsWith("g:")) return CLIENT.test(k.slice(2));
  return false;
}
const uid = (k: string) => (k.startsWith("u:") ? k.slice(2) : null);

/**
 * follows 표(마이그레이션 25)가 아직 없으면 예전 계정 전용 표(voice_follows)로 돈다 —
 * 배포가 마이그레이션보다 먼저 나가도 구독이 깨지지 않게.
 */
function missingTable(error: { code?: string } | null): boolean {
  return !!error && (error.code === "PGRST205" || error.code === "42P01");
}

export async function follows(follower: string, creator: string, service: Service = createServiceClient()): Promise<boolean> {
  const { data, error } = await service.from("follows").select("creator").eq("follower", follower).eq("creator", creator).maybeSingle();
  if (missingTable(error)) {
    const [f, c] = [uid(follower), uid(creator)];
    if (!f || !c) return false;
    const { data: old } = await service.from("voice_follows").select("creator").eq("follower", f).eq("creator", c).maybeSingle();
    return Boolean(old);
  }
  return Boolean(data);
}

export async function followerCount(creator: string, service: Service = createServiceClient()): Promise<number> {
  const { count, error } = await service.from("follows").select("follower", { count: "exact", head: true }).eq("creator", creator);
  if (missingTable(error)) {
    const c = uid(creator);
    if (!c) return 0;
    const { count: old } = await service.from("voice_follows").select("follower", { count: "exact", head: true }).eq("creator", c);
    return old ?? 0;
  }
  return count ?? 0;
}

/** 이 목소리를 구독한 이름표들. */
export async function followersOf(creator: string, service: Service = createServiceClient()): Promise<string[]> {
  const { data, error } = await service.from("follows").select("follower").eq("creator", creator).limit(1000);
  if (missingTable(error)) {
    const c = uid(creator);
    if (!c) return [];
    const { data: old } = await service.from("voice_follows").select("follower").eq("creator", c).limit(1000);
    return (old ?? []).map((r) => userKey(r.follower));
  }
  return (data ?? []).map((r) => r.follower);
}

/** 출전작 하나 → 그 목소리 주인 이름표. */
export async function creatorOfEntry(entryId: string, service: Service = createServiceClient()): Promise<{ key: string; userId: string | null; name: string } | null> {
  if (!UUID.test(entryId)) return null;
  const { data } = await service.from("weekly_entries").select("owner, user_id, guest_name").eq("id", entryId).maybeSingle();
  if (!data) return null;
  const key = data.user_id ? userKey(data.user_id) : data.owner;
  const name = data.user_id ? ((await profileById(data.user_id, service))?.nickname ?? "") : (data.guest_name ?? "");
  return { key, userId: data.user_id, name };
}

/** 손님일 때 한 구독(하고 받은 것)을 로그인한 계정으로 옮긴다. 겹치면 계정 쪽을 남긴다. */
export async function claimGuest(userId: string, client: string, service: Service = createServiceClient()): Promise<void> {
  if (!CLIENT.test(client)) return;
  const g = `g:${client}`;
  const u = userKey(userId);
  for (const col of ["follower", "creator"] as const) {
    const other = col === "follower" ? "creator" : "follower";
    const { data, error } = await service.from("follows").select("follower, creator, created_at").eq(col, g).limit(1000);
    if (error || !data?.length) continue;
    const rows = data.map((r) => ({ ...r, [col]: u })).filter((r) => r[other] !== u);
    if (rows.length) await service.from("follows").upsert(rows, { onConflict: "follower,creator", ignoreDuplicates: true });
    await service.from("follows").delete().eq(col, g);
  }
  // 혼자 하는 진행(연속 기록·혼자 XP·도감)도 계정으로 — 폰을 바꿔도 남게.
  try {
    const { data: days } = await service.from("solo_days").select("day, takes").eq("owner", g).limit(2000);
    if (days?.length) {
      const { data: mine } = await service.from("solo_days").select("day, takes").eq("owner", u).in("day", days.map((d) => d.day));
      const have = new Map((mine ?? []).map((d) => [d.day, d.takes]));
      await service
        .from("solo_days")
        .upsert(days.map((d) => ({ owner: u, day: d.day, takes: d.takes + (have.get(d.day) ?? 0) })), { onConflict: "owner,day" });
      await service.from("solo_days").delete().eq("owner", g);
    }
    const { data: dex } = await service.from("voice_dex").select("type_id, first_at").eq("owner", g).limit(200);
    if (dex?.length) {
      await service.from("voice_dex").upsert(dex.map((d) => ({ owner: u, type_id: d.type_id, first_at: d.first_at })), { onConflict: "owner,type_id", ignoreDuplicates: true });
      await service.from("voice_dex").delete().eq("owner", g);
    }
    // 승급전 기록(11/28)
    await service.from("rank_ups").update({ owner: u }).eq("owner", g);
    // 음감 게임 랭킹(12/20) — 로그인 전 기록을 계정 한 줄로. 같은 주는 높은 점수.
    await mergeOwners(g, u);
  } catch {
    // 표가 아직 없거나 실패해도 로그인은 막지 않는다.
  }
}

export async function blocked(x: string, y: string, service: Service = createServiceClient()): Promise<boolean> {
  const { data } = await service
    .from("dm_blocks")
    .select("blocker")
    .or(`and(blocker.eq.${x},blocked.eq.${y}),and(blocker.eq.${y},blocked.eq.${x})`)
    .limit(1);
  return Boolean(data?.length);
}

/**
 * 구독 · 해지. 구독하면 올린 사람이 안다 — 계정이면 앱 안 알림 + 푸시, 손님이면 그 기기에 푸시.
 * 구독한 쪽이 손님이면 이름 대신 "누군가" — 로그인해야 누군지 보인다(로그인할 이유).
 */
export async function setFollow(
  follower: string,
  creator: string,
  on: boolean,
): Promise<{ following: boolean; followers: number } | { error: string; status: number }> {
  if (!validKey(follower) || !validKey(creator)) return { error: "bad request", status: 400 };
  if (follower === creator) return { error: "self", status: 400 };
  const service = createServiceClient();
  const creatorId = uid(creator);
  if (creatorId) {
    if (!(await profileById(creatorId, service))) return { error: "not-found", status: 404 };
  } else {
    const { count } = await service.from("weekly_entries").select("id", { count: "exact", head: true }).eq("owner", creator);
    if (!count) return { error: "not-found", status: 404 };
  }
  if (on) {
    let { error } = await service.from("follows").insert({ follower, creator });
    if (missingTable(error)) {
      const f = uid(follower);
      if (!f || !creatorId) return { error: "login", status: 401 };
      ({ error } = await service.from("voice_follows").insert({ follower: f, creator: creatorId }));
    }
    // 이미 구독 중이면(중복) 알림을 또 보내지 않는다.
    if (!error) {
      const followerId = uid(follower);
      const me = followerId ? await profileById(followerId, service) : null;
      const total = await followerCount(creator, service);
      await notify({
        userId: creatorId,
        client: creatorId ? null : creator.slice(2),
        kind: "follow",
        actor: followerId,
        push: {
          title: "🔔 새 구독자",
          body: me
            ? `${me.nickname}님이 당신 목소리를 구독했어요`
            : creatorId
              ? `누군가 당신 목소리를 구독했어요 (구독자 ${total}명)`
              : `누군가 당신 목소리를 구독했어요 (구독자 ${total}명) — 로그인하면 구독자를 지킬 수 있어요`,
          url: creatorId ? "/notifications" : "/me",
          tag: "follow",
        },
        pushKey: `push:follow:${creator}:${kstStamp(Date.now(), true)}`,
      });
      await afterFollow(creator, total, service);
    }
  } else {
    const { error } = await service.from("follows").delete().eq("follower", follower).eq("creator", creator);
    const f = uid(follower);
    if (missingTable(error) && f && creatorId) await service.from("voice_follows").delete().eq("follower", f).eq("creator", creatorId);
  }
  return { following: on, followers: await followerCount(creator, service) };
}

export type Thread = {
  id: string;
  other: PublicProfile | null;
  status: "request" | "open" | "declined";
  requester: string;
  lastAt: string;
  last: { body: string; mine: boolean } | null;
  unread: number;
};

const pair = (x: string, y: string) => (x < y ? { a: x, b: y } : { a: y, b: x });

/** 내가 이 사람에게 새로 말을 걸 수 있나 — 구독자만, 상대가 메시지를 켰고, 차단이 없을 때. */
export async function canStart(sender: string, recipient: string, service: Service = createServiceClient()): Promise<string | null> {
  if (sender === recipient) return "self";
  const target = await profileById(recipient, service);
  if (!target) return "not-found";
  if (await blocked(sender, recipient, service)) return "blocked";
  if (target.dmPolicy === "off") return "off";
  if (!(await follows(userKey(sender), userKey(recipient), service))) return "follow-first";
  return null;
}

/** 메시지 보내기 — 대화방이 없으면 요청으로 만든다. */
export async function sendMessage(sender: string, recipient: string, body: string): Promise<{ threadId: string } | { error: string; status: number }> {
  const text = body.trim().slice(0, 500);
  if (!text) return { error: "empty", status: 400 };
  const service = createServiceClient();
  if (await blocked(sender, recipient, service)) return { error: "blocked", status: 403 };
  const { a, b } = pair(sender, recipient);
  let { data: thread } = await service.from("dm_threads").select("id, status, requester").eq("a", a).eq("b", b).maybeSingle();

  if (!thread) {
    const why = await canStart(sender, recipient, service);
    if (why) return { error: why, status: 403 };
    const { data, error } = await service.from("dm_threads").insert({ a, b, requester: sender }).select("id, status, requester").single();
    if (error || !data) return { error: "failed", status: 500 };
    thread = data;
  } else if (thread.status === "declined") {
    // 거절된 쪽이 다시 보내는 건 막는다. 거절한 쪽이 먼저 말을 걸면 다시 열린다.
    if (thread.requester === sender) return { error: "declined", status: 403 };
    await service.from("dm_threads").update({ status: "open" }).eq("id", thread.id);
    thread = { ...thread, status: "open" };
  } else if (thread.status === "request") {
    if (thread.requester === sender) {
      const { count } = await service.from("dm_messages").select("id", { count: "exact", head: true }).eq("thread_id", thread.id);
      if ((count ?? 0) >= 1) return { error: "wait-accept", status: 403 };
    } else {
      // 받은 쪽이 답장하면 그게 수락이다.
      await service.from("dm_threads").update({ status: "open" }).eq("id", thread.id);
      thread = { ...thread, status: "open" };
    }
  }

  const { error } = await service.from("dm_messages").insert({ thread_id: thread.id, sender, body: text });
  if (error) return { error: "failed", status: 500 };
  await service.from("dm_threads").update({ last_at: new Date().toISOString() }).eq("id", thread.id);

  const me = await profileById(sender, service);
  const request = thread.status === "request";
  await notify({
    userId: recipient,
    kind: request ? "dm_request" : "dm",
    actor: sender,
    threadId: thread.id,
    push: {
      title: request ? "💌 메시지 요청" : `💬 ${me?.nickname ?? "메시지"}`,
      body: request ? `${me?.nickname ?? "누군가"}님이 메시지를 보냈어요` : text.slice(0, 80),
      url: `/messages/${thread.id}`,
      tag: `dm-${thread.id}`,
    },
    pushKey: `push:dm:${recipient}:${thread.id}:${kstStamp(Date.now(), true)}`,
  });
  return { threadId: thread.id };
}

export async function myThreads(me: string): Promise<Thread[]> {
  const service = createServiceClient();
  const { data } = await service
    .from("dm_threads")
    .select("id, a, b, requester, status, last_at")
    .or(`a.eq.${me},b.eq.${me}`)
    .order("last_at", { ascending: false })
    .limit(100);
  const rows = (data ?? []).filter((t) => !(t.status === "declined" && t.requester !== me));
  const others = await nicknames(rows.map((t) => (t.a === me ? t.b : t.a)), service);
  const out: Thread[] = [];
  for (const t of rows) {
    const [{ data: last }, { count }] = await Promise.all([
      service.from("dm_messages").select("body, sender").eq("thread_id", t.id).order("id", { ascending: false }).limit(1).maybeSingle(),
      service.from("dm_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id).neq("sender", me).is("read_at", null),
    ]);
    out.push({
      id: t.id,
      other: others.get(t.a === me ? t.b : t.a) ?? null,
      // 거절당한 쪽에겐 그냥 "아직 답 없음"으로 보인다 — 거절을 굳이 알리지 않는다.
      status: t.status === "declined" ? "request" : t.status,
      requester: t.requester,
      lastAt: t.last_at,
      last: last ? { body: last.body, mine: last.sender === me } : null,
      unread: count ?? 0,
    });
  }
  return out;
}

export async function threadFor(me: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const service = createServiceClient();
  const { data: t } = await service.from("dm_threads").select("id, a, b, requester, status").eq("id", id).maybeSingle();
  if (!t || (t.a !== me && t.b !== me)) return null;
  const otherId = t.a === me ? t.b : t.a;
  const [other, { data: msgs }] = await Promise.all([
    profileById(otherId, service),
    service.from("dm_messages").select("id, sender, body, created_at").eq("thread_id", id).order("id", { ascending: true }).limit(300),
  ]);
  // 열어 봤으면 읽음.
  await service.from("dm_messages").update({ read_at: new Date().toISOString() }).eq("thread_id", id).neq("sender", me).is("read_at", null);
  await service.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", me).eq("thread_id", id).is("read_at", null);
  return {
    id: t.id,
    other,
    status: t.status === "declined" && t.requester === me ? ("request" as const) : t.status,
    requester: t.requester,
    messages: (msgs ?? []).map((m) => ({ id: m.id, mine: m.sender === me, body: m.body, at: m.created_at })),
  };
}

/** 받은 요청 수락 · 거절 · 차단. 요청을 받은 쪽만 수락·거절할 수 있다. */
export async function actOnThread(me: string, id: string, action: "accept" | "decline" | "block"): Promise<{ ok: true } | { error: string; status: number }> {
  const service = createServiceClient();
  const { data: t } = await service.from("dm_threads").select("id, a, b, requester, status").eq("id", id).maybeSingle();
  if (!t || (t.a !== me && t.b !== me)) return { error: "not-found", status: 404 };
  const other = t.a === me ? t.b : t.a;
  if (action === "block") {
    await service.from("dm_blocks").insert({ blocker: me, blocked: other }); // 이미 차단했으면 중복 오류 — 무시
    await service.from("dm_threads").update({ status: "declined", requester: other }).eq("id", id);
    const { error } = await service.from("follows").delete().eq("follower", userKey(other)).eq("creator", userKey(me));
    if (missingTable(error)) await service.from("voice_follows").delete().eq("follower", other).eq("creator", me);
    return { ok: true };
  }
  if (t.requester === me) return { error: "not-yours", status: 403 };
  await service.from("dm_threads").update({ status: action === "accept" ? "open" : "declined" }).eq("id", id);
  return { ok: true };
}

export type Following = {
  key: string;
  name: string;
  avatar: ReturnType<typeof normalizeAvatar>;
  page: string | null;
  latest: { id: string; challengeId: string; updatedAt: string } | null;
  since: string;
};

/** 내가 구독한 목소리들 — 최근 출전작이 있는 순. 손님도(기기 이름표로) 볼 수 있다. */
export async function followingOf(me: string, service: Service = createServiceClient()): Promise<Following[]> {
  let rows: { creator: string; created_at: string }[] = [];
  const { data, error } = await service.from("follows").select("creator, created_at").eq("follower", me).order("created_at", { ascending: false }).limit(200);
  if (missingTable(error)) {
    const f = uid(me);
    if (f) rows = ((await service.from("voice_follows").select("creator, created_at").eq("follower", f).limit(200)).data ?? []).map((r) => ({ ...r, creator: userKey(r.creator) }));
  } else rows = data ?? [];
  if (!rows.length) return [];

  const userIds = rows.map((r) => uid(r.creator)).filter((x): x is string => !!x);
  const guestKeys = rows.map((r) => r.creator).filter((k) => k.startsWith("g:"));
  const [profiles, { data: byUser }, { data: byGuest }] = await Promise.all([
    nicknames(userIds, service),
    userIds.length
      ? service.from("weekly_entries").select("id, user_id, owner, challenge_id, updated_at, guest_name, avatar").in("user_id", userIds).eq("hidden", false).order("updated_at", { ascending: false }).limit(400)
      : Promise.resolve({ data: [] as never[] }),
    guestKeys.length
      ? service.from("weekly_entries").select("id, user_id, owner, challenge_id, updated_at, guest_name, avatar").in("owner", guestKeys).is("user_id", null).eq("hidden", false).order("updated_at", { ascending: false }).limit(400)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  type E = { id: string; user_id: string | null; owner: string; challenge_id: string; updated_at: string; guest_name: string | null; avatar: unknown };
  const latest = new Map<string, E>();
  for (const e of [...((byUser ?? []) as E[]), ...((byGuest ?? []) as E[])]) {
    const k = e.user_id ? userKey(e.user_id) : e.owner;
    if (!latest.has(k)) latest.set(k, e);
  }
  const out: Following[] = rows.flatMap((r) => {
    const e = latest.get(r.creator);
    const p = uid(r.creator) ? profiles.get(uid(r.creator)!) : undefined;
    if (!p && !e) return [];
    return [
      {
        key: r.creator,
        name: p?.nickname ?? e?.guest_name ?? "",
        avatar: p?.avatar ?? normalizeAvatar(e?.avatar, r.creator),
        page: p ? `/v/${encodeURIComponent(p.nickname)}` : null,
        latest: e ? { id: e.id, challengeId: e.challenge_id, updatedAt: e.updated_at } : null,
        since: r.created_at,
      },
    ];
  });
  return out.sort((a, b) => (b.latest?.updatedAt ?? "").localeCompare(a.latest?.updatedAt ?? ""));
}
