"""
Local Kokoro-82M ONNX INT8 TTS server for LingoStep on Mac mini M4.
Binds to 127.0.0.1:8880 only — never exposed directly to the internet.

Features:
- Zero PyTorch/spaCy dependency (uses kokoro-onnx + onnxruntime)
- Lazy model loading (starts in ~30-38 MB RSS)
- Auto-unloads ONNX weights after KOKORO_IDLE_UNLOAD_SEC seconds of inactivity
- Exposes POST /unload for immediate memory reclamation after batch pre-warming

Run manually:
  uvicorn kokoro_server:app --host 127.0.0.1 --port 8880 --workers 1
"""

import gc
import io
import os
import threading
import time
import soundfile as sf
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

DEFAULT_VOICE = os.environ.get("LOCAL_TTS_VOICE", "af_heart")
MODEL_DIR = os.environ.get(
    "KOKORO_MODEL_DIR",
    os.path.abspath(os.path.join(os.path.dirname(__file__), "../../data/models")),
)
MODEL_PATH = os.environ.get(
    "KOKORO_MODEL_PATH", os.path.join(MODEL_DIR, "kokoro-v1.0.int8.onnx")
)
VOICES_PATH = os.environ.get(
    "KOKORO_VOICES_PATH", os.path.join(MODEL_DIR, "voices-v1.0.bin")
)
IDLE_UNLOAD_SEC = max(30, int(os.environ.get("KOKORO_IDLE_UNLOAD_SEC", "600")))

app = FastAPI(title="LingoStep Local Kokoro ONNX TTS", version="2.0.0")

_kokoro = None
_last_used = 0.0
_unload_timer: threading.Timer | None = None
_lock = threading.Lock()


def _model_files_ready() -> bool:
    return os.path.isfile(MODEL_PATH) and os.path.isfile(VOICES_PATH)


def _cancel_timer_locked() -> None:
    global _unload_timer
    if _unload_timer is not None:
        _unload_timer.cancel()
        _unload_timer = None


def _unload_if_idle() -> None:
    global _kokoro, _unload_timer
    with _lock:
        if _kokoro is None:
            _unload_timer = None
            return
        if time.monotonic() - _last_used >= IDLE_UNLOAD_SEC - 1:
            _kokoro = None
            _unload_timer = None
            gc.collect()
            return
        remaining = max(5.0, IDLE_UNLOAD_SEC - (time.monotonic() - _last_used))
        _unload_timer = threading.Timer(remaining, _unload_if_idle)
        _unload_timer.daemon = True
        _unload_timer.start()


def _schedule_unload_locked() -> None:
    global _unload_timer
    _cancel_timer_locked()
    timer = threading.Timer(IDLE_UNLOAD_SEC, _unload_if_idle)
    timer.daemon = True
    timer.start()
    _unload_timer = timer


def _ensure_model_locked():
    global _kokoro
    if _kokoro is None:
        if not _model_files_ready():
            raise HTTPException(
                status_code=503,
                detail="Kokoro ONNX model files missing",
            )
        from kokoro_onnx import Kokoro

        _kokoro = Kokoro(MODEL_PATH, VOICES_PATH)
    return _kokoro


class TtsRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=360)
    voice: str = Field(default=DEFAULT_VOICE, max_length=40)
    speed: float = Field(default=1.0, ge=0.5, le=1.6)


class OpenAiSpeechRequest(BaseModel):
    model: str = Field(default="kokoro")
    input: str = Field(..., min_length=1, max_length=360)
    voice: str = Field(default=DEFAULT_VOICE, max_length=40)
    speed: float = Field(default=1.0, ge=0.5, le=1.6)
    response_format: str = Field(default="wav")


def synthesize_wav(text: str, voice: str, speed: float) -> bytes:
    global _last_used
    clean_text = " ".join(text.strip().split())
    if not clean_text:
        raise HTTPException(status_code=400, detail="Empty text")

    with _lock:
        kokoro = _ensure_model_locked()
        samples, sample_rate = kokoro.create(
            clean_text,
            voice=voice,
            speed=speed,
            lang="en-us",
        )
        _last_used = time.monotonic()
        _schedule_unload_locked()

    if samples is None or len(samples) == 0:
        raise HTTPException(status_code=500, detail="No audio generated")

    buf = io.BytesIO()
    sf.write(buf, samples, sample_rate, format="WAV", subtype="PCM_16")
    return buf.getvalue()


@app.get("/health")
def health():
    if not _model_files_ready():
        raise HTTPException(
            status_code=503,
            detail="Kokoro ONNX model files missing",
        )
    return {
        "ok": True,
        "engine": "kokoro-onnx-int8",
        "voice": DEFAULT_VOICE,
        "loaded": _kokoro is not None,
        "idleUnloadSec": IDLE_UNLOAD_SEC,
    }


@app.post("/tts")
def tts(req: TtsRequest):
    wav_bytes = synthesize_wav(req.text, req.voice, req.speed)
    return Response(content=wav_bytes, media_type="audio/wav")


@app.post("/v1/audio/speech")
def openai_speech(req: OpenAiSpeechRequest):
    wav_bytes = synthesize_wav(req.input, req.voice, req.speed)
    return Response(content=wav_bytes, media_type="audio/wav")


@app.post("/unload")
def unload():
    global _kokoro
    with _lock:
        _cancel_timer_locked()
        _kokoro = None
        gc.collect()
    return {"ok": True, "loaded": False}
