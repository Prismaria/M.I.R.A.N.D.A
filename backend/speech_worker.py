"""Persistent local English speech recognizer using faster-whisper."""
import base64
import io
import json
import os
import sys
import wave
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

MODEL_DIR = Path(os.environ.get(
    "MIRANDA_STT_MODEL_DIR",
    Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "speech" / "models" / "base.en",
))
SAMPLE_RATE = 16_000
# Leave most logical cores available for the Electron UI and local chat model.
CPU_THREADS = max(1, (os.cpu_count() or 4) // 4)


def emit(kind: str, **fields) -> None:
    print(json.dumps({"kind": kind, **fields}), flush=True)


def load_model() -> WhisperModel:
    if not (MODEL_DIR / "model.bin").is_file():
        raise FileNotFoundError(
            "The local Whisper model is missing. Run npm.cmd run setup:stt."
        )
    return WhisperModel(
        str(MODEL_DIR),
        device="cpu",
        compute_type="int8",
        cpu_threads=CPU_THREADS,
    )


def decode_wav(encoded_audio: str) -> np.ndarray:
    audio = base64.b64decode(encoded_audio, validate=True)
    with wave.open(io.BytesIO(audio), "rb") as source:
        if (
            source.getnchannels() != 1
            or source.getsampwidth() != 2
            or source.getframerate() != SAMPLE_RATE
            or source.getcomptype() != "NONE"
        ):
            raise ValueError("Speech input must be mono 16 kHz PCM audio.")
        samples = np.frombuffer(source.readframes(source.getnframes()), dtype="<i2")
    return samples.astype(np.float32) / 32768.0


def transcribe(model: WhisperModel, encoded_audio: str) -> str:
    samples = decode_wav(encoded_audio)
    if not samples.size:
        return ""
    segments, _ = model.transcribe(
        samples,
        language="en",
        task="transcribe",
        beam_size=5,
        condition_on_previous_text=False,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )
    return " ".join(segment.text.strip() for segment in segments).strip()


def run() -> None:
    model = load_model()
    emit("ready")
    for line in sys.stdin:
        request = None
        try:
            request = json.loads(line)
            if request.get("op") != "transcribe":
                raise ValueError("Unknown speech-worker operation.")
            text = transcribe(model, request["audio"])
            emit("result", id=request["id"], value=text)
        except Exception as error:
            emit("error", id=request.get("id") if request else None, value=str(error))


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        emit("error", value=str(error))
        sys.exit(1)
