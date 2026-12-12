import { once, pushTo, quietHours } from "@/lib/notify-server";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * 업데이트 공지 — 푸시를 켠 모든 기기에 딱 한 번. 매일 20시(KST) 하루 요약 크론이 같이 부른다
 * (크론을 새로 늘리지 않으려고). notif_sent 키 `announce:<id>` 로 한 번만 나가고, until 이 지나면
 * 안 보낸다 — 배포가 늦게 붙어도 며칠 지난 공지가 갑자기 날아가지 않게.
 *
 * 새 공지를 보내려면 아래 ANNOUNCE 를 바꾸면 된다(id 를 새로). 자주 보내지 말 것.
 */
const ANNOUNCE = {
  id: "20261213-games",
  until: "2026-12-16T00:00:00+09:00",
  title: "🌀 MIMIC 업데이트",
  body: "애니 명대사 점수가 제대로 나와요! 혼자 러시 · 별 모으기 · 친구에게 도전장, 연습실 대본 40편 추가",
  url: "/anime",
};

export async function sendAnnouncement(): Promise<number> {
  if (Date.now() > Date.parse(ANNOUNCE.until) || quietHours()) return 0;
  const service = createServiceClient();
  if (!(await once(`announce:${ANNOUNCE.id}`, service))) return 0;
  const { data } = await service.from("push_subs").select("endpoint, p256dh, auth").limit(5000);
  const seen = new Set<string>();
  const subs = (data ?? []).filter((s) => !seen.has(s.endpoint) && seen.add(s.endpoint));
  await pushTo(subs, { title: ANNOUNCE.title, body: ANNOUNCE.body, url: ANNOUNCE.url, tag: `announce-${ANNOUNCE.id}` }, service);
  console.log("[announce]", ANNOUNCE.id, subs.length);
  return subs.length;
}
