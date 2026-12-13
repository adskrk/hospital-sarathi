import io
import os
import threading
import urllib.error
import urllib.request
import wave
from pathlib import Path

MODEL_NAME = "te_IN-maya-medium"
DEFAULT_MODEL_URL = (
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
    "te/te_IN/maya/medium/te_IN-maya-medium.onnx"
)
DEFAULT_CONFIG_URL = (
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
    "te/te_IN/maya/medium/te_IN-maya-medium.onnx.json"
)
DEFAULT_MAX_TEXT_LENGTH = 1000


class InvalidTextError(ValueError):
    """Raised when input text is empty or exceeds the allowed length."""


class ModelDownloadError(RuntimeError):
    """Raised when downloading the Piper ONNX model or config fails."""


class SynthesisError(RuntimeError):
    """Raised when Piper fails to synthesize audio."""


class PiperTeluguEngine:
    """Manages lazy downloading, loading, and CPU synthesis for Piper te_IN-maya-medium."""

    def __init__(
        self,
        model_dir: str | Path | None = None,
        model_url: str | None = None,
        config_url: str | None = None,
        max_text_length: int | None = None,
        voice_loader=None,
        downloader=None,
    ):
        self.model_dir = Path(model_dir or os.getenv("PIPER_MODEL_DIR", "/models"))
        self.model_url = model_url or os.getenv("PIPER_MODEL_URL", DEFAULT_MODEL_URL)
        self.config_url = config_url or os.getenv("PIPER_CONFIG_URL", DEFAULT_CONFIG_URL)
        self.max_text_length = max_text_length or int(
            os.getenv("TTS_MAX_TEXT_LENGTH", str(DEFAULT_MAX_TEXT_LENGTH))
        )
        self.model_path = self.model_dir / f"{MODEL_NAME}.onnx"
        self.config_path = self.model_dir / f"{MODEL_NAME}.onnx.json"
        self._voice_loader = voice_loader
        self._downloader = downloader or self._default_download
        self._voice = None
        self._lock = threading.Lock()
        self.last_error: str | None = None

    @staticmethod
    def _default_download(url: str, dest_path: Path) -> None:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = dest_path.with_suffix(dest_path.suffix + ".tmp")
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": "hospital-sarathi-tts/1.0"}
            )
            with urllib.request.urlopen(req, timeout=120) as response, open(
                tmp_path, "wb"
            ) as out_file:
                while True:
                    chunk = response.read(65536)
                    if not chunk:
                        break
                    out_file.write(chunk)
            tmp_path.replace(dest_path)
        except Exception as exc:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            raise ModelDownloadError(f"Failed to download {url}: {exc}") from exc

    def model_files_exist(self) -> bool:
        return (
            self.model_path.exists()
            and self.model_path.stat().st_size > 0
            and self.config_path.exists()
            and self.config_path.stat().st_size > 0
        )

    def ensure_model_files(self) -> None:
        if not (self.model_path.exists() and self.model_path.stat().st_size > 0):
            self._downloader(self.model_url, self.model_path)
        if not (self.config_path.exists() and self.config_path.stat().st_size > 0):
            self._downloader(self.config_url, self.config_path)

    def _load_voice_unlocked(self):
        if self._voice is not None:
            return self._voice

        self.ensure_model_files()

        if self._voice_loader is not None:
            self._voice = self._voice_loader(
                str(self.model_path), str(self.config_path)
            )
        else:
            from piper import PiperVoice

            self._voice = PiperVoice.load(
                str(self.model_path),
                config_path=str(self.config_path),
                use_cuda=False,
            )

        self.last_error = None
        return self._voice

    def load_voice(self):
        with self._lock:
            return self._load_voice_unlocked()

    def validate_text(self, text: str) -> str:
        if not isinstance(text, str):
            raise InvalidTextError("Text must be a string.")
        cleaned = text.strip()
        if not cleaned:
            raise InvalidTextError("Text must not be empty.")
        if len(cleaned) > self.max_text_length:
            raise InvalidTextError(
                f"Text exceeds maximum length of {self.max_text_length} characters."
            )
        return cleaned

    def synthesize_wav(self, text: str) -> bytes:
        cleaned = self.validate_text(text)

        with self._lock:
            voice = self._load_voice_unlocked()

            try:
                buf = io.BytesIO()
                with wave.open(buf, "wb") as wav_file:
                    sample_rate = getattr(getattr(voice, "config", None), "sample_rate", 22050)
                    wav_file.setframerate(sample_rate)
                    wav_file.setsampwidth(2)
                    wav_file.setnchannels(1)
                    voice.synthesize_wav(cleaned, wav_file)
                return buf.getvalue()
            except Exception as exc:
                raise SynthesisError(f"Piper synthesis failed: {exc}") from exc
