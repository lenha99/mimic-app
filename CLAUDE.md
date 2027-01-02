# MIMIC — Claude Code 컨텍스트

## 프로젝트 개요
밈 사운드와 영화 명대사를 따라 외치면 채점해주는 **웹앱**. 설치 없이 링크 하나로
도전하고, 점수를 친구에게 도전장으로 던지는 것이 유일한 자가증식 장치다.

## 기술 스택
- **앱**: Next.js (web/) — 사용자가 실제로 쓰는 건 이쪽 하나다
- **채점 서버**: Python FastAPI on Modal (서버리스, 요청 없으면 과금 0)
- **채점 엔진**: librosa — pyin 억양 · MFCC 음색 · DTW 정렬

Flutter 클라이언트와 공유 영상 생성기가 있었으나 둘 다 걷어냈다. 쓰지 않는
클라이언트가 CI·카탈로그 동기화 비용을 계속 먹었고, 영상은 만드는 데 오래 걸려
공유 흐름을 끊었다. 히스토리는 git 에 남아 있다.

## 파일 구조
```
web/                 # Next.js 웹앱 (유일한 클라이언트)
  app/page.tsx       # 홈 — 위쪽 바(🌐·♡ 활동·✈ 메시지) → 목소리 스토리 → 연습실 카드(추천 대본·갤러리) → 운영자 픽 → 내 목소리 페이지 → 더 놀거리
  components/top-bar.tsx  # 위쪽 바. 안 읽은 수는 lib/unread-client(30초에 한 번, 하단 탭과 공유)
  components/home/   # 홈 조각 — voice-stories(이번 주 목소리 동그라미) · my-voice-card(포트폴리오 알리기)
  app/weekly/        # "목소리" 탭. 이번 주 올린 사람이 RANKED_MIN(8)명 전엔 갤러리(gallery.tsx — 주를 넘어 쌓인 목소리,
                     # 운영자 픽, 이번 주 추천 대본 카드), 그 뒤엔 순위판(hub.tsx — ❤·시상대·명예의 전당)
                     # ❤ 순위는 대본 무관: 주간 대본 출전작 + 그 주에 올린 자유 출전작, 한 사람당 ❤ 최다 하나(weekRows)
  components/voices/ # 갤러리 조각 — 재생기(오디오 하나 + 아래 재생 막대) · 카드 · 운영자 픽(Spotlight)
  lib/badges.ts      # 잘한 점 배지(공개). 못한 점은 배지로 안 만든다. 운영자 픽은 무대 화면 AdminPick
  lib/weekly.ts      # 주차 계산·대본 순서(ROTATION)·기기 기록. DB 없이 "이번 주 대본"을 안다
  lib/weekly-server.ts  # 순위·정산(1~3위 박제)·수상 조회. 표에 RLS 정책이 없어 조건은 여기서 건다
  app/challenges/    # 챌린지 목록 — 명대사 · 친구가 만든 · 몸풀기(동물 소리)
  app/me/            # "나" 탭 — 로그인했으면 /profile, 아니면 손님 허브
  components/bottom-nav.tsx  # 하단 탭(홈·목소리·연습실·나). "목소리"=/weekly. 몰입 화면에선 숨긴다
  components/onboarding/tours.tsx  # 화면별 사용법 문구. 비출 버튼엔 data-tour. 저절로 안 뜨고 "💡 사용법 보기"로 연다
  app/record/[id]/   # 듣기 → 카운트다운 → 녹음 → 채점 → 결과
  app/practice/      # 연습실 — 대본(기준 음성 없음)·명대사 반복 연습, 기록은 기기 IndexedDB
  app/practice/new/  # 내 대본 넣기·고치기 — 대본은 기기 localStorage 에만 (lib/my-scripts.ts)
  app/probe/         # 마이크 진단
  app/v/[name]/      # 목소리 포트폴리오(/v/닉네임) — 출전작·❤·수상·구독자, 구독·메시지 버튼
                     # 구독은 로그인 없이도(follows 표, 이름표 u:계정/g:기기). 로그인하면 claimGuest 로 옮겨지고 누가 구독했는지·메시지가 열린다
  app/messages/      # 메시지함 · 대화 · 첫 메시지. "메시지 요청": 구독자만, 받아주기 전엔 1개 (lib/social-server.ts)
  app/notifications/ # 앱 안 알림. 메시지·구독 중(app/following)과 같은 탭(components/social/inbox-tabs). 손님은 로그인 이유를 보여 준다
  lib/notify-server.ts   # 알림 + 웹 푸시(VAPID, 무료). 키(notif_sent)당 한 번, KST 23~08시 푸시 안 함
  lib/push-client.ts     # 푸시 켜기 — 안드로이드 크롬 바로, 아이폰은 설치한 앱에서만. 종류별(새 목소리·내 반응·메시지) 켜기는 components/social/notify-sheet
  lib/voice-polish.ts    # 출전 전 목소리 보정(브라우저): 잡음 제거 → 쉼 정리 → EQ·컴프 → 24kHz wav. 켜기/끄기만
  components/practice/scorecard.tsx  # 코코의 심사표 — 대본 확인(버튼 눌러야만·테이크당 한 번, 받아쓰기) 정확도·목소리 타입. 틀린 곳은 대본 위 형광펜(다음 테이크 녹음 중에도 남는다)
  lib/scorecard.ts       # 목소리 타입 14가지(브라우저 측정만, 비용 0)
  components/brand/coco.tsx  # 마스코트 코코(왕관앵무·헤드셋). 순수 SVG, mood 로 표정
  app/relay/         # 릴레이 더빙 — 허브 · rec(버튼 하나 녹음) · s/[id](대본·갈림길·감독 도구) · premiere(개봉관) · studio(LV7) · guide
                     # 장면 10줄, 빈 줄은 TTS. 사흘째 21시 KST 개봉(cron /api/cron/relay + 조회마다 ensureSchedule). 한 장면 한 사람 한 배역
  lib/relay.ts       # 공유 규칙(계급 LV3/5/6/7/9 · 정식판 고르기 computeFinal). lib/relay-server.ts 는 배정·개봉·스케줄
  lib/relay-stock.ts # 비축 장면 (생성됨 — content/relay_scenes.json → tools/make_relay_tts.py, 정적 TTS web/public/relay/tts)
  lib/memes.ts       # 카탈로그 조회 + 폴백 (생성됨)
  lib/config.ts      # 엔드포인트 한 곳
  lib/scripts.ts     # 연습실 대본 (생성됨 — registry.json 의 scripts)
  lib/voice-analysis.ts  # 브라우저 측정: 말 속도·쉼·억양 폭·문장 끝 처짐
  lib/coach.ts           # 구절 코칭: 구절마다 속도·말끝을 재서 고칠 구절 하나 + 목표 시간, 그 구절만 다시 읽기(components/practice/coach). 비용 0
  lib/script-match.ts    # 대본 ↔ 받아쓰기 비교 (빠뜨림·바꿈·덧붙임). 받아쓰기는 modal_app.transcribe
  lib/pause-align.ts     # 쉼 자리 맞추기 — 대본 "/"마다 쉬었는지(브라우저, 비용 0). 쉼 판정은 개수가 아니라 이걸로 한다
  app/api/ear/rank/list/ # 모든 사람 랭킹 50명씩 — 누구에게나 같은 응답이라 CDN 5분 캐시. 여기 "나"를 넣지 말 것

modal_app.py         # 서버 API (채점 + 카탈로그 + 운영자 엔드포인트 + 이벤트 로그)
scoring_engine.py    # 채점 엔진 사본 — 테스트 전용. 배포되는 건 modal_app._score 다

content/
  registry.json      # 밈·대본의 단일 진실 소스 (출처·라이선스·권리 상태·QA 수치 포함)
  TAKEDOWNS.md       # 내린 콘텐츠 기록
tools/
  ingest.py          # 인제스트: 받기 → 구간 선택 → 정규화 → 게이트 → 업로드 → 검증
  sync_catalog.py    # registry → catalog.json / memes.json / 웹 FALLBACK 생성
  picker.html        # 파형 보고 귀로 구간 고르는 UI
  trend_scan.py      # 새 밈 후보 발굴
  funnel.py          # 퍼널·사람별 경로 (Modal 이벤트 → 표). `python tools/funnel.py 2026-11-06 --people`
  make_examples.py   # 주간 예시 순위표 소리(대본마다 AI 네 목소리) → web/public/examples/demo + web/lib/examples.ts. ROTATION 늘리면 다시
refs_kr/             # 원본 유래 클립 (gitignore — 레지스트리로 재생성한다)
refs_animals/        # CC0 동물 소리 원본 (제자리 수정 금지)
```

