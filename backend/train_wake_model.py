"""Train the experimental, exact-phrase "Hey Miranda" ONNX wake model."""
import atexit
import hashlib
import json
import os
import random
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
from scipy.signal import lfilter, resample_poly
from sklearn.linear_model import LogisticRegression

from kokoro_onnx import Kokoro
from openwakeword.utils import AudioFeatures

ROOT = Path(__file__).resolve().parent.parent
MODEL_PATH = ROOT / "models" / "wake" / "hey_miranda.onnx"
MANIFEST_PATH = ROOT / "models" / "wake" / "manifest.json"
KOKORO_MODEL = ROOT / "models" / "kokoro" / "kokoro-v1.0.onnx"
KOKORO_VOICES = ROOT / "models" / "kokoro" / "voices-v1.0.bin"
FEATURES = Path(os.environ["LOCALAPPDATA"]) / "MIRANDA" / "wake" / "models"
SAMPLE_RATE = 16000
CLIP_SAMPLES = SAMPLE_RATE * 6
FRAME_SAMPLES = 1280
EMBEDDING_CONTEXT_SAMPLES = 76 * 160
EMBEDDING_TO_AUDIO_FRAME_OFFSET = int(
    np.ceil(EMBEDDING_CONTEXT_SAMPLES / FRAME_SAMPLES)
) - 1
WINDOW_FRAMES = 16
VAD_THRESHOLD = 0.35
VAD_FRAME_SAMPLES = 640
SPEECH_HISTORY_FRAMES = 6
SCORE_WINDOW_FRAMES = 3
SCORE_HITS = 2
POSITIVE_EVALUATION_TAIL_SAMPLES = SAMPLE_RATE * 0.32
SEED = 20261202

# The held-out voices are not used to fit the classifier. They are still all
# Kokoro voices, so this is a synthetic speaker split, not a human evaluation.
TRAIN_VOICES = (
    "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore",
    "af_nicole", "af_river", "am_adam", "am_eric", "am_fenrir", "am_michael",
    "am_onyx", "bf_isabella", "bm_daniel", "bm_lewis",
)
VALIDATION_VOICES = ("af_sarah", "am_puck", "am_santa", "bf_emma", "bm_george")
TEST_VOICES = ("af_nova", "af_sky", "am_echo", "am_liam", "bf_alice", "bf_lily", "bm_fable")

POSITIVE_TEXTS = (
    "Hey Miranda.",
    "Hey, Miranda.",
    "Hey Miranda, what time is it?",
    "Hey Miranda, what's the weather?",
    "Hey Miranda, set a timer for five minutes.",
    "Hey Miranda, can you help me plan dinner?",
    "Hey Miranda, tell me what's on my calendar.",
    "Hey Miranda, turn the volume down.",
)
NEGATIVE_TEXTS = (
    "Hey Amanda, what time is it?",
    "Hey Marina, what's the weather?",
    "Hey, my random thought was right.",
    "Hey Mira, can you help me?",
    "Hi Miranda, set a timer for five minutes.",
    "Hey, man, are you ready?",
    "Miranda is already here.",
    "Say hi to Miranda when she arrives.",
    "Hey manager, can you help me?",
    "Hey, Amanda, turn the volume down.",
    "Miranda, hey, what time is it?",
    "Hey, my runner needs water.",
)


@dataclass
class Example:
    samples: np.ndarray
    target_end: int | None
    label: int
    split: str


def language_for(voice):
    return "en-gb" if voice.startswith("b") else "en-us"


def augment(samples, rng, variant):
    result = samples.astype(np.float32, copy=True)
    gain = rng.uniform(0.45, 1.0)
    result *= gain
    if variant:
        noise = np.random.normal(0, 1, len(result)).astype(np.float32)
        if variant == 2:
            noise = lfilter([1.0], [1.0, -0.92], noise).astype(np.float32)
        signal_rms = float(np.sqrt(np.mean(result * result)))
        noise_rms = float(np.sqrt(np.mean(noise * noise)))
        snr_db = rng.uniform(8, 28)
        result += noise * (signal_rms / (noise_rms * 10 ** (snr_db / 20)))
    if variant == 2:
        delay_a = rng.randint(240, 640)
        delay_b = rng.randint(800, 1600)
        result[delay_a:] += result[:-delay_a] * rng.uniform(0.08, 0.18)
        result[delay_b:] += result[:-delay_b] * rng.uniform(0.03, 0.09)
    return np.clip(result, -1, 1)


