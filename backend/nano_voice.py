"""Persistent Chatterbox Nano speech worker. Protocol messages use stdout."""
import base64
import io
import json
import os
import subprocess
import sys
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "chatterbox"
MODEL = "ResembleAI/chatterbox-nano"
MODEL_FILES = [
    "ve.safetensors", "t3_nano_v1.safetensors", "s3gen_meanflow.safetensors",
    "*.json", "*.txt",
]
REFERENCE = ROOT / "audition" / "b-uk-reference.wav"
REFERENCE_TEXT = (
    "Hi there. I was just going over a few things for today, and I thought I "
    "would check in. There is plenty of time, so let us take it one step at "
    "a time. I will be right here when you are ready."
)
NANO_TEMPERATURE = 0.7
NANO_TOP_P = 0.9
NANO_TOP_K = 1000
NANO_REPETITION_PENALTY = 1.2


def checkpoint(download=False):
    os.environ["HF_HOME"] = str(ROOT / "hf-cache")
    os.environ["HF_HUB_DISABLE_XET"] = "1"
    from huggingface_hub import snapshot_download

    return snapshot_download(
        repo_id=MODEL, allow_patterns=MODEL_FILES, local_files_only=not download
    )


def british_reference():
    if not REFERENCE.is_file():
        worker = Path(__file__).with_name("tts.py")
        project = worker.parent.parent
        python = os.environ.get("MIRANDA_TTS_PYTHON") or (
            project / ".venv-tts" / "Scripts" / "python.exe"
        )
        result = subprocess.run(
            [str(python), str(worker)],
            input=json.dumps({"text": REFERENCE_TEXT, "voice": "kokoro:bf_emma"}),
            encoding="utf-8",
            stdout=subprocess.PIPE,
            check=True,
        )
        response = json.loads(result.stdout)
        if response["kind"] != "result":
            raise RuntimeError(response["value"])
        REFERENCE.parent.mkdir(parents=True, exist_ok=True)
        temporary = REFERENCE.with_suffix(f".{os.getpid()}.tmp")
        temporary.write_bytes(base64.b64decode(response["value"]))
        temporary.replace(REFERENCE)
    return REFERENCE


def emit(kind, **fields):
    print(json.dumps({"kind": kind, **fields}), flush=True)


def fast_turbo_inference(
    self,
    t3_cond,
    text_tokens,
    temperature=0.8,
    top_k=1000,
    top_p=0.95,
    repetition_penalty=1.2,
    max_gen_len=1000,
):
    """Run Chatterbox's Nano token loop without rebuilding its token history."""
    import torch
    import torch.nn.functional as functional
    from transformers.generation.logits_process import (
        LogitsProcessorList,
        RepetitionPenaltyLogitsProcessor,
        TemperatureLogitsWarper,
        TopKLogitsWarper,
        TopPLogitsWarper,
    )

    processors = LogitsProcessorList()
    if temperature > 0 and temperature != 1.0:
        processors.append(TemperatureLogitsWarper(temperature))
    if top_k > 0:
        processors.append(TopKLogitsWarper(top_k))
    if top_p < 1.0:
        processors.append(TopPLogitsWarper(top_p))
    if repetition_penalty != 1.0:
        processors.append(RepetitionPenaltyLogitsProcessor(repetition_penalty))

    speech_start = self.hp.start_speech_token * torch.ones_like(text_tokens[:, :1])
    embeds, _ = self.prepare_input_embeds(
        t3_cond=t3_cond,
        text_tokens=text_tokens,
        speech_tokens=speech_start,
        cfg_weight=0.0,
    )

    generated = torch.empty(
        (speech_start.shape[0], max_gen_len + 1),
        dtype=torch.long,
        device=speech_start.device,
    )
    output = self.tfmr(inputs_embeds=embeds, use_cache=True)
    past = output.past_key_values
    logits = self.speech_head(output[0][:, -1:])
    logits = processors(speech_start, logits[:, -1, :])
    current = torch.multinomial(functional.softmax(logits, dim=-1), num_samples=1)
    generated[:, :1] = current
    generated_length = 1

    for _ in range(max_gen_len):
        speech_embed = self.speech_emb(current)
        output = self.tfmr(
            inputs_embeds=speech_embed,
            past_key_values=past,
            use_cache=True,
        )
        past = output.past_key_values
        logits = self.speech_head(output[0])
        logits = processors(generated[:, :generated_length], logits[:, -1, :])
        if torch.all(logits == -float("inf")):
            break

        current = torch.multinomial(functional.softmax(logits, dim=-1), num_samples=1)
        generated[:, generated_length : generated_length + 1] = current
        generated_length += 1
        if torch.all(current == self.hp.stop_speech_token):
            break

    generated = generated[:, :generated_length]
    if generated.shape[1] and generated[0, -1] == self.hp.stop_speech_token:
        generated = generated[:, :-1]
    return generated


def serve():
    with redirect_stdout(sys.stderr):
        reference = british_reference()
        import soundfile as sf
        import torch

        if "--directml" in sys.argv:
            torch.set_num_threads(8)
        else:
            # Nano decodes one token at a time. Half of PyTorch's detected CPU
            # pool was faster than eight threads on the Ryzen 9 5900X benchmark
            # (8.03s vs 8.31s for the same 347-token reply) and leaves headroom.
            torch.set_num_threads(max(1, torch.get_num_threads() // 2))
        torch.set_num_interop_threads(4)
        if "--directml" in sys.argv:
            from nano_directml import load_voice
            synthesize = load_voice(reference)
        else:
            directory = checkpoint()
            from chatterbox.tts_turbo import ChatterboxTurboTTS

            model = ChatterboxTurboTTS.from_local(directory, "cpu", nano=True)
            from types import MethodType

            model.t3.inference_turbo = MethodType(
                torch.inference_mode()(fast_turbo_inference), model.t3
            )
            model.prepare_conditionals(str(reference), exaggeration=0.0)

            def synthesize(text):
                audio = model.generate(
                    text,
                    temperature=NANO_TEMPERATURE,
                    top_p=NANO_TOP_P,
                    top_k=NANO_TOP_K,
                    repetition_penalty=NANO_REPETITION_PENALTY,
                )
                return audio.squeeze(0).numpy(), model.sr

        synthesize("Ready when you are.")
    emit("ready")
    for line in sys.stdin.buffer:
        job = json.loads(line)
        try:
            with redirect_stdout(sys.stderr):
                audio, sample_rate = synthesize(job["text"])
                output = io.BytesIO()
                sf.write(output, audio, sample_rate, format="WAV", subtype="PCM_16")
            emit("result", id=job["id"], value=base64.b64encode(output.getvalue()).decode("ascii"))
        except Exception as exc:
            emit("error", id=job["id"], value=str(exc))


if __name__ == "__main__":
    if sys.argv[1:] == ["--download"]:
        checkpoint(download=True)
    else:
        try:
            serve()
        except Exception as exc:
            emit("error", value=str(exc))
            sys.exit(1)
