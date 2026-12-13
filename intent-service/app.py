import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from pydantic import BaseModel, Field

from engine import SemanticEngine

engine = SemanticEngine()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Load in the background so the HTTP server binds immediately and /health is honest.
    threading.Thread(target=engine.load, daemon=True).start()
    yield


app = FastAPI(title="Hospital Sarathi semantic intent (prototype)", lifespan=lifespan)


class ClassifyRequest(BaseModel):
    text: str = Field(min_length=1, max_length=400)
    language: str | None = None


@app.get("/health")
def health():
    return {
        "status": "ok" if engine.ready else "unavailable",
        "ready": engine.ready,
        "error": engine.error,
        "kbEntries": len(engine.kb_labels),
    }


@app.post("/classify")
def classify(payload: ClassifyRequest):
    if not engine.ready:
        return {"decision": "unavailable"}
    result = engine.classify(payload.text.strip())
    # Defence in depth: only ids that exist in the curated KB can ever leave this service.
    if result.get("destinationId") and result["destinationId"] not in engine.destination_ids:
        return {"decision": "unknown", "reason": "invalid-id"}
    if "candidates" in result:
        result["candidates"] = [c for c in result["candidates"] if c in engine.destination_ids]
    return result
