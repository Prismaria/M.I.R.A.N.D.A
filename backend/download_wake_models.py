"""Download the pinned, local-only ONNX feature models used by openWakeWord."""
import hashlib
import os
from pathlib import Path
from urllib.request import Request, urlopen

from openwakeword import FEATURE_MODELS

ROOT = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "wake" / "models"
ASSETS = {
    "embedding_model.onnx": (
        FEATURE_MODELS["embedding"]["download_url"].replace(".tflite", ".onnx"),
        "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f",
    ),
    "melspectrogram.onnx": (
        FEATURE_MODELS["melspectrogram"]["download_url"].replace(".tflite", ".onnx"),
        "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f",
    ),
    "silero_vad.onnx": (
        "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/silero_vad.onnx",
        "a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28",
    ),
}


def download(name, url, expected):
    destination = ROOT / name
    if destination.is_file() and hashlib.sha256(destination.read_bytes()).hexdigest() == expected:
        print(f"Already verified: {destination}")
        return
    ROOT.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".part")
    digest = hashlib.sha256()
    request = Request(url, headers={"User-Agent": "MIRANDA-local-wake"})
    with urlopen(request) as response, temporary.open("wb") as output:
        while chunk := response.read(1024 * 1024):
            output.write(chunk)
            digest.update(chunk)
    if digest.hexdigest() != expected:
        temporary.unlink()
        raise RuntimeError(f"SHA-256 check failed for {name}.")
    temporary.replace(destination)
    print(f"Verified: {destination}")


if __name__ == "__main__":
    for filename, (url, digest) in ASSETS.items():
        download(filename, url, digest)
