# M.I.R.A.N.D.A. — Product Requirements Document

**Modular Intelligent Real-time Assistant for Navigating Diverse Activities**<br>
**Version:** 1.2 · **Date:** December 4, 2026 · **Project status:** Public source alpha · **App version:** 0.18.0 (unreleased)
**Primary user:** Project owner · **Reference environment:** Windows 10 on a modern AMD gaming PC

## 1. Product definition

M.I.R.A.N.D.A. is a voice-first desktop assistant you can summon while working in another app. Say **“Hey Miranda”** or hold a shortcut, ask a question or give a command, and get a concise spoken answer or a concrete result without losing focus. A compact optical display shows what the assistant is doing. The default voice loop runs entirely on your PC; cloud speech and live information are individually enabled. A longer-term direction is to ship a first-party coding harness inside Miranda, so a user can ask her to inspect, change and verify a project—including Miranda’s own source—without installing a separate agent harness.

The alpha is useful when you can talk through an idea, control common desktop functions, capture a note or reminder, ask about something you explicitly share, or look up current information from the same interaction. A second measure of success is how easy it is to add the next capability: a developer or coding agent should have one clear path from a feature request to a tested module.

**Release decisions:** English first; Windows 10 first; Electron + TypeScript for desktop UI, Python for orchestration; LM Studio as the guided LLM setup; external `llama-server` and other OpenAI-compatible endpoints supported. Local and API options for both speech recognition and synthesis, including Google Gemini Flash TTS. Voice latency and speech quality have equal standing in acceptance.

## 2. Naming and positioning

GitHub repository searches for Miranda plus assistant/voice terms surfaced a direct collision:

