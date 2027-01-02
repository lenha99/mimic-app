"""
밈 따라하기 채점 API (Modal 서버리스, 무료 티어)
배포:  modal deploy modal_app.py
호출:  POST /score  (multipart: 필드 'file' = 유저 녹음, query: meme_id)

요청이 올 때만 실행 → 안 쓰면 과금 0.

주의: librosa/fastapi 등 무거운 의존성은 `with image.imports()`로
감싸 컨테이너에서만 import 한다. (modal deploy 는 이 스크립트를 로컬에서 import
하므로, 로컬에 없는 패키지를 모듈 레벨에서 import 하면 배포가 실패한다.)
annotation 은 from __future__ 로 문자열화해 로컬 평가를 피한다.
"""
from __future__ import annotations
import os
import subprocess
import tempfile
import modal

# 채점 전용 이미지.
#
# 채점은 웹앱의 임계 경로다(사용자가 소리를 낸 직후 기다리는 그 시간). 여기서
# 뺄 수 있는 건 다 뺀다. 한때 공유 카드를 그리느라 matplotlib 과 fonts-nanum 이
# 같이 올라왔는데, 영상 생성 자체를 접으면서 그 이미지는 사라졌다.
score_image = (
    modal.Image.debian_slim()
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("librosa", "numpy", "scipy", "soundfile", "fastapi[standard]")
)

# 받아쓰기 전용 이미지 — 연습실 "대본대로 읽었나" (web/lib/script-match.ts 가 비교한다).
#
# TinyASR (텔레그램, Apache-2.0, CPU). 2027-01-01 같은 음성 140개로 Whisper small 과 비교해
# 바꿨다 — 맞게 읽은 말을 틀렸다고 하는 비율이 절반 아래다("스승님" → "선생님" 같은 것).
# 공개된 지 얼마 안 된 라이브러리라 커밋과 모델 해시를 못박는다. 올릴 땐 둘을 같이 바꾼다.
TINYASR_COMMIT = "82df8aaa266baacd80f54f80459028dd24e55b31"
TINYASR_DIR = "/tinyasr"
_TINYASR_RAW = f"https://raw.githubusercontent.com/dkaraush/tinyasr/{TINYASR_COMMIT}/models"
_TINYASR_BUILD = " && ".join([
    "set -e",
    "curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal",
    "git clone -q --filter=blob:none --no-checkout https://github.com/dkaraush/tinyasr /tmp/tinyasr",
    "cd /tmp/tinyasr",
    "git sparse-checkout set src include",   # models/ 는 75개 언어라 통째로 받으면 1GB 가 넘는다
    f"git checkout -q {TINYASR_COMMIT}",
    "$HOME/.cargo/bin/cargo rustc --release --lib --features c-api --crate-type cdylib",
    f"mkdir -p {TINYASR_DIR}",
    f"cp target/release/libtinyasr.so {TINYASR_DIR}/",
    f"cd {TINYASR_DIR}",
    f"curl -sSfL {_TINYASR_RAW}/ko.tzf.gz -o ko.tzf.gz",
    f"curl -sSfL {_TINYASR_RAW}/silero_vad.onnx.gz -o silero_vad.onnx.gz",
    "echo '90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0  ko.tzf.gz' | sha256sum -c",
    "echo '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13  silero_vad.onnx.gz' | sha256sum -c",
    "gunzip ko.tzf.gz silero_vad.onnx.gz",
    "rm -rf /tmp/tinyasr $HOME/.cargo $HOME/.rustup",
])

# 예비 — TinyASR 가 실패하면 Whisper small 이 이어받는다. TinyASR 에 문제가 있으면
# STT_ENGINE 을 "whisper" 로 바꿔 배포하면 통째로 되돌아간다.
# 모델은 둘 다 이미지에 구워 넣는다 — 요청마다 내려받으면 첫 확인이 수십 초가 된다.
STT_ENGINE = "tinyasr"
WHISPER_SIZE = "small"
WHISPER_DIR = "/whisper"


def _download_whisper():
    from huggingface_hub import snapshot_download
    snapshot_download(f"Systran/faster-whisper-{WHISPER_SIZE}", local_dir=WHISPER_DIR)


transcribe_image = (
    modal.Image.debian_slim()
    .apt_install("ffmpeg", "curl", "git", "gcc", "libc6-dev")
    .pip_install("faster-whisper==1.2.1", "fastapi[standard]")
    .run_function(_download_whisper)
    .run_commands(_TINYASR_BUILD)
)

# 기준 음성 스트리밍 전용 경량 이미지 (librosa 없음 → 콜드 스타트 빠름)
slim_image = modal.Image.debian_slim().pip_install("fastapi[standard]")
# 녹음 압축(encode) 전용 — ffmpeg 만. librosa 가 든 채점 이미지를 깨우면 콜드 스타트가 길다.
encode_image = modal.Image.debian_slim().apt_install("ffmpeg").pip_install("fastapi[standard]")

app = modal.App("meme-scoring")

# 기준 밈 음성을 저장할 영구 볼륨 (호날두 SIU 등)
volume = modal.Volume.from_name("meme-refs", create_if_missing=True)
REF_DIR = "/refs"

# 컨테이너 안에서만 실행되는 import (로컬 deploy 시엔 건너뜀).
# numba JIT 워밍을 여기서 끝내둔다 — 콜드 스타트 후 첫 채점이 느려지는 걸 막는다.
with score_image.imports():
    import numpy as np
    import librosa
    from fastapi import UploadFile, Response, Request

    try:
        _w = np.random.randn(8000).astype("float32")
        librosa.pyin(_w, fmin=65, fmax=2093, sr=22050)
        librosa.feature.rms(y=_w)
        librosa.sequence.dtw(np.zeros((1, 12)), np.zeros((1, 12)), metric="euclidean")
        np.corrcoef(_w[:64], _w[64:128])
    except Exception:
        pass


# slim 컨테이너에서도 fastapi 심볼이 모듈 전역에 있어야 UploadFile/Response
# 어노테이션을 해석할 수 있다 (image.imports는 heavy 이미지 컨테이너에서만 실행됨).
with slim_image.imports():
    from fastapi import UploadFile, Response, Request

with transcribe_image.imports():
    from fastapi import UploadFile, Response, Request

with encode_image.imports():
    from fastapi import UploadFile, Response, Request


# ---- 배포 버전 ----
# 배포본이 코드보다 낡으면 기능이 조용히 사라진다. 실제로 서버가 7시간 낡은
# 상태로 돌면서, 클라이언트가 보낸 대사(line)를 받는 파라미터가 없어 통째로
# 버리고 있었다. 아무도 에러를 못 봤다 — 그냥 대사가 화면에 안 나올 뿐이었다.
#
# deploy 시점의 커밋을 이미지 환경변수로 구워 넣는다.
#
# 처음엔 모듈 상수에 담았는데 늘 "unknown" 이 나왔다 — 모듈은 컨테이너에서도
# 다시 import 되고, 거기엔 git 도 .git 도 없다. 배포 때 로컬에서 한 번 읽은 값이
# 컨테이너까지 따라가려면 이미지에 실어야 한다.
def _git_sha():
    try:
        return subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True,
                              text=True, cwd=os.path.dirname(os.path.abspath(__file__))
                              ).stdout.strip()[:12] or "unknown"
    except Exception:
        return "unknown"


version_image = slim_image.env({"MIMIC_SHA": _git_sha()})


@app.function(image=version_image)
@modal.fastapi_endpoint(method="GET")
def version():
    """배포된 커밋. doctor 가 로컬과 대조한다."""
    return {"sha": os.environ.get("MIMIC_SHA", "unknown")}


# ---- 업로드 오디오 디코딩 ----
# 브라우저 MediaRecorder 는 컨테이너를 제 마음대로 고른다. 안드로이드 카톡 인앱
# 웹뷰는 audio/webm;codecs=opus, iOS 는 audio/mp4 를 준다. libsndfile 은 둘 다
# 못 읽고("Format not recognised"), librosa 1.0 부터 audioread 폴백마저 빠져서
# 확장자만 .wav 로 붙여 넘기면 그대로 죽는다. 디코딩은 ffmpeg 에 맡긴다. (이슈 #15)
MAX_UPLOAD_BYTES = 10 * 1024 * 1024   # 2.5초 opus 녹음이 ~15KB. 상한은 넉넉하게.
DECODE_SR = 16000                     # _score 가 어차피 16k 로 리샘플한다.
MAX_SCORE_S = 30                      # 따라하기는 원본 길이 + 2.5초. 명대사도 10초 안쪽이다.


def _wav_seconds(path: str) -> float:
    import wave
    with wave.open(path, "rb") as w:
        return w.getnframes() / float(w.getframerate())


