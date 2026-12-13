"""Semantic retrieval over a CURATED knowledge base (no generation, no routing).

multilingual-e5-small (ONNX int8) embeds the query; cosine similarity against pre-embedded
example phrases decides between: a destination id, a short list of candidates (clarification),
or "unknown". The service only ever returns destination ids that exist in kb.json.
"""
import json
import os
import threading
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_DIR = Path(os.environ.get("MODEL_DIR", "/opt/model"))
KB_PATH = Path(os.environ.get("KB_PATH", Path(__file__).parent / "kb.json"))

# Conservative defaults; overridable without rebuilding. e5 similarities live in a narrow band.
T_HIGH = float(os.environ.get("INTENT_T_HIGH", "0.86"))
T_LOW = float(os.environ.get("INTENT_T_LOW", "0.82"))
MARGIN = float(os.environ.get("INTENT_MARGIN", "0.025"))
MAX_CANDIDATES = 3

NON_ROUTABLE = {"reject", "unsupported"}


class SemanticEngine:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.ready = False
        self.error = None
        self.session = None
        self.tokenizer = None
        self.kb_labels: list[str] = []
        self.kb_texts: list[str] = []
        self.kb_matrix = None
        self.destination_ids: set[str] = set()

    # ---- loading -------------------------------------------------------------------------
    def load(self) -> None:
        try:
            tok = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
            tok.enable_truncation(max_length=128)
            tok.enable_padding()
            self.tokenizer = tok
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = int(os.environ.get("INTENT_THREADS", "2"))
            self.session = ort.InferenceSession(
                str(MODEL_DIR / "model.onnx"), opts, providers=["CPUExecutionProvider"]
            )
            self._input_names = {i.name for i in self.session.get_inputs()}

            entries = json.loads(KB_PATH.read_text(encoding="utf-8"))["entries"]
            self.kb_labels = [e["id"] for e in entries]
            self.kb_texts = [e["text"] for e in entries]
            self.destination_ids = {e["id"] for e in entries} - NON_ROUTABLE
            self.kb_matrix = self.embed(self.kb_texts)
            self.ready = True
        except Exception as exc:  # noqa: BLE001 - reported through /health
            self.error = f"{type(exc).__name__}: {exc}"

    # ---- embedding -----------------------------------------------------------------------
    def embed(self, texts: list[str]) -> np.ndarray:
        # e5 convention; "query: " on both sides because KB phrases are query-like utterances.
        prefixed = [f"query: {t}" for t in texts]
        out = []
        for start in range(0, len(prefixed), 32):
            batch = prefixed[start : start + 32]
            enc = self.tokenizer.encode_batch(batch)
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feeds = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self._input_names:
                feeds["token_type_ids"] = np.zeros_like(ids)
            hidden = self.session.run(None, feeds)[0]
            m = mask[..., None].astype(np.float32)
            pooled = (hidden * m).sum(axis=1) / np.clip(m.sum(axis=1), 1e-9, None)
            pooled /= np.clip(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-9, None)
            out.append(pooled)
        return np.vstack(out)

    # ---- classification ------------------------------------------------------------------
    def class_scores(self, text: str) -> list[tuple[str, float]]:
        with self._lock:
            q = self.embed([text])[0]
        sims = self.kb_matrix @ q
        best: dict[str, float] = {}
        for label, sim in zip(self.kb_labels, sims):
            if sim > best.get(label, -1.0):
                best[label] = float(sim)
        return sorted(best.items(), key=lambda kv: kv[1], reverse=True)

    def classify(self, text: str) -> dict:
        ranked = self.class_scores(text)
        top_label, top = ranked[0]
        second = ranked[1][1] if len(ranked) > 1 else 0.0
        result = {
            "top": [{"id": k, "score": round(v, 4)} for k, v in ranked[:4]],
            "thresholds": {"high": T_HIGH, "low": T_LOW, "margin": MARGIN},
        }

        # Out-of-scope chat / unsupported specialities: never force a destination.
        if top_label in NON_ROUTABLE:
            return {**result, "decision": "unknown", "reason": top_label}
        if top < T_LOW:
            return {**result, "decision": "unknown", "reason": "low-confidence"}
        # a non-routable class that is nearly as close as the best destination blocks routing
        for label, score in ranked[1:]:
            if label in NON_ROUTABLE and top - score < MARGIN:
                return {**result, "decision": "unknown", "reason": f"near-{label}"}

        if top >= T_HIGH and top - second >= MARGIN:
            return {**result, "decision": "route", "destinationId": top_label}

        close = [
            label
            for label, score in ranked
            if label not in NON_ROUTABLE and top - score < MARGIN and score >= T_LOW
        ][:MAX_CANDIDATES]
        if len(close) >= 2:
            return {**result, "decision": "clarify", "candidates": close}
        if top >= T_HIGH:
            return {**result, "decision": "route", "destinationId": top_label}
        return {**result, "decision": "unknown", "reason": "below-high-threshold"}
