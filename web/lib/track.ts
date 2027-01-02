import { clientId } from "./client-id";

/**
 * 퍼널 이벤트 — 브라우저 전용.
 *
 * 이 앱이 퍼지는 길은 하나다: 들어와서 → 듣고 → 외치고 → 점수 → 친구한테 던지고 →
 * 받은 사람이 다시 들어온다. 채점만 세고 있으면 어디서 새는지 모른다.
 *
 * sendBeacon 으로 쏘고 잊는다. 페이지를 떠나는 순간에도 가고, 응답을 기다리지
 * 않으며, text/plain 이라 CORS 사전 요청도 없다. 실패해도 사용자는 모른다 —
 * 측정 때문에 흐름이 느려지면 본말전도다.
 *
 * 점수(score)는 채점 서버가 직접 남긴다. 여기서 또 보내면 두 번 센다.
 */
export type TrackKind =
  | "view_share"
  | "view_home"
  | "view_record"
  | "play_ref"
  | "record_start"
  | "share"
  | "arrive_challenge"
  // 피드 — 보러 와서(view) → 끝까지 듣고(play) → 반응하고(react) → 나도 해본다(try)
  | "view_feed"
  | "feed_play"
  | "feed_react"
  | "feed_try"
  // 연습실 — 퍼널(도전장)과 섞지 않는다. 연습은 퍼지는 길이 아니라 다시 오는 길이다.
  | "practice_view"
  | "practice_take"
  // 녹음 중단 — via=stop(버림) / restart(버리고 다시). 많으면 대본이 길거나 어렵다는 뜻
  | "practice_abort"
  // 주간 챌린지 — 보고(view) → 듣고(play) → ❤(like) / 출전(enter) → 공유(share)
  | "weekly_view"
  | "weekly_play"
  | "weekly_like"
  | "weekly_enter"
  | "enter_open"
  | "mission_open"
  | "mission_like"
  | "mission_next"
  | "mission_rec"
  | "mission_done"
  | "mission_skip"
  | "pass_view"
  | "pass_levelup"
  | "anime_view"
  | "anime_take"
  // 애니 — 러시(혼자 5연속)·도전장(링크로 내 점수 보내기)·도전장 받고 들어옴
  | "anime_rush_start"
  | "anime_rush_done"
  | "anime_share"
  | "anime_vs_view"
  | "duel_start"
  | "duel_done"
  | "enter_fail"
  // 들려준 뒤 5초 안에 되돌림 — 많으면 공개가 아직 무섭다는 뜻
  | "post_undo"
  | "weekly_share"
  // 블라인드 배틀 — 허브에서 들어와(cta) → 짝을 받고(view) → 고른다(vote)
  | "battle_cta"
  | "battle_view"
  | "battle_vote"
  // 보이스 카드 — 녹음 시작(start) → 카드 나옴(done) → 공유(share)
  | "voice_card_start"
  | "voice_card_done"
  | "voice_card_share"
  | "voice_rec_open"
  // 첫 방문 안내 — 몇 장째에서 건너뛰는지(via)를 본다
  | "intro_view"
  | "intro_skip"
  | "intro_done"
  // 연습 피드백 게시판 — 입구(entry) → 목록(view) → 글 열기(open, 내 글은 check) → 듣기(play) → 한 줄(note)
  // 올리는 쪽: 패널 열기(ask_open) → 올림(post) / 실패(post_fail, via=상태 코드)
  | "board_entry"
  | "board_view"
  | "board_open"
  | "board_check"
  | "board_play"
  | "board_note"
  | "board_ask_open"
  | "board_post"
  | "board_post_fail"
  // 갤러리 피드백 댓글 (11/6 게시판을 합친 뒤) — 댓글 · 답글 · 주인이 받기 끄고 켜기(via=on|off)
  | "feedback_note"
  | "feedback_reply"
  | "feedback_toggle"
  | "feedback_open"
  | "feedback_helpful"
  | "comment_note"
  // 릴레이 더빙 (11/8) — 허브 → 녹음(rec) → 출연(post) · 장면 열기 · 작가 · 감독 · 개봉관
  | "relay_view"
  | "relay_cta"
  | "relay_rec"
  | "relay_post"
  | "relay_next"
  | "relay_undo"
  | "relay_skip"
  | "relay_adlib"
  | "relay_open"
  | "relay_preview"
  | "relay_write"
  | "relay_cast"
  | "relay_stamp"
  | "relay_share"
  | "relay_premiere_view"
  | "relay_listen"
  | "relay_home"
  // 더빙 방 — 만들고(create) → 부르고(share/invite) → 들어오고(join) → 떠들고(msg) → 완성(complete) → 같이 듣기(play)
  | "room_create"
  | "room_share"
  | "room_invite"
  | "room_join"
  | "room_msg"
  | "room_complete"
  | "room_play"
  // 카톡 오픈채팅방 입장 버튼 (via=home)
  | "kakao_open"
  // 승급전 — 시작 · 통과 · 탈락 (via=레벨)
  | "exam_start"
  | "exam_pass"
  | "exam_fail"
  // 음감 챌린지 (12/12) — 들어옴(view) → 시작(start, via=solo|vs) → 끝(end, meme_id=점수.맞힘.문제수.최고칸.최고콤보)
  // → 한 판 더(retry) · 도전장(share) → 도전장 받은 사람이 봄(challenge_view, via=보낸 사람)
  | "ear_view"
  | "ear_start"
  | "ear_end"
  | "ear_retry"
  | "ear_share"
  | "ear_challenge_view"
  // 이어하기(12/16) — 목숨이 다 떨어지면 뜸(open, via=점수) → 도전장 보내고 이어함(continue, via=shared|copied) / 그만(skip, via=tap|timeout)
  | "ear_continue_open"
  | "ear_continue"
  | "ear_continue_skip"
  // 릴스에서 옴(12/16) — /go 단축 주소(via=목적지) · 홈의 "바로 해 보기"(via=home, home_ear …)
  | "arrive_ig"
  // 앱 안 브라우저 안내 줄 — 보임(inapp_bar) → 바깥 브라우저로 열기 누름(inapp_open). via=앱.OS
  // 12/18 — 설치 배너 누름(via=자리.환경) · 설치 끝남 · 아이콘으로 연 방문 · 스토리 공유 창에서 올림
  | "install_tap"
  | "app_installed"
  | "app_open"
  | "ear_story_done"
  // 12/20 — 크롬이 설치 창을 아직 안 줘서 "⋮ → 앱 설치"를 펼침(via=자리.환경) · 랭킹 이름 정함
  | "install_help"
  | "ear_name"
  | "ear_rank_browse"
  | "coach_listen"
  | "drill_take"
  | "drill_hit"
  // 설치한 앱의 "로그인하고 기록 지키기"
  | "app_login_tap"
  // 12/27 — 코코 간식(후원) 카드: 보임 · 사 주기 누름 · 닫음 (via=자리)
  | "support_view"
  | "support_tap"
  | "support_close"
  | "support_copy"
  // 후원 코드 받음 · 코드 복사 · 선물 상자 보임 · 선물 엶(via=선물) · 후원 목숨 씀(via=남은 수)
  | "support_code"
  | "support_copy_code"
  | "support_gift_view"
  | "support_gift"
  | "support_life"
  // 12/30 — 금액 고름(via=금액) · 보냈어요(via=금액) · 선물 미리 보기(via=선물) · 꾸미기 바꿈
  | "support_amount"
  | "support_sent"
  | "support_preview"
  | "support_equip"
  | "inapp_bar"
  | "inapp_open";