# ---- 웹앱 경유 확인 ----
# 채점·받아쓰기는 웹앱(/api/score, /api/transcribe)만 부른다. 주소가 공개 저장소에
# 있으니 누구나 직접 두드릴 수 있었고, 그 CPU 값은 우리가 낸다. 웹앱 서버만 아는
# 값을 헤더로 실어 보내게 하고 나머지는 돌려보낸다. 브라우저에는 이 값이 없다.
#
# 켜는 순서가 중요하다: Vercel 에 PROXY_TOKEN 이 먼저 있어야 한다. 그래서 Modal Secret
# "mimic-proxy" 에 PROXY_ENFORCE=1 을 넣기 전까지는 막지 않고 통과시킨다 — 순서가 꼬여도
# 프로덕션 채점이 끊기지 않게.
def _from_proxy(request) -> bool:
    if os.environ.get("PROXY_ENFORCE") != "1":
        return True
    want = os.environ.get("PROXY_TOKEN", "")
    return bool(want) and request.headers.get("x-mimic-proxy", "") == want


_PROXY_ONLY = {"error": "웹앱을 거쳐서만 쓸 수 있어요"}


def _decode_upload(raw: bytes, max_s: float | None = None):
    """업로드 바이트를 16k mono wav 로 변환하고 임시 파일 경로를 돌려준다.

    포맷을 추측하지 않는다 — ffmpeg 이 컨테이너를 스스로 판별한다.
    읽을 수 없으면 None (호출부가 500 대신 에러 메시지를 돌려주도록).

    max_s: 그 뒤는 디코딩하지 않는다. 10MB 상한은 opus 로 40분이 넘는다 — 길이를
    안 자르면 그 40분을 통째로 채점·받아쓰기하느라 CPU 가 제한 시간까지 돈다.
    """
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        return None

    src = tempfile.NamedTemporaryFile(delete=False).name
    dst = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name
    try:
        with open(src, "wb") as f:
            f.write(raw)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", src,
             *(["-t", str(max_s)] if max_s else []),
             "-ac", "1", "-ar", str(DECODE_SR), "-c:a", "pcm_s16le", dst],
            check=True, capture_output=True, timeout=30,
        )
        return dst
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
        os.unlink(dst)
        return None
    finally:
        os.unlink(src)


# 콜드 스타트 최소화:
#  - enable_memory_snapshot: librosa 임포트 + JIT 워밍이 끝난 상태를 스냅샷으로
#    저장 → 콜드 복원이 수십 초 → 수 초로 단축
#  - scaledown_window=90: 첫 호출 이후 90초간 컨테이너 유지.
#  - max_containers: 동시에 뜨는 컨테이너 상한 = 최악의 시간당 비용 상한.
@app.function(image=score_image, volumes={REF_DIR: volume},
              scaledown_window=90, enable_memory_snapshot=True, max_containers=5,
              secrets=[modal.Secret.from_name("mimic-proxy")])
@modal.fastapi_endpoint(method="POST", docs=True)
async def score(request: Request, meme_id: str, file: UploadFile, client: str = "",
                rescore: int = 0, profile: str = ""):
    """
    meme_id: 따라할 밈 식별자 (예: 'ronaldo_siu') — query param
    file:    유저 녹음 (multipart 필드 'file', wav/m4a)
    client:  익명 기기 식별자(선택). 랭킹에서 같은 사람의 연속 시도를 묶는 용도.
    rescore: 1 이면 이미 한 번 채점한 녹음을 저장 전에 다시 채점하는 것(웹
             /api/publish-recording). 도전 수에 또 세면 "N명 도전"이 부푼다.
    profile: "anime" 면 애니 명대사 기준(억양·박자 중심, 음절 수 검사). 그 외는 밈 기준.
    """
    if not _from_proxy(request):
        return _PROXY_ONLY
    ref_path = _ref_path(meme_id)
    if ref_path is None:
        return {"error": f"기준 음성 없음: {meme_id}"}

    user_path = _decode_upload(await file.read(), max_s=MAX_SCORE_S)
    if user_path is None:
        return {"error": "녹음 파일을 디코딩할 수 없음"}

    result = _score(ref_path, user_path, "anime" if profile == "anime" else "meme")
    os.unlink(user_path)

    if isinstance(result.get("score"), int):
        bd = result.get("breakdown") or {}
        _log_event("rescore" if rescore else "score", {
            "meme_id": meme_id, "score": result["score"],
            "grade": result.get("grade"),
            "pitch": bd.get("pitch"), "tone": bd.get("tone"),
            "timing": bd.get("timing"),
            **({"energy": bd.get("energy"), "profile": "anime"} if profile == "anime" else {}),
            **({"client": client[:64]} if client else {}),
        })
    return result


# ---- 받아쓰기 (연습실 대본 확인) ----
# 사용자가 "대본 확인"을 누른 테이크만 온다. 녹음은 받아쓴 뒤 바로 지우고, 글자도
# 남기지 않는다 — 이벤트에는 길이만 남겨 비용을 본다.
MAX_TRANSCRIBE_S = 125   # 연습실 녹음은 120초에서 끊긴다(room.tsx MAX_SCRIPT_MS). 넘으면 잘못 들어온 것
_whisper = None


def _whisper_model():
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel
        _whisper = WhisperModel(WHISPER_DIR, device="cpu", compute_type="int8", cpu_threads=2)
    return _whisper


_tiny = None   # (라이브러리, 모델)


def _tiny_model():
    """libtinyasr.so 와 한국어 모델. C API 는 include/tinyasr.h."""
    global _tiny
    if _tiny is None:
        from ctypes import CDLL, POINTER, c_char_p, c_float, c_size_t, c_uint32, c_void_p, create_string_buffer
        lib = CDLL(f"{TINYASR_DIR}/libtinyasr.so")
        for name, res, args in [
            ("tinyasr_load_file", c_void_p, [c_char_p, c_char_p, c_char_p, c_size_t]),
            ("tinyasr_set_threads", None, [c_void_p, c_uint32]),
            ("tinyasr_file_new", c_void_p, [c_void_p, c_char_p, c_uint32, c_char_p, c_size_t]),
            ("tinyasr_file_push", None, [c_void_p, POINTER(c_float), c_size_t]),
            ("tinyasr_file_finish", None, [c_void_p]),
            ("tinyasr_file_next", c_char_p, [c_void_p]),
            ("tinyasr_file_free", None, [c_void_p]),
        ]:
            fn = getattr(lib, name)
            fn.restype, fn.argtypes = res, args
        err = create_string_buffer(512)
        model = lib.tinyasr_load_file(f"{TINYASR_DIR}/ko.tzf".encode(),
                                      f"{TINYASR_DIR}/silero_vad.onnx".encode(), err, len(err))
        if not model:
            raise RuntimeError(f"tinyasr load: {err.value.decode(errors='replace')}")
        lib.tinyasr_set_threads(model, 2)   # transcribe 의 cpu 상한과 같게
        _tiny = (lib, model)
    return _tiny


def _join_words(words) -> str:
    """TinyASR 조각 → 문장. 한국어는 음절마다 조각이 나오고, join 이면 앞 글자에 붙는다."""
    out = ""
    for w in words:
        out += ("" if w.get("join") or not out else " ") + w["text"]
    return out.strip()


def _stt_tinyasr(audio) -> str:
    import json
    from ctypes import POINTER, c_float, create_string_buffer
    lib, model = _tiny_model()
    err = create_string_buffer(512)
    f = lib.tinyasr_file_new(model, b"ko", 0, err, len(err))
    if not f:
        raise RuntimeError(f"tinyasr file: {err.value.decode(errors='replace')}")
    try:
        lib.tinyasr_file_push(f, audio.ctypes.data_as(POINTER(c_float)), len(audio))
        lib.tinyasr_file_finish(f)
        words = []
        while (piece := lib.tinyasr_file_next(f)) is not None:
            words += json.loads(piece)
    finally:
        lib.tinyasr_file_free(f)
    return _join_words(words)


def _stt_whisper(audio) -> str:
    """vad_filter: 무음 구간을 건너뛴다. Whisper 는 조용한 구간에 "시청해 주셔서
    감사합니다" 같은 말을 지어내는데, 대본 확인에선 그게 "덧붙인 말"로 찍힌다.
    condition_on_previous_text=False: 앞 문장을 보고 뒷문장을 '고쳐 쓰는' 걸 막는다."""
    segments, _ = _whisper_model().transcribe(
        audio, language="ko", beam_size=1, vad_filter=True,
        condition_on_previous_text=False, without_timestamps=True)
    return " ".join(seg.text.strip() for seg in segments).strip()


