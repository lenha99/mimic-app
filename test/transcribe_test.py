"""받아쓰기 엔진 — 조각 붙이기와, TinyASR 가 죽어도 Whisper 로 이어지는지."""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import modal_app as ma


def test_join_words_keeps_korean_syllables_together():
    words = [{"text": "스"}, {"text": "승", "join": True}, {"text": "님,", "join": True},
             {"text": "일"}, {"text": "어", "join": True}, {"text": "나요", "join": True}]
    assert ma._join_words(words) == "스승님, 일어나요"
    assert ma._join_words([]) == ""


def test_falls_back_to_whisper(monkeypatch):
    def boom(_):
        raise RuntimeError("모델 없음")
    monkeypatch.setattr(ma, "_stt_whisper", lambda _: "예비")
    monkeypatch.setattr(ma, "_stt_tinyasr", boom)
    assert ma._stt(None) == ("예비", "whisper")


def test_empty_speech_is_not_a_failure(monkeypatch):
    monkeypatch.setattr(ma, "_stt_tinyasr", lambda _: "")
    monkeypatch.setattr(ma, "_stt_whisper", lambda _: "지어낸 말")
    assert ma._stt(None) == ("", "tinyasr")
