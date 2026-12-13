import io
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException  # noqa: E402
import app as tts_app  # noqa: E402
from piper_engine import (  # noqa: E402
    InvalidTextError,
    ModelDownloadError,
    PiperTeluguEngine,
    SynthesisError,
)


class FakeConfig:
    sample_rate = 22050


class FakeVoice:
    config = FakeConfig()

    def synthesize_wav(self, text, wav_file):
        # Write 0.05s of silent 16-bit PCM frames to produce a valid WAV
        wav_file.writeframes(b"\x00\x00" * 1102)


class PiperServiceTests(unittest.TestCase):
    def test_valid_telugu_tts_produces_wav_and_skips_redownload(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            download_calls = []

            def fake_download(_url, dest):
                download_calls.append(dest.name)
                dest.write_bytes(b"dummy-model-data")

            engine = PiperTeluguEngine(
                model_dir=tmpdir,
                downloader=fake_download,
                voice_loader=lambda _m, _c: FakeVoice(),
            )

            wav_bytes = engine.synthesize_wav("ఫార్మసీ కౌంటర్ 2 గ్రౌండ్ ఫ్లోర్ లో ఉంది.")
            self.assertTrue(wav_bytes.startswith(b"RIFF"))
            self.assertEqual(len(download_calls), 2)

            # Second synthesis with a fresh engine instance pointing to the same volume
            # must NOT re-download the model files.
            engine2 = PiperTeluguEngine(
                model_dir=tmpdir,
                downloader=fake_download,
                voice_loader=lambda _m, _c: FakeVoice(),
            )
            wav_bytes2 = engine2.synthesize_wav("కార్డియాలజీ రెండవ అంతస్తులో ఉంది.")
            self.assertTrue(wav_bytes2.startswith(b"RIFF"))
            self.assertEqual(len(download_calls), 2)

            with wave.open(io.BytesIO(wav_bytes2), "rb") as wf:
                self.assertEqual(wf.getframerate(), 22050)
                self.assertEqual(wf.getnchannels(), 1)

    def test_rejects_empty_and_excessively_long_input(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            engine = PiperTeluguEngine(
                model_dir=tmpdir,
                max_text_length=20,
                downloader=lambda _u, d: d.write_bytes(b"x"),
                voice_loader=lambda _m, _c: FakeVoice(),
            )

            with self.assertRaises(InvalidTextError):
                engine.synthesize_wav("   ")

            with self.assertRaises(InvalidTextError):
                engine.synthesize_wav("అ" * 21)

    def test_handles_model_download_failure_cleanly(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            def failing_download(_url, _dest):
                raise ModelDownloadError("Network unreachable")

            engine = PiperTeluguEngine(model_dir=tmpdir, downloader=failing_download)
            with self.assertRaises(ModelDownloadError):
                engine.synthesize_wav("నమస్కారం")

    def test_handles_synthesis_error_cleanly(self):
        class BrokenVoice:
            config = FakeConfig()

            def synthesize_wav(self, _text, _wav_file):
                raise RuntimeError("ONNX runtime failure")

        with tempfile.TemporaryDirectory() as tmpdir:
            engine = PiperTeluguEngine(
                model_dir=tmpdir,
                downloader=lambda _u, d: d.write_bytes(b"x"),
                voice_loader=lambda _m, _c: BrokenVoice(),
            )
            with self.assertRaises(SynthesisError):
                engine.synthesize_wav("నమస్కారం")

    def test_speak_endpoint_handler_responses(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            original_engine = tts_app.engine
            tts_app.engine = PiperTeluguEngine(
                model_dir=tmpdir,
                downloader=lambda _u, d: d.write_bytes(b"x"),
                voice_loader=lambda _m, _c: FakeVoice(),
            )
            try:
                ok_res = tts_app.speak(tts_app.SpeakRequest(text="ఫార్మసీ"))
                self.assertEqual(ok_res.status_code, 200)
                self.assertEqual(ok_res.media_type, "audio/wav")
                self.assertTrue(ok_res.body.startswith(b"RIFF"))

                with self.assertRaises(HTTPException) as ctx:
                    tts_app.speak(tts_app.SpeakRequest(text="   "))
                self.assertEqual(ctx.exception.status_code, 400)
            finally:
                tts_app.engine = original_engine

    def test_serializes_concurrent_synthesis_without_deadlock(self):
        class ConcurrencyCheckingVoice:
            config = FakeConfig()

            def __init__(self):
                self.active = 0
                self.max_concurrent = 0
                self.calls = 0

            def synthesize_wav(self, _text, wav_file):
                self.active += 1
                self.max_concurrent = max(self.max_concurrent, self.active)
                self.calls += 1
                time.sleep(0.02)
                wav_file.writeframes(b"\x00\x00" * 512)
                self.active -= 1

        voice = ConcurrencyCheckingVoice()
        with tempfile.TemporaryDirectory() as tmpdir:
            engine = PiperTeluguEngine(
                model_dir=tmpdir,
                downloader=lambda _u, d: d.write_bytes(b"x"),
                voice_loader=lambda _m, _c: voice,
            )

            results = []
            errors = []

            def worker(idx):
                try:
                    results.append(engine.synthesize_wav(f"ఫార్మసీ {idx}"))
                except Exception as exc:
                    errors.append(exc)

            threads = [threading.Thread(target=worker, args=(i,)) for i in range(4)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=5)

            self.assertEqual(errors, [])
            self.assertEqual(len(results), 4)
            self.assertEqual(voice.calls, 4)
            self.assertEqual(voice.max_concurrent, 1)


if __name__ == "__main__":
    unittest.main()