def make_example(audio, sample_rate, label, split, rng, variant, wake_duration=0.0):
    audio = resample_poly(audio, SAMPLE_RATE, sample_rate).astype(np.float32)
    # The live classifier needs 16 80 ms embeddings before its input is warm.
    # A 2.1–2.4 s lead gives it that history before the target phrase starts.
    prefix = rng.randint(int(SAMPLE_RATE * 2.1), int(SAMPLE_RATE * 2.4))
    target_end = prefix + int(wake_duration * SAMPLE_RATE) if label else None
    available = CLIP_SAMPLES - prefix
    audio = audio[:available]
    samples = np.zeros(CLIP_SAMPLES, dtype=np.float32)
    samples[prefix : prefix + len(audio)] = audio
    samples = augment(samples, rng, variant)
    pcm = np.clip(samples * 32767, -32768, 32767).astype(np.int16)
    return Example(pcm, target_end, label, split)


def build_examples(tts):
    rng = random.Random(SEED)
    examples = []
    speeds = (0.9, 1.0, 1.15, 1.3)
    wake_durations = {}

    def duration_for(voice, text, speed):
        key = (voice, text, speed)
        if key not in wake_durations:
            samples, rate = tts.create(
                text,
                voice=voice,
                speed=speed,
                lang=language_for(voice),
            )
            wake_durations[key] = len(samples) / rate
        return wake_durations[key]

    generated = 0
    total = (
        len(TRAIN_VOICES) + len(VALIDATION_VOICES) + len(TEST_VOICES)
    ) * (len(POSITIVE_TEXTS) + len(NEGATIVE_TEXTS[:8])) + len(TRAIN_VOICES) * (
        len(NEGATIVE_TEXTS) - len(NEGATIVE_TEXTS[:8])
    )
    for split, voices in (
        ("train", TRAIN_VOICES),
        ("validation", VALIDATION_VOICES),
        ("test", TEST_VOICES),
    ):
        for voice_index, voice in enumerate(voices):
            for text_index, text in enumerate(POSITIVE_TEXTS):
                speed = speeds[(voice_index + text_index) % len(speeds)]
                wake_text = "Hey, Miranda." if text.startswith("Hey, Miranda") else "Hey Miranda."
                wake_duration = duration_for(voice, wake_text, speed)
                audio, sample_rate = tts.create(
                    text,
                    voice=voice,
                    speed=speed,
                    lang=language_for(voice),
                )
                for variant in range(3):
                    examples.append(
                        make_example(
                            audio, sample_rate, 1, split, rng, variant,
                            wake_duration=wake_duration,
                        )
                    )
                generated += 1
                if generated % 50 == 0:
                    print(f"Synthesized {generated}/{total} base clips", flush=True)
            negative_texts = NEGATIVE_TEXTS if split == "train" else NEGATIVE_TEXTS[:8]
            for text_index, text in enumerate(negative_texts):
                speed = speeds[(voice_index + text_index + 1) % len(speeds)]
                audio, sample_rate = tts.create(
                    text,
                    voice=voice,
                    speed=speed,
                    lang=language_for(voice),
                )
                for variant in range(2):
                    examples.append(
                        make_example(audio, sample_rate, 0, split, rng, variant)
                    )
                generated += 1
                if generated % 50 == 0:
                    print(f"Synthesized {generated}/{total} base clips", flush=True)
    return examples


