"""Build-time ONLY: fetch multilingual-e5-small (ONNX, int8) into /opt/model.
The running container never touches the network (HF_HUB_OFFLINE=1)."""
import shutil
import sys
from pathlib import Path

from huggingface_hub import hf_hub_download

TARGET = Path("/opt/model")
CANDIDATES = [
    # (repo, onnx file inside repo)
    ("Xenova/multilingual-e5-small", "onnx/model_quantized.onnx"),
    ("intfloat/multilingual-e5-small", "onnx/model.onnx"),
]

TOKENIZER_FILES = ["tokenizer.json", "config.json"]


def main() -> int:
    TARGET.mkdir(parents=True, exist_ok=True)
    last_error = None
    for repo, onnx_file in CANDIDATES:
        try:
            for name in TOKENIZER_FILES:
                shutil.copy(hf_hub_download(repo, name), TARGET / name)
            shutil.copy(hf_hub_download(repo, onnx_file), TARGET / "model.onnx")
            (TARGET / "SOURCE.txt").write_text(f"{repo}:{onnx_file}\n")
            print(f"model ready from {repo}:{onnx_file}")
            return 0
        except Exception as exc:  # noqa: BLE001 - try next candidate
            last_error = exc
            print(f"candidate {repo} failed: {exc}", file=sys.stderr)
    print(f"BLOCKER: could not download multilingual-e5-small: {last_error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
