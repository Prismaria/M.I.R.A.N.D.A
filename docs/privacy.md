# Data handling and privacy

M.I.R.A.N.D.A. is a local desktop application, but a local interface does not guarantee that every provider is local. Check the selected endpoint and speech settings before sharing sensitive content.

## Where content goes

| Feature | Current behavior |
| --- | --- |
| Chat | The active conversation text is sent to the configured OpenAI-compatible chat endpoint. The default `http://127.0.0.1:1234/v1` address is a local LM Studio server; a user-configured endpoint may be remote. |
| Speech recognition | The default Whisper path runs locally. Windows desktop dictation is also processed through Windows. The recognized text is then handled like typed chat and sent to the selected chat endpoint. |
| Microphone and wake detection | Hold-to-talk captures the active utterance. When the experimental wake option is enabled, the wake detector runs locally and keeps a short rolling audio window in memory. Wake detection is off by default. |
| Speech synthesis | The current Kokoro and Chatterbox Nano paths run locally. The app does not send microphone audio to these local synthesizers. |
| Voice calibration | Calibration takes persist locally between launches and can be exported as WAV files with a manifest. They are evaluation recordings, not training uploads. Remove recordings you no longer need. |
| Model setup | Setup commands download packages and model files from their configured upstream sources. The large speech weights are not checked into this repository. |

## Storage and credentials

Conversation content is held for the current session; closing the app clears the conversation. Connection settings are saved locally. A chat API key entered in the connection sheet is held in memory for the current app session; do not put keys in project files or issue reports.

Calibration recordings are stored under Miranda's application data directory. The wake and speech setup scripts place their dependencies and model caches in local project or application-data directories as described by the scripts. The repository should not contain these local files.

## Network and provider choices

The app's default chat endpoint is local, but a compatible remote URL can be configured. When a remote endpoint is selected, it receives the conversation text supplied to it; Miranda cannot set that provider's data retention, training, or privacy policy. Use HTTPS for remote endpoints and review their terms.

Miranda application code does not currently add a usage-analytics service. Network access is used by the configured chat endpoint and by setup/download commands. This is not a claim about the behavior of Windows, LM Studio, Python package indexes, model hosts, or other software installed separately.

## Before sharing diagnostics

Review screenshots, logs, and issue descriptions for API keys, local usernames or paths, conversation content, and audio. Do not attach voice recordings to public issues unless you have deliberately checked and approved their contents.
