"""Hybrid Nano inference using the pinned community ONNX conversion."""
import importlib.util
import os
from pathlib import Path

ROOT = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "chatterbox-directml"
MODEL = ROOT / "model"
REVISION = "4a66d7dab72a9e98f24b515d49a1d7a81632df2e"
MAX_NEW_TOKENS = 1000
NANO_TEMPERATURE = 0.7
NANO_TOP_P = 0.9
NANO_TOP_K = 1000


def sample_token(logits, rng, temperature, top_k, top_p, greedy):
    import numpy as np

    if greedy or temperature <= 0:
        return np.argmax(logits, axis=-1, keepdims=True).astype(np.int64)

    scores = logits.astype(np.float64) / temperature
    cutoffs = None
    if 0 < top_k < scores.shape[-1]:
        cutoffs = np.partition(scores, -top_k, axis=-1)[:, -top_k]

    sampled = np.empty((scores.shape[0], 1), dtype=np.int64)
    for row in range(scores.shape[0]):
        # Keep every score tied at the cutoff, but sort only candidates that
        # can survive top-k instead of sorting the full vocabulary.
        candidates = (
            np.flatnonzero(scores[row] >= cutoffs[row])
            if cutoffs is not None
            else np.arange(scores.shape[-1])
        )
        order = np.argsort(scores[row, candidates])[::-1]
        candidates = candidates[order]
        ordered = scores[row, candidates]
        ordered -= np.max(ordered)
        probs = np.exp(ordered)
        probs /= probs.sum()

        if 0 < top_p < 1:
            cumulative = np.cumsum(probs)
            probs = np.where(cumulative - probs >= top_p, 0.0, probs)
            probs /= probs.sum()

        sampled[row, 0] = candidates[rng.choice(candidates.size, p=probs)]

    return sampled


def download():
    from huggingface_hub import snapshot_download

    snapshot_download(
        "owensong/chatterbox-nano-ONNX", revision=REVISION, local_dir=MODEL,
        allow_patterns=["onnx/*", "*.json", "run_onnx.py", "LICENSE", "NOTICE.md"],
    )


def load_voice(reference):
    import numpy as np
    import onnxruntime as ort
    import perth

    # The pinned MIT runner supplies graph filenames, cache shapes and sampling.
    spec = importlib.util.spec_from_file_location("nano_onnx", MODEL / "run_onnx.py")
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    encoder = runner.make_session(runner.graph_path(MODEL, "speech_encoder", "q4f16"), "cpu")
    audio, _ = runner.librosa.load(reference, sr=runner.SAMPLE_RATE, mono=True)
    features, prompt, speaker, speaker_features = encoder.run(
        None, {"audio_values": audio[None, :].astype(np.float32)}
    )
    del encoder
    embedding = runner.make_session(runner.graph_path(MODEL, "embed_tokens", "q4f16"), "cpu")
    lm = runner.make_session(runner.graph_path(MODEL, "language_model", "q4f16"), "cpu")
    options = ort.SessionOptions()
    options.enable_mem_pattern = False
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    decoder = ort.InferenceSession(
        str(runner.graph_path(MODEL, "conditional_decoder", "q4f16")),
        sess_options=options, providers=["DmlExecutionProvider", "CPUExecutionProvider"],
    )
    if decoder.get_providers()[0] != "DmlExecutionProvider":
        raise RuntimeError("DirectML could not initialize a GPU.")
    decoder.disable_fallback()
    tokenizer = runner.GPT2TokenizerFast.from_pretrained(MODEL, local_files_only=True)
    rng = np.random.default_rng()
    watermarker = perth.PerthImplicitWatermarker()

    def synthesize(text):
        ids = tokenizer(text, return_tensors="np")["input_ids"].astype(np.int64)
        embeds = np.concatenate((features, embedding.run(None, {"input_ids": ids})[0]), axis=1)
        cache = runner.empty_cache(lm, 1)
        positions = np.arange(embeds.shape[1], dtype=np.int64)[None, :]
        next_position = np.array([[embeds.shape[1]]], dtype=np.int64)
        mask = np.ones((1, embeds.shape[1] + MAX_NEW_TOKENS), dtype=np.int64)
        mask_length = embeds.shape[1]
        generated = np.empty(MAX_NEW_TOKENS + 1, dtype=np.int64)
        generated[0] = runner.START_SPEECH_TOKEN
        generated_length = 1
        # Match upstream Nano's token budget; use the CPU worker if EOS is missing.
        for _ in range(MAX_NEW_TOKENS):
            logits, *present = lm.run(None, {
                "inputs_embeds": embeds,
                "attention_mask": mask[:, :mask_length],
                "position_ids": positions if generated_length == 1 else next_position,
                **cache,
            })
            scores = runner.repetition_penalty(
                logits[:, -1, :], generated[:generated_length], 1.2
            )
            token = sample_token(scores, rng, NANO_TEMPERATURE, NANO_TOP_K, NANO_TOP_P, False)
            if token.item() == runner.STOP_SPEECH_TOKEN:
                break
            generated[generated_length] = token.item()
            generated_length += 1
            for name, value in zip(cache, present):
                cache[name] = value
            mask_length += 1
            next_position[0, 0] += 1
            embeds = embedding.run(None, {"input_ids": token})[0]
        else:
            raise RuntimeError("Nano ONNX did not finish the utterance.")
        generated_audio = generated[1:generated_length]
        tokens = generated_audio[generated_audio < runner.START_SPEECH_TOKEN][None, :]
        waveform = decoder.run(None, {
            "speech_tokens": np.concatenate(
                (prompt, tokens, np.full((1, 3), runner.SILENCE_TOKEN)), axis=1
            ),
            "speaker_embeddings": speaker,
            "speaker_features": speaker_features,
        })[0]
        audio = watermarker.apply_watermark(waveform.squeeze(), sample_rate=runner.SAMPLE_RATE)
        return audio, runner.SAMPLE_RATE

    return synthesize


if __name__ == "__main__":
    download()
