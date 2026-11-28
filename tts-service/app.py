from contextlib import asynccontextmanager
import threading
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from piper_engine import (
    InvalidTextError,
    MODEL_NAME,
    ModelDownloadError,
    PiperTeluguEngine,
    SynthesisError,
)


class SpeakRequest(BaseModel):
    text: str


engine = PiperTeluguEngine()


def _warmup_model() -> None:
    try:
        engine.load_voice()
    except Exception as exc:
        engine.last_error = str(exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Warm up / download the model in the background so the HTTP server binds immediately
    # and reports health honestly if downloading fails.
    thread = threading.Thread(target=_warmup_model, daemon=True)
    thread.start()
    yield


app = FastAPI(title="Hospital Sarathi Piper Telugu TTS", lifespan=lifespan)


@app.get("/health")
def health():
    ready = engine._voice is not None
    return {
        "status": "ok" if ready else "unavailable",
        "model": MODEL_NAME,
        "ready": ready,
        "modelCached": engine.model_files_exist(),
        "error": engine.last_error,
    }


@app.post("/speak")
def speak(payload: SpeakRequest):
    try:
        wav_bytes = engine.synthesize_wav(payload.text)
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={"Cache-Control": "no-store"},
        )
    except InvalidTextError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelDownloadError as exc:
        engine.last_error = str(exc)
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except SynthesisError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