def feature_windows(features, example):
    count = len(features)
    if count < WINDOW_FRAMES:
        return []
    if example.label:
        # The first 76-frame embedding spans 760 ms, so map phrase time back
        # to the batched feature index before selecting rolling classifier
        # windows at the phrase end and its first 160 ms of following speech.
        end_frame = min(
            count,
            max(
                WINDOW_FRAMES,
                int(
                    np.ceil(
                        (example.target_end - EMBEDDING_CONTEXT_SAMPLES)
                        / FRAME_SAMPLES
                    )
                )
                + 1,
            ),
        )
        return [
            features[max(0, end_frame - WINDOW_FRAMES + offset) : end_frame + offset]
            for offset in range(3)
            if end_frame + offset <= count
        ]
    return [
        features[start : start + WINDOW_FRAMES]
        for start in range(0, count - WINDOW_FRAMES + 1, 4)
    ]


def make_onnx(classifier):
    weights = classifier.coef_[0].astype(np.float32).reshape(1, WINDOW_FRAMES, 96)
    bias = classifier.intercept_.astype(np.float32)
    inputs = [helper.make_tensor_value_info("input", TensorProto.FLOAT, [None, WINDOW_FRAMES, 96])]
    outputs = [helper.make_tensor_value_info("hey_miranda", TensorProto.FLOAT, [None, 1])]
    nodes = [
        helper.make_node("Flatten", ["input"], ["flat"], axis=1),
        helper.make_node("Gemm", ["flat", "weights", "bias"], ["logits"], transB=1),
        helper.make_node("Sigmoid", ["logits"], ["hey_miranda"]),
    ]
    graph = helper.make_graph(
        nodes,
        "hey_miranda",
        inputs,
        outputs,
        initializer=[
            numpy_helper.from_array(weights.reshape(1, -1), "weights"),
            numpy_helper.from_array(bias, "bias"),
        ],
    )
    model = helper.make_model(
        graph,
        producer_name="M.I.R.A.N.D.A. experimental wake trainer",
        opset_imports=[helper.make_opsetid("", 13)],
    )
    model.ir_version = 8
    onnx.checker.check_model(model)
    return model


def score_clip(score_session, vad, features, samples, target_end=None):
    vad.reset_states()
    positive_deadline = (
        target_end + POSITIVE_EVALUATION_TAIL_SAMPLES
        if target_end is not None
        else None
    )
    windows = np.stack(
        [
            features[end - WINDOW_FRAMES : end]
            for end in range(WINDOW_FRAMES, len(features) + 1)
        ]
    )
    scores = score_session.run(None, {"input": windows.astype(np.float32)})[0].reshape(-1)
    frame_scores = {
        index + EMBEDDING_TO_AUDIO_FRAME_OFFSET: float(score)
        for index, score in enumerate(scores, start=WINDOW_FRAMES - 1)
    }
    scores = []
    recent_scores = []
    recent_speech = []
    for sequence, start in enumerate(
        range(0, len(samples) - FRAME_SAMPLES + 1, FRAME_SAMPLES)
    ):
        if positive_deadline is not None and start + FRAME_SAMPLES > positive_deadline:
            break
        frame = samples[start : start + FRAME_SAMPLES]
        speech_probability = float(vad.predict(frame, frame_size=VAD_FRAME_SAMPLES))
        score = frame_scores.get(sequence, 0.0)
        speech_active = speech_probability >= VAD_THRESHOLD
        recent_speech.append(speech_active)
        if len(recent_speech) > SPEECH_HISTORY_FRAMES:
            recent_speech.pop(0)
        if speech_active and not any(recent_speech[:-1]):
            recent_scores = []
        if any(recent_speech):
            recent_scores.append(score)
            if len(recent_scores) > SCORE_WINDOW_FRAMES:
                recent_scores.pop(0)
            if len(recent_scores) == SCORE_WINDOW_FRAMES:
                scores.append(
                    sorted(recent_scores)[SCORE_WINDOW_FRAMES - SCORE_HITS]
                )
        else:
            recent_scores = []
    return max(scores, default=0.0)


