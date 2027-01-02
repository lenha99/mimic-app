# -*- coding: utf-8 -*-
"""퍼널 — 단계마다 몇 명이 남는지. 홍보 다음 날 이거 한 줄이면 된다.

    python tools/funnel.py                 # 어제·오늘 (KST)
    python tools/funnel.py 2026-11-06      # 그날 하루 (KST)
    python tools/funnel.py --days 7        # 최근 7일
    python tools/funnel.py --people        # 사람별 경로도 (어디서 멈췄나)
    python tools/funnel.py --exclude abc123,def456   # 촬영 스크립트·내 폰 같은 기기 빼기

이벤트는 Modal 볼륨 meme-refs 의 events/<UTC 날짜>/<kind>-<uuid>.json (modal_app._log_event). 끝난 날은 _day.jsonl 하나로 합쳐진다.
지난 날짜는 tools/.cache/events/ 에 받아 두고 다시 안 받는다. 오늘(UTC)만 매번 새로.
내부 기기(internal_clients.json — 프로필의 "내 기기 통계 제외")는 기본으로 뺀다. --all 이면 포함.

사람 = 기기(client). 같은 사람이 폰·PC 로 오면 두 명으로 센다.
퍼널 숫자는 "앞 단계를 전부 한 사람 중 이 단계도 한 사람" — 순서는 안 따진다.
"""
import argparse
import collections
import datetime as dt
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache", "events")
KST = dt.timezone(dt.timedelta(hours=9))
VOLUME = "meme-refs"

# (이름, [(이벤트, 표시, 조건)]) — 조건은 이벤트 dict 를 받는 함수(없으면 전부)
FUNNELS = [
    ("첫 방문 미션 (홈)", [
        ("view_home", "홈 봄", None),
        ("mission_open", "미션 시트 열림", None),
        ("mission_rec", "한 줄 녹음", None),
        ("mission_done", "목소리 타입 봄", None),
        ("weekly_enter", "들려주기", lambda e: e.get("via") == "mission"),
    ]),
    ("연습실", [
        ("practice_view", "대본 엶", None),
        ("practice_take", "녹음함", None),
        ("enter_open", "들려주기 누름", None),
        ("weekly_enter", "올라감", None),
    ]),
    ("연습실 · 구절 코칭", [
        ("practice_take", "녹음함", None),
        ("coach_listen", "구절 들어 봄", None),
        ("drill_take", "한 구절 다시 읽음", None),
        ("drill_hit", "목표 맞춤", None),
    ]),
    ("음감 게임", [
        ("ear_view", "들어옴", None),
        ("ear_start", "시작", None),
        ("ear_end", "한 판 끝", None),
        ("ear_share", "도전장 보냄", None),
    ]),
    # 한 판 더는 공유와 따로 본다 — 퍼널에 끼우면 첫 판에서 바로 공유한 사람이 빠진다.
    ("음감 게임 · 다시 하기", [
        ("ear_end", "한 판 끝", None),
        ("ear_retry", "한 판 더", None),
    ]),
    ("음감 게임 · 이어하기", [
        ("ear_continue_open", "목숨 다 떨어짐", None),
        ("ear_continue", "도전장 보내고 이어함", None),
    ]),
    ("릴스에서 옴", [
        ("arrive_ig", "들어옴(/go·홈)", None),
        ("ear_start", "음감 게임 시작", None),
        ("ear_end", "한 판 끝", None),
    ]),
    # 12/18 — 결과를 인스타 스토리로 돌려보내기 · 설치
    ("음감 게임 · 스토리", [
        ("ear_end", "한 판 끝", None),
        ("ear_share", "스토리 버튼", lambda e: str(e.get("via", "")).startswith("story")),
        ("ear_story_done", "스토리 공유 창에서 올림", None),
    ]),
    ("설치", [
        ("install_tap", "설치 버튼 누름", None),
        ("app_installed", "설치 끝남(크롬)", None),
        ("app_open", "아이콘으로 다시 옴", None),
    ]),
    # 12/20 — 인스타 → 크롬으로 넘어옴 → 설치. 설치 창이 아직 없으면 메뉴 안내(install_help)
    ("설치 · 인스타에서 넘어옴", [
        ("inapp_open", "크롬으로 열기 누름", None),
        ("install_tap", "설치 버튼 누름", None),
        ("app_installed", "설치 끝남(크롬)", None),
    ]),
    ("설치한 앱 → 로그인", [
        ("app_open", "아이콘으로 다시 옴", None),
        ("app_login_tap", "로그인 누름", None),
    ]),
    ("후원 (코코 간식)", [
        ("support_view", "카드 봄", None),
        ("support_tap", "사 주기 누름", None),
        ("support_code", "후원 코드 받음", None),
        ("support_copy", "토스 열기·계좌 복사", None),
        ("support_sent", "보냈어요 누름", None),
    ]),
    ("후원자 선물", [
        ("support_gift_view", "선물 상자 봄", None),
        ("support_gift", "선물 엶", None),
        ("support_life", "후원 목숨 씀", None),
    ]),
    ("음감 게임 · 랭킹 이름", [
        ("ear_end", "한 판 끝", None),
        ("ear_name", "이름 정함", None),
    ]),
    ("애니 명대사", [
        ("anime_view", "들어옴", None),
        ("anime_take", "외침", None),
        ("anime_share", "도전장 보냄", None),
    ]),
    ("애니 · 도전장 받은 쪽", [
        ("anime_vs_view", "도전장 열어 봄", None),
        ("anime_take", "외침", None),
    ]),
    ("갤러리", [
        ("weekly_view", "목소리 탭 봄", None),
        ("weekly_play", "들음", None),
        ("weekly_like", "❤ 누름", None),
    ]),
]
# 이것만 한 사람 = "홈만 보고 떠남"
SHALLOW = {"view_home", "mission_open", "mission_skip", "intro_view", "intro_skip", "intro_done"}
# 사람별 경로에서 생략할 잡음
NOISE = {"transcribe", "rescore"}


