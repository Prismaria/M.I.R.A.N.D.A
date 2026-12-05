"""Compare Windows SAPI with pinned local CPU Whisper models on Kokoro speech."""
import argparse
import base64
from io import BytesIO
import json
import os
import re
import subprocess
import tempfile
import time
import wave
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parent.parent
SPEECH_ROOT = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "speech"
TTS_PYTHON = Path(os.environ.get(
    "MIRANDA_TTS_PYTHON",
    ROOT / ".venv-tts" / "Scripts" / "python.exe",
))
SAPI_COMMAND = [
    "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy",
    "Bypass", "-File", str(ROOT / "backend" / "speech.ps1"),
]
SAMPLE_RATE = 16_000
THREADS = 6
UTTERANCES = [
    "Hey Miranda, what's the weather in Toronto this afternoon?",
    "Set a timer for twenty five minutes.",
    "Remind me to email Jordan about the budget at three thirty.",
    "What meetings do I have tomorrow morning?",
    "Write down: pick up the prescription before six.",
    "Compare the price of the Radeon seven nine hundred X T.",
    "Tell me the difference between C sharp and TypeScript.",
    "Search my notes for project code Miranda zero four two.",
    "What's the current temperature in Wellington, New Zealand?",
    "Turn the second paragraph into three bullet points.",
    "Schedule a call with Doctor Alvarez next Wednesday.",
    "How much is one hundred and twenty five dollars plus tax?",
    "Summarize the latest message from Camille.",
    "Create a grocery list with oat milk, lemons, and basmati rice.",
    "When does the train to Edinburgh leave on the twenty first?",
    "Find the file called quarterly forecast final two.",
]


def synthesize(text: str, voice: str) -> bytes:
    result = subprocess.run(
        [str(TTS_PYTHON), str(ROOT / "backend" / "tts.py")],
        input=json.dumps({"text": text, "voice": f"kokoro:{voice}"}),
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=True,
    )
    response = json.loads(result.stdout)
    if response["kind"] != "result":
        raise RuntimeError(response["value"])
    return base64.b64decode(response["value"])


def decode_tts(audio: bytes) -> np.ndarray:
    with wave.open(BytesIO(audio), "rb") as source:
        if source.getnchannels() != 1 or source.getsampwidth() != 2:
            raise ValueError("Kokoro returned unexpected WAV format.")
        rate = source.getframerate()
        samples = np.frombuffer(source.readframes(source.getnframes()), dtype="<i2")
    source_samples = samples.astype(np.float32) / 32768.0
    target_length = round(len(source_samples) * SAMPLE_RATE / rate)
    source_positions = np.arange(len(source_samples), dtype=np.float64)
    target_positions = np.arange(target_length, dtype=np.float64) * rate / SAMPLE_RATE
    return np.interp(target_positions, source_positions, source_samples).astype(np.float32)


def encode_wav(samples: np.ndarray) -> bytes:
    pcm = np.clip(samples * 32767, -32768, 32767).astype("<i2")
    buffer = BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(SAMPLE_RATE)
        output.writeframes(pcm.tobytes())
    return buffer.getvalue()


def add_room_noise(samples: np.ndarray, seed: int) -> np.ndarray:
    voiced = samples[np.abs(samples) > (np.max(np.abs(samples)) * 0.05)]
    speech_rms = float(np.sqrt(np.mean(voiced * voiced)))
    noise_rms = speech_rms / (10 ** (15 / 20))
    noise = np.random.default_rng(seed).normal(0, noise_rms, len(samples))
    return np.clip(samples + noise.astype(np.float32), -1.0, 1.0)


def recognize_sapi(audio: bytes) -> str:
    job = {"op": "transcribe", "audio": base64.b64encode(audio).decode("ascii")}
    result = subprocess.run(
        SAPI_COMMAND,
        input=json.dumps(job),
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=30,
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or "Windows speech recognition failed.")
    message = json.loads(result.stdout.strip().splitlines()[-1])
    if message["kind"] != "result":
        raise RuntimeError(message["value"])
    return message["value"]