def main():
    random.seed(SEED)
    np.random.seed(SEED)
    if not KOKORO_MODEL.is_file() or not KOKORO_VOICES.is_file():
        raise FileNotFoundError("Run npm.cmd run setup:tts before training the wake model.")
    for name in ("embedding_model.onnx", "melspectrogram.onnx"):
        if not (FEATURES / name).is_file():
            raise FileNotFoundError("Run npm.cmd run setup:wake before training the wake model.")

    tts = Kokoro(str(KOKORO_MODEL), str(KOKORO_VOICES))
    examples = build_examples(tts)
    feature_extractor = AudioFeatures(
        melspec_model_path=str(FEATURES / "melspectrogram.onnx"),
        embedding_model_path=str(FEATURES / "embedding_model.onnx"),
        ncpu=4,
        inference_framework="onnx",
    )

    split_windows = {
        split: ([], []) for split in ("train", "validation", "test")
    }
    evaluation_features = {}
    for start in range(0, len(examples), 16):
        batch = examples[start : start + 16]
        embedded = feature_extractor.embed_clips(
            np.stack([example.samples for example in batch]),
            batch_size=16,
            ncpu=4,
        )
        for example, features in zip(batch, embedded):
            if example.split != "train":
                evaluation_features[id(example)] = features
            windows = feature_windows(features, example)
            x_values, y_values = split_windows[example.split]
            x_values.extend(windows)
            y_values.extend([example.label] * len(windows))
        print(f"Embedded {min(start + len(batch), len(examples))}/{len(examples)} clips", flush=True)

    x_train, y_train = split_windows["train"]
    classifier = LogisticRegression(
        C=0.2,
        class_weight={0: 1.5, 1: 1.0},
        max_iter=1000,
        random_state=SEED,
    )
    classifier.fit(np.asarray(x_train).reshape(len(x_train), -1), np.asarray(y_train))

    onnx_model = make_onnx(classifier)
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    # Do not replace a working model until its synthetic evaluation succeeds.
    staging_directory = Path(
        tempfile.mkdtemp(prefix=".wake-training-", dir=MODEL_PATH.parent)
    )
    atexit.register(shutil.rmtree, staging_directory, ignore_errors=True)
    staged_model_path = staging_directory / MODEL_PATH.name
    staged_manifest_path = staging_directory / MANIFEST_PATH.name
    onnx.save(onnx_model, staged_model_path)
    digest = hashlib.sha256(staged_model_path.read_bytes()).hexdigest()

    # Reuse batched shared feature-model outputs for holdout scoring. The
    # runtime smoke test separately exercises openWakeWord's streaming path.
    from openwakeword.vad import VAD

    session_options = ort.SessionOptions()
    session_options.inter_op_num_threads = 1
    session_options.intra_op_num_threads = 1
    score_session = ort.InferenceSession(
        str(staged_model_path),
        sess_options=session_options,
        providers=["CPUExecutionProvider"],
    )
    vad = VAD(model_path=str(FEATURES / "silero_vad.onnx"), n_threads=1)
    clip_scores = {"validation": [], "test": []}
    scored_examples = 0
    evaluation_total = sum(example.split != "train" for example in examples)
    for example in examples:
        if example.split != "train":
            clip_scores[example.split].append(
                (
                    example.label,
                    score_clip(
                        score_session,
                        vad,
                        evaluation_features[id(example)],
                        example.samples,
                        target_end=example.target_end if example.label else None,
                    ),
                )
            )
            scored_examples += 1
            if scored_examples % 50 == 0 or scored_examples == evaluation_total:
                print(
                    f"Evaluated {scored_examples}/{evaluation_total} validation/holdout clips",
                    flush=True,
                )
    del score_session, vad
    validation_negative_scores = [
        score for label, score in clip_scores["validation"] if label == 0
    ]
    validation_positive_scores = [
        score for label, score in clip_scores["validation"] if label == 1
    ]
    test_negative_scores = [score for label, score in clip_scores["test"] if label == 0]
    test_positive_scores = [score for label, score in clip_scores["test"] if label == 1]
    threshold = min(
        1.0,
        max(0.5, max(validation_negative_scores, default=0.0) + 1e-5),
    )
    validation_true_positives = sum(
        score >= threshold for score in validation_positive_scores
    )
    validation_false_positives = sum(
        score >= threshold for score in validation_negative_scores
    )
    true_positives = sum(score >= threshold for score in test_positive_scores)
    false_positives = sum(score >= threshold for score in test_negative_scores)

    # Store the selected threshold for the worker rather than using a library default.
    manifest = {
        "phrase": "Hey Miranda",
        "status": "experimental",
        "architecture": "openWakeWord Google speech embeddings + logistic classifier",
        "sample_rate_hz": SAMPLE_RATE,
        "input_frames": WINDOW_FRAMES,
        "feature_alignment": {
            "mel_context_samples": EMBEDDING_CONTEXT_SAMPLES,
            "audio_frame_samples": FRAME_SAMPLES,
            "embedding_to_audio_frame_offset": EMBEDDING_TO_AUDIO_FRAME_OFFSET,
        },
        "activation_gate": {
            "minimum_vad_probability": VAD_THRESHOLD,
            "vad_frame_samples": VAD_FRAME_SAMPLES,
            "speech_history_frames": SPEECH_HISTORY_FRAMES,
            "detector_frames": SCORE_WINDOW_FRAMES,
            "required_detector_hits": SCORE_HITS,
        },
        "threshold": threshold,
        "training_seed": SEED,
        "training_examples": {
            "clip_duration_seconds": CLIP_SAMPLES / SAMPLE_RATE,
            "leading_context_seconds": [2.1, 2.4],
            "positive_clips": sum(example.label == 1 and example.split == "train" for example in examples),
            "negative_clips": sum(example.label == 0 and example.split == "train" for example in examples),
            "validation_positive_clips": sum(example.label == 1 and example.split == "validation" for example in examples),
            "validation_negative_clips": sum(example.label == 0 and example.split == "validation" for example in examples),
            "held_out_positive_clips": sum(example.label == 1 and example.split == "test" for example in examples),
            "held_out_negative_clips": sum(example.label == 0 and example.split == "test" for example in examples),
            "positive_windows": sum(label == 1 for label in y_train),
            "negative_windows": sum(label == 0 for label in y_train),
        },
        "synthetic_validation": {
            "positive_clips": len(validation_positive_scores),
            "negative_clips": len(validation_negative_scores),
            "true_positives_at_threshold": validation_true_positives,
            "false_positives_at_threshold": validation_false_positives,
            "recall": (
                validation_true_positives / len(validation_positive_scores)
                if validation_positive_scores
                else 0
            ),
            "false_accept_rate": (
                validation_false_positives / len(validation_negative_scores)
                if validation_negative_scores
                else 0
            ),
            "threshold_selection": "Highest validation negative score plus 1e-5, with a 0.5 floor.",
        },
        "synthetic_holdout": {
            "positive_clips": len(test_positive_scores),
            "negative_clips": len(test_negative_scores),
            "true_positives_at_threshold": true_positives,
            "false_positives_at_threshold": false_positives,
            "recall": true_positives / len(test_positive_scores) if test_positive_scores else 0,
            "false_accept_rate": false_positives / len(test_negative_scores) if test_negative_scores else 0,
            "positive_scoring_window": (
                "Through 320 ms after the synthesized wake phrase end, allowing "
                "240 ms for the two-of-three-frame gate plus one 80 ms alignment frame."
            ),
            "feature_evaluation": (
                "Batched openWakeWord mel/embedding features; those models and the "
                "Silero score gate match runtime, but batched preprocessing can differ "
                "numerically from streaming."
            ),
            "limitation": "Kokoro-only synthetic speakers and phrase negatives; not an environmental false-activation rate.",
        },
        "model_sha256": digest,
        "provenance": {
            "wakeword_framework": "openWakeWord 0.6.0, Apache-2.0",
            "feature_models": "Google speech embedding / openWakeWord ONNX conversion, Apache-2.0",
            "positive_and_negative_audio": "Generated locally with the project Kokoro ONNX model; Kokoro-82M model card declares Apache-2.0.",
            "training_data_location": "Synthetic audio generated in memory and not retained.",
        },
    }
    staged_manifest_path.write_text(
        json.dumps(manifest, indent=2) + "\n",
        encoding="utf-8",
    )
    os.replace(staged_model_path, MODEL_PATH)
    os.replace(staged_manifest_path, MANIFEST_PATH)
    print(json.dumps(manifest, indent=2), flush=True)


if __name__ == "__main__":
    main()
