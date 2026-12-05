# Third-party components and model assets

This repository does not bundle the large Kokoro, Whisper, or Chatterbox speech weights. Setup scripts download them from their upstream sources. Their names and sources are listed here to make the software and model boundaries visible; review the current upstream terms before using or redistributing downloaded assets.

## Runtime dependencies

- JavaScript dependencies and their resolved versions are recorded in `package-lock.json`. Package metadata there identifies licenses where supplied by the package.
- Python dependencies are pinned in `backend/*-requirements.txt`; each upstream project distributes its own license and notices.
- Electron, Windows, LM Studio, and optional speech providers are separate components and retain their own terms.

## Model and feature assets

- **Kokoro-82M:** The ONNX model and voice pack are fetched by `backend/download_tts_model.py` from the `kokoro-onnx` model-files release. The upstream Kokoro model card declares Apache-2.0; check that card and the selected asset's terms before redistribution.
- **Whisper `base.en`:** The local speech-recognition setup downloads the model through the pinned `faster-whisper` stack. The model is not stored in this repository.
- **Chatterbox Nano:** Optional setup fetches the upstream Chatterbox runtime/model. The model is not stored in this repository; consult the upstream model and code terms before using or redistributing it.
- **Wake detector:** The small `models/wake/hey_miranda.onnx` classifier is project-trained. Its feature assets are downloaded separately. Framework, feature-model, VAD, training-source, hash, and evaluation details are documented in [wake detection](wake-word.md).
- **Generated banner:** `assets/miranda-banner.svg` is original project artwork.

Mentioning a component here does not grant rights to that component or its downloaded weights. The M.I.R.A.N.D.A. source itself currently has no license; see the repository notice in `README.md`.