def _stt(audio) -> tuple[str, str]:
    """16k float32 → (글자, 실제로 쓴 엔진)."""
    if STT_ENGINE == "tinyasr":
        try:
            return _stt_tinyasr(audio), "tinyasr"
        except Exception as e:   # 새 엔진이 말썽이어도 대본 확인은 끊기지 않게
            print(f"tinyasr 실패, whisper 로 넘어감: {e!r}")
    return _stt_whisper(audio), "whisper"


# 비용: 받아쓰기 자체는 10초 녹음에 2초 안팎인데, 그 뒤 다음 요청을 기다리며 노는
# 시간이 훨씬 길다. Modal 은 "잡아 둔 자원과 실제 쓴 자원 중 큰 쪽"으로 받으므로,
# 잡아 두는 몫(요청)은 작게 하고 일할 때만 상한(2코어)까지 쓰게 한다.
#   예전 cpu=2.0 · 120초 대기 → 한 번에 약 264 코어초
#   지금 cpu=(0.5, 2.0) · 60초 대기 → 약 40 코어초
# 대기를 0 으로 안 하는 건 다시 켜질 때 모델 적재가 10초쯤 걸려서다.
@app.function(image=transcribe_image, volumes={REF_DIR: volume},
              cpu=(0.5, 2.0), memory=(1024, 3072), scaledown_window=60, timeout=90,
              max_containers=3, secrets=[modal.Secret.from_name("mimic-proxy")])
@modal.fastapi_endpoint(method="POST")
async def transcribe(request: Request, file: UploadFile, client: str = ""):
    """녹음 → 글자. 비교는 브라우저가 한다(대본은 서버가 모른다).

    대본을 힌트로 주지 않는다(Whisper initial_prompt, TinyASR set_context) — 주면 틀리게
    읽어도 대본대로 받아써서 확인이 무의미해진다.
    """
    if not _from_proxy(request):
        return _PROXY_ONLY
    # 받아쓰기 전에 길이부터 본다. 예전엔 다 받아쓴 뒤에 길이를 봐서, 긴 파일 하나가
    # 제한 시간 내내 CPU 2개를 태웠다.
    path = _decode_upload(await file.read(), max_s=MAX_TRANSCRIBE_S + 1)
    if path is None:
        return {"error": "녹음 파일을 읽을 수 없어요"}
    if _wav_seconds(path) > MAX_TRANSCRIBE_S:
        os.unlink(path)
        return {"error": "녹음이 너무 길어요"}
    try:
        # _decode_upload 가 이미 16k mono wav 로 만들어 뒀다. 샘플을 직접 넘긴다 —
        # 파일 경로를 주면 faster-whisper 가 PyAV 로 다시 디코딩하다 인자가 안 맞아 터진다.
        import wave
        import numpy as np
        with wave.open(path, "rb") as w:
            pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
        audio = pcm.astype(np.float32) / 32768.0
        seconds = len(audio) / DECODE_SR
        text, engine = _stt(audio)
    finally:
        os.unlink(path)
    _log_event("transcribe", {"seconds": round(seconds, 1), "engine": engine,
                              **({"client": client[:64]} if client else {})})
    return {"text": text, "duration": round(seconds, 2)}


# ---- 녹음 압축 (갤러리·게시판 업로드) ----
# 보정한 녹음은 24kHz wav 라 1초에 47KB 다. 재생할 때마다 그만큼 Supabase 전송량(무료 5GB/월)을
# 먹는다. AAC 48kbps(.m4a)는 원본의 약 13%이고 아이폰·안드로이드·PC 어디서나 재생된다
# (Opus 는 더 작지만 오래된 아이폰 사파리가 못 튼다). 2026-11-06 청음 비교 후 48k 로 정했다.
# 웹앱 서버만 부른다(_from_proxy). 실패하면 웹이 원본을 그대로 올린다 — 압축 때문에 업로드가 막히면 안 된다.
ENCODE_MAX_S = 180


@app.function(image=encode_image, cpu=0.25, memory=256, scaledown_window=10, timeout=30,
              max_containers=3, secrets=[modal.Secret.from_name("mimic-proxy")])
@modal.fastapi_endpoint(method="POST")
async def encode(request: Request, file: UploadFile):
    """녹음 → AAC 48kbps mono .m4a (faststart). 본문 그대로 돌려준다."""
    from fastapi import Response
    if not _from_proxy(request):
        return Response(status_code=403)
    raw = await file.read()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        return Response(status_code=413)
    src = tempfile.NamedTemporaryFile(delete=False).name
    dst = tempfile.NamedTemporaryFile(suffix=".m4a", delete=False).name
    try:
        with open(src, "wb") as f:
            f.write(raw)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", src, "-t", str(ENCODE_MAX_S),
             "-ac", "1", "-c:a", "aac", "-b:a", "48k", "-movflags", "+faststart", dst],
            check=True, capture_output=True, timeout=25,
        )
        with open(dst, "rb") as f:
            out = f.read()
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
        return Response(status_code=422)
    finally:
        for x in (src, dst):
            try:
                os.unlink(x)
            except OSError:
                pass
    return Response(content=out, media_type="audio/mp4")


@app.function(image=slim_image, volumes={REF_DIR: volume}, scaledown_window=90)
@modal.fastapi_endpoint(method="GET")
def reference(meme_id: str):
    """기준 음성(wav) 스트리밍 — 앱의 '원본 듣기'용. query: meme_id"""
    from fastapi import Response
    path = _ref_path(meme_id)
    if path is None:
        return Response(status_code=404)
    with open(path, "rb") as f:
        data = f.read()
    return Response(content=data, media_type="audio/wav")


def _wav_problem(data: bytes):
    """업로드 바이트가 진짜 PCM wav 인지 헤더만 보고 검사. 문제 없으면 None.

    기준 음성은 서버가 트랜스코딩하지 않고 그대로 {id}.wav 로 쓴다. mp3 를 .wav 로
    이름만 바꿔 올리면 업로드는 성공하고 채점에서야 librosa 가 터진다. slim 이미지엔
    librosa 가 없으니 표준 라이브러리로 헤더만 뜯는다.
    """
    import struct
    if len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return "RIFF/WAVE 헤더가 아니다 (mp3·m4a 를 .wav 로 바꿔 올린 것 아닌가)"
    pos, fmt, has_data = 12, None, False
    while pos + 8 <= len(data):
        cid = data[pos:pos + 4]
        size = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + size]
        if cid == b"fmt " and len(body) >= 16:
            fmt = struct.unpack("<HHIIHH", body[:16])  # format, ch, sr, byterate, align, bits
        elif cid == b"data":
            has_data = size > 0
        pos += 8 + size + (size & 1)
    if fmt is None:
        return "fmt 청크가 없다"
    if not has_data:
        return "data 청크가 비었다"
    audio_format, channels, sample_rate, _, _, bits = fmt
    if audio_format != 1:
        return f"PCM 이 아니다 (format={audio_format})"
    if channels != 1:
        return f"모노가 아니다 (channels={channels})"
    if bits != 16:
        return f"16비트가 아니다 (bits={bits})"
    if sample_rate not in (16000, 22050, 44100, 48000):
        return f"예상 밖 샘플레이트 {sample_rate} (권장 22050)"
    return None


def _ref_path(meme_id):
    """기준 음성 경로. 없으면 볼륨을 한 번 리로드해 보고 그래도 없으면 None.

    카탈로그(_load_catalog)는 매번 reload 하지만 wav 조회는 안 했다. 그래서 방금
    올린 밈이 '목록엔 보이는데 소리만 404' 나는 구간이 컨테이너 수명(300초)만큼
    있었다. 히트 경로엔 reload 를 안 태우고 미스일 때만 한 번 본다.
    """
    import os
    path = os.path.join(REF_DIR, f"{meme_id}.wav")
    if os.path.exists(path):
        return path
    volume.reload()
    return path if os.path.exists(path) else None


# ---- 이벤트 로그 ----
# 지금까지 이 서비스는 자기 자신에 대해 아무것도 몰랐다. 누가 뭘 눌렀는지,
# 녹음까지 갔는지, 점수가 어떻게 분포하는지 답할 방법이 없었고 catalog 의
# `plays` 는 registry.json 에 손으로 적어둔 숫자였다. 그래서 UI 를 고칠 때마다
# 측정이 아니라 추론을 했다.
#
# 한 파일에 append 하지 않는다. 볼륨은 요청마다 다른 컨테이너에 붙고 각자 자기
# 시점의 뷰를 들고 있어서, 같은 경로를 여럿이 고치면 마지막에 커밋한 쪽이 이긴다.
# 채점은 동시에 여러 건이 들어오는 경로라 그 방식으로는 반드시 샌다.
# 이벤트마다 고유 파일명으로 쓰면 충돌할 일 자체가 없고 커밋은 순수하게
# 더하기만 한다. 나중에 날짜별로 합치면 된다.
EVENT_DIR = "/refs/events"