## 자주 하는 것
- 밈 추가: `python tools/ingest.py pick ...` → `publish` (README §8)
- 콘텐츠 순서·문구: `content/registry.json` 만 고치고 `sync_catalog.py`.
  `catalog.json`·`memes.json`·웹 `FALLBACK` 은 **생성물이라 직접 고치면 CI 가 막는다**
- 연습실 대본: `registry.json` 의 `scripts` 에 쓰고 `sync_catalog.py`. 숫자·영문은 한글로
  풀어 쓴다(속도를 음절로 잰다). 권리 상태(`rights`)가 `clip` 인 콘텐츠는 유료 기능에 쓰지 않는다
- 정규화 규칙을 바꿨으면 `python tools/ingest.py renorm` 으로 전체 재생성
- 프로덕션이 레지스트리와 맞는지: `python tools/ingest.py doctor`
- 주간 챌린지 대본 순서: `web/lib/weekly.ts` 의 `ROTATION`. 이미 지난 주를 바꾸면 그 주 기록과
  어긋나니 뒤쪽에만 덧붙인다. 마이그레이션은 `npx supabase db push` (자동 적용 안 됨)

## 배포
서버는 `modal_app.py` 가 바뀐 채 main 에 머지되면 GitHub Actions(`deploy-modal.yml`)가
테스트 후 자동 배포한다. 토큰은 저장소 Secret 에만 있어 협업자는 Modal 계정이 필요 없다.
```bash
gh workflow run deploy-modal.yml   # 수동 재배포
modal deploy modal_app.py          # 로컬에서 직접 (토큰 있는 사람만)
# 웹은 main 에 머지되면 Vercel 이 자동 배포한다
```

