"""Protocol smoke test for the persistent local Whisper worker."""
import asyncio
import base64
import io
import json
import os
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
TTS_PYTHON = Path(os.environ.get(
    "MIRANDA_TTS_PYTHON",
    ROOT / ".venv-tts" / "Scripts" / "python.exe",
))
WORKER = ROOT / "backend" / "speech_worker.py"
SPEECH_PYTHON = Path(os.environ.get(
    "MIRANDA_SPEECH_PYTHON",
    Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "speech" / ".venv" / "Scripts" / "python.exe",
))


def make_wav(samples: np.ndarray, rate: int) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(rate)
        output.writeframes(
            np.clip(samples * 32767, -32768, 32767).astype("<i2").tobytes()
        )
    return buffer.getvalue()


def synthesize_test_phrase() -> bytes:
    result = subprocess.run(
        [str(TTS_PYTHON), str(ROOT / "backend" / "tts.py")],
        input=json.dumps({
            "text": "The meeting starts at nine in the morning.",
            "voice": "kokoro:af_heart",
        }),
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=True,
    )
    response = json.loads(result.stdout)
    if response["kind"] != "result":
        raise RuntimeError(response["value"])
    source = base64.b64decode(response["value"])
    with wave.open(io.BytesIO(source), "rb") as audio:
        sample_rate = audio.getframerate()
        samples = np.frombuffer(audio.readframes(audio.getnframes()), dtype="<i2")
    samples = samples.astype(np.float32) / 32768
    target_length = round(len(samples) * 16_000 / sample_rate)
    target_positions = np.arange(target_length, dtype=np.float64) * sample_rate / 16_000
    resampled = np.interp(
        target_positions,
        np.arange(len(samples), dtype=np.float64),
        samples,
    ).astype(np.float32)
    return make_wav(resampled, 16_000)


async def receive(process: asyncio.subprocess.Process, timeout: float) -> dict:
    line = await asyncio.wait_for(process.stdout.readline(), timeout)
    if not line:
        raise RuntimeError(f"Speech worker exited with code {process.returncode}.")
    return json.loads(line)


async def run() -> None:
    if not TTS_PYTHON.is_file():
        raise FileNotFoundError("Run npm.cmd run setup:tts before testing speech.")
    phrase = synthesize_test_phrase()
    silence = make_wav(np.zeros(16_000, dtype=np.float32), 16_000)
    invalid_rate = make_wav(np.zeros(8_000, dtype=np.float32), 8_000)
    process = await asyncio.create_subprocess_exec(
        str(SPEECH_PYTHON),
        "-u",
        str(WORKER),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        ready = await receive(process, 60)
        if ready.get("kind") != "ready":
            raise AssertionError(f"Unexpected speech worker startup: {ready}")

        process.stdin.write(json.dumps({
            "op": "transcribe",
            "id": "positive",
            "audio": base64.b64encode(phrase).decode("ascii"),
        }).encode() + b"\n")
        await process.stdin.drain()
        result = await receive(process, 30)
        if result.get("kind") != "result":
            raise AssertionError(f"Known phrase failed transcription: {result}")
        words = set(result["value"].lower().replace(".", "").split())
        if not {"meeting", "starts", "morning"}.issubset(words):
            raise AssertionError(f"Known phrase was transcribed poorly: {result['value']!r}")

        temp_root = Path(os.environ["LOCALAPPDATA"]) / "Temp" / "opencode"
        temp_root.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="miranda-stt-", dir=temp_root) as directory:
            wav_path = Path(directory) / "known-phrase.wav"
            wav_path.write_bytes(phrase)
            subprocess.run(
                ["node", str(ROOT / "desktop" / "speech-smoke.cjs"), str(wav_path)],
                check=True,
                timeout=60,
            )

        process.stdin.write(json.dumps({
            "op": "transcribe",
            "id": "silence",
            "audio": base64.b64encode(silence).decode("ascii"),
        }).encode() + b"\n")
        await process.stdin.drain()
        empty = await receive(process, 30)
        if empty.get("kind") != "result" or empty.get("value") != "":
            raise AssertionError(f"Silence should produce an empty transcript: {empty}")

        process.stdin.write(json.dumps({
            "op": "transcribe",
            "id": "invalid-rate",
            "audio": base64.b64encode(invalid_rate).decode("ascii"),
        }).encode() + b"\n")
        await process.stdin.drain()
        invalid = await receive(process, 10)
        if invalid.get("kind") != "error" or "16 kHz" not in invalid.get("value", ""):
            raise AssertionError(f"Invalid audio format was not rejected clearly: {invalid}")

        process.stdin.close()
        await asyncio.wait_for(process.wait(), 10)
        print(f"Whisper worker passed: {result['value']}; silence, format error, and clean shutdown.")
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


if __name__ == "__main__":
    asyncio.run(run())
