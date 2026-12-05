"""Download revision-pinned English faster-whisper CPU models."""
import argparse
import hashlib
import os
from pathlib import Path

from huggingface_hub import snapshot_download

MODELS = {
    "base.en": {
        "repo": "Systran/faster-whisper-base.en",
        "revision": "3d3d5dee26484f91867d81cb899cfcf72b96be6c",
        "size": 145_216_508,
        "sha256": "2a166925539a16005f14ff328359f9b9adb9dc4fb631bb3b227526862e93e2ef",
    },
    "small.en": {
        "repo": "Systran/faster-whisper-small.en",
        "revision": "d1d751a5f8271d482d14ca55d9e2deeebbae577f",
        "size": 483_545_366,
        "sha256": "62b2a45b05ee59acb4a5341b33ee35e041395d378d418a18acfe4c9e768ee37a",
    },
}
FILES = ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt"]
MODEL_ROOT = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "speech" / "models"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(name: str) -> None:
    metadata = MODELS[name]
    target = MODEL_ROOT / name
    weights = target / "model.bin"
    if weights.is_file() and weights.stat().st_size == metadata["size"]:
        if sha256(weights) == metadata["sha256"] and all(
            (target / filename).is_file() for filename in FILES
        ):
            print(f"Already verified: {name}")
            return

    target.mkdir(parents=True, exist_ok=True)
    snapshot_download(
        repo_id=metadata["repo"],
        revision=metadata["revision"],
        local_dir=target,
        allow_patterns=FILES,
    )
    if weights.stat().st_size != metadata["size"]:
        raise RuntimeError(f"Downloaded {name} model has an unexpected size.")
    if sha256(weights) != metadata["sha256"]:
        raise RuntimeError(f"SHA-256 verification failed for {name}.")
    missing = [filename for filename in FILES if not (target / filename).is_file()]
    if missing:
        raise RuntimeError(f"Downloaded {name} is missing: {', '.join(missing)}.")
    print(f"Verified: {name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model", choices=[*MODELS, "all"], nargs="?", default="small.en")
    selected = parser.parse_args().model
    for name in MODELS if selected == "all" else (selected,):
        download(name)
