/**
 * 익명 기기 식별자.
 *
 * 랭킹에서 "같은 사람이 30번 시도한 것"과 "서른 명이 한 번씩 한 것"을 구분하려면
 * 뭔가는 있어야 한다. 계정을 만들게 하면 그 자리에서 대부분 나가므로, 브라우저에
 * 난수 하나를 두고 그걸 보낸다. 사람에 대한 정보는 들어 있지 않고, 브라우저
 * 데이터를 지우면 사라진다. 저장이 막힌 환경(사생활 보호 창 등)에서는 조용히
 * 빈 값이 되고 서버는 그냥 기록하지 않는다.
 */
const KEY = "mimic.cid";
const VALID = /^[a-z0-9]{8,40}$/;
/** 넘어온 기기값을 믿는 시간 — 인스타 주소를 친구에게 보냈을 때 남의 기록을 가져오지 않게. */
const CARRY_FRESH_MS = 30 * 60_000;

export function clientId(): string {
  try {
    let v = localStorage.getItem(KEY);
    if (!v) {
      // 인앱 브라우저에서 넘어온 길이면(openInBrowser 가 ?cid= 를 붙인다) 그 기기값을 이어받는다.
      const c = carried();
      if (c && c.fresh !== false) {
        localStorage.setItem(KEY, c.id);
        return c.id;
      }
      v = Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(KEY, v);
    }
    return v;
  } catch {
    return "";
  }
}

/** 바깥 브라우저로 넘길 주소에 기기값과 넘긴 시각을 싣는다. */
export function withCarriedId(u: URL): URL {
  const cid = clientId();
  if (cid) {
    u.searchParams.set("cid", cid);
    u.searchParams.set("cidt", Date.now().toString(36));
  }
  return u;
}

/** 주소의 ?cid=. fresh: 넘긴 시각(cidt)이 있으면 30분 안인지, 없으면(예전 주소) null. */
function carried(): { id: string; fresh: boolean | null } | null {
  const q = new URLSearchParams(location.search);
  const id = q.get("cid");
  if (!id || !VALID.test(id)) return null;
  const at = parseInt(q.get("cidt") ?? "", 36);
  return { id, fresh: Number.isFinite(at) ? Math.abs(Date.now() - at) < CARRY_FRESH_MS : null };
}

let merging: Promise<void> | null = null;

/**
 * 크롬(또는 설치한 앱)에 이미 다른 기기값이 있는데 인스타에서 넘어왔으면, 인스타 쪽 랭킹 기록을
 * 지금 기기값으로 합친다(12/20). 안 그러면 설치하고 나서 "다른 사람"이 된다.
 * 넘긴 시각이 있는 새 주소만 — 오래된 주소·남이 보낸 주소로는 합치지 않는다. 한 값당 한 번.
 * 랭킹을 읽고 쓰기 전에 기다린다.
 */
export function mergeCarriedId(): Promise<void> {
  if (merging) return merging;
  merging = (async () => {
    try {
      const c = carried();
      const me = clientId();
      if (!c || c.fresh !== true || !me || c.id === me) return;
      const done = `mimic.cid.merged.${c.id}`;
      if (localStorage.getItem(done)) return;
      const r = await fetch("/api/ear/rank/merge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client: me, from: c.id }),
      });
      if (r.ok) localStorage.setItem(done, "1");
    } catch {
      // 합치기는 덤 — 실패해도 게임은 돈다.
    }
  })();
  return merging;
}
