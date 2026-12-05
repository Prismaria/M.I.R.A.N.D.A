"""Shared Kokoro ONNX session setup for Miranda's speech workers."""
import onnxruntime as ort
from kokoro_onnx import Kokoro
from kokoro_onnx.session import resolve_providers

# On the Ryzen 9 5900X, four threads beat ONNX Runtime's default in the
# greeting benchmark (0.735s vs 0.772s) and the longer reply (2.528s vs
# 2.634s), while leaving more CPU capacity for concurrent app/Nano work.
KOKORO_INTRA_OP_THREADS = 4


def create_kokoro(model_path, voices_path):
    options = ort.SessionOptions()
    options.intra_op_num_threads = KOKORO_INTRA_OP_THREADS
    session = ort.InferenceSession(
        model_path,
        sess_options=options,
        providers=resolve_providers(),
    )
    return Kokoro.from_session(session, voices_path)