def _log_event(kind: str, data: dict):
    """이벤트 한 건. 실패해도 절대 호출자를 깨뜨리지 않는다."""
    import json, os, time, uuid
    try:
        day = time.strftime("%Y-%m-%d", time.gmtime())
        d = os.path.join(EVENT_DIR, day)
        os.makedirs(d, exist_ok=True)
        rec = {"kind": kind, "ts": time.time(), **data}
        # 파일 이름 앞에 kind — 집계가 채점(score)만 찾을 때 열어 보지 않고 이름으로 거른다(12/27).
        with open(os.path.join(d, f"{kind}-{uuid.uuid4().hex}.json"), "w", encoding="utf-8") as f:
            json.dump(rec, f, ensure_ascii=False)
        volume.commit()
    except Exception:
        pass    # 로깅 때문에 채점이 실패하는 일은 없어야 한다


DAY_FILE = "_day.jsonl"   # 끝난 날의 이벤트를 한 줄에 하나씩 합친 파일 (_compact_day)


def _day_events(d: str, only_kind: str | None = None):
    """날짜 폴더 하나의 이벤트 — 합친 파일(_day.jsonl)과 아직 안 합친 낱개 파일(*.json) 둘 다.

    only_kind 를 주면 이름에 다른 kind 가 박힌 낱개 파일은 열지 않는다. 이름에 kind 가 없는
    옛 파일(uuid.json)은 열어 봐야 안다.
    """
    import json
    try:
        names = os.listdir(d)
    except FileNotFoundError:
        return
    if DAY_FILE in names:
        with open(os.path.join(d, DAY_FILE), encoding="utf-8") as f:
            for line in f:
                try:
                    e = json.loads(line)
                except Exception:
                    continue
                if only_kind is None or e.get("kind") == only_kind:
                    yield e
    for name in names:
        if not name.endswith(".json"):
            continue
        if only_kind and "-" in name and not name.startswith(only_kind + "-"):
            continue
        try:
            with open(os.path.join(d, name), encoding="utf-8") as f:
                e = json.load(f)
        except Exception:
            continue
        if only_kind is None or e.get("kind") == only_kind:
            yield e


def _compact_day(day: str) -> int:
    """끝난 날의 낱개 파일 수천 개를 _day.jsonl 하나로 합친다(12/27). 내용은 그대로, 파일만 줄인다.

    하루 5천~1만 개 파일을 매번 열던 것이 집계·퍼널을 느리게 했다. 합친 뒤 낱개는 지운다.
    중간에 끊겨도 다음 번에 다시 합치면 된다 — 줄마다 원래 파일 이름(_f)을 남겨 두 번 들어가지 않는다.
    """
    import json
    d = os.path.join(EVENT_DIR, day)
    names = [n for n in os.listdir(d) if n.endswith(".json")]
    if not names:
        return 0
    path = os.path.join(d, DAY_FILE)
    lines, seen = [], set()
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                lines.append(line)
                try:
                    seen.add(json.loads(line).get("_f"))
                except Exception:
                    pass
    for name in names:
        if name in seen:
            continue
        try:
            with open(os.path.join(d, name), encoding="utf-8") as f:
                e = json.load(f)
        except Exception:
            continue
        e["_f"] = name
        lines.append(json.dumps(e, ensure_ascii=False))
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.replace(tmp, path)
    for name in names:
        try:
            os.remove(os.path.join(d, name))
        except OSError:
            pass
    return len(names)


def _iter_events(since: float = 0):
    """볼륨에 쌓인 이벤트를 하나씩. 깨진 줄·파일은 건너뛴다."""
    import time
    if not os.path.isdir(EVENT_DIR):
        return
    # 기간 밖 날짜는 폴더째 건너뛴다.
    first = time.strftime("%Y-%m-%d", time.gmtime(max(0, since - 60)))
    for day in sorted(os.listdir(EVENT_DIR)):
        if day < first:
            continue
        d = os.path.join(EVENT_DIR, day)
        if not os.path.isdir(d):
            continue
        for e in _day_events(d):
            if e.get("ts", 0) >= since:
                yield e


# ---- 내부 기기 (운영자·협업자) ----
# 통계에 내 테스트가 섞이면 "9명이 채점했다"가 실제로 몇 명인지 아무도 모른다.
# 운영자 계정으로 로그인한 기기의 익명 식별자(client)를 여기 모아 두고, 집계할 때
# 뺀다. 이벤트 자체는 지우지 않는다 — 목록에서 빼면 다시 세어진다.
# 식별자가 브라우저에 오래 남으므로 등록 전 과거 이벤트도 함께 빠진다.
INTERNAL_PATH = "/refs/internal_clients.json"


def _internal_clients() -> set:
    import json, os
    try:
        with open(INTERNAL_PATH, encoding="utf-8") as f:
            return set(json.load(f).get("clients", []))
    except Exception:
        return set()


def _external(events, internal: set):
    """내부 기기 이벤트를 걸러낸다. 식별자 없는 이벤트는 남긴다(누군지 모르니)."""
    return [e for e in events if e.get("client") not in internal]


def _people(events) -> int:
    """사람 수 — 같은 기기(client)는 한 명. 식별자가 없는 이벤트는 각각 한 명으로 센다."""
    ids, anon = set(), 0
    for e in events:
        if e.get("client"):
            ids.add(e["client"])
        else:
            anon += 1
    return len(ids) + anon


# ---- 도전한 사람 수 (미리 세어 두기) ----
# 예전엔 memes() 가 요청마다 1년 치 이벤트 파일을 전부 열어 셌다. 이벤트가 쌓이자
# 목록 하나 주는 데 60초를 넘겼고, 그걸 기다리던 웹 페이지가 300초 제한까지 매달렸다.
# 이제 한 시간에 한 번 여기서 세어 두고 memes() 는 결과 파일 하나만 읽는다.
PLAYS_PATH = "/refs/play_counts.json"


def _read_plays() -> dict:
    import json
    try:
        with open(PLAYS_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _add_day(day: str, into: dict):
    """그날 채점 이벤트를 into({밈: {clients, anon}})에 더한다."""
    for e in _day_events(os.path.join(EVENT_DIR, day), only_kind="score"):
        b = into.setdefault(e.get("meme_id") or "?", {"clients": [], "anon": 0})
        if not e.get("client"):
            b["anon"] += 1
        elif e["client"] not in b["clients"]:
            b["clients"].append(e["client"])


def _rollup_plays(now: float, checkpoint=lambda: None) -> dict:
    """끝난 날은 한 번만 세어 closed 에 날짜별로 쌓고, 어제·오늘만 매번 다시 센다.

    최근 365일만 센다. 날짜별로 두는 건 그보다 오래된 날을 빼기 위해서다.

    어제까지 다시 세는 건 자정 무렵 늦게 커밋된 이벤트를 놓치지 않으려고다.
    하루가 끝날 때마다 저장하므로 첫 실행이 중간에 끊겨도 다음 번에 이어서 한다.
    """
    import json, time
    state = _read_plays()
    closed, through = state.get("closed", {}), state.get("through", "")
    plays = state.get("plays", {})
    yesterday = time.strftime("%Y-%m-%d", time.gmtime(now - 86400))
    oldest = time.strftime("%Y-%m-%d", time.gmtime(now - 365 * 86400))
    closed = {d: v for d, v in closed.items() if d >= oldest}

    def save():
        tmp = PLAYS_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"through": through, "closed": closed, "plays": plays}, f)
        os.replace(tmp, PLAYS_PATH)
        checkpoint()

    days = sorted(d for d in (os.listdir(EVENT_DIR) if os.path.isdir(EVENT_DIR) else [])
                  if d >= oldest and os.path.isdir(os.path.join(EVENT_DIR, d)))
    # 어제보다 전 날은 더 안 쌓인다 — 낱개 파일을 하루 한 파일로 합친다(이미 합쳤으면 할 일 없음).
    for day in days:
        if day < yesterday and _compact_day(day):
            checkpoint()
    for day in days:
        if through < day < yesterday:
            _add_day(day, closed.setdefault(day, {}))
            through = day
            save()

    recent = {}
    for day in days:
        if day >= yesterday:
            _add_day(day, recent.setdefault(day, {}))
    people, anon = {}, {}
    for per in (*closed.values(), *recent.values()):
        for mid, b in per.items():
            people.setdefault(mid, set()).update(b["clients"])
            anon[mid] = anon.get(mid, 0) + b["anon"]
    internal = _internal_clients()   # 내 테스트로 "N명 도전"이 부풀지 않게 뺀다
    plays = {mid: len(ids - internal) + anon[mid] for mid, ids in people.items()}
    save()
    return plays


@app.function(image=slim_image, volumes={REF_DIR: volume}, schedule=modal.Cron("7 * * * *"),
              timeout=3600, max_containers=1)
