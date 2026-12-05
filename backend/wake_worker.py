"""Persistent CPU-only openWakeWord worker; stdin is signed 16-bit 16 kHz PCM."""
import json
import os
import sys
from collections import deque
from pathlib import Path

import numpy as np
from openwakeword.model import Model
from openwakeword.vad import VAD

ROOT = Path(__file__).resolve().parent.parent
MODEL_PATH = ROOT / "models" / "wake" / "hey_miranda.onnx"
MANIFEST_PATH = ROOT / "models" / "wake" / "manifest.json"
MODEL_DIR = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "wake" / "models"
FRAME_SAMPLES = 1280
FRAME_BYTES = 4 + FRAME_SAMPLES * 2


def emit(kind, value=None):
    print(json.dumps({"kind": kind, "value": value}), flush=True)


def run():
    if not MODEL_PATH.is_file() or not MANIFEST_PATH.is_file():
        raise FileNotFoundError(
            "The experimental Hey Miranda model is missing. Run npm.cmd run train:wake."
        )
    for name in ("embedding_model.onnx", "melspectrogram.onnx", "silero_vad.onnx"):
        if not (MODEL_DIR / name).is_file():
            raise FileNotFoundError("Run npm.cmd run setup:wake to download the local wake models.")
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    detector = Model(
        wakeword_models=[str(MODEL_PATH)],
        inference_framework="onnx",
        melspec_model_path=str(MODEL_DIR / "melspectrogram.onnx"),
        embedding_model_path=str(MODEL_DIR / "embedding_model.onnx"),
        ncpu=1,
    )
    vad = VAD(model_path=str(MODEL_DIR / "silero_vad.onnx"), n_threads=1)
    threshold = float(manifest["threshold"])
    emit("state", "ready")
    activated = False
    gate = manifest["activation_gate"]
    vad_threshold = float(gate["minimum_vad_probability"])
    vad_frame_samples = int(gate["vad_frame_samples"])
    speech_history_frames = int(gate["speech_history_frames"])
    detector_frames = int(gate["detector_frames"])
    required_hits = int(gate["required_detector_hits"])
    recent_scores = deque(maxlen=detector_frames)
    recent_speech = deque(maxlen=speech_history_frames)

    while block := sys.stdin.buffer.read(FRAME_BYTES):
        if len(block) != FRAME_BYTES:
            break
        sequence = int.from_bytes(block[:4], "little")
        samples = np.frombuffer(block[4:], dtype="<i2")
        speech_probability = float(
            vad.predict(samples, frame_size=vad_frame_samples)
        )
        emit("activity", {"sequence": sequence, "probability": speech_probability})
        speech_active = speech_probability >= vad_threshold
        speech_burst_started = speech_active and not any(recent_speech)
        recent_speech.append(speech_active)
        if speech_burst_started:
            recent_scores.clear()
        if not activated:
            prediction = detector.predict(samples)
            score = float(prediction["hey_miranda"])
            if any(recent_speech):
                recent_scores.append(score)
            else:
                recent_scores.clear()
            if (
                len(recent_scores) == detector_frames
                and sum(value >= threshold for value in recent_scores) >= required_hits
            ):
                activated = True
                vad.reset_states()
                emit("wake", {"sequence": sequence, "score": score})


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        emit("error", str(error))
        sys.exit(1)
