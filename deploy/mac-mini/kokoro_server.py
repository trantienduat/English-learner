"""
Local Kokoro-82M TTS server for LingoStep on Mac mini M4 (Apple Silicon).
Binds to 127.0.0.1:8880 only — never exposed directly to the internet.

Run manually:
  PYTORCH_ENABLE_MPS_FALLBACK=1 uvicorn kokoro_server:app --host 127.0.0.1 --port 8880
"""

import io
import os
import threading
import numpy as np
import soundfile as sf
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

from kokoro import KPipeline  # noqa: E402

SAMPLE_RATE = 24000
DEFAULT_VOICE = os.environ.get("LOCAL_TTS_VOICE", "af_heart")

app = FastAPI(title="LingoStep Local Kokoro TTS", version="1.0.0")
_pipeline = None
_lock = threading.Lock()


def get_pipeline() -> KPipeline:
    global _pipeline
    if _pipeline is None:
        with _lock:
            if _pipeline is None:
                # 'a' = American English (ideal for LingoStep A0-A2)
                _pipeline = KPipeline(lang_code="a")
    return _pipeline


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
    clean_text = " ".join(text.strip().split())
    if not clean_text:
        raise HTTPException(status_code=400, detail="Empty text")

    pipeline = get_pipeline()
    chunks = []
    with _lock:
        for _, _, audio in pipeline(clean_text, voice=voice, speed=speed):
            if audio is not None and len(audio) > 0:
                chunks.append(np.asarray(audio, dtype=np.float32))

    if not chunks:
        raise HTTPException(status_code=500, detail="No audio generated")

    waveform = np.concatenate(chunks)
    buf = io.BytesIO()
    sf.write(buf, waveform, SAMPLE_RATE, format="WAV", subtype="PCM_16")
    return buf.getvalue()


@app.get("/health")
def health():
    return {"ok": True, "engine": "kokoro-82m", "voice": DEFAULT_VOICE}


@app.post("/tts")
def tts(req: TtsRequest):
    wav_bytes = synthesize_wav(req.text, req.voice, req.speed)
    return Response(content=wav_bytes, media_type="audio/wav")


@app.post("/v1/audio/speech")
def openai_speech(req: OpenAiSpeechRequest):
    wav_bytes = synthesize_wav(req.input, req.voice, req.speed)
    return Response(content=wav_bytes, media_type="audio/wav")