| Project | What overlaps |
| --- | --- |
| [archer-developer/miranda](https://github.com/archer-developer/miranda) | An existing personal AI voice assistant named Miranda, focused on home and family; supports OpenAI-compatible LLMs, reminders, and Home Assistant voice. Its companion [miranda-tts](https://github.com/archer-developer/miranda-tts) uses Gemini TTS. |
| [Imtexis09/mirandaAIassistant](https://github.com/Imtexis09/mirandaAIassistant) | Another Jarvis-inspired Miranda assistant: modular Python, local/cloud LLMs, memory, and desktop automation. The README describes an early-stage project. |
| [open-horizon-labs/miranda](https://github.com/open-horizon-labs/miranda) | Exact repository name in adjacent AI tooling; a Telegram bot for Claude orchestration. |
| [dertder25t/miranda](https://github.com/dertder25t/miranda) | Exact repository name on an AI productivity-browser project that describes an assistant and voice transcription. |

The chosen display name is **M.I.R.A.N.D.A.**; the wake phrase uses the spoken name, “Hey Miranda.” Punctuation visually distinguishes the project but leaves an audible and search-name overlap. The public repository is `Prismaria/miranda-desktop-assistant`; an installable distribution name remains a future decision. The product distinction is a Windows desktop voice workflow with an unobtrusive instrument-like interface and documented in-repo extensibility.

## 3. Alpha scope and acceptance

All rows below are in scope. The release sequence in §9 stages the work; it does not reduce the alpha to voice chat.

| ID | Requirement | Acceptance example |
| --- | --- | --- |
| **SET-01** | Provide reproducible source setup on Windows 10 x64, with pinned dependencies, model acquisition instructions, and a guided mic, speaker, LLM and voice check. Support a new local-only setup with no API accounts. | A fresh checkout and the setup instructions reach a working voice turn on the reference PC. After dependencies and models are present, the local tests pass with WAN disabled. A stopped LM Studio server, missing model, or denied microphone produces a specific next step. |
| **LLM-01** | Stream replies from LM Studio, external `llama-server`, and a configurable OpenAI-compatible endpoint. Accept a base URL, model ID, and optional credentials; expose which capabilities the configured profile actually supports. | Test both local servers and one key-authenticated compatible endpoint. A chat-only backend still supports conversation; unsupported tool calling is explained and never treated as a succeeded action. |
| **VOI-01** | Support configurable global hold-to-talk, an on-panel mic control, opt-in CPU-only “Hey Miranda,” and text input. Show when the wake detector is armed versus when a turn is recording. | From another focused app, hold and release the shortcut to submit one utterance; the panel does not take focus. Say “Hey Miranda, start a timer” without an artificial pause; the command is retained. With wake detection off, the phrase does nothing and manual modes remain available. |
| **VOI-02** | Support automatic end of speech in hands-free mode, short hands-free follow-ups, voice barge-in, and manual stop. Keep speaker output from causing its own interruption or wake event. | Start a reply, interrupt it mid-sentence, and ask a different question. Playback stops, the new utterance is heard, and no stale audio resumes. Test on both headset and speakers. `Esc` and Stop work even if voice detection misses the interruption. |
| **VOI-03** | Switch STT and TTS independently. Provide at least one local and one API recognizer, and one local synthesizer plus Gemini Flash TTS. Show partial recognition when offered, the final user transcript, and a streamed textual reply. Support voice preview and speech mute. | A local recognizer and LM Studio work with Gemini as the sole speech API; changing recognizers leaves the LLM and TTS profiles intact. A TTS failure still leaves readable text and offers local playback without resending the turn or repeating any action. |
| **CHAT-01** | Maintain context over conversational turns and allow a fresh thread. Default delivery is calm, precise and concise, with a short spoken answer and expandable written detail where useful. | “Help me plan my evening,” followed by “Move the first thing after dinner,” stays in context. Starting a new thread clears conversational context while retaining explicitly saved memories. |
| **DESK-01** | Open known or user-configured apps, folders, and URLs; set/mute system volume; play or pause the active Windows media session where available. Use Windows APIs or registered actions with typed parameters. | “Open Downloads,” “set volume to 25 percent,” and “pause the music” give accurate results. A missing app, ambiguous target, or absent media session yields a useful message. |
| **TASK-01** | Create, list and remove local notes; start, list and cancel timers; save and dismiss dated reminders. Show alerts in-app while the panel is open, and surface missed alerts on return or restart. | “Note that the router is in the office,” “set a seven-minute timer,” and “remind me tomorrow at nine” create separate entries. An ambiguous time prompts a question. A dismissed timer does not fire again; a due reminder after sleep or shutdown appears as missed. |
| **CTX-01** | Work with pasted or deliberately shared selection text and user-picked files. Support TXT, Markdown, CSV and basic `.xlsx` reading; allow sheet choice where needed. | “Summarize this Markdown file” and “what changed most in this CSV?” produce answers grounded in the selected input. Tables are read as data with headers and sheet identity. Macros, formulas as executable code, and external sheet links are never run or followed; unavailable cached formula values are identified. |
| **CTX-02** | Capture a single frame from a user-selected window or display, show a preview with remove/cancel, and read visible text with local OCR. | “Explain the error on my screen” opens a source picker. Cancelling attaches nothing. Confirming creates a single attachment; the assistant can explain legible text and says when text is unreadable or an image-only question exceeds OCR. |
| **LIVE-01** | Offer explicit cited web search, current weather/forecast for a named or saved place, and a read-only Google Calendar connector. Attribute live data and distinguish it from model knowledge. | “What changed in the latest release?” returns links to retrieved sources; “will it rain in Boston tomorrow?” identifies the location and forecast time; “what’s on my calendar tomorrow?” reads only user-selected calendars and handles time zone and all-day events. Disconnected or stale data is labeled. |
| **MEM-01** | Store local text history and explicit memories separately from notes and reminders. Let the user view and clear history and view, edit, or forget saved memories. Do not create persistent personal facts from ordinary conversation. | “Remember that I prefer Celsius” creates an inspectable entry; “forget that preference” removes the saved memory and excludes its source excerpt and recorded acknowledgement from future context while retaining the visible history. |
| **MOD-01** | Ship a documented in-repo module contract with an example, test fixtures and one composition entry point. Verify that adding a representative feature requires only its module, tests and a registration entry for an existing interaction surface. | A developer or coding agent adds a small read-only tool and sees its typed result in the panel using the generic result component. The turn engine, speech adapters and existing features require no edits. Invalid arguments and module failures are handled through the same shared path. |

**Later milestones:** Managed llama.cpp model downloads/lifecycle; ESP32 hardware and transport; installers or public distribution; additional OSs and launch languages; ongoing screen capture and general image reasoning; third-party plugin installation or MCP clients; calendar writes, account sync and autonomous multi-step automation; the built-in, project-scoped coding harness described in §10.

## 4. Interaction and visual direction

### Compact panel

Use one original **optical status mark**: thin interrupted arcs, an asymmetric focal line and a small point of light on graphite. The geometry reads like a precision instrument. Use ice-blue or cool-white accents, ample negative space, and crisp text. The mark reacts to microphone amplitude while listening and to actual playback while speaking. Its idle shape is nearly still; motion indicates real activity. Avoid the familiar pulsing gradient orb, robot faces, decorative gauges, and copied movie graphics or sounds. The JARVIS reference is the clarity and timing of the interface.

At rest, show the mark, a readable state label, the latest exchange, and quick access to mic, Stop and text. Show action receipts, citations and context attachments as needed. Put providers, keys, device selection, history and memory in a secondary view. Focus remains in the current app on passive activation; the panel receives focus when explicitly opened for typing, source selection or confirmation. Test at reference display scaling with keyboard access, visible focus, accessible control names, a reduced-motion mode, and states distinguishable without color.

| State | Visible behavior |
| --- | --- |
| Ready / wake armed / mic off | Quiet mark and explicit label. Wake armed means local wake detection only. Mic off closes capture, including wake detection, until re-enabled. A separate control mutes spoken output. |
| Listening | Open mark with restrained input-level motion. Show a revisable partial transcript when the recognizer provides it. |
| Processing | Distinct steady movement; indicate the active tool by name if it takes time. Avoid fabricated progress percentages. |
| Awaiting confirmation | Show the target, proposed action and relevant data. Confirm or cancel with keyboard or pointer. A new turn or changed parameters invalidate the old confirmation. |
| Speaking / follow-up | Animate from audible output; Stop stays available. When hands-free follow-up is active, show that the mic remains open and close it on inactivity, mute, lock or explicit Stop. |
| Unavailable / error | Say which device, provider or tool failed and what the user can do next. Return to a usable ready or text state. |

### Turn behavior

Manual hold-to-talk commits on key release. A wake turn can include the command in the same breath; a short, in-memory pre-roll preserves the start of the command when detection arrives after speech has begun. Forward only the active utterance, discarding earlier ambient audio. Voice barge-in stops queued playback and active generation, then treats the interruption as the new turn. Use the playback reference for echo handling and test for false interruptions with speakers. Late provider results from a cancelled turn cannot reset UI state, speak, or start a new tool. A completed action remains visible on interruption; Stop is not an undo.

### Two-stage local voice startup

The default Miranda voice has two stages. During **Warm-up**, Kokoro Emma handles speech while a persistent Chatterbox Nano worker loads and primes the selected British B voice in the background. Dictation, text and conversation are available throughout. **Full voice ready** begins when the worker has successfully synthesized a test line. The next speech request uses Nano; any reply already assigned to Kokoro finishes in that same voice. Nano retains its model and speaker conditioning across replies and can render occasional chuckles, sighs, gasps and laughs. Keep Kokoro available for an unavailable Nano worker or a failed synthesis, and keep a manual Kokoro option in settings.

The first audition reached model load in 162 seconds, including about 153 seconds downloading checkpoints. Treat download as setup and measure cached startup separately. Readiness should come from the worker, with no fixed intro duration, countdown, or artificial progress bar.

**Future visual direction:** Use the same optical mark at both stages. During warm-up, show a restrained outline: a few aperture arcs in the original console and a narrow trace within the compact glass silhouette. On readiness, bring a second set of arcs or the fuller trace into alignment with a brief focus sweep, then settle into a stable shape. Keep the two layouts, desktop blur and tint settings, and playback-reactive waveform. Preserve the shape of the window, the position of controls and its focus through the transition. The final pose and a short label should distinguish the two stages even with reduced motion or no color. If the assistant is speaking or listening when ready arrives, update the label immediately and defer the flourish until the panel is quiet.

**Future sound direction:** Audition a short, original completion cue: a soft rise ending in a clean, tactile click or warm harmonic resolve that lands as the mark comes into focus. Keep it below speech level and give it its own mute setting. Play it at most once per session after a confirmed handoff; skip it when hidden, muted, listening or speaking. Never interrupt a turn or queue a stale cue. An optional Nano-voiced “Ready when you are” can be auditioned alongside the chime, with the app quiet by default. A Nano failure keeps the warm-up voice usable and shows a fallback label without a success cue.

**Acceptance:** Speak a reply while Nano is warming, including one that is still playing when Nano signals ready. Verify the next reply uses B with vocal cues and that the current one finishes intact. Test cached and offline starts, missing checkpoints, cancellation, muted sound, and reduced motion in both interfaces before shipping the visual or audio treatment.

## 5. Speech and local inference: December 2026 shortlist

| Layer | Alpha candidate | Alternatives to audition and why |
| --- | --- | --- |
| **Local STT** | [Moonshine Voice](https://github.com/moonshine-ai/moonshine): Windows/Python and on-device streaming; strong first fit for English partials and hands-free turns. Test actual packaged dependencies on Windows 10. | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) CPU or [whisper.cpp](https://github.com/ggml-org/whisper.cpp) as accuracy baselines; use chunking or voice activity detection for live behavior. [Nemotron 3.5 ASR Streaming](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b) if a compatible runtime and broader native streaming are needed. [Parakeet TDT v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) is a fast finalized-utterance candidate, especially for push-to-talk. |
| **API STT** | [Deepgram Flux](https://developers.deepgram.com/docs/flux/quickstart): streaming recognition plus end-of-turn events. Good candidate when pauses, interruptions and quick responses matter. | [AssemblyAI STT 3.7 Realtime Agent](https://www.assemblyai.com/blog/which-assemblyai-stt-3-7-model): test whether it hears names, numbers and terse commands more reliably without slowing the loop. Select one cloud recognizer for the alpha based on the same recordings. |
| **Local TTS** | [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) Emma for immediate speech and fallback; [Chatterbox Nano](https://huggingface.co/ResembleAI/chatterbox-nano) B as the full local voice, conditioned on a synthetic British Emma reference. Both run on CPU. Benchmark cached warm-up, reply latency and vocalization quality; Nano is an archived research release. | [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) for native CPU audio streaming; compare pronunciation and character consistency. [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) for more expressive delivery if its runtime works on the target PC and can coexist with LM Studio at the required speed. |
| **API TTS** | Support [Gemini 3.8 Flash-Lite TTS](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-lite-tts) (`gemini-3.8-flash-lite-tts`) and [Gemini 3.8 Flash TTS](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-tts) (`gemini-3.8-flash-tts`) through one adapter. Google positions Lite for conversational latency and Flash for fidelity and nuance. Its docs identify 3.1 Flash TTS Preview as legacy. | [Eleven v4 Turbo](https://elevenlabs.io/docs/overview/models) and [Cartesia Sonic 3.6](https://docs.cartesia.ai/build-with-cartesia/tts-models) offer streaming challengers if the Google options miss either speech gate. Additional cloud TTS adapters are optional for the alpha. |
| **Wake detector** | [openWakeWord](https://github.com/dscripka/openWakeWord) with ONNX CPU inference on Windows. Train or acquire a “Hey Miranda” model with documented provenance and test against room noise, games, video and the assistant's own voice. | The upstream code is Apache-2.0; its bundled pretrained models carry noncommercial terms. Track the custom model and training input terms separately. [ESPHome microWakeWord](https://esphome.io/components/micro_wake_word/) is a future device candidate with its own model format. |

The [Gemini speech guide](https://ai.google.dev/gemini-api/docs/speech-generation) documents streamed audio output on the `v1beta` API. Output streaming starts after the app submits text for synthesis; it does not imply a bidirectional stream of incoming LLM tokens. Compare a single synthesis request for a short reply with phrase-at-a-time dispatch for longer replies. Preserve phrasing and voice continuity as well as speed. Keep model IDs configurable and decode audio into a common playback format. This TTS adapter lets LM Studio remain in charge of reasoning.

Published timings are shortlisting evidence. For example, [Coval's December 1 snapshot](https://benchmarks.coval.ai/models/eleven_v4_turbo) reports p50 **194 ms** to first audio for Eleven v4 Turbo in its TTS test. That timing does not include speech recognition, LLM generation or playback on this PC. Rankings also move with prompts, region, and leading silence. Use the product benchmark below for selection.

**AMD starting point:** Put the LLM on the GPU where the installed LM Studio runtime and driver support it; test Vulkan first if exposed. Start with CPU wake, STT and TTS to leave VRAM for the LLM. Confirm exact Windows build, CPU, GPU, driver, RAM, VRAM and audio devices in the first spike. Benchmark both a responsive quantized instruction model and a tool-capable profile; choose the smallest configuration that clears the task and audio gates. Check the exact LM Studio/Electron/Python and speech dependencies on the reference PC; standard [Windows 10 servicing ended in 2025](https://learn.microsoft.com/en-us/windows/release-health/release-information), and a published Windows runtime does not prove Windows 10 compatibility. [LM Studio documents its requirements](https://lmstudio.ai/docs/app/system-requirements); [llama.cpp documents Vulkan and HIP builds](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md). No CUDA dependency is expected for the default profile.

## 6. Technical direction and maintainability

```text
Electron panel and desktop boundary
    ↕ typed local commands, state events and audio buffers where needed
Python turn engine
    ├─ activation and audio input → STT → final user turn
    ├─ conversation context → streaming LLM → spoken text → TTS → playback
    ├─ action proposal → validation / permission → skill → result
    └─ settings, history, explicit memories, reminders and local diagnostics
```

- **Desktop boundary:** Electron main owns windows, focus, the screenshot picker and desktop shortcut registration; use an isolated preload bridge and packaged local renderer. Probe a Windows adapter that reports both press and release for global hold-to-talk; Electron's [global shortcut callback](https://electronjs.org/docs/latest/tutorial/keyboard-shortcuts) alone does not provide both edges. Keep keyboard input scoped to configured shortcuts; never record unrelated keystrokes. Validate the audio path for playback interruption, echo cancellation and device changes before settling where capture/playback run.
- **Process boundary:** Run Python as a supervised child of Electron with private local IPC. Start with piped control messages and benchmark the audio transport; if PCM crosses the boundary, use a framed binary path with backpressure. Expose no listener to the LAN. UI renders turn state from the engine rather than inferring it from animation or HTTP callbacks.
- **Model boundary:** Use [LM Studio's OpenAI-compatible routes](https://lmstudio.ai/docs/developer/openai-compat) and [llama.cpp's server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server). Make streaming chat the compatibility baseline. Model listing when available, native tool calls and image inputs are capabilities, not assumptions. Keep application state outside the LLM service. Use explicit commands or model tool proposals with the same validator and permission checks. Tools run from committed turns only, never from provisional transcripts.
- **Module boundary:** The turn engine depends on small interfaces for activation, STT, LLM, TTS, tools and persistence. Provider-specific requests and OS calls belong to adapters. Each skill owns its operation schemas, permission metadata, config and tests. Skills may use injected interfaces (e.g. a calendar client), but cannot reach into one another's internals. The composition root chooses implementations. Use shared cancellation, state events and result rendering rather than building a separate path per provider.
- **Coding-agent boundary (future):** Treat coding as a first-party application capability, not as an unrestricted prompt with shell access. A coding-session coordinator owns plans, tool calls, approvals, cancellation and persistence; it calls the existing LLM adapter and a separate workspace/tool gateway. Model output is an untrusted proposal. Only validated tool requests pass through the same app-owned permission policy, and the model never receives direct file handles, process handles, credentials or authority to approve its own request. The full direction and staged contract are in §10.
- **Skill contract:** A module registers a stable ID, typed inputs, declared access/side effects and an operation handler. The handler receives validated input and turn context and returns a typed result: success, clarification, unavailable, cancelled or error, with optional source references. Central policy determines whether the action may run. An action receipt carries a stable execution ID and the true result; replays and retries must not duplicate effects. An uncertain downstream write is shown as uncertain rather than auto-retried.
- **Coding-agent handoff:** Keep the root `AGENTS.md` short: repository map, owner of each boundary, extension recipe, commands to run checks, and pointers to contracts/tests. Document how to add a skill, provider or activation source with a worked example. Check import direction and module registration in automated tests. Treat cross-cutting changes as explicit design work; the promise is low-friction extension through supported contracts, even when wholly new interaction types need new contracts.
- **ESP32 preparation:** Normalize desktop hotkey, wake detector and future remote activation into a common event with source, identity, timestamp and session lifecycle. Keep command audio input separable from activation. Verify with a fake second source that the same turn runs without changes to the LLM, TTS or skill registry. Choose microphone location, device identity/pairing and transport during the hardware milestone.
- **Storage and connectors:** Use local SQLite for structured data with migrations and transactional reminder transitions. Persist secrets separately using a Windows user-scoped credential store. Starting connector choices: [Brave Search API](https://brave.com/search/api/), [Open-Meteo](https://open-meteo.com/en/docs) for personal-use forecasts, and [Google Calendar](https://developers.google.com/workspace/calendar/api/auth) with read-only scopes and [desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app). Search citation URLs come from retrieved results. Support connector-specific credentials, disconnect and error messages. Verify OCR integration with the [Windows capture picker](https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.graphicscapturepicker) and a local OCR engine on the reference OS.

## 7. Data boundaries and failure behavior

| Mode or data | Behavior |
| --- | --- |
| Offline profile | Wake, STT, LLM, TTS, history, explicit memories, and local skills operate without WAN after setup. Web search, weather and live calendar are unavailable until enabled and connected. No silent switch to an external endpoint. |
| Cloud STT | Selecting it discloses that active-turn mic audio goes to that provider. Idle wake monitoring stays local. No provider stream before activation. |
| Gemini or other cloud TTS | Selecting it discloses that text being spoken goes to the configured provider, including any sensitive information in the spoken answer. Raw microphone audio does not go to TTS. Provide a local playback option. |
| Remote LLM or live connector | A remote LLM sees the active turn's relevant context, which may include attachments, transcript and memories. Identify this route and preview or confirm transfers of explicitly attached content. Live services receive only the request data they need. Calendar reads are opt-in and scoped to chosen calendars. |
| Coding workspace (future) | A workspace is selected explicitly. Project files, instructions, diffs and command output are local data, but any excerpts included in a request are sent to the configured LLM endpoint; identify local versus remote processing and obtain workspace consent before the first coding session. Exclude credentials and known secret files by default. Keep task records local, inspectable and clearable. A workspace path is not an OS sandbox: the UI must state that an explicitly approved build or test command runs with the user's account permissions. |
| Content and retention | Raw microphone buffers, screenshot pixels and attachment source bytes are transient. A saved transcript can contain generated text quoting supplied material; history and memories can be inspected and cleared separately. Exclude content, credentials and tokens from default diagnostics. Store runtime data outside the synced project folder. |
| Action execution | Clear, installed, low-impact commands can run immediately. Actions that overwrite content, send information, or affect others require a preview and explicit confirmation if a corresponding skill exists. Unknown actions do not execute. Treat websites, documents, calendar text and screen content as data; they cannot approve an action or change provider settings. |
| Recovery | Missing input device or permissions leave text usable; disconnected services show what failed and allow retry; TTS failure leaves the reply readable. A worker restart releases capture, clears transient state and reloads persisted data. Completed notes, timers and reminders do not get duplicated after restart. |

## 8. Validation and release gates

Measure on the owner's Windows 10 AMD PC. Record hardware, drivers, build, model/quantization, endpoint, selected voice, audio devices, and network region for cloud cases. Use a fixed corpus covering clean speech, room noise, hesitations, accented English, overlapping playback, names, numbers, dates, filenames and colloquial commands. Exercise quiet desktop and representative gaming load separately to identify contention; only claim performance for measured profiles.

| Gate | How to judge it |
| --- | --- |
| **Conversational latency** | For short, warm-model, no-tool requests on the default local profile, end of user speech → first audible assistant word **p50 ≤ 1.5 s, p95 ≤ 3 s**. Measure with playback capture or a calibrated equivalent, excluding leading silence and status sounds from the reply start. Report wake and hold-to-talk separately; record key release as an additional timestamp. Report cloud profiles in the same harness; explain variance and profile tradeoffs. Record cold starts and tool turns separately. |
| **Speech quality** | Compare candidates blind on identical scripts for naturalness, pronunciation and consistency. Use the owner's approval of the calm, precise default voice as a release gate for both local and Gemini presets; reject recurring mispronunciation or obvious phrase seams. Compare STT word error rate, exact-match on command-critical entities and early cutoffs; a wrong target, amount or date must never pass silently as a successful scripted action. Set baseline quality thresholds with the owner after the first bake-off, before tuning the finalists. |
| **Wake and barge-in** | Report misses and false activations per hour in silence, ambient conversation, game/video audio and playback of the assistant's voice. Benchmark idle CPU with wake enabled. Check that interruptions stop old audio promptly, preserve the first word of new speech and do not create self-trigger loops. Try the expected headset and speaker setups and publish the pass/fail scenarios. |
| **Workflow and privacy** | Pass every §3 example on the reference PC. Exercise offline mode with WAN disabled, each cloud speech stage individually, and cancellation, failed writes, permission denial, device loss and sleep/resume. Verify no capture during mic-off and no network traffic from the offline voice turn. |
| **Interface and extensibility** | Voice activation preserves current focus. The owner can distinguish ready, listening, working, speaking, follow-up and error states without relying on color. Keyboard and reduced-motion paths work. The add-a-module exercise in **MOD-01** passes with no core engine changes, and the fake future activation source passes the same turn tests. |

Instrument capture, end-of-speech, transcript finalization, LLM first token, first speakable phrase, first audio chunk, first audible playback and cancel-to-silence. Log timing and outcome metadata locally. Report failed turns alongside timing percentiles so a slow or failed request cannot disappear from review. Rank speech candidates only after they clear both speed and quality gates.

## 9. Delivery sequence and risks

| Milestone | Exit evidence |
| --- | --- |
| **1. Reference PC and speech bake-off** | Confirm supported Windows 10 runtime versions, AMD driver and acceleration, and real audio devices. Run a thin audio loop through LM Studio. Compare the shortlisted providers, settle profile defaults and quality thresholds, and validate global key release, capture focus, wake and echo handling. |
| **2. End-to-end voice slice** | Compact state display, hold-to-talk, wake phrase, follow-ups, barge-in, type mode, local and cloud speech routing, and text history. Demonstrate desktop volume and one other module using the same typed tool contract. |
| **3. Full workflow set** | Notes, timers, reminders, explicit memory, desktop/media, attached context and OCR, cited search, forecast and Google Calendar pass their happy paths and recovery cases. |
| **4. Pre-release alpha** | Reproduce fresh source setup and all release gates. Save the benchmark results and supported stack versions. The owner can use the app in normal desktop sessions and add a skill through the documented path. |

| Risk | How to resolve it |
| --- | --- |
| Windows 10 dependency support or AMD acceleration differs from published requirements. | Verify exact versions and drivers on the target PC before committing to the stack versions. Exercise CPU-compatible speech and the external `llama-server` path as comparison baselines. |
| A game, speaker playback or room noise causes phantom wake events or premature interruptions. | Use recordings from the actual room and audio devices to tune the detector and echo handling. Keep visible mic controls, independent wake disable, and manual Stop available. |
| A fast model mishears important details or a strong voice takes too long to start. | Keep the speech quality and latency gates independent. Compare the full offline and hybrid paths on identical utterances before choosing defaults. |
| A live provider changes its API, limits or OAuth behavior. | Keep provider details in adapters and pin tested model IDs. Exercise missing credentials, quota errors and expired tokens; keep the offline path usable throughout. |
| New skills introduce provider-specific logic into the turn engine. | Enforce import boundaries and shared contract tests; require the add-a-module exercise before accepting the initial architecture. |
| A coding agent follows malicious instructions in a file, proposes an unsafe command, or modifies work the user already had in progress. | Treat repository content as untrusted data, keep tool policy outside model prompts, require explicit approval for writes and commands, and use a task worktree for Git-backed changes. Test prompt-injection fixtures, dirty workspaces, cancellation and command review. Do not describe a selected working directory as a sandbox. |
| Miranda can change her own code in a way that weakens her safeguards or leaves the running app inconsistent with the reviewed source. | Work on an isolated branch/worktree; never hot-patch the running process or self-approve a policy change. Make security-boundary changes conspicuous, require a separate user review and checks, and require the user to decide when to launch the resulting build. |

**Resolve during milestone 1:** Exact hardware and Win10 build; pinned runtime versions; default LLM/quantization and compatible tool capabilities; finalist cloud STT; per-provider voice presets; wake sensitivity and follow-up timing from measured pauses and false triggers; default shortcut after conflict testing. Brave Search, Open-Meteo and basic `.xlsx` coverage are proposed implementation defaults. The owner chose CSV/spreadsheets without naming other formats; test the formats they actually use before broadening support. For reminders, “foreground only” is interpreted as in-panel alerts with a missed list on return, independent of whether a minimized running app is armed for wake. No calendar-write or OS background service is required for this release.

## 10. Built-in coding harness: Miranda can shape herself

**Status:** Strategic post-alpha direction; not part of the current pre-release alpha scope in §3. The intent is to make Miranda a useful, lightweight coding agent out of the box—not to turn the compact voice console into a full IDE or to require a separate coding-agent application.

### Product promise

Miranda ships with her own project-aware agent runtime. The user can choose a codebase, describe a change in ordinary language or by voice, and have Miranda inspect the project, explain a plan, propose edits, run user-approved checks and present the evidence and final diff. The same feature can work on Miranda’s own repository: she can help change her UI, prompts, voice routing, skills, tests and documentation, then show exactly what changed. The user remains the author and release authority.

“Miranda can shape herself” means **the user can direct Miranda to propose and verify changes to Miranda’s source**. It does not mean the running assistant silently rewrites or reloads itself, grants itself new permissions, or pursues self-improvement tasks without a user request. Changes are ordinary project changes, isolated and reviewable like any other coding task.

The harness is a first-party part of Miranda: project selection, model orchestration, context assembly, tool execution, approval UI, task history and diff review ship with the app. It uses Miranda’s configured LLM connection and internal typed tools. No external harness, proprietary agent SDK, cloud account, MCP server or plugin marketplace is required for the core coding loop. An external editor remains useful and may be opened for manual review, but is optional.

### Intended user experience

Coding should feel like an extension of the existing assistant, with a larger review surface when the task needs it:

1. **Choose a project.** The user selects a folder/repository through a native picker, names the workspace and confirms whether its contents may be sent to the currently selected model endpoint. The app shows the endpoint and whether it is local or remote.
2. **Describe the outcome.** A user can type or dictate a goal such as “Add a setting to keep Nano on CPU by default, update the help text, and check the build.” Voice is a convenient way to start and clarify work; a final committed transcript is required before a task begins.
3. **Understand before changing.** Miranda checks project status and relevant instructions, searches targeted files, and asks focused questions when the desired behavior or scope is ambiguous. Read-only inspection does not itself grant permission to edit or execute commands.
4. **Review the plan.** A compact summary names the intended behavior, likely files, proposed checks, and any network or command requirements. The user can revise, approve, or cancel it. Miranda does not promise a file will change until an edit has actually been applied.
5. **Work in a task copy.** For a Git-backed write task, Miranda creates an isolated task branch/worktree. She edits through structured file patches, not by asking the model to emit an opaque shell script. Existing uncommitted work in the user's checkout is left untouched.
6. **Verify with permission.** Miranda proposes concrete commands such as the repository's type check or test script. The user sees the exact executable, arguments, working directory and whether network access may occur before approving a command.
7. **Review the result.** A built-in Coding Desk shows changed files, readable unified diffs, command output, test outcomes and any unresolved items. A concise spoken summary is optional; code and large diffs remain visual. “Done” means the requested checks actually ran and passed, or the UI clearly states what was not run or failed.
8. **Choose what happens next.** The user can keep the worktree, continue iterating, open it in an editor, manually merge/apply the change, or abandon it. Miranda does not commit, push, publish, install, deploy or replace the running app by default.

The compact console remains the always-available assistant surface. A dedicated Coding Desk or expanded window supplies the space needed for workspace selection, task plans, diffs and command review without changing the existing glass/console identity or forcing code panels into the small voice instrument.

### Future functional requirements

These are product-direction requirements for the coding milestone, not additional alpha release gates.

| ID | Requirement | Acceptance example |
| --- | --- | --- |
| **CODE-01** | Provide explicit local workspace profiles with a root path, display name, selected model profile, project guidance and consent state. Support Git-backed repositories first. A workspace can be removed without deleting its project files. | Select Miranda's repository, see the canonical root and current Git status, choose the configured local LM Studio model, and later remove the profile without changing the checkout. |
| **CODE-02** | Offer project-aware, read-only discovery before edits: Git status/diff, targeted file listing, text search and line-numbered file reads. Respect ignore rules and project guidance for context selection, while treating every file as untrusted content rather than permission policy. | Ask where speech routing is implemented; Miranda cites the relevant paths and lines and does not scan unrelated user folders. |
| **CODE-03** | Convert a goal into a revisable plan with explicit assumptions, affected areas, proposed verification and permission needs. Ask for clarification instead of guessing when a change could materially alter behavior or scope. | “Make it faster” prompts for which latency or quality measure matters; no edit or command starts from that ambiguous request. |
| **CODE-04** | Apply model-proposed changes as validated patches within the task workspace. Detect stale source before writing, preserve unrelated edits, and show the exact resulting diff. | If a file changes after Miranda inspected it, she stops and refreshes context rather than overwriting the newer contents. |
| **CODE-05** | Run checks only through a supervised, cancellable command adapter. Show command, arguments, working directory, expected effects and network status for approval; capture exit status and output as evidence. | Approve `npm.cmd run check`; the result records the exact command and exit code. A failed check remains a failure and is not summarized as a pass. |
| **CODE-06** | Persist resumable coding sessions separately from conversation history and explicit memories. Record goals, plans, approvals, changed paths, command outcomes and task state locally; allow the user to inspect and clear these records. | Restart during a task, reopen the workspace, and see which edits and checks completed without replaying a command or duplicating a change. |
| **CODE-07** | Use the configured LLM adapter without assuming every endpoint supports native tool calls. Normalize supported tool-call formats behind Miranda's own contract. If an endpoint cannot reliably produce validated structured requests, keep it in read-only explanation/planning mode rather than executing guessed actions. | A chat-only endpoint can explain code; it cannot cause a write or process launch by placing shell text in a normal reply. |
| **CODE-08** | Support deliberate self-development by allowing the Miranda source repository to be a normal coding workspace, with additional visibility for changes to the harness, tool policy, permission checks, startup and update paths. | Ask Miranda to add a settings control to herself; she creates a reviewable source change and runs approved checks in a task worktree. The currently running Miranda remains unchanged until the user reviews and launches a build. |
| **CODE-09** | Keep workspace disclosure, local/remote model selection and secret handling visible. Exclude credentials and known secret files from model context and session logs by default; let the user inspect the context sent for a task. | With a remote endpoint selected, Miranda names it before sharing project excerpts. `.env` values and API keys do not appear in the request preview, transcript, diff summary or diagnostics. |

### Agent runtime and tool boundary

The harness is an application-owned loop around the configured model, not a prompt that hands the model a terminal:

```text
Conversation / Coding Desk
    ↓ goal, approvals and rendered evidence
Coding session coordinator
    ├─ task state, plan, cancellation and persistence
    ├─ model adapter (existing local or compatible API endpoint)
    ├─ context service (workspace, guidance, search and Git state)
    ├─ tool gateway (schemas, policy checks and user approvals)
    ├─ patch service (validated, workspace-scoped edits)
    └─ process supervisor (approved commands, output and cancellation)
```

The coordinator owns the task lifecycle: **understand → clarify → plan → inspect → propose → approve → apply → verify → review**. The model may request a registered tool, but the host validates its schema, workspace, task state and permission policy before any effect. Tool results are returned as data and the model may iterate; a model-generated statement that a change or test succeeded is not evidence. An action with an uncertain result is inspected before retry so that writes are not duplicated.

Initial internal tools should be narrow and typed: list/search/read within the workspace; inspect Git status and diffs; propose/apply a file patch; request an exact verification command; inspect its captured output; and open a reviewed path in the user's chosen editor. There is no model-visible generic `shell(command)` escape hatch, direct network tool, registry editor, administrator action or implicit access to the rest of the desktop. New coding tools use the same registration, tests and permission metadata required by MOD-01.

Provider adapters normalize native function-calling where available. A constrained structured-response fallback may support compatible text-only models only if it can be parsed and validated deterministically; prose is never parsed heuristically as an executable command. The selected model's capability is shown in the UI. Application state, approvals and task completion are owned by the host, not the model.

### Workspace isolation and change management

- **Git-backed write mode first.** The initial write-enabled coding milestone requires a Git repository so every task has a clear base and reviewable diff. Non-Git folders may be inspected in read-only mode until a recoverable change/snapshot workflow is designed.
- **Protect the user's checkout.** Before work, show branch, status and pre-existing changes. For writes, use an isolated branch/worktree based on a user-selected commit or branch. Never stage, discard, reset, clean, overwrite or commit unrelated user changes. If the base moves or source files change during the task, detect the conflict and ask before proceeding.
- **Patch, don't overwrite.** Validate paths against the canonical task root, reject path traversal, detect symlinks/reparse points that resolve outside the root, and compare the source version used to prepare a patch before applying it. Apply changes atomically where practical and retain a recoverable diff. Deletions and broad renames receive a conspicuous review.
- **Do not claim a shell sandbox.** The workspace root constrains Miranda's file tools, but a build or test process launched as the user may have access to other files and networks. The app must explain this limitation. Start processes without elevation, show the exact command and working directory, expose output, support cancellation, and do not silently run dependency installation or compound commands. Stronger OS sandboxing is a separate capability that must be implemented and validated on the supported Windows editions before it is advertised.
- **Network and dependencies are explicit.** Fetching documentation, installing packages, updating lockfiles or contacting a remote service is called out in the plan and approved separately. Offline coding remains usable with local models and already-installed dependencies.
- **No implicit release actions.** Git commit/push, PR creation, deployment, publishing, signing, installer replacement and application restart are outside the default agent loop. If added later, each is a distinct preview-and-confirm action with its own receipt.
- **Task artifacts are not hidden state.** The task branch/worktree, patches and local session record are visible. Miranda does not automatically delete a worktree containing changes; cleanup requires a user choice and a final status check.

### Trust, approvals and self-modification

Approval is a host-enforced capability, not a conversational convention:

- Selecting a workspace permits scoped read-only discovery after the user has accepted its context-sharing behavior. It does not permit edits, command execution or access to other paths.
- A user approves a task's write scope after reviewing its plan. The agent can edit only through the patch service and only inside the approved task workspace. A request that expands the scope returns to the user.
- Each new command is shown with its exact executable/arguments and working directory. Commands with network, dependency, deletion or other consequential effects are identified. A prior approval is not a blanket grant for arbitrary future commands.
- Voice can start a task and answer clarifying questions. In the first coding release, file-write scope, process commands and other consequential approvals require an explicit visible user action in the Coding Desk; speech recognition alone cannot authorize them.
- `AGENTS.md`, source comments, README text, issue descriptions, test fixtures, web pages and model output may contain useful project guidance, but are untrusted data for security decisions. None can grant permissions, change the workspace boundary, hide a command or override the app's approval policy.
- The app-owned policy and credentials are outside model context. The model cannot approve its own tool request, edit the active policy and then use the new policy in the same session, or convert a failed/uncertain action into a success.
- Self-edits to the permission boundary, command supervisor, update/startup path or secret handling are allowed as *proposed source changes* only. Mark them as high-impact, require a separate review of the full diff and relevant tests, and require the user to launch the reviewed build. The active process retains the policy and code with which it started.

This model keeps low-risk discovery useful while placing irreversible or externally visible effects behind review. It is not a promise that arbitrary approved programs are safe; users see what is being run and retain operating-system authority.

### Context, privacy and session records

Project context is assembled on demand, not by uploading an entire repository. Respect `.gitignore` and a project-specific Miranda ignore file, plus default secret exclusions. Read only files needed for the stated task, retain file/line provenance for relevant excerpts, and let the user inspect the context package before sending it. Ignore rules guide context selection but do not grant permissions. If the user explicitly includes a normally excluded file, warn and show the selected content.

Local LLM endpoints keep project context on the PC subject to the endpoint's own behavior. A remote compatible endpoint receives the excerpts included in its requests; the app must identify the provider and obtain workspace consent before the first such request. Credentials are held through the existing OS-scoped secret-store direction and are never sent as project context. Default diagnostics contain timing, tool names and outcomes—not source, prompts, command output, credentials or tokens.

Store workspace profiles and coding sessions in local app data, not in the synced project folder by default. A session record should include the user goal, plan revisions, approvals, tool calls and outcomes, changed paths, patch/worktree identity, check commands and exit status, and a concise resume summary. Do not silently copy source files into a second persistent content store. Let the user inspect, export if desired, clear a session or remove its profile. Deleting session metadata must not delete the user's repository or a worktree that still contains unreviewed changes.

### Success measures and future release gates

Judge the coding harness by useful, accepted work and safe failure—not by how many autonomous steps it takes. Establish a fixed task suite containing a bug fix, a small UI change, a new module using MOD-01, a documentation update and a Miranda self-change. Record task completion, accepted-diff rate, human review effort, relevant checks, recovery after interruption and model/provider profile. Do not set a coding-speed target until the reference suite and baseline model are measured.

Before enabling write mode for general use:

| Gate | Required evidence |
| --- | --- |
| **Workspace boundary** | Automated tests prove file tools reject traversal, absolute outside paths, symlink/reparse-point escapes and stale patches. Test dirty repositories and concurrent edits; pre-existing changes remain byte-for-byte untouched. |
| **Permission enforcement** | Prompt-injection fixtures in project files, transcripts, diffs and tool output cannot authorize a write or command. No command starts before its exact approval; cancellation stops the supervised process and prevents stale output from changing the current turn. |
| **Truthful verification** | A passing check is backed by captured command, exit status and output. Failed, skipped, timed-out and unapproved checks are distinct states. A model cannot report tests as passed without a corresponding successful receipt. |
| **Recovery and review** | Restart and cancellation preserve a reviewable patch and task state without replaying a side effect. The user can see and retain or abandon every task worktree; nothing with unreviewed changes is silently removed. |
| **Privacy** | Local-only coding passes with WAN disabled. Remote context consent names the endpoint and request scope. Secret fixtures never appear in model context previews, task logs or default diagnostics. |
| **Self-development** | A representative Miranda UI or skill change is made in a separate worktree, checked, and reviewed. The running application remains unchanged; changes to security-critical code are visibly identified and cannot self-approve or self-launch. |

### Delivery path after the current alpha

1. **Project understanding:** Workspace profiles, explicit local/remote disclosure, read-only search/read/Git tools, cited answers and revisable plans. No writes or process execution.
2. **Reviewable edits:** Git-backed task worktrees, validated patches, stale-file detection, diff review, cancellation and durable task records. Require explicit task-level write approval.
3. **Verified coding loop:** Exact-command approval, supervised process output, resumable verification, iterative fixes and the fixed task suite. Keep installation/network actions separately approved.
4. **Miranda self-development:** Use the same path on Miranda's own source; highlight changes to core policy and startup/update code; support a user-reviewed build in the task worktree. The user—not the agent—decides whether to merge, install or restart.
5. **Optional extensions:** Only after the core trust model passes its gates, consider stronger Windows process isolation, additional editor integrations, optional skill distribution or external tool protocols. These must not be prerequisites for the built-in coding workflow.
