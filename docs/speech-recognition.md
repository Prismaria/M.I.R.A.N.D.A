# Speech recognition

Miranda's default English recognizer is a local `faster-whisper` worker using
the CPU `int8` path. It loads the model on the first spoken turn, keeps it
resident for later turns, and does not send microphone audio to the chat
server. In **Connections & voice → Speech recognition**, users can select
Windows desktop dictation instead.

## Setup and tests

```powershell
npm.cmd run setup:stt
npm.cmd run test:stt
```

Setup creates an isolated environment under
`%LOCALAPPDATA%\MIRANDA\speech`, installs the pinned faster-whisper runtime,
and downloads the English `base.en` CTranslate2 model. The model is pinned to
`Systran/faster-whisper-base.en` revision
`3d3d5dee26484f91867d81cb899cfcf72b96be6c`; its `model.bin` SHA-256 is
`2a166925539a16005f14ff328359f9b9adb9dc4fb631bb3b227526862e93e2ef`.
The downloader verifies the model size and hash before reporting setup
complete. Model files and the Python environment remain outside the project
folder.

`npm.cmd run benchmark:stt` downloads both pinned benchmark models and compares
Windows SAPI with `base.en` and `small.en`. It synthesizes a held-out set of 16
English commands with Kokoro Heart and Emma voices, then tests each clean and
with added synthetic white noise at 15 dB SNR. The benchmark reports word error
rate (word edit distance divided by reference word count), exact-utterance
count, model load time, and mean transcription time. Temporary WAVs are
deleted after the run.

## Initial benchmark

On the reference PC (Ryzen 9 5900X, Windows 10), the local synthetic run
reported:

| Recognizer | Clean WER | Clean exact | 15 dB noise WER | Noise exact | Mean sec (clean / noise) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows SAPI | 63.4% | 1/16 | 98.6% | 0/16 | 0.68 / 0.86* |
| Whisper `base.en` | 15.9% | 7/16 | 18.6% | 6/16 | 0.49 / 0.50 |
| Whisper `small.en` | 18.6% | 7/16 | 20.7% | 5/16 | 1.42 / 1.42 |

The Whisper model load was 0.46 s for `base.en` and 0.88 s for `small.en`;
subsequent inferences reused the loaded model. *SAPI time includes launching its
PowerShell recognizer for each clip, as Miranda does today. Whisper times are
warm inference only, with load time shown separately. `base.en` was selected
because it performed best on this generated set while also being the smaller,
faster model.

These figures are an engineering comparison, not a claim about live speech
accuracy. The test has only 16 generated utterances per condition, two
synthetic voices, and artificial white noise—not the user's voice, microphone,
room, background conversation, or game/video audio. `small.en` is also available
to the benchmark but is not the installed default. A live-microphone comparison
is still needed to know whether the improvement carries over to Miranda's
actual use.

## Runtime behavior

The microphone capture remains mono 16 kHz PCM. Whisper uses English
transcription, beam search (`beam_size=5`), and its bundled Silero VAD to trim
long silence. A single persistent worker avoids reloading the model each turn.
Wake detection, wake pre-roll, and the audio capture chain are unchanged.

Whisper, CTranslate2, and the converted model are used under their respective
MIT licenses. The optional Windows backend remains implemented by
`backend/speech.ps1` using the installed English SAPI recognizer.