def normalize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def word_errors(reference: str, hypothesis: str) -> tuple[int, int]:
    expected = normalize(reference)
    actual = normalize(hypothesis)
    previous = list(range(len(actual) + 1))
    for row, word in enumerate(expected, 1):
        current = [row]
        for column, heard in enumerate(actual, 1):
            current.append(min(
                current[-1] + 1,
                previous[column] + 1,
                previous[column - 1] + (word != heard),
            ))
        previous = current
    return previous[-1], len(expected)


def score(engine: str, condition: str, reference: str, hypothesis: str, seconds: float):
    errors, words = word_errors(reference, hypothesis)
    return {
        "engine": engine,
        "condition": condition,
        "errors": errors,
        "words": words,
        "exact": errors == 0,
        "seconds": seconds,
    }


def summarize(results: list[dict]) -> None:
    print(f"{'Engine':<16} {'Audio':<8} {'WER':>8} {'Exact':>8} {'Mean sec':>10}")
    groups = sorted({(r["engine"], r["condition"]) for r in results})
    for engine, condition in groups:
        rows = [r for r in results if (r["engine"], r["condition"]) == (engine, condition)]
        errors = sum(r["errors"] for r in rows)
        words = sum(r["words"] for r in rows)
        exact = sum(r["exact"] for r in rows)
        elapsed = sum(r["seconds"] for r in rows) / len(rows)
        print(
            f"{engine:<16} {condition:<8} {errors / words:>7.1%} "
            f"{exact:>4}/{len(rows):<3} {elapsed:>9.2f}"
        )


def run(models: list[str]) -> None:
    if not TTS_PYTHON.is_file():
        raise FileNotFoundError("Run npm.cmd run setup:tts before benchmarking.")
    output_root = SPEECH_ROOT / "models"
    samples = []
    temp_root = Path(os.environ["LOCALAPPDATA"]) / "Temp" / "opencode"
    temp_root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="miranda-stt-", dir=temp_root) as directory:
        work = Path(directory)
        for index, text in enumerate(UTTERANCES):
            voice = "af_heart" if index % 2 == 0 else "bf_emma"
            clean = decode_tts(synthesize(text, voice))
            for condition, audio in (
                ("clean", clean),
                ("noise15", add_room_noise(clean, index)),
            ):
                path = work / f"{index:02}-{condition}.wav"
                wav = encode_wav(audio)
                path.write_bytes(wav)
                samples.append((text, condition, path, wav))

        results = []
        for text, condition, _, wav in samples:
            started = time.perf_counter()
            hypothesis = recognize_sapi(wav)
            results.append(score("Windows SAPI", condition, text, hypothesis, time.perf_counter() - started))

        for name in models:
            model_path = output_root / name
            if not (model_path / "model.bin").is_file():
                raise FileNotFoundError(f"Run download_stt_models.py {name} first.")
            started = time.perf_counter()
            model = WhisperModel(
                str(model_path),
                device="cpu",
                compute_type="int8",
                cpu_threads=THREADS,
            )
            load_seconds = time.perf_counter() - started
            inference_seconds = []
            for text, condition, audio_path, _ in samples:
                started = time.perf_counter()
                segments, _ = model.transcribe(
                    str(audio_path),
                    language="en",
                    beam_size=5,
                    condition_on_previous_text=False,
                    vad_filter=True,
                    vad_parameters={"min_silence_duration_ms": 500},
                )
                hypothesis = " ".join(segment.text.strip() for segment in segments).strip()
                elapsed = time.perf_counter() - started
                inference_seconds.append(elapsed)
                results.append(score(name, condition, text, hypothesis, elapsed))
            print(
                f"{name}: model load {load_seconds:.2f}s; "
                f"mean inference {np.mean(inference_seconds):.2f}s"
            )
            del model
        summarize(results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", choices=["base.en", "small.en", "all"], default="all")
    args = parser.parse_args()
    run(["base.en", "small.en"] if args.model == "all" else [args.model])