서버 배포가 코드보다 낡으면 조용히 기능이 사라진다 — 실제로 대사(`line`)가
7시간 동안 통째로 버려진 적이 있다. `/version` 이 배포된 커밋을 돌려주고
`doctor` 가 main 과 대조한다.

## 비용 가드 (Modal)
- 채점·받아쓰기는 웹앱 서버만 부른다 — `x-mimic-proxy` 헤더(Vercel `PROXY_TOKEN` = Modal Secret
  `mimic-proxy`). Secret 에 `PROXY_ENFORCE=1` 이 있어야 실제로 막는다
- 업로드는 디코딩 단계에서 길이를 자른다(`_decode_upload(max_s=)`). 다 처리한 뒤에 길이를 보면 이미 CPU 를 쓴 뒤다
- `max_containers` 가 최악의 시간당 비용 상한이다. 늘리기 전에 계산부터

## 알림 (웹 푸시)
- Vercel 환경변수 `NEXT_PUBLIC_VAPID_PUBLIC_KEY` · `VAPID_PRIVATE_KEY` 가 있어야 푸시가 나간다. 없으면
  푸시 버튼이 안 보이고 앱 안 알림만 남는다
- 하루 요약은 `/api/cron/listen-digest` (매일 20시 KST, 새 청취자 2명 이상일 때만)
- 운영자 기기는 프로필을 열면 통계(`/stats`·"N명 도전")에서 빠진다 (Modal `internal_device`)

## 테스트
```bash
pytest test/ -q                      # 채점 엔진 + 카탈로그 드리프트
cd web && npm run build && npm run lint
```
- **스모크** `cd web && npm run smoke` — 배포된 앱(기본 운영, `SMOKE_URL=` 로 바꿈)에서 홈 → 연습실 녹음(가짜 마이크
  `e2e/voice.wav`) → 들려주기까지 실제 브라우저로 누른다. 쓰기 요청은 전부 가짜 응답이라 운영에 안 남는다.
  운영 배포가 끝나면 GitHub Actions `smoke.yml` 이 자동으로 돌린다. 버튼 문구를 바꾸면 `e2e/smoke.spec.ts` 도 같이
- **퍼널** 홍보·기능 변경 뒤엔 즉석 분석 대신 `python tools/funnel.py` 부터. 단계 정의는 파일 위쪽 `FUNNELS`

## 이 레포에서 배운 것
- **경계마다 되읽어라.** "보냈다"로 끝내지 말고 "그쪽에서 실제로 그렇게 됐나"를
  확인한다. 업로드 200 을 믿었다가 파일이 볼륨에 안 남은 적, 라우드니스 목표를
  아무도 안 재서 12dB 벌어진 적, 배포가 낡아 필드가 버려진 적이 전부 같은 원인이다.
- **측정할 수 있는 건 게이트로, 없는 건 사람에게.** 대사 구간이 맞는지는 들어야
  안다. 타임스탬프를 추측으로 찍으면 4개 중 3개가 빗나간다 — 픽커로 사람이 고른다.
