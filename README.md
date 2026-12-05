<p align="center">
  <img src="assets/miranda-banner.png" alt="M.I.R.A.N.D.A. — a voice-first desktop assistant" width="100%">
</p>

<h1 align="center">M.I.R.A.N.D.A.</h1>

<p align="center">
  <strong>Modular Intelligent Real-time Assistant for Navigating Diverse Activities</strong><br>
  A voice-first Windows desktop assistant with an instrument-like glass console.
</p>

<p align="center">
  <a href="https://github.com/Prismaria/miranda-desktop-assistant/actions/workflows/ci.yml"><img src="https://github.com/Prismaria/miranda-desktop-assistant/actions/workflows/ci.yml/badge.svg?branch=main" alt="Windows build"></a>
  <img src="https://img.shields.io/badge/version-0.18.0%20%7C%20unreleased-87d9d2" alt="Version 0.18.0, unreleased">
  <img src="https://img.shields.io/badge/platform-Windows-354c5b" alt="Windows">
  <img src="https://img.shields.io/badge/status-pre--release%20alpha-c28e58" alt="Pre-release alpha">
</p>

> **Status:** Public source repository, pre-release alpha. Version **0.18.0** is the starting source baseline; it has **not** been released or packaged. There is no installer or published GitHub release.

M.I.R.A.N.D.A. is built around a simple idea: an assistant should fit around your work, not pull you away from it. Its compact console uses a quiet optical status mark—interrupted arcs, a sight line, and a point of focus—instead of a decorative orb. The mark moves when the microphone or voice is actually active.

<p align="center">
  <img src="assets/glass-ui.png" alt="M.I.R.A.N.D.A. running in its compact glass interface" width="680">
</p>

## What works today

- Two Electron interfaces: the original split-aperture console and a compact, shaped glass panel.
- Typed turns and on-panel hold-to-talk, with streamed captions, a session transcript, stop, and replay controls.
- LM Studio by default, plus configurable OpenAI-compatible chat endpoints.
- Local CPU speech recognition with Whisper, or Windows desktop dictation.
- Local Kokoro speech, with optional Chatterbox Nano warm-up and Kokoro fallback.
- Microphone and voice calibration, with local recordings and WAV export.
- Optional **“Hey Miranda”** wake detection. It is experimental, off by default, and has not passed real-room evaluation.

This is an actively evolving source project, not a general-purpose released assistant. Timers, reminders, persistent memory, desktop automation, web search, calendar access, and the in-app coding harness are product direction—not current features. The [product requirements document](PRD.md) distinguishes existing behavior from future plans.

## Run from source

**Current target:** Windows 10/11 x64, Node.js 22.12 or newer, and Python 3.10 or newer. Chatterbox Nano setup requires Python 3.11. This project has no packaged installer.

1. Install [LM Studio](https://lmstudio.ai/) (or use another OpenAI-compatible chat server), load a chat model, and start its local server. The default endpoint is `http://127.0.0.1:1234/v1`.
2. From the project folder, install the JavaScript dependencies and local voice/speech models:

   ```powershell
   npm.cmd ci
   npm.cmd run setup:tts
   npm.cmd run setup:stt
   ```

   Model weights are downloaded during setup and are intentionally not stored in this repository.
3. Start the interface you want:

   ```powershell
   npm.cmd start       # Standard console
   npm.cmd run glass   # Compact glass console
   ```

4. Open **Connections & voice**, discover available models, choose one, and save. API keys entered for a chat endpoint are held in memory for that app session.

### Optional local voice features

```powershell
npm.cmd run setup:chatterbox       # Expressive Nano voice; Python 3.11
npm.cmd run setup:chatterbox-gpu   # Optional AMD DirectML path; after Nano setup
```

For the experimental wake detector, install the dependencies, train the project-specific phrase model, and run its smoke test:

```powershell
npm.cmd run setup:wake
npm.cmd run train:wake
npm.cmd run test:wake
```

See [wake detection](docs/wake-word.md), [speech recognition](docs/speech-recognition.md), and the [code map](#project-map) before changing the audio pipeline.

## Using the console

- **Speak:** Hold **Hold to talk**, speak, then release. The space bar works while the panel is focused and the text field is inactive.
- **Type:** Enter a message and press Enter. Typed turns are silent; **Play reply** speaks the last completed answer.
- **Stop:** Press **Stop** or Esc to cancel the current turn or playback.
- **Read:** The caption streams the current reply; **Transcript** contains completed turns in the current session.
- **Glass appearance:** In glass mode, **Connections & voice** offers Acrylic, Soft blur, or Off. Windows transparency effects affect the native desktop blur.
- **Calibration:** Open **Voice calibration** from the panel. Record and listen to takes, then export local WAVs and their manifest. Calibration audio is for evaluation; it is not sent to the chat model or used to train a model.

## Data and privacy

The default voice path runs locally. The selected chat endpoint receives the active conversation text; if that endpoint is remote, the text leaves the PC. Local speech-recognition audio is processed on the PC, and the opt-in wake detector runs locally. Calibration recordings persist locally until removed. Setup commands fetch software and model files from their upstream sources.

Read [Data handling](docs/privacy.md) before connecting a remote endpoint or sharing calibration recordings. Do not post API keys, personal transcripts, or microphone recordings in public issues.

## Project map

| Path | Responsibility |
| --- | --- |
| `ui/` | TypeScript console, glass interface, calibration UI, and audio interaction |
| `desktop/` | Electron windows, preload bridge, and speech-worker lifecycle |
| `backend/` | Python chat, speech, voice, and wake workers |
| `scripts/` | Windows setup, test, and audition commands |
| `docs/` | Feature notes, privacy, model provenance, and architecture direction |
| `models/wake/` | Small project-trained wake classifier and its provenance manifest |
| `PRD.md` | Product scope, current gaps, technical direction, and roadmap |

## Development checks

```powershell
npm.cmd run check
npm.cmd run build
python -m compileall -q backend scripts
```

The GitHub Actions workflow runs these source checks on Windows. Speech and wake integration tests need their separately downloaded model assets and are not part of the source-only CI job.

## Repository notes

- **License:** No license has been granted. The source is public to view, but reuse, modification, and redistribution are not authorized.
- **Releases:** None yet. The `0.18.0` version is unreleased; no tag or GitHub Release has been created.
- **Contributions:** This is a personally maintained project. See [Contributing](CONTRIBUTING.md) before investing in a change; outside contributions and support are not guaranteed.
- **Third-party assets:** Downloaded speech model weights are not committed. See [third-party notices](docs/THIRD_PARTY_NOTICES.md) and the [wake model provenance](docs/wake-word.md).

## Further reading

- [Product requirements and roadmap](PRD.md)
- [Privacy and data handling](docs/privacy.md)
- [Speech recognition](docs/speech-recognition.md)
- [Wake detection and evaluation limits](docs/wake-word.md)
- [Built-in coding harness direction](docs/BUILT_IN_CODING_HARNESS_DESIGN.md)
- [Release preparation](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)
- [Support](SUPPORT.md)