def rollup_plays():
    import time
    volume.reload()
    _rollup_plays(time.time(), checkpoint=volume.commit)


# 퍼널 순서. 이 앱이 퍼지는 길은 이것 하나다 — 들어와서, 듣고, 외치고, 점수 받고,
# 던지고, 받은 사람이 다시 들어온다. 어디서 새는지 모르면 고칠 곳도 모른다.
FUNNEL = ("view_home", "view_record", "play_ref", "record_start", "score", "share",
          "view_share", "arrive_challenge")
# 피드는 퍼널 옆길이다 — 보러 와서, 듣고, 반응하고, "나도 해보기"로 퍼널에 합류한다.
FEED = ("view_feed", "feed_play", "feed_react", "feed_try")
# 연습실 — 대본을 열고(view), 녹음한다(take). 녹음 자체는 기기에만 남는다.
PRACTICE = ("practice_view", "practice_take", "practice_abort")
# 주간 챌린지 · 블라인드 배틀 · 보이스 카드 · 첫 방문 안내. 웹은 예전부터 보냈는데
# 여기 목록에 없어 조용히 버려지고 있었다.
WEEKLY = ("weekly_view", "weekly_play", "weekly_like", "enter_open", "weekly_enter", "enter_fail", "post_undo", "weekly_share",
          "battle_cta", "battle_view", "battle_vote",
          "voice_card_start", "voice_card_done", "voice_card_share", "voice_rec_open",
          "intro_view", "intro_skip", "intro_done",
          "mission_open", "mission_like", "mission_next", "mission_rec", "mission_done", "mission_skip",
          "pass_view", "pass_levelup", "anime_view", "anime_take", "duel_start", "duel_done",
          "anime_rush_start", "anime_rush_done", "anime_share", "anime_vs_view",
          # 연습 피드백 게시판 (web/lib/track.ts 와 같은 목록)
          "board_entry", "board_view", "board_open", "board_check", "board_play", "board_note",
          "board_ask_open", "board_post", "board_post_fail",
          "feedback_note", "feedback_reply", "feedback_toggle", "feedback_open", "feedback_helpful",
          "comment_note",
          # 릴레이 더빙 (web/lib/track.ts 와 같은 목록)
          "relay_view", "relay_cta", "relay_rec", "relay_post", "relay_next", "relay_undo", "relay_skip", "relay_adlib", "relay_open", "relay_preview", "relay_write",
          "relay_cast", "relay_stamp", "relay_share", "relay_premiere_view", "relay_listen", "relay_home",
          # 더빙 방 (web/lib/track.ts 와 같은 목록)
          "room_create", "room_share", "room_invite", "room_join", "room_msg", "room_complete", "room_play",
          # 카톡 오픈채팅방 입장 버튼
          "kakao_open",
          # 승급전 (web/lib/track.ts 와 같은 목록)
          "exam_start", "exam_pass", "exam_fail",
          # 음감 챌린지 (web/lib/track.ts 와 같은 목록) — ear_end 의 meme_id 에 "점수.맞힘.문제수.최고칸.최고콤보"
          "ear_view", "ear_start", "ear_end", "ear_retry", "ear_share", "ear_challenge_view",
          # 이어하기 · 릴스 유입 (12/16)
          "ear_continue_open", "ear_continue", "ear_continue_skip", "arrive_ig", "inapp_bar", "inapp_open",
          "install_tap", "app_installed", "app_open", "ear_story_done",
          # 12/20 — 설치 창이 아직 없어 메뉴 안내를 펼침 · 랭킹 이름 정함
          "install_help", "ear_name", "ear_rank_browse", "app_login_tap",
          # 12/27 — 코코 간식(후원) 카드
          "support_view", "support_tap", "support_close", "support_copy",
          "support_code", "support_copy_code", "support_gift_view", "support_gift", "support_life",
          "support_amount", "support_sent", "support_preview", "support_equip",
          # 1/3 — 연습실 구절 코칭: 구절 듣기 · 한 구절 다시 읽기 · 목표 맞춤
          "coach_listen", "drill_take", "drill_hit")


