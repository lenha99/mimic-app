/**
 * 릴스에서 온 사람인가 — 브라우저 전용.
 *
 * 12/15~16 실측: 릴스 2만 회에 하루 방문 15명 남짓. 들어온 사람도 홈의 첫 미션 시트(녹음)를 보고
 * 11명 중 9명이 아무것도 안 누르고 나갔다. 릴스에서 온 사람은 녹음할 마음으로 온 게 아니라
 * "영상에서 본 그거"를 바로 해 보러 온 것 — 시트 대신 바로 노는 길을 보여 준다.
 *
 * 판단 근거(하나라도 맞으면):
 *   - 인스타·페북 앱 안 브라우저(UA 에 Instagram / FBAN / FBAV)
 *   - 인스타 프로필 링크가 붙이는 utm_source=ig · 페북 fbclid
 *   - 우리 단축 주소 /go 를 거쳐 옴(그곳에서 표시를 남긴다)
 * 한 번 판단하면 이 탭(sessionStorage)이 끝날 때까지 유지 — 홈 → 게임 → 홈으로 돌아와도 같게.
 */
const KEY = "mimic.arrival";

export type Arrival = "ig" | null;

export function arrival(): Arrival {
  if (typeof window === "undefined") return null;
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved === "ig") return "ig";
    if (saved === "none") return null;
  } catch {}
  const ua = navigator.userAgent || "";
  const qs = new URLSearchParams(location.search);
  const src = (qs.get("utm_source") ?? "").toLowerCase();
  const ig = /Instagram|FBAN|FBAV/i.test(ua) || src === "ig" || src === "instagram" || qs.has("fbclid") || qs.get("from") === "ig";
  markArrival(ig ? "ig" : null);
  return ig ? "ig" : null;
}

export function markArrival(a: Arrival): void {
  try {
    sessionStorage.setItem(KEY, a ?? "none");
  } catch {}
}
