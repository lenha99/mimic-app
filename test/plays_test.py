"""도전한 사람 수 집계 — 끝난 날은 한 번만 세고, 결과는 전부 다시 센 것과 같아야 한다."""
import calendar
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
ma = pytest.importorskip("modal_app")

NOW = calendar.timegm((2026, 12, 25, 3, 0, 0))


@pytest.fixture
def vol(tmp_path, monkeypatch):
    monkeypatch.setattr(ma, "EVENT_DIR", str(tmp_path / "events"))
    monkeypatch.setattr(ma, "PLAYS_PATH", str(tmp_path / "plays.json"))
    monkeypatch.setattr(ma, "INTERNAL_PATH", str(tmp_path / "internal.json"))
    n = iter(range(10**6))

    def put(day, client=None, kind="score", meme="siu"):
        d = tmp_path / "events" / day
        d.mkdir(parents=True, exist_ok=True)
        e = {"kind": kind, "meme_id": meme, **({"client": client} if client else {})}
        (d / f"{next(n)}.json").write_text(json.dumps(e))
    return tmp_path, put


def test_counts_people_not_events(vol):
    tmp, put = vol
    put("2026-12-01", "a"); put("2026-12-01", "a"); put("2026-12-24", "a")
    put("2026-12-25", "b"); put("2026-12-02"); put("2026-12-02", "c", kind="share")
    put("2026-12-03", "me")
    (tmp / "internal.json").write_text(json.dumps({"clients": ["me"]}))
    assert ma._rollup_plays(NOW) == {"siu": 3}      # a, b, 식별자 없는 한 명
    assert ma._rollup_plays(NOW) == {"siu": 3}      # 다시 돌려도 두 번 세지 않는다


def test_closed_days_are_not_read_again(vol, monkeypatch):
    tmp, put = vol
    put("2026-12-01", "a"); put("2026-12-24", "b")
    ma._rollup_plays(NOW)
    seen, real = [], ma._add_day
    monkeypatch.setattr(ma, "_add_day", lambda d, into: (seen.append(d), real(d, into)))
    put("2026-12-24", "late")
    assert ma._rollup_plays(NOW) == {"siu": 3}
    assert seen == ["2026-12-24"]


def test_resumes_after_interruption(vol):
    tmp, put = vol
    put("2026-12-01", "a"); put("2026-12-02", "b")

    def die():
        raise RuntimeError("시간 초과")
    with pytest.raises(RuntimeError):
        ma._rollup_plays(NOW, checkpoint=die)
    assert ma._rollup_plays(NOW) == {"siu": 2}


def test_only_last_365_days(vol):
    tmp, put = vol
    put("2025-12-26", "old"); put("2026-12-24", "b")
    assert ma._rollup_plays(NOW) == {"siu": 2}
    assert ma._rollup_plays(NOW + 5 * 86400) == {"siu": 1}   # 1년이 지난 날은 빠진다