@app.function(image=slim_image, volumes={REF_DIR: volume})
@modal.fastapi_endpoint(method="GET")
def stats(days: int = 7, include_internal: int = 0):
    """밈별 채점 집계 + 퍼널.

    녹음 자체는 여기 없다(PRIVACY.md). 남는 건 숫자와 익명 기기 식별자뿐이다.
    내부 기기(운영자·협업자)는 기본으로 뺀다. include_internal=1 이면 전부.
    """
    import time
    volume.reload()
    events = list(_iter_events(time.time() - days * 86400))
    internal = _internal_clients()
    if not include_internal:
        events = _external(events, internal)

    per = {}
    for e in events:
        if e.get("kind") != "score":
            continue
        b = per.setdefault(e.get("meme_id", "?"), {"plays": 0, "scores": [], "best": 0})
        b["plays"] += 1
        sc = e.get("score")
        if isinstance(sc, int):
            b["scores"].append(sc)
            b["best"] = max(b["best"], sc)

    out = []
    for mid, b in per.items():
        xs = sorted(b["scores"])
        out.append({
            "meme_id": mid, "plays": b["plays"], "best": b["best"],
            "median": xs[len(xs) // 2] if xs else None,
            "mean": round(sum(xs) / len(xs)) if xs else None,
        })
    out.sort(key=lambda r: -r["plays"])

    def steps(kinds):
        rows = []
        for kind in kinds:
            es = [e for e in events if e.get("kind") == kind]
            rows.append({"step": kind, "events": len(es), "people": _people(es)})
        return rows

    return {"days": days, "internal_excluded": not include_internal,
            "internal_devices": len(internal),
            "memes": out, "funnel": steps(FUNNEL), "feed": steps(FEED),
            "practice": steps(PRACTICE), "weekly": steps(WEEKLY)}


@app.function(image=slim_image, volumes={REF_DIR: volume})
@modal.fastapi_endpoint(method="POST")
async def track(request: Request):
    """화면 이벤트 한 건 (브라우저 sendBeacon).

    sendBeacon 은 text/plain 으로 보내서 CORS 사전 요청이 없다. 그래서 본문을
    직접 JSON 으로 읽는다. 모르는 kind 는 버린다 — 아무나 부를 수 있는 곳이라
    임의 문자열로 볼륨을 채우게 두면 안 된다.
    """
    import json
    try:
        body = json.loads((await request.body())[:2048] or b"{}")
    except Exception:
        return Response(status_code=204)
    kind = body.get("kind")
    if kind not in FUNNEL + FEED + PRACTICE + WEEKLY or kind == "score":   # score 는 채점 서버가 직접 남긴다
        return Response(status_code=204)
    rec = {}
    for k in ("meme_id", "client"):
        v = body.get(k)
        if isinstance(v, str) and v:
            rec[k] = v[:64]
    if isinstance(body.get("via"), str):
        rec["via"] = body["via"][:16]
    _log_event(kind, rec)
    return Response(status_code=204)


@app.function(image=slim_image, volumes={REF_DIR: volume},
              secrets=[modal.Secret.from_name("mimic-proxy")])
@modal.fastapi_endpoint(method="POST")
async def internal_device(request: Request):
    """이 기기를 내부 기기로 등록(add)하거나 뺀다(remove). 웹앱 서버만 부른다.

    웹은 운영자인지 확인한 뒤에만 여기를 부른다(web/app/api/admin/internal-device).
    _from_proxy 와 달리 PROXY_ENFORCE 가 꺼져 있어도 토큰을 요구한다 — 아무나 남의
    식별자를 넣어 통계에서 지울 수 있으면 안 된다.
    """
    import json, re
    want = os.environ.get("PROXY_TOKEN", "")
    if not want or request.headers.get("x-mimic-proxy", "") != want:
        # 어느 쪽이 빠졌는지만 알려 준다(값은 절대 안 돌려줌) — 운영자가 고칠 곳을 알게.
        why = "modal-missing" if not want else ("web-missing" if not request.headers.get("x-mimic-proxy") else "mismatch")
        return Response(status_code=403, content=json.dumps({"reason": why}), media_type="application/json")
    try:
        body = json.loads((await request.body())[:1024] or b"{}")
    except Exception:
        return Response(status_code=400)
    client = body.get("client")
    if not isinstance(client, str) or not re.fullmatch(r"[a-z0-9]{8,40}", client):
        return Response(status_code=400)
    volume.reload()
    clients = _internal_clients()
    if body.get("action") == "remove":
        clients.discard(client)
    else:
        clients.add(client)
    with open(INTERNAL_PATH, "w", encoding="utf-8") as f:
        json.dump({"clients": sorted(clients)}, f)
    volume.commit()
    return {"internal": client in clients, "devices": len(clients)}


# ---- 동적 밈 카탈로그 (운영자 추가/삭제 + 친구 UGC 업로드, 앱 재빌드 불필요) ----
# 카탈로그는 meme-refs 볼륨의 catalog.json 에 저장. 기준 음성은 {id}.wav.
def _load_catalog():
    import os, json
    volume.reload()
    p = os.path.join(REF_DIR, "catalog.json")
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        return json.load(f).get("memes", [])


def _save_catalog(memes_list):
    import os, json
    with open(os.path.join(REF_DIR, "catalog.json"), "w", encoding="utf-8") as f:
        json.dump({"memes": memes_list}, f, ensure_ascii=False)
    volume.commit()


@app.function(image=slim_image, volumes={REF_DIR: volume})
@modal.fastapi_endpoint(method="GET")
def memes(include_draft: int = 0):
    """앱이 불러오는 밈 목록(JSON 배열). Config.memesUrl 로 연결 → 콘텐츠 동적.

    draft 항목은 기본으로 숨긴다. include_draft=1 로 미리보기(로컬 개발 서버에
    NEXT_PUBLIC_MEMES_URL 을 이 쿼리째 넣으면 미공개 밈까지 보인다).
    """
    cat = _load_catalog()

    # plays 는 실제로 채점까지 간 사람 수다. 예전엔 registry 에 손으로 적은 숫자
    # (꼬끼오 128,400 등)가 그대로 나가서, 실제 1명인 소리가 "13만명 도전"으로 보였다.
    # 한 번 들키면 신뢰가 통째로 무너지는 종류의 거짓말이라, 여기서 실측으로 덮어쓴다.
    # 여기서 직접 세지 않는다 — rollup_plays 가 세어 둔 것만 읽는다. 아직 없으면 0(화면에선 숨김).
    plays = _read_plays().get("plays", {})
    cat = [{**m, "plays": plays.get(m.get("id"), 0)} for m in cat]

    if include_draft:
        return cat
    return [m for m in cat if not m.get("draft")]


@app.function(image=slim_image, volumes={REF_DIR: volume},
              secrets=[modal.Secret.from_name("mimic-admin")])
@modal.fastapi_endpoint(method="POST")
async def admin_add(token: str, meme_id: str, title: str, file: UploadFile,
                    source: str = "", emoji: str = "🎙", plays: int = 0,
                    line: str = "", origin_url: str = "", draft: bool = False):
    """운영자 전용: 밈 추가/수정 (기준 wav 업로드 + 카탈로그 등록). token 필요.

    line 은 따라 말할 대사 — 말소리 밈에만 있고 동물 소리엔 없다. 빈 값이면
    카탈로그에 키 자체를 넣지 않는다(앱이 유무로 분기하므로 빈 문자열은 곤란).
    draft=True 면 목록에는 안 뜨고 /record/{id} 직링크로만 열린다 — 실기기에서
    먼저 돌려보고 공개하기 위한 상태다.
    """
    import os
    if token != os.environ.get("ADMIN_TOKEN"):
        return Response(status_code=403, content="forbidden")

    data = await file.read()
    problem = _wav_problem(data)
    if problem:
        return {"error": f"기준 음성 형식 오류: {problem}"}

    with open(os.path.join(REF_DIR, f"{meme_id}.wav"), "wb") as f:
        f.write(data)
    volume.commit()

    old = next((m for m in _load_catalog() if m.get("id") == meme_id), {})
    cat = [m for m in _load_catalog() if m.get("id") != meme_id]
    # 기존 항목을 베이스로 덮어쓴다 — 예전엔 고정 키로 새 dict 를 만들어서
    # 재업로드할 때마다 line 같은 필드가 소리 없이 날아갔다.
    entry = dict(old)
    entry.update({"id": meme_id, "title": title, "source": source,
                  "emoji": emoji, "plays": plays})
    if line:
        entry["line"] = line
    if origin_url:
        entry["origin_url"] = origin_url
    if draft:
        entry["draft"] = True
    else:
        entry.pop("draft", None)
    cat.append(entry)
    _save_catalog(cat)
    return {"ok": True, "count": len(cat), "entry": entry}


@app.function(image=slim_image, volumes={REF_DIR: volume},
              secrets=[modal.Secret.from_name("mimic-admin")])
@modal.fastapi_endpoint(method="POST")
async def admin_set_catalog(token: str, file: UploadFile):
    """운영자 전용: 카탈로그 전체 교체 (content/registry.json 에서 생성한 catalog.json 업로드).

    admin_add 는 끝에 append 라 순서를 못 잡는다. 홈 히어로가 memes[0] 이므로
    순서 자체가 콘텐츠 결정이고, 그건 레지스트리에서 정한다.
    UGC 항목은 손대지 않고 앞에 그대로 남긴다 — 유저가 올린 걸 운영 작업이 지우면 안 된다.
    """
    import os, json
    if token != os.environ.get("ADMIN_TOKEN"):
        return Response(status_code=403, content="forbidden")
    try:
        pushed = json.loads((await file.read()).decode("utf-8")).get("memes", [])
    except Exception as e:
        return {"error": f"카탈로그 JSON 파싱 실패: {e}"}
    if not isinstance(pushed, list) or not pushed:
        return {"error": "빈 카탈로그는 받지 않는다"}
    missing = [m["id"] for m in pushed
               if not os.path.exists(os.path.join(REF_DIR, f"{m['id']}.wav"))]
    if missing:
        return {"error": f"기준 음성이 없는 id: {missing}"}
    ugc = [m for m in _load_catalog() if m.get("ugc")]
    _save_catalog(ugc + pushed)
    return {"ok": True, "count": len(ugc) + len(pushed), "ugc_kept": len(ugc)}


@app.function(image=slim_image, volumes={REF_DIR: volume},
              secrets=[modal.Secret.from_name("mimic-admin")])
@modal.fastapi_endpoint(method="POST")
def admin_remove(token: str, meme_id: str):
    """운영자 전용: 밈 삭제 (카탈로그 + 기준 wav). token 필요."""
    import os
    if token != os.environ.get("ADMIN_TOKEN"):
        return Response(status_code=403, content="forbidden")
    cat = [m for m in _load_catalog() if m.get("id") != meme_id]
    _save_catalog(cat)
    p = os.path.join(REF_DIR, f"{meme_id}.wav")
    if os.path.exists(p):
        os.remove(p)
        volume.commit()
    return {"ok": True, "count": len(cat)}


# ---- 사용자 챌린지 (UGC) ----
# 사용자가 녹음한 소리를 챌린지로 만든다. 웹(/api/challenges)만 부른다 — 토큰(UGC_TOKEN)이
# 없으면 거부. 예전 submit 처럼 누구나 부를 수 있게 두면 아무 소리나 볼륨에 쌓인다.
#
# 카탈로그(catalog.json)는 건드리지 않는다. 목록·검토 상태는 Supabase challenges 테이블이
# 들고, 여기는 채점 기준 음성({id}.wav)만 만든다. 채점·원본 듣기는 기존 경로가 그대로
# {id}.wav 를 읽으므로 운영 콘텐츠와 똑같이 돈다.
UGC_ID = r"^u_[a-z0-9]{8}$"
UGC_MIN_S, UGC_MAX_S = 0.4, 6.5


@app.function(image=score_image, volumes={REF_DIR: volume},
              secrets=[modal.Secret.from_name("mimic-ugc")])
@modal.fastapi_endpoint(method="POST")
async def ugc_create(token: str, meme_id: str, file: UploadFile):
    """브라우저 녹음 → 앞뒤 무음 자르기 → 라운드니스 맞추기 → 품질 검사 → {id}.wav.

    폰 녹음은 앞뒤에 숨소리·정적이 길고 크기가 제각각이다. 운영 클립과 같은 규칙
    (-14 LUFS, 22.05k 모노 16bit)으로 맞춰야 채점도 원본 듣기도 똑같이 된다.
    """
    import os, re
    import soundfile as sf
    if token != os.environ.get("UGC_TOKEN"):
        return Response(status_code=403, content="forbidden")
    if not re.match(UGC_ID, meme_id):
        return {"error": "잘못된 챌린지 id"}
    dst = os.path.join(REF_DIR, f"{meme_id}.wav")
    if os.path.exists(dst):
        return {"error": "이미 있는 챌린지 id"}

    raw = await file.read()
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        return {"error": "녹음이 비었거나 너무 커"}
    src = tempfile.NamedTemporaryFile(delete=False).name
    out = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name
    try:
        with open(src, "wb") as f:
            f.write(raw)
        trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.05"
        af = f"{trim},areverse,{trim},areverse,loudnorm=I=-14:TP=-1.5:LRA=11"
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", src, "-af", af,
             "-ac", "1", "-ar", "22050", "-c:a", "pcm_s16le", out],
            check=True, capture_output=True, timeout=30,
        )
        y, sr = sf.read(out, dtype="float32")
        dur = len(y) / sr if sr else 0
        if dur < UGC_MIN_S:
            return {"error": "소리가 너무 짧거나 거의 안 들려. 조금 더 크게, 길게 해줘"}
        if dur > UGC_MAX_S:
            return {"error": f"너무 길어. {int(UGC_MAX_S)}초 안으로 해줘"}
        peak = float(np.max(np.abs(y))) if len(y) else 0.0
        if peak < 0.05:
            return {"error": "소리가 거의 안 들려. 마이크 가까이에서 다시 해줘"}
        with open(out, "rb") as f:
            data = f.read()
        problem = _wav_problem(data)
        if problem:
            return {"error": f"변환 실패: {problem}"}
        with open(dst, "wb") as f:
            f.write(data)
        volume.commit()
        return {"ok": True, "duration_ms": int(dur * 1000)}
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return {"error": "녹음을 읽을 수 없어. 다시 녹음해줄래?"}
    finally:
        for p_ in (src, out):
            try:
                os.unlink(p_)
            except OSError:
                pass


