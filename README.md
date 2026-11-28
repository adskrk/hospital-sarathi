# Hospital Sarathi — New Age Hospitals (Demo)

A voice-first multilingual hospital wayfinding assistant for **New Age Hospitals** (fictional demonstration hospital), supporting **English**, **Telugu (తెలుగు)**, and **Hindi (हिन्दी)**.

---

## Architecture

- **Frontend (`hospital-sarathi` container)** — React + Vite + Nginx on port `8080`.
  - Voice input via browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with session-based pause handling.
  - Deterministic multilingual navigation engine (`src/services/navigationEngine.js`) with a BFS route graph (`src/services/hospitalGraph.js`) across 18 fictional destinations on 4 floors, starting from **Main Reception** or any selected/spoken starting location.
  - English (`en-IN`) and Hindi (`hi-IN`) speech output via browser `SpeechSynthesis`.
  - Telugu (`te-IN`) speech output via the same-origin Nginx reverse proxy (`/api/tts/speak` → `tts-service:8000/speak`), with automatic fallback to browser `SpeechSynthesis` and full text directions if audio is unavailable.
- **Piper Telugu TTS Service (`tts-service` container)** — Python 3.12 + FastAPI + `piper-tts==1.8.0` running on CPU using the `te_IN-maya-medium` ONNX model stored in a persistent Docker volume (`piper-models:/models`).

---

## Setup & Running

No `.env` file or API keys are required.

```bash
docker compose up --build -d
```

Open [http://localhost:8080](http://localhost:8080) in Chrome or Edge.

Optional environment variables are documented in `.env.example`.

---

## First-Run Model Download & Offline Behavior

1. **First run**: When `tts-service` starts for the first time, it automatically downloads `te_IN-maya-medium.onnx` (~63 MB) and `te_IN-maya-medium.onnx.json` from `rhasspy/piper-voices` on Hugging Face into the persistent `piper-models` Docker volume.
2. **Subsequent restarts**: `tts-service` detects the cached model files in `/models` and loads them directly without re-downloading.
3. **Offline behavior after model download**:
   - **Telugu Piper TTS (`te_IN-maya-medium`)**, **BFS route calculation**, **text input**, and **all written directions** work offline once the model is cached in `piper-models`.
   - **Browser Web Speech API (`SpeechRecognition`)** in Chrome/Edge typically requires an active internet connection to stream audio to browser speech servers; when offline, use the text input bar.
4. **Graceful degradation**: If `tts-service` is stopped or model download fails, `hospital-sarathi` still starts and works normally, falling back to browser `SpeechSynthesis` or written directions.

---

## Local Testing

- **Frontend tests (Vitest)**:
  ```bash
  npm test
  npm run build
  ```
- **Python TTS service tests**:
  ```bash
  python -m unittest discover -s tts-service/tests
  ```

---

## Troubleshooting

- **Voice recognition stops or shows a network error**: Web Speech API requires Chrome/Edge, microphone permission, and internet connectivity. Type your query in the fallback bar if offline or on an unsupported browser.
- **Telugu audio does not play immediately on first boot**: `tts-service` may still be downloading the ~63 MB `te_IN-maya-medium` model. Check `docker compose logs -f tts-service` or `/api/tts/health` until `ready: true`.

---

## Licensing & Attribution

- **Piper TTS (`piper-tts==1.8.0`)**: Licensed under **GPL-3.0-or-later**. It is packaged as a separate containerized HTTP microservice (`tts-service/`) communicating over HTTP rather than linked into the frontend bundle. Any redistribution of `tts-service` must comply with GPL-3.0-or-later.
- **Telugu Voice Model (`te_IN-maya-medium`)**: Hosted in [`rhasspy/piper-voices`](https://huggingface.co/rhasspy/piper-voices/tree/main/te/te_IN/maya/medium) and trained on the **IIT Madras IndicTTS** Telugu dataset ([https://www.iitm.ac.in/donlab/indictts](https://www.iitm.ac.in/donlab/indictts)), which is governed by the separate **IndicTTS License** ([license.pdf](https://www.iitm.ac.in/donlab/indictts/downloads/license.pdf)). The model binary is not committed to this repository.
- **Hospital Data**: All departments, rooms, and routes for **New Age Hospitals** are fictional demonstration data.
