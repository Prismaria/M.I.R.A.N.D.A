"""Persistent Kokoro ONNX speech worker. Protocol messages use stdout."""
import base64
import io
import json
import sys
from contextlib import redirect_stdout
from pathlib import Path

import soundfile as sf

from kokoro_runtime import create_kokoro

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "models" / "kokoro" / "kokoro-v1.0.onnx"
VOICES = ROOT / "models" / "kokoro" / "voices-v1.0.bin"
VOICE_CONFIG = {
    "kokoro:af_heart": ("af_heart", "en-us"),
    "kokoro:bf_emma": ("bf_emma", "en-gb"),
}


def emit(kind, **fields):
    print(json.dumps({"kind": kind, **fields}), flush=True)


def serve():
    if not MODEL.is_file() or not VOICES.is_file():
        raise FileNotFoundError(
            "Kokoro voice files are missing. Run npm.cmd run setup:tts once."
        )
    with redirect_stdout(sys.stderr):
        model = create_kokoro(str(MODEL), str(VOICES))
        model.create(
            "Kokoro is ready.",
            voice="bf_emma",
            speed=1.0,
            lang="en-gb",
        )
    emit("ready")

    for line in sys.stdin.buffer:
        job = json.loads(line)
        try:
            voice, lang = VOICE_CONFIG.get(
                job.get("voice"), ("bf_emma", "en-gb")
            )
            with redirect_stdout(sys.stderr):
                samples, sample_rate = model.create(
                    job["text"], voice=voice, speed=1.0, lang=lang
                )
                output = io.BytesIO()
                sf.write(
                    output, samples, sample_rate, format="WAV", subtype="PCM_16"
                )
            emit(
                "result",
                id=job["id"],
                value=base64.b64encode(output.getvalue()).decode("ascii"),
            )
        except Exception as exc:
            emit("error", id=job["id"], value=str(exc))


if __name__ == "__main__":
    try:
        serve()
    except Exception as exc:
        emit("error", value=str(exc))
        sys.exit(1)
