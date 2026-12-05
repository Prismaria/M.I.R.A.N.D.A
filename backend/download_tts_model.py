"""Download the pinned Kokoro ONNX model and voice pack."""
import hashlib
import sys
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parent.parent
target = root / "models" / "kokoro"
release = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
assets = {
    "kokoro-v1.0.onnx": (
        f"{release}/kokoro-v1.0.onnx",
        "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
    ),
    "voices-v1.0.bin": (
        f"{release}/voices-v1.0.bin",
        "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
    ),
}


def download(name, url, expected):
    destination = target / name
    if destination.is_file():
        digest = hashlib.sha256()
        with destination.open("rb") as existing:
            for chunk in iter(lambda: existing.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() == expected:
            print(f"Already verified: {name}")
            return
    target.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".part")
    digest = hashlib.sha256()
    request = urllib.request.Request(url, headers={"User-Agent": "MIRANDA-local-TTS"})
    with urllib.request.urlopen(request) as response, temporary.open("wb") as output:
        total = int(response.headers.get("Content-Length", "0"))
        current = 0
        while chunk := response.read(1024 * 1024):
            output.write(chunk)
            digest.update(chunk)
            current += len(chunk)
            if total:
                print(f"\r{name}: {current / total:.0%}", end="", file=sys.stderr)
    print(file=sys.stderr)
    if digest.hexdigest() != expected:
        temporary.unlink()
        raise RuntimeError(f"SHA-256 check failed for {name}.")
    temporary.replace(destination)
    print(f"Verified: {name}")


if __name__ == "__main__":
    for filename, (url, sha256) in assets.items():
        download(filename, url, sha256)