@app.function(image=slim_image, volumes={REF_DIR: volume},
              secrets=[modal.Secret.from_name("mimic-ugc")])
@modal.fastapi_endpoint(method="POST")
def ugc_remove(token: str, meme_id: str):
    """반려·탈퇴 시 기준 음성을 지운다. 목소리를 남겨두지 않는다."""
    import os, re
    if token != os.environ.get("UGC_TOKEN"):
        return Response(status_code=403, content="forbidden")
    if not re.match(UGC_ID, meme_id):
        return {"error": "잘못된 챌린지 id"}
    p_ = os.path.join(REF_DIR, f"{meme_id}.wav")
    if os.path.exists(p_):
        os.remove(p_)
        volume.commit()
    return {"ok": True}


# ---- 채점 로직 ----
# 신뢰성 설계:
#  - 억양(pitch): 보이스드 구간만 추려 '세미톤 컨투어'로 비교(절대 음높이 무관).
#    무음/비보이스 프레임을 섞지 않아 안정적. DTW로 타이밍 정렬 후 평균 세미톤 오차로 점수.
#  - 음색(tone):  MFCC(음색 특징) DTW 코사인 유사도. UI의 '음색'과 의미 일치.
#  - 타이밍(timing): 길이 비율.
#  - 동물 등 비음성 사운드는 보이스드 프레임이 적으면 억양을 제외하고 가중치 재분배.
#  - 같은 소리=100, 비슷=높게 나오도록 매핑 보정.
def _timing_from_path(wp, n_ref, n_usr):
    """DTW 정렬 경로가 대각선에서 얼마나 벗어났는가 = 리듬 오차 (0~100).

    예전엔 타이밍을 길이 비율로 쟀다:

        timing = 100 * min(len(ref), len(usr)) / max(len(ref), len(usr))

    이건 타이밍이 아니라 길이다. 앞부분을 뭉개고 뒷부분을 늘여서 리듬을 완전히
    망쳐도 총 길이만 맞으면 100점이 나왔다. 가중치 20%가 통째로 공짜였다.

    음색을 재느라 이미 MFCC DTW 를 돌리고 있고, 그 정렬 경로가 곧 "원본의 이
    시점이 내 녹음의 어느 시점에 해당하는가"다. 경로가 대각선이면 둘이 같은
    속도로 간 것이고, 휘어 있으면 그만큼 빠르거나 느렸던 것이다. 벗어난 정도를
    양쪽 길이로 정규화해 평균 낸다 — 길이가 달라도 비교가 된다.

    경로는 (i, j) 쌍의 배열이고 역순으로 들어온다. 방향은 상관없다.
    """
    import numpy as np
    if wp is None or len(wp) == 0 or n_ref < 2 or n_usr < 2:
        return 0.0
    wp = np.asarray(wp, dtype=float)
    # 각 축을 0~1 로 펴서 대각선을 y=x 로 만든다
    i = wp[:, 0] / (n_ref - 1)
    j = wp[:, 1] / (n_usr - 1)
    dev = float(np.mean(np.abs(i - j)))
    # 0.25 는 "네 박자짜리에서 한 박 밀렸다" 정도다. 거기서 대략 37점이 된다.
    return 100.0 * float(np.exp(-dev / 0.25))


def _timing_envelope(ref, usr):
    """에너지 포락선 상관 × 길이 비율 (0~100).

    길이만 재면 '길이만 맞으면 100점'이 된다 — 거꾸로 말해도, 잡음을 넣어도 길이가
    같으면 만점이었다. 포락선 상관을 곱해 '언제 세고 언제 약한가' 모양까지 본다.
    (test/calibration_test.py)
    """
    import numpy as np

    def envelope(y, n=64):
        rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
        if len(rms) < 2:
            return np.zeros(n)
        e = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(rms)), rms)
        return e / (e.max() + 1e-9)

    shape = float(np.corrcoef(envelope(ref), envelope(usr))[0, 1])
    if not np.isfinite(shape):
        shape = 0.0
    dur = min(len(ref), len(usr)) / max(len(ref), len(usr))
    return 100.0 * max(0.0, shape) * dur


def _timing_anime(ref, usr):
    """애니용 박자 (0~100) — 강약 흐름 모양 × 너그러운 길이.

    _timing_envelope 은 길이 비율을 그대로 곱해서, 원본보다 1.5배 천천히 외치면 박자가
    3분의 1로 깎였다. 원본 클립엔 배경음악까지 깔려 포락선 상관이 0 근처에 머물러,
    원어 TTS 로 정확히 읽혀도 박자 0~25 였다. 상관은 -0.2 부터 살려 주고, 길이는
    ±30% 까진 그대로 두고 그 밖에서만 깎는다.
    """
    import numpy as np

    def envelope(y, n=64):
        rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
        if len(rms) < 2:
            return np.zeros(n)
        e = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(rms)), rms)
        return e / (e.max() + 1e-9)

    c = float(np.corrcoef(envelope(ref), envelope(usr))[0, 1])
    if not np.isfinite(c):
        c = 0.0
    shape = float(np.clip((c + 0.2) / 0.9, 0.0, 1.0))
    off = abs(float(np.log(len(usr) / len(ref))))
    dur = float(np.exp(-max(0.0, off - 0.26) / 0.45))
    return 100.0 * shape * dur


# 표시 점수 곡선 — (원점수, 표시점수) 매듭. 사이는 직선으로 잇는다.
# 원점수는 "기계가 본 닮음"이라 사람이 남의 목소리를 따라 하면 음색에서 깎여
# 40~60 에 몰린다. 제대로 해도 50점이면 자랑할 데가 없다. 그래서 위로 휜다.
# 정확도는 그대로다: 곡선이 순증가라 순위·마진(test/calibration_test.py)이 안 바뀌고,
# 0→0 · 100→100 이라 무음·동일 음성의 양 끝도 그대로다. 매듭을 바꾸면
# supabase/migrations 의 mimic_curve 도 같이 바꿔야 옛 기록과 새 기록이 같은 자로 잰다.
SCORE_CURVE = [(0, 0), (20, 30), (35, 55), (50, 72), (65, 85), (80, 94), (100, 100)]


# 애니 명대사 곡선 — 밈 곡선보다 덜 휜다. 애니 채점은 음색 비중을 내려서(남의 목소리
# 결은 일반인이 못 낸다) 원점수가 이미 덜 깎이니, 같은 곡선에 태우면 100 이 흔해진다.
# 90 위는 원본을 거의 그대로 재현해야만 나오게 둔다.
# 12/13 다시 폈다: 실사용 50테이크 중앙값 36점이었고, 원어 TTS 로 제대로 읽혀도 38점이었다 —
# 원본 클립에 배경음악이 깔려 있어 사람이 아무리 잘해도 원점수가 30~45 에 몰린다.
# 그 구간이 "잘했다"(70~85)로 보이게 위로 휜다. 오답 마진은 아래 가중치·상한이 지킨다.
ANIME_CURVE = [(0, 0), (15, 22), (30, 52), (45, 76), (60, 89), (80, 97), (100, 100)]

# 애니 가중치 — 따라하기의 핵심은 억양 모양과 끊어 외친 박자다.
ANIME_WEIGHTS = {"pitch": 0.30, "timing": 0.25, "tone": 0.20, "energy": 0.10, "rhythm": 0.15}
# 소리 덩어리(음절) 수가 원본의 이 비율보다 적거나 많으면 따라한 게 아니다 —
# "라센가앙"을 "아아악" 한 덩어리로 지르면 여기서 막힌다.
ANIME_BURST_MIN_RATIO = 0.45
ANIME_BURST_CAP_RAW = 30   # 막히면 원점수 상한 (곡선 뒤 52점)


