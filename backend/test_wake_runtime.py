"""Smoke-test the exact-phrase model and framed PCM worker protocol."""
import hashlib
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

from kokoro_onnx import Kokoro

ROOT = Path(__file__).resolve().parent.parent
MODEL = ROOT / "models" / "wake" / "hey_miranda.onnx"
MANIFEST = ROOT / "models" / "wake" / "manifest.json"
WORKER = ROOT / "backend" / "wake_worker.py"
KOKORO_MODEL = ROOT / "models" / "kokoro" / "kokoro-v1.0.onnx"
KOKORO_VOICES = ROOT / "models" / "kokoro" / "voices-v1.0.bin"
FRAME_SAMPLES = 1280
SAMPLE_RATE = 16000


def run_worker(samples):
    padded = np.concatenate(
        (
            np.zeros(SAMPLE_RATE, dtype=np.int16),
            samples,
            np.zeros(SAMPLE_RATE, dtype=np.int16),
        )
    )
    packets = []
    for sequence, start in enumerate(range(0, len(padded) - FRAME_SAMPLES, FRAME_SAMPLES)):
        frame = padded[start : start + FRAME_SAMPLES]
        packets.append(struct.pack("<I", sequence) + frame.astype("<i2").tobytes())
    result = subprocess.run(
        [sys.executable, str(WORKER)],
        input=b"".join(packets),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(result.stdout.decode("utf-8", errors="replace"))
    events = [json.loads(line) for line in result.stdout.decode("utf-8").splitlines()]
    if not any(event == {"kind": "state", "value": "ready"} for event in events):
        raise AssertionError("Wake worker did not announce readiness.")
    return any(event["kind"] == "wake" for event in events)


def main():
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    digest = hashlib.sha256(MODEL.read_bytes()).hexdigest()
    if digest != manifest["model_sha256"]:
        raise AssertionError("Wake model hash does not match its training manifest.")

    tts = Kokoro(str(KOKORO_MODEL), str(KOKORO_VOICES))
    wake_phrase, rate = tts.create(
        "Hey Miranda.",
        voice="af_nova",
        speed=1.0,
        lang="en-us",
    )
    phrase = resample_poly(wake_phrase, SAMPLE_RATE, rate)
    phrase_pcm = np.clip(phrase * 32767, -32768, 32767).astype(np.int16)
    if not run_worker(phrase_pcm):
        raise AssertionError("Held-out synthetic wake phrase did not trigger.")

    phrase, rate = tts.create(
        "Hey Miranda, what's the weather?",
        voice="af_nova",
        speed=1.0,
        lang="en-us",
    )
    positive = resample_poly(phrase, SAMPLE_RATE, rate)
    positive_pcm = np.clip(positive * 32767, -32768, 32767).astype(np.int16)
    if not run_worker(positive_pcm):
        raise AssertionError("Held-out synthetic positive did not trigger.")

    near_miss, rate = tts.create(
        "Hey Amanda, what's the weather?",
        voice="am_echo",
        speed=1.0,
        lang="en-us",
    )
    negative = resample_poly(near_miss, SAMPLE_RATE, rate)
    negative_pcm = np.clip(negative * 32767, -32768, 32767).astype(np.int16)
    if run_worker(negative_pcm):
        raise AssertionError("Held-out synthetic near miss triggered.")

    # Verify both the VAD gate and clean EOF shutdown on non-speech input.
    rng = np.random.default_rng(20261202)
    ambient = np.clip(
        rng.normal(0, 0.015, SAMPLE_RATE * 4) * 32767,
        -32768,
        32767,
    ).astype(np.int16)
    if run_worker(ambient):
        raise AssertionError("Synthetic low-level ambient noise triggered.")
    if run_worker(np.zeros(SAMPLE_RATE * 4, dtype=np.float32)):
        raise AssertionError("Silence triggered the wake detector.")

    print(
        "Wake runtime passed: held-out positive, near-miss, synthetic ambient/silence, "
        "and clean worker-shutdown checks."
    )


if __name__ == "__main__":
    main()