def modal(*args):
    env = {**os.environ, "PYTHONUTF8": "1"}   # 안 주면 윈도에서 출력 인코딩 오류로 중간에 죽는다
    return subprocess.run([sys.executable, "-m", "modal", *args], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", env=env)


def fetch_day(day: str, today_utc: str) -> str | None:
    """UTC 날짜 하나를 캐시에 받는다. 볼륨에 없으면 None."""
    dst = os.path.join(CACHE, day)
    if os.path.isdir(dst) and day < today_utc:
        return dst
    tmp = dst + ".part"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    r = modal("volume", "get", "--force", VOLUME, f"events/{day}", tmp)
    if r.returncode != 0:
        shutil.rmtree(tmp, ignore_errors=True)
        if "No such file" in r.stdout + r.stderr or "not found" in (r.stdout + r.stderr).lower():
            return None
        sys.exit(f"modal volume get 실패 ({day}):\n{r.stderr[-800:]}\n→ `modal token new` 로 로그인돼 있는지 확인")
    shutil.rmtree(dst, ignore_errors=True)
    os.replace(tmp, dst)
    return dst


def internal_clients() -> set:
    tmp = os.path.join(CACHE, "_internal")
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    modal("volume", "get", "--force", VOLUME, "internal_clients.json", tmp)
    for root, _, files in os.walk(tmp):
        for f in files:
            try:
                with open(os.path.join(root, f), encoding="utf-8") as fh:
                    return set(json.load(fh).get("clients", []))
            except Exception:
                pass
    return set()


def load(start: dt.datetime, end: dt.datetime):
    today_utc = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    d = start.astimezone(dt.timezone.utc).date()
    last = end.astimezone(dt.timezone.utc).date()
    lo, hi = start.timestamp(), end.timestamp()
    out = []
    while d <= last:
        path = fetch_day(d.isoformat(), today_utc)
        if path:
            for root, _, files in os.walk(path):
                for f in files:
                    # 끝난 날은 _day.jsonl 한 파일로 합쳐져 있다(modal_app._compact_day). 오늘은 낱개 .json
                    if f.endswith(".jsonl"):
                        with open(os.path.join(root, f), encoding="utf-8") as fh:
                            rows = [json.loads(x) for x in fh if x.strip()]
                    elif f.endswith(".json"):
                        try:
                            with open(os.path.join(root, f), encoding="utf-8") as fh:
                                rows = [json.load(fh)]
                        except Exception:
                            continue
                    else:
                        continue
                    out.extend(e for e in rows if lo <= e.get("ts", 0) < hi)
        d += dt.timedelta(days=1)
    out.sort(key=lambda e: e["ts"])
    return out


def kst(ts: float) -> dt.datetime:
    return dt.datetime.fromtimestamp(ts, KST)


def pct(a: int, b: int) -> str:
    return f"{a * 100 // b:>3}%" if b else "   -"


def main():
    ap = argparse.ArgumentParser(description="MIMIC 퍼널")
    ap.add_argument("date", nargs="?", help="KST 날짜 하루 (YYYY-MM-DD)")
    ap.add_argument("--days", type=int, default=2, help="최근 N일 (KST, 오늘 포함). 기본 2")
    ap.add_argument("--people", action="store_true", help="사람별 경로")
    ap.add_argument("--all", action="store_true", help="내부 기기 포함")
    ap.add_argument("--exclude", default="", help="뺄 기기 id, 쉼표로")
    a = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    now = dt.datetime.now(KST)
    if a.date:
        start = dt.datetime.fromisoformat(a.date).replace(tzinfo=KST)
        end = start + dt.timedelta(days=1)
        label = a.date
    else:
        start = (now - dt.timedelta(days=a.days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
        end = now
        label = f"{start:%m/%d} ~ {now:%m/%d %H:%M}"

    events = load(start, end)
    drop = {x.strip() for x in a.exclude.split(",") if x.strip()}
    internal = set() if a.all else internal_clients()
    events = [e for e in events if e.get("client") not in internal | drop]

    by = collections.defaultdict(list)
    for e in events:
        by[e.get("client") or f"anon-{id(e)}"].append(e)

    print(f"\n■ MIMIC 퍼널 · {label} (KST)")
    print(f"  이벤트 {len(events)}건 · 사람 {len(by)}명"
          f" · 뺀 기기: 내부 {len(internal)} + 지정 {len(drop)}")
    if not by:
        return

    shallow = [c for c, es in by.items() if {e["kind"] for e in es} <= SHALLOW]
    days_seen = {c: {kst(e["ts"]).date() for e in es} for c, es in by.items()}
    back = sum(1 for v in days_seen.values() if len(v) >= 2)
    print(f"  홈만 보고 떠남 {len(shallow)}명 ({pct(len(shallow), len(by)).strip()})"
          f" · 이틀 이상 온 사람 {back}명")

    for name, steps in FUNNELS:
        print(f"\n  [{name}]")
        alive = set(by)
        prev = None
        for kind, title, cond in steps:
            did = {c for c in alive if any(e["kind"] == kind and (cond is None or cond(e)) for e in by[c])}
            n_ev = sum(1 for c in did for e in by[c] if e["kind"] == kind and (cond is None or cond(e)))
            print(f"    {title:<14} {len(did):>4}명 {pct(len(did), prev) if prev is not None else '    '}"
                  f"   ({n_ev}건)")
            alive, prev = did, len(did)
            if not did:
                break

    undo = sum(1 for e in events if e["kind"] == "post_undo")
    fail = sum(1 for e in events if e["kind"] == "enter_fail")
    if undo or fail:
        print(f"\n  되돌림(post_undo) {undo}건 · 올리기 실패(enter_fail) {fail}건")

    land = collections.Counter(es[0]["kind"] for es in by.values())
    print("\n  [처음 들어온 곳]  " + " · ".join(f"{k} {v}" for k, v in land.most_common(6)))

    if a.people:
        print("\n  [사람별 경로] (이벤트 많은 순, 최대 30명)")
        for c, es in sorted(by.items(), key=lambda kv: -len(kv[1]))[:30]:
            seq = []
            for e in es:
                if e["kind"] in NOISE:
                    continue
                k = e["kind"] + (f"({e['via']})" if e["kind"] == "weekly_enter" and e.get("via") else "")
                if seq and seq[-1][0] == k:
                    seq[-1][1] += 1
                else:
                    seq.append([k, 1])
            path = " → ".join(k + (f"×{n}" if n > 1 else "") for k, n in seq)
            if len(path) > 160:
                path = path[:157] + "…"
            print(f"    {c[:10]:<10} {kst(es[0]['ts']):%m/%d %H:%M}  {path}")
    print()


if __name__ == "__main__":
    main()