def _curve(raw, curve=None):
    curve = curve or SCORE_CURVE
    raw = max(0.0, min(100.0, float(raw)))
    for (x0, y0), (x1, y1) in zip(curve, curve[1:]):
        if raw <= x1:
            return y0 + (y1 - y0) * (raw - x0) / (x1 - x0)
    return 100.0


def _bursts(y, sr):
    """소리 덩어리 수 — 음절을 끊어 외친 횟수에 가깝다.

    RMS 포락선(dB)을 살짝 펴서, 앞뒤 골짜기보다 4dB 이상 솟은 봉우리를 센다.
    0.09초 안에 붙은 봉우리는 하나로 친다(한 음절 안의 떨림).
    """
    hop = 256
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=hop)[0]
    if len(rms) < 3:
        return 1
    db = 20 * np.log10(rms + 1e-6)
    k = 3
    db = np.convolve(db, np.ones(k) / k, mode="same")
    top = float(np.max(db))
    floor = top - 30.0
    min_gap = max(1, int(0.09 * sr / hop))
    from scipy.signal import find_peaks
    # 양 끝을 바닥으로 깔아 둬야 첫·끝 음절도 봉우리로 잡힌다
    padded = np.concatenate([[floor], db, [floor]])
    peaks, _ = find_peaks(padded, height=floor, prominence=4.0, distance=min_gap)
    return max(1, len(peaks))


def _energy_match(ref, usr, sr):
    """기세 — 원본만큼 몰아붙였나 (0~100).

    두 녹음 모두 최대값으로 정규화돼 있어 절대 음량은 못 잰다(폰 마이크마다 다르다).
    대신 (1) 소리를 얼마나 꽉 채워 냈나 = 평균/최대 RMS, (2) 소리의 밝기 =
    스펙트럼 무게중심. 외치면 둘 다 오르고, 속삭이면 (1)이 내려간다. 원본과의 비율로 본다
    — 원본보다 더 세다고 더 주지 않는다.
    """
    def feats(y):
        rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
        on = rms[rms > rms.max() * 0.1]
        fill = float(np.mean(on) / (rms.max() + 1e-9)) if len(on) else 0.0
        cen = librosa.feature.spectral_centroid(y=y, sr=sr, hop_length=256)[0]
        bright = float(np.median(cen[rms > rms.max() * 0.1])) if len(on) else 0.0
        return fill, bright

    fr, br = feats(ref)
    fu, bu = feats(usr)
    fill = 100.0 * float(np.exp(-abs(np.log((fu + 1e-6) / (fr + 1e-6))) / 0.35))
    bright = 100.0 * float(np.exp(-abs(np.log2((bu + 1.0) / (br + 1.0))) / 0.6))
    return 0.5 * fill + 0.5 * bright


def _score(reference_path, user_path, profile="meme"):
    SR = 22050
    anime = profile == "anime"

    def load(p):
        y = librosa.load(p, sr=SR, mono=True)[0]
        y, _ = librosa.effects.trim(y, top_db=30)
        if len(y) < int(SR * 0.15):
            return None
        return y / (np.max(np.abs(y)) + 1e-9)

    ref, usr = load(reference_path), load(user_path)
    if ref is None or usr is None:
        return {"error": "빈 오디오 또는 무음"}

    # 억양: 보이스드 구간 세미톤 컨투어
    def semis(y):
        f0, _, _ = librosa.pyin(y, fmin=65, fmax=2093, sr=SR)
        v = f0[~np.isnan(f0)]
        v = v[v > 0]
        if len(v) < 5:
            return None
        return 12.0 * np.log2(v / (np.median(v) + 1e-9))

    sa, sb = semis(ref), semis(usr)
    if sa is None or sb is None:
        pitch = None  # 비음성 → 억양 채점 제외
    else:
        _, wp = librosa.sequence.dtw(sa.reshape(1, -1), sb.reshape(1, -1),
                                     metric="euclidean")
        mad = float(np.mean(np.abs(sa[wp[:, 0]] - sb[wp[:, 1]])))
        pitch = 100.0 * float(np.exp(-mad / 4.0))  # 0세미톤=100, 4세미톤≈37
        if anime:
            # 짧은 대사는 DTW 가 마음대로 휘어서 거꾸로 해도 억양이 맞는다고 본다
            # (나니? 역재생 97). 정렬이 대각선에서 멀수록 깎는다.
            pitch *= 0.4 + 0.6 * _timing_from_path(wp, len(sa), len(sb)) / 100.0

    # 음색: MFCC DTW 코사인 유사도
    def mfcc_norm(y):
        m = librosa.feature.mfcc(y=y, sr=SR, n_mfcc=13)
        return (m - m.mean(axis=1, keepdims=True)) / (m.std(axis=1, keepdims=True) + 1e-9)

    ma, mb = mfcc_norm(ref), mfcc_norm(usr)
    Dm, wpm = librosa.sequence.dtw(ma, mb, metric="cosine")
    tone_cost = float(Dm[-1, -1] / max(len(wpm), 1))   # 평균 코사인 거리(0..2)
    if not np.isfinite(tone_cost):
        tone_cost = 1.0
    tone = 100.0 * float(np.clip(1.0 - tone_cost, 0.0, 1.0))

    # 타이밍: 에너지 포락선 상관 × 길이 비율
    timing = _timing_anime(ref, usr) if anime else _timing_envelope(ref, usr)

    # 가중 합 (억양 없으면 그 가중치를 음색/타이밍에 재분배)
    # 가중치 근거: test/calibration_test.py 의 변형 사다리로 격자탐색한 값.
    curve = ANIME_CURVE if anime else SCORE_CURVE
    energy = None
    burst = None
    comps = []
    if anime:
        W = ANIME_WEIGHTS
        energy = _energy_match(ref, usr, SR)
        br, bu = _bursts(ref, SR), _bursts(usr, SR)
        # 끊어 외치기 — 덩어리 수가 원본과 얼마나 가까운가 (반이면 약 21점)
        rhythm = 100.0 * float(np.exp(-abs(np.log(bu / br)) / 0.45))
        # 음색: 남의 목소리 결은 일반인이 못 낸다 — 코사인 0.15~0.55 를 0~100 으로 편다
        tone = 100.0 * float(np.clip((tone / 100.0 - 0.15) / 0.40, 0.0, 1.0))
        if pitch is not None:
            comps.append((pitch, W["pitch"]))
        comps += [(tone, W["tone"]), (timing, W["timing"]), (energy, W["energy"]), (rhythm, W["rhythm"])]
    else:
        if pitch is not None:
            comps.append((pitch, 0.15))
        comps.append((tone, 0.50))
        comps.append((timing, 0.35))
    wsum = sum(w for _, w in comps)
    raw = sum(v * w for v, w in comps) / wsum
    if anime:
        # 말소리 결이 전혀 안 닮았으면(비명·잡음) 나머지가 맞아도 깎는다 — 사람 말이면 18 은 넘는다
        raw *= float(np.clip(0.55 + tone / 40.0, 0.0, 1.0))
        ratio = min(br, bu) / max(br, bu)
        burst = {"ref": br, "user": bu, "ok": ratio >= ANIME_BURST_MIN_RATIO or abs(br - bu) <= 1}
        if not burst["ok"]:
            raw = min(raw, ANIME_BURST_CAP_RAW)
    total = round(_curve(raw, curve))

    grade = ("SS" if total >= 90 else "S" if total >= 80
             else "A" if total >= 70 else "B" if total >= 55 else "C")

    # 파형 막대(0..1) — 앱 결과 화면에서 원본 vs 나 비교 표시용
    def bars(y, n=48):
        if len(y) == 0:
            return []
        step = max(1, len(y) // n)
        out = [float(np.abs(y[i:i + step]).max()) for i in range(0, len(y), step)][:n]
        m = max(out) if out else 1.0
        return [round(v / (m + 1e-9), 3) for v in out]

    out = {
        "score": total, "grade": grade, "raw": round(raw),
        "pitch_scored": pitch is not None,
        # 항목도 같은 곡선 — 총점만 올리면 "총점 82 인데 항목은 다 50대"가 된다
        "breakdown": {
            "pitch": round(_curve(pitch, curve)) if pitch is not None else 0,
            "tone": round(_curve(tone, curve)),
            "timing": round(_curve(timing, curve)),
        },
        "waveform": {"ref": bars(ref), "user": bars(usr)},
    }
    if anime:
        out["profile"] = "anime"
        out["breakdown"]["energy"] = round(_curve(energy, curve))
        out["bursts"] = burst
        out["breakdown"]["rhythm"] = round(_curve(rhythm, curve))
        # 한 줄 조언용 — 원본보다 길었나 짧았나(초)
        out["length"] = {"ref": round(len(ref) / SR, 2), "user": round(len(usr) / SR, 2)}
    return out