const URL_ =
  process.env.NEXT_PUBLIC_TRACK_URL ?? "https://lenha99--meme-scoring-track.modal.run";

/**
 * "봤다·떴다"류는 한 번 열린 화면(탭) 안에서 같은 것(kind + meme_id)을 한 번만 보낸다(12/27).
 * 한 사람이 음감 게임을 27판 하면 안내 막대·이어하기 창·화면 보기가 판마다 27번씩 쌓였다 —
 * 하루 이벤트의 절반이 이것이었다. "들어왔다 → 바로 나갔다"와 "무슨 기능을 했나"는 그대로 보인다:
 * 시작·끝·다시하기·녹음·공유처럼 행동을 나타내는 이벤트는 매번 보낸다.
 */
const ONCE_PER_VISIT = new Set<TrackKind>([
  "inapp_bar",
  "ear_continue_open",
  "ear_continue_skip",
  "ear_view",
  "view_home",
  "practice_view",
  "weekly_view",
  "install_help",
  "support_view",
]);

function seenThisVisit(kind: TrackKind, memeId?: string): boolean {
  if (!ONCE_PER_VISIT.has(kind)) return false;
  try {
    const key = `mimic.trk.${kind}.${memeId ?? ""}`;
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, "1");
  } catch {
    // sessionStorage 를 못 쓰면 그냥 보낸다.
  }
  return false;
}

export function track(kind: TrackKind, extra: { meme_id?: string; via?: string } = {}): void {
  try {
    // 운영자 기기(프로필의 "내 기기 통계 제외")는 처음부터 보내지 않는다 — 서버 등록이 실패해도 빠지게.
    if (localStorage.getItem("mimic.internal") === "on") return;
    if (seenThisVisit(kind, extra.meme_id)) return;
    const body = JSON.stringify({ kind, client: clientId(), ...extra });
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon(URL_, new Blob([body], { type: "text/plain" }));
    } else {
      void fetch(URL_, { method: "POST", body, keepalive: true }).catch(() => {});
    }
  } catch {
    // 측정 실패는 조용히 넘긴다.
  }
}
