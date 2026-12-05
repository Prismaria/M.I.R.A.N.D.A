"""Local Kokoro synthesis worker. stdin/stdout are one UTF-8 JSON line each."""
import base64
import io
import json
import sys
from contextlib import redirect_stdout
from pathlib import Path

import soundfile as sf
from kokoro_runtime import create_kokoro

root = Path(__file__).resolve().parent.parent
model = root / "models" / "kokoro" / "kokoro-v1.0.onnx"
voices = root / "models" / "kokoro" / "voices-v1.0.bin"


def emit(kind, value):
    print(json.dumps({"kind": kind, "value": value}), flush=True)


def run(job):
    if not model.is_file() or not voices.is_file():
        raise FileNotFoundError(
            "Kokoro voice files are missing. Run npm.cmd run setup:tts once."
        )
    voice, lang = {
        "kokoro:af_heart": ("af_heart", "en-us"),
        "kokoro:bf_emma": ("bf_emma", "en-gb"),
    }.get(job.get("voice", "kokoro:bf_emma"), ("bf_emma", "en-gb"))
    with redirect_stdout(sys.stderr):
        kokoro = create_kokoro(str(model), str(voices))
        samples, sample_rate = kokoro.create(
            job["text"], voice=voice, speed=1.0, lang=lang
        )
    output = io.BytesIO()
    sf.write(output, samples, sample_rate, format="WAV", subtype="PCM_16")
    emit("result", base64.b64encode(output.getvalue()).decode("ascii"))


if __name__ == "__main__":
    try:
        run(json.loads(sys.stdin.buffer.read()))
    except Exception as exc:
        emit("error", str(exc))
