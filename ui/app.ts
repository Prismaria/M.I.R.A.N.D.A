import {
  createWavePlayer,
  openMic,
  playWave,
  type AudioFrameListener,
  type MicCapture,
  type SampleListener,
} from "./audio";
import { mountGlass, type RegionRect } from "./glass";
import { mountLiquidGlass } from "./liquid-glass";
import { createDesktopRefraction, type RefractionPlacement } from "./desktop-refraction";

type VoiceStage = "warming" | "ready" | "fallback";
type VoiceStatus = {
  cpu: VoiceStage;
  gpu: VoiceStage | "off";
  kokoro: VoiceStage;
};
interface Bridge {
  request(id: string, job: Record<string, unknown>): Promise<unknown>;
  openCalibration(): Promise<void>;
  copyCalibrationUrl(): Promise<string>;
  onCalibrationPresence(fn: (present: boolean) => void): void;
  cancel(id: string): void;
  windowAction(action: "minimize" | "close"): void;
  setGlassShape(rectangles: RegionRect[], scale: number): void;
  setGlassAppearance(blur: string, tint: number): void;
  stopDesktopRefraction(): void;
  onDesktopRefractionPlacement(fn: (placement: RefractionPlacement | null) => void): () => void;
  onDelta(fn: (id: string, text: string) => void): () => void;
  startWake(): void;
  stopWake(): void;
  wakeFrame(sequence: number, pcm: ArrayBuffer): void;
  onWakeState(fn: (state: string) => void): () => void;
  onWakeActivity(fn: (activity: { sequence: number; probability: number }) => void): () => void;
  onWakeTriggered(fn: (details: { sequence: number; score: number }) => void): () => void;
  onWakeError(fn: (message: string) => void): () => void;
  voiceStage(): Promise<VoiceStatus>;
  onVoiceStage(fn: (stage: VoiceStatus) => void): void;
  setNanoGpu(enabled: boolean): void;
  setHeadsetShortcut(enabled: boolean): Promise<boolean>;
  onHeadsetToggle(fn: () => void): void;
}
declare global {
  interface Window {
    miranda: Bridge;
  }
}
const bridge = window.miranda;
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const input = (id: string) => el<HTMLInputElement>(id);
const settings = el<HTMLDialogElement>("settings");
const log = el<HTMLDialogElement>("log");
let calibrationOpen = false;
const modalOpen = () => settings.open || log.open;
const defaults = {
  endpoint: "http://127.0.0.1:1234/v1",
  model: "",
  recognizer: "whisper",
  voice: "miranda:auto",
  nanoGpu: false,
  inputDevice: "",
  auto: true,
  headsetShortcut: false,
  speechModel: "nano",
  glassBlur: "acrylic",
  glassTint: 34,
  liquidGlass: false,
  wakeEnabled: false,
};
const savedConfig = JSON.parse(localStorage.getItem("console.v1") || "{}");
const config = { ...defaults, ...savedConfig } as typeof defaults;
if (
  !savedConfig.speechModel ||
  (savedConfig.speechModel === "kokoro" && savedConfig.voice === "kokoro:bf_emma")
) {
  config.voice = defaults.voice;
}
config.speechModel = defaults.speechModel;
let apiKey = "";
const exchange: { role: "user" | "assistant"; content: string }[] = [];
let latestReply = "";
let active: AbortController | undefined;
let currentStream = "";
let streamedReply = "";
let activeSpeechStream: SentenceSpeechStream | undefined;
let finishMic: (() => Promise<Uint8Array>) | undefined;
type MicMode = "hold" | "headset" | "wake";
let micMode: MicMode | undefined;
let discovery = 0;
let previewTurn: AbortController | undefined;
let onSamples: SampleListener | undefined;
let removeLiquidGlass: (() => void) | undefined;
let voiceStage: VoiceStatus | undefined;
const cues = ["chuckle", "sigh", "gasp", "laugh"];
const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const abbreviatedSentence = /^(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K)\.\s*$/i;
let inputOptions: { id: string; label: string }[] = [
  { id: "", label: "System default microphone" },
];
type CaptureOwner = "wake" | "wake-turn" | "turn";
let captureSession: MicCapture | undefined;
let captureOwner: CaptureOwner | undefined;
let captureWasWake = false;
let wakeLifetime: AbortController | undefined;
let wakeRuntimeState = "off";
let wakeError = "";
let wakeDetectorReady = false;
let wakeSequence = 0;
let wakeSampleCursor = 0;
let wakePendingFrame = new Float32Array(1280);
let wakePendingLength = 0;
let wakePendingStart = 0;
const wakeFrameStarts = new Map<number, number>();
const wakeActivity = new Map<number, number>();
let wakeRing: { start: number; samples: Float32Array }[] = [];
let wakeRingSamples = 0;
let wakeTriggeredAt = 0;
let wakeSpeechSeen = false;
let wakeSilenceFrames = 0;
let wakeLastActivitySequence = -1;
const wakeSampleRate = 16000;
const wakeFrameSamples = 1280;
const wakePreRollSamples = wakeSampleRate * 2.5;
// Keep enough 80 ms metadata to cover the pre-roll scan plus boundary slack.
const wakeHistoryFrames = Math.ceil(wakePreRollSamples / wakeFrameSamples) + 2;
const wakeSilenceFramesToEnd = 15;
const wakeNoCommandMs = 3500;

function speechCaption(text: string, streaming = false) {
  if (streaming) {
    const bracket = text.lastIndexOf("[");
    if (bracket >= 0) {
      const tail = text.slice(bracket + 1).toLowerCase();
      if (cues.some((cue) => cue.startsWith(tail))) text = text.slice(0, bracket);
    }
  }
  return text.replace(/\[(?:chuckle|sigh|gasp|laugh)\][ \t]*/gi, "").trim();
}

function renderVoiceStage() {
  const cpuLabel = {
    warming: "NANO WARMING UP",
    ready: "NANO READY",
    fallback: "KOKORO ACTIVE",
  }[voiceStage?.cpu ?? "warming"];
  const gpuStage = voiceStage?.gpu;
  el("voice-stage").textContent =
    config.voice !== "miranda:auto" ? "" : gpuStage === "ready" ? "NANO GPU READY" : cpuLabel;
  el("nano-gpu-info").textContent = gpuStage === "ready"
    ? "DirectML active: the GPU renders audio; the CPU generates speech tokens."
    : gpuStage === "warming"
      ? "DirectML warming up. Miranda uses the CPU meanwhile."
      : gpuStage === "fallback"
        ? "DirectML unavailable. Using CPU. Run npm.cmd run setup:chatterbox-gpu, then reopen Miranda."
        : "Experimental DirectML audio rendering for the automatic Miranda voice.";
}

function setVoiceStage(stage: VoiceStatus) {
  voiceStage = stage;
  renderVoiceStage();
}

async function refreshInputDevices() {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "audioinput" && device.deviceId !== "default");
    const selected = config.inputDevice;
    inputOptions = [
      { id: "", label: "System default microphone" },
      ...devices.map((device, index) => ({
        id: device.deviceId,
        label: device.label || `Microphone ${index + 1}`,
      })),
    ];
    if (selected && !devices.some((device) => device.deviceId === selected)) {
      config.inputDevice = "";
      localStorage.setItem("console.v1", JSON.stringify(config));
    }
  } catch {
    inputOptions = [{ id: "", label: "System default microphone" }];
  }
  renderInputDevices();
}

function positionInputDevices() {
  const menu = el<HTMLDivElement>("input-device-menu");
  const trigger = button("input-device-trigger");
  const triggerRect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const margin = 14;
  const gap = 8;
  const left = Math.max(
    margin,
    Math.min(triggerRect.left, window.innerWidth - menuRect.width - margin),
  );
  let top = triggerRect.top - menuRect.height - gap;
  if (top < margin) top = triggerRect.bottom + gap;
  top = Math.max(
    margin,
    Math.min(top, window.innerHeight - menuRect.height - margin),
  );
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function renderInputDevices(focusIndex = -1) {
  const menu = el<HTMLDivElement>("input-device-menu");
  const trigger = button("input-device-trigger");
  const selectedIndex = Math.max(
    0,
    inputOptions.findIndex((option) => option.id === config.inputDevice),
  );
  const label = inputOptions[selectedIndex]?.label || "System default microphone";
  el("input-device-label").textContent = label;
  menu.replaceChildren(
    ...inputOptions.map((option, index) => {
      const item = document.createElement("div");
      item.className = "device-option";
      item.id = `input-device-option-${index}`;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(option.id === config.inputDevice));
      item.tabIndex = -1;
      item.textContent = option.label;
      item.onclick = () => chooseInputDevice(option.id);
      item.onkeydown = (event) => {
        if (event.key === "Escape") {
          closeInputDevices(true);
          event.preventDefault();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const step = event.key === "ArrowDown" ? 1 : -1;
          const next = (index + step + inputOptions.length) % inputOptions.length;
          renderInputDevices(next);
          event.preventDefault();
        } else if (event.key === "Home" || event.key === "End") {
          renderInputDevices(event.key === "Home" ? 0 : inputOptions.length - 1);
          event.preventDefault();
        } else if (event.key === "Enter" || event.key === " ") {
          chooseInputDevice(option.id);
          event.preventDefault();
        }
      };
      return item;
    }),
  );
  trigger.setAttribute("aria-expanded", String(!menu.hidden));
  if (!menu.hidden) positionInputDevices();
  if (focusIndex >= 0) {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    positionInputDevices();
    menu.querySelector<HTMLElement>(`#input-device-option-${focusIndex}`)?.focus();
  }
}

function chooseInputDevice(deviceId: string) {
  const restartWake = config.wakeEnabled && captureOwner === "wake";
  if (restartWake) pauseWakeCapture();
  config.inputDevice = deviceId;
  localStorage.setItem("console.v1", JSON.stringify(config));
  renderInputDevices();
  closeInputDevices(true);
  if (restartWake) void ensureWakeArmed();
}

function closeInputDevices(returnFocus: boolean) {
  el("input-device-menu").hidden = true;
  button("input-device-trigger").setAttribute("aria-expanded", "false");
  if (returnFocus) button("input-device-trigger").focus();
}

function setPhase(state: string, title: string, description: string) {
  document.body.dataset.phase = state;
  el("phase").textContent = state === "ready" ? "STANDBY" : state.toUpperCase();
  el("status").textContent = title;
  el("hint").textContent = description;
  el("mic-state").textContent =
    state === "listening"
        ? micMode === "wake"
          ? "WAKE TURN · MIC OPEN"
          : "MIC OPEN"
      : config.wakeEnabled && wakeRuntimeState === "armed"
        ? "WAKE ARMED · MIC OPEN"
        : config.wakeEnabled && wakeRuntimeState === "loading"
          ? captureSession
            ? "WAKE STARTING · MIC OPEN"
            : "WAKE STARTING"
          : "MIC CLOSED";
  button("stop").disabled = !active;
  button("replay").disabled = !latestReply || !!active;
  button("new-session").disabled = !exchange.length && !active;
  renderWakeControl();
}
function ready() {
  if (config.wakeEnabled && wakeRuntimeState === "error") {
    setPhase(
      "unavailable",
      "Wake activation unavailable.",
      `${wakeError || "The local wake detector could not start."} Hold the mic to speak, or turn wake detection off.`,
    );
    return;
  }
  if (config.wakeEnabled && wakeRuntimeState === "armed") {
    setPhase(
      "ready",
      "Wake detection armed.",
      "Local CPU wake detection is active. Say “Hey Miranda” and your command, or turn Wake off.",
    );
    return;
  }
  if (config.wakeEnabled && wakeRuntimeState === "loading") {
    setPhase(
      "opening",
      "Starting local wake detection.",
      "Opening the selected microphone and loading the CPU detector.",
    );
    return;
  }
  setPhase(
    "ready",
    "Ready to listen.",
    "Hold the mic to speak, or type below.",
  );
}
function renderWakeControl() {
  const wakeButton = button("wake-toggle");
  if (!wakeButton) return;
  wakeButton.textContent = !config.wakeEnabled
    ? "Wake: off"
    : wakeRuntimeState === "error"
      ? "Wake: error"
      : "Wake: on";
  wakeButton.setAttribute("aria-pressed", String(config.wakeEnabled));
  wakeButton.title = config.wakeEnabled
    ? wakeRuntimeState === "error"
      ? `${wakeError || "Wake detection is unavailable."} Turn off wake detection, or try again.`
      : "Turn off local wake detection and close its microphone."
    : "Enable local wake detection for “Hey Miranda”.";
}
function clearWakeBuffers() {
  wakeSequence = 0;
  wakeSampleCursor = 0;
  wakePendingFrame = new Float32Array(wakeFrameSamples);
  wakePendingLength = 0;
  wakePendingStart = 0;
  wakeFrameStarts.clear();
  wakeActivity.clear();
  wakeRing = [];
  wakeRingSamples = 0;
}
function appendWakeRing(samples: Float32Array, start: number) {
  wakeRing.push({ start, samples: samples.slice() });
  wakeRingSamples += samples.length;
  while (wakeRingSamples > wakePreRollSamples && wakeRing.length) {
    wakeRingSamples -= wakeRing.shift()!.samples.length;
  }
}
function trimWakePreRoll(sequence: number) {
  let onset = sequence;
  let foundSpeech = false;
  let quietFrames = 0;
  const firstSequence = Math.max(
    0,
    sequence - Math.ceil(wakePreRollSamples / wakeFrameSamples),
  );
  for (let current = sequence; current >= firstSequence; current--) {
    const probability = wakeActivity.get(current);
    if (probability === undefined) continue;
    if (probability >= 0.35) {
      onset = current;
      foundSpeech = true;
      quietFrames = 0;
    } else if (foundSpeech) {
      quietFrames++;
      if (quietFrames >= 4) break;
    }
  }
  const onsetSample = wakeFrameStarts.get(onset);
  const oldestSample = wakeRing[0]?.start ?? wakeSampleCursor - wakePreRollSamples;
  const start = Math.max(
    oldestSample,
    (onsetSample ?? wakeSampleCursor - wakePreRollSamples) - wakeSampleRate * 0.1,
  );
  const chunks: Float32Array[] = [];
  for (const frame of wakeRing) {
    const from = Math.max(start, frame.start);
    const to = Math.min(wakeSampleCursor, frame.start + frame.samples.length);
    if (to > from)
      chunks.push(frame.samples.slice(from - frame.start, to - frame.start));
  }
  return chunks;
}
const onWakeAudioFrame: AudioFrameListener = (samples) => {
  const sampleStart = wakeSampleCursor;
  wakeSampleCursor += samples.length;
  if (captureOwner === "wake") appendWakeRing(samples, sampleStart);
  if (
    !wakeDetectorReady ||
    (captureOwner !== "wake" && captureOwner !== "wake-turn")
  )
    return;

  for (let index = 0; index < samples.length; index++) {
    if (wakePendingLength === 0) wakePendingStart = sampleStart + index;
    wakePendingFrame[wakePendingLength++] = samples[index];
    if (wakePendingLength !== wakeFrameSamples) continue;

    const sequence = wakeSequence++;
    wakeFrameStarts.set(sequence, wakePendingStart);
    const pcm = new Int16Array(wakeFrameSamples);
    for (let sample = 0; sample < wakeFrameSamples; sample++)
      pcm[sample] = Math.max(-1, Math.min(1, wakePendingFrame[sample])) * 32767;
    bridge.wakeFrame(sequence, pcm.buffer);
    wakePendingLength = 0;
    while (wakeFrameStarts.size > wakeHistoryFrames)
      wakeFrameStarts.delete(wakeFrameStarts.keys().next().value!);
    while (wakeActivity.size > wakeHistoryFrames)
      wakeActivity.delete(wakeActivity.keys().next().value!);
  }
};
function clearCapture(session = captureSession, stopDetector = true) {
  if (!session || captureSession !== session) return;
  const endedWakeSession = captureWasWake;
  captureSession = undefined;
  captureOwner = undefined;
  captureWasWake = false;
  if (endedWakeSession && wakeLifetime) {
    wakeLifetime.abort();
    wakeLifetime = undefined;
  }
  if (stopDetector) bridge.stopWake();
  wakeDetectorReady = false;
  clearWakeBuffers();
}
async function finishCapture(session: MicCapture) {
  try {
    return await session.finishRecording();
  } finally {
    clearCapture(session);
  }
}
function pauseWakeCapture() {
  bridge.stopWake();
  wakeDetectorReady = false;
  wakeRuntimeState = "off";
  if (captureOwner === "wake" || (!captureOwner && wakeLifetime)) {
    const session = captureSession;
    captureSession = undefined;
    captureOwner = undefined;
    captureWasWake = false;
    session?.close();
    wakeLifetime?.abort();
    wakeLifetime = undefined;
  }
  clearWakeBuffers();
  renderWakeControl();
}
async function ensureWakeArmed() {
  if (
    !config.wakeEnabled ||
    wakeRuntimeState === "error" ||
    active ||
    micMode ||
    wakeLifetime ||
    captureSession ||
    (modalOpen() || calibrationOpen)
  )
    return;
  const lifetime = new AbortController();
  wakeLifetime = lifetime;
  captureWasWake = true;
  wakeRuntimeState = "loading";
  wakeError = "";
  clearWakeBuffers();
  ready();
  try {
    const session = await openMic(
      lifetime.signal,
      onSamples,
      config.inputDevice,
      onWakeAudioFrame,
    );
    if (
      lifetime.signal.aborted ||
      wakeLifetime !== lifetime ||
      !config.wakeEnabled ||
      (modalOpen() || calibrationOpen)
    ) {
      session.close();
      lifetime.abort();
      return;
    }
    captureSession = session;
    captureOwner = "wake";
    bridge.startWake();
  } catch (error) {
    if (wakeLifetime !== lifetime) return;
    wakeLifetime = undefined;
    lifetime.abort();
    captureWasWake = false;
    wakeRuntimeState = "error";
    wakeError = errorText(error);
    setPhase(
      "unavailable",
      "Wake activation unavailable.",
      `${wakeError} Hold the mic to speak, or turn Wake off.`,
    );
  }
}
function handleWakeTriggered(details: { sequence: number; score: number }) {
  if (
    !config.wakeEnabled ||
    captureOwner !== "wake" ||
    !captureSession ||
    active ||
    (modalOpen() || calibrationOpen)
  ) {
    bridge.stopWake();
    return;
  }
  const session = captureSession;
  const preRoll = trimWakePreRoll(details.sequence);
  begin();
  const turn = new AbortController();
  active = turn;
  micMode = "wake";
  captureOwner = "wake-turn";
  session.startRecording(preRoll);
  finishMic = () => finishCapture(session);
  wakeTriggeredAt = performance.now();
  wakeSpeechSeen = false;
  wakeSilenceFrames = 0;
  wakeLastActivitySequence = details.sequence;
  wakeRing = [];
  wakeRingSamples = 0;
  setPhase(
    "listening",
    "Wake phrase heard.",
    "Speak your command. Miranda sends it after you finish; Stop discards it.",
  );
}
function handleWakeActivity(activity: { sequence: number; probability: number }) {
  wakeActivity.set(activity.sequence, activity.probability);
  while (wakeActivity.size > wakeHistoryFrames)
    wakeActivity.delete(wakeActivity.keys().next().value!);
  if (micMode !== "wake" || !active || activity.sequence <= wakeLastActivitySequence)
    return;

  const elapsedFrames = activity.sequence - wakeLastActivitySequence;
  wakeLastActivitySequence = activity.sequence;
  if (activity.probability >= 0.35) {
    wakeSpeechSeen = true;
    wakeSilenceFrames = 0;
  } else if (wakeSpeechSeen) {
    wakeSilenceFrames += elapsedFrames;
    if (wakeSilenceFrames >= wakeSilenceFramesToEnd) {
      void releaseMic("wake");
      return;
    }
  }
  if (!wakeSpeechSeen && performance.now() - wakeTriggeredAt >= wakeNoCommandMs)
    void releaseMic("wake");
}
function caption(label: string, text: string) {
  el("caption-label").textContent = label;
  const node = el("caption-text");
  node.classList.toggle("llm-response", label.startsWith("MIRANDA"));
  node.classList.toggle("empty", !text);
  node.textContent = text || "Your conversation will appear here.";
  node.scrollTop = node.scrollHeight;
}
function stop() {
  const resumeWake = config.wakeEnabled && (!!active || !!micMode);
  if (document.body.dataset.phase === "replying") {
    el("caption-label").textContent = "MIRANDA · INCOMPLETE";
  }
  if (captureOwner === "turn" || captureOwner === "wake-turn") {
    const session = captureSession;
    session?.close();
    clearCapture(session);
  }
  active?.abort();
  active = undefined;
  micMode = undefined;
  finishMic = undefined;
  currentStream = "";
  activeSpeechStream = undefined;
  ready();
  if (resumeWake) window.setTimeout(() => void ensureWakeArmed(), 0);
}
function begin() {
  stop();
  active = new AbortController();
  return active;
}
function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method 'request': Error: /,
    "",
  );
}
function failed(turn: AbortController, error: unknown) {
  if (active !== turn) return;
  stop();
  setPhase("unavailable", "Needs attention.", errorText(error));
}
async function request<T>(
  job: Record<string, unknown>,
  signal?: AbortSignal,
  stream = false,
) {
  signal?.throwIfAborted();
  const id = crypto.randomUUID();
  if (stream) {
    currentStream = id;
    streamedReply = "";
  }
  const cancel = () => bridge.cancel(id);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const result = await bridge.request(id, job);
    signal?.throwIfAborted();
    return result as T;
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (currentStream === id) currentStream = "";
  }
}
bridge.onDelta((id, text) => {
  if (id !== currentStream) return;
  streamedReply += text;
  if (document.body.dataset.phase === "thinking") {
    setPhase("replying", "Replying.", "Receiving text from the chat model.");
  }
  caption("MIRANDA", speechCaption(streamedReply, true));
  activeSpeechStream?.append(text);
});
bridge.onWakeState((state) => {
  wakeRuntimeState = state;
  if (state === "armed") {
    wakeDetectorReady = true;
    wakeSequence = 0;
    wakePendingLength = 0;
    wakeFrameStarts.clear();
    wakeActivity.clear();
  } else if (state !== "active") {
    wakeDetectorReady = false;
  }
  renderWakeControl();
  if (!active && (state === "armed" || state === "loading")) ready();
});
bridge.onWakeActivity(handleWakeActivity);
bridge.onWakeTriggered(handleWakeTriggered);
bridge.onWakeError((message) => {
  wakeError = message;
  wakeRuntimeState = "error";
  wakeDetectorReady = false;
  if (micMode === "wake") {
    active?.abort();
    active = undefined;
    micMode = undefined;
    finishMic = undefined;
    const session = captureSession;
    session?.close();
    clearCapture(session, false);
  } else if (captureOwner === "wake") {
    const session = captureSession;
    session?.close();
    clearCapture(session, false);
  }
  setPhase(
    "unavailable",
    "Wake activation unavailable.",
    `${wakeError} Hold the mic to speak, or turn Wake off.`,
  );
});

async function speak(turn: AbortController, text: string, voice: string) {
  setPhase("synthesizing", "Preparing voice.", "Generating speech on this PC.");
  const audio = await request<string>(
    { op: "speak", text, voice },
    turn.signal,
  );
  await playWave(audio, turn.signal, () =>
    setPhase(
      "speaking",
      "Speaking.",
      "Hold the mic for a new turn, or press Esc to stop.",
    ), onSamples
  );
}
class SentenceSpeechStream {
  private pending = "";
  private received = "";
  private playback = Promise.resolve();
  private failure: unknown;
  private player: ReturnType<typeof createWavePlayer> | undefined;
  private sequence = 0;
  private failedAt = Infinity;

  constructor(
    private readonly turn: AbortController,
    private readonly voice: string,
  ) {}

  append(text: string) {
    this.received += text;
    this.pending += text;
    const sentences = Array.from(sentenceSegmenter.segment(this.pending));
    if (sentences.length < 2) return;
    let remainder = "";
    for (const sentence of sentences.slice(0, -1)) {
      remainder += sentence.segment;
      // Keep brief greetings and acknowledgments with what follows so Nano
      // doesn't synthesize a separate clip just for “Good morning” or “Sure.”
      const words = speechCaption(remainder).match(/[\p{L}\p{N}]+/gu);
      if (words && words.length > 3 && !abbreviatedSentence.test(sentence.segment.trimStart())) {
        this.enqueue(remainder);
        remainder = "";
      }
    }
    this.pending = remainder + sentences[sentences.length - 1].segment;
  }

  private enqueue(text: string) {
    const sentence = text.trim();
    if (!sentence || this.failure) return;
    if (document.body.dataset.phase === "replying") {
      setPhase("synthesizing", "Preparing voice.", "Generating speech as Miranda replies.");
    }
    const sequence = this.sequence++;
    const audio = request<string>(
      { op: "speak", text: sentence, voice: this.voice },
      this.turn.signal,
    ).catch((error) => {
      this.failure ??= error;
      this.failedAt = Math.min(this.failedAt, sequence);
      return undefined;
    });
    this.playback = this.playback.then(async () => {
      if (sequence >= this.failedAt) return;
      const wave = await audio;
      if (!wave || sequence >= this.failedAt) return;
      this.player ??= createWavePlayer(this.turn.signal, onSamples);
      await this.player.play(wave, () =>
        setPhase(
          "speaking",
          "Speaking.",
          "Hold the mic for a new turn, or press Esc to stop.",
        ),
      );
    }).catch((error) => {
      this.failure ??= error;
    });
  }

  async finish(answer: string) {
    if (answer.startsWith(this.received)) {
      this.pending += answer.slice(this.received.length);
    }
    this.enqueue(this.pending);
    this.pending = "";
    await this.playback;
    this.player?.close();
    if (this.failure) throw this.failure;
  }
}
async function send(turn: AbortController, text: string, spoken: boolean) {
  const user = { role: "user" as const, content: text };
  latestReply = "";
  caption("YOU", text);
  el("turn-count").textContent =
    `TURN ${String(exchange.length / 2 + 1).padStart(2, "0")}`;
  setPhase("thinking", "Thinking.", "Waiting for the chat model.");
  let model = config.model;
  if (!model) {
    const models = await request<string[]>(
      { op: "models", endpoint: config.endpoint, key: apiKey },
      turn.signal,
    );
    model = models.find((id) => !/embed/i.test(id)) || "";
    if (!model)
      throw new Error(
        "Load a chat model in LM Studio, then select it in Connections.",
      );
  }
  const messages = [
    {
      role: "system",
      content:
        "You are Miranda, a calm, precise desktop voice assistant. Answer conversationally and concisely. This build can converse but cannot perform desktop actions." +
        (config.voice === "miranda:auto"
          ? " When a subtle vocal reaction fits the moment, you may use one inline cue: [chuckle], [sigh], [gasp], or [laugh]. Most replies need no cue."
          : config.voice.startsWith("kokoro:")
            ? " For spoken replies, sound warm and genuinely engaged while staying grounded. Vary sentence length and rhythm; use contractions and natural commas or dashes to shape pauses, and let curiosity, reassurance, or delight show in the wording. Reserve exclamation points for real excitement. Avoid repetitive, list-like cadence, forced cheerfulness, stage directions, and bracketed vocal cues."
            : ""),
    },
    ...exchange,
    user,
  ];
  const canStreamSpeech = spoken && config.auto && (
    config.voice === "miranda:auto"
      ? voiceStage?.cpu === "ready" || voiceStage?.gpu === "ready"
      : config.voice.startsWith("kokoro:") && voiceStage?.kokoro === "ready"
  );
  const speechStream = canStreamSpeech
    ? new SentenceSpeechStream(turn, config.voice)
    : undefined;
  activeSpeechStream = speechStream;
  let answer: string;
  try {
    answer = await request<string>(
      { op: "chat", endpoint: config.endpoint, key: apiKey, model, messages },
      turn.signal,
      true,
    );
  } catch (error) {
    if (activeSpeechStream === speechStream) activeSpeechStream = undefined;
    throw error;
  }
  if (activeSpeechStream === speechStream) activeSpeechStream = undefined;
  const visible = speechCaption(answer);
  exchange.push(user, { role: "assistant", content: visible });
  if (log.open) renderLog();
  latestReply = answer;
  caption("MIRANDA", visible);
  if (speechStream) await speechStream.finish(answer);
  else if (spoken && config.auto) await speak(turn, answer, config.voice);
  if (active === turn) {
    active = undefined;
    ready();
    void ensureWakeArmed();
  }
}
async function pressMic(mode: MicMode = "hold") {
  if (micMode || calibrationOpen) return;
  const turn = begin();
  micMode = mode;
  if (wakeLifetime && !captureSession) {
    wakeLifetime.abort();
    wakeLifetime = undefined;
    wakeRuntimeState = "off";
    captureWasWake = false;
  }
  if (captureSession && captureOwner === "wake") {
    bridge.stopWake();
    wakeDetectorReady = false;
    wakeRuntimeState = "off";
    clearWakeBuffers();
    captureOwner = "turn";
    captureSession.startRecording();
    const session = captureSession;
    finishMic = () => finishCapture(session);
    setPhase(
      "listening",
      "Listening.",
      mode === "headset"
        ? "Press Play/Pause again to send. Esc discards this recording."
        : "Release to send. Esc discards this recording.",
    );
    return;
  }
  setPhase(
    "opening",
    "Opening microphone.",
    mode === "headset" ? "Wait until Listening appears." : "Keep holding until Listening appears.",
  );
  try {
    const session = await openMic(
      turn.signal,
      onSamples,
      config.inputDevice,
      onWakeAudioFrame,
    );
    if (active !== turn) {
      session.close();
      return;
    }
    void refreshInputDevices();
    captureSession = session;
    captureOwner = "turn";
    captureWasWake = false;
    session.startRecording();
    finishMic = () => finishCapture(session);
    setPhase(
      "listening",
      "Listening.",
      mode === "headset"
        ? "Press Play/Pause again to send. Esc discards this recording."
        : "Release to send. Esc discards this recording.",
    );
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      failed(
        turn,
        "Allow desktop microphone access in Windows privacy settings, or type a message below.",
      );
    } else {
      failed(turn, error);
    }
  }
}
function stripWakePhrase(text: string) {
  return text.replace(/^\s*(?:hey|hi)[,\s]+miranda\b[,.!?:;—-]*\s*/i, "").trim();
}
async function releaseMic(mode: MicMode = "hold") {
  if (micMode !== mode || !active) return;
  micMode = undefined;
  const turn = active;
  if (!finishMic) {
    stop();
    return;
  }
  const finish = finishMic;
  finishMic = undefined;
  try {
    setPhase(
      "transcribing",
      "Reading your voice.",
      config.recognizer === "whisper"
        ? "Transcribing locally with Whisper."
        : "Transcribing with Windows speech recognition.",
    );
    const audio = await finish();
    const transcript = await request<string>(
      { op: "transcribe", audio, recognizer: config.recognizer },
      turn.signal,
    );
    const text = mode === "wake" ? stripWakePhrase(transcript) : transcript.trim();
    if (!text) {
      caption(
        "YOU",
        mode === "wake"
          ? "Wake phrase heard, but no command was recognized."
          : "No speech was recognized. Try again or choose another recognizer in settings.",
      );
      if (active === turn) {
        active = undefined;
        ready();
        void ensureWakeArmed();
      }
      return;
    }
    await send(turn, text, true);
  } catch (error) {
    failed(turn, error);
  }
}
const talk = button("talk");
talk.onpointerdown = (event) => {
  if (event.button !== 0) return;
  talk.setPointerCapture(event.pointerId);
  void pressMic();
};
talk.onpointerup = () => void releaseMic();
talk.onpointercancel = () => {
  if (micMode === "hold") stop();
};
window.addEventListener("blur", () => {
  if (micMode === "hold") stop();
});
bridge.onHeadsetToggle(() => {
  if (micMode === "headset") {
    void releaseMic("headset");
  } else if (!modalOpen()) {
    void pressMic("headset");
  }
});
function micKey(event: KeyboardEvent) {
  if (
    modalOpen() ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  )
    return false;
  if (event.target === talk)
    return event.code === "Space" || event.code === "Enter";
  return (
    event.code === "Space" &&
    !(
      event.target instanceof Element &&
      event.target.closest("input,select,button,textarea")
    )
  );
}
let keyHeld = "";
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modalOpen()) {
    stop();
    return;
  }
  if (micKey(event)) {
    event.preventDefault();
    if (!event.repeat) {
      keyHeld = event.code;
      void pressMic();
    }
  }
});
window.addEventListener("keyup", (event) => {
  if (event.code === keyHeld) {
    keyHeld = "";
    event.preventDefault();
    void releaseMic();
  }
});
el<HTMLFormElement>("compose").onsubmit = (event) => {
  event.preventDefault();
  const draft = input("draft");
  const text = draft.value.trim();
  if (!text) return;
  draft.value = "";
  pauseWakeCapture();
  const turn = begin();
  void send(turn, text, false).catch((error) => {
    if (active === turn && !draft.value) draft.value = text;
    failed(turn, error);
  });
};
button("stop").onclick = stop;
button("new-session").onclick = () => {
  if (!exchange.length && !active) return;
  if (!window.confirm("Start a new session? This clears the current transcript and cancels any active turn."))
    return;
  stop();
  exchange.length = 0;
  latestReply = "";
  caption("LIVE CAPTION", "");
  el("turn-count").textContent = "TURN —";
  renderLog();
  ready();
  void ensureWakeArmed();
};
button("wake-toggle").onclick = () => {
  if (config.wakeEnabled && wakeRuntimeState === "error") {
    wakeRuntimeState = "off";
    wakeError = "";
    renderWakeControl();
    void ensureWakeArmed();
    return;
  }
  config.wakeEnabled = !config.wakeEnabled;
  localStorage.setItem("console.v1", JSON.stringify(config));
  if (config.wakeEnabled) {
    wakeRuntimeState = "off";
    wakeError = "";
    renderWakeControl();
    void ensureWakeArmed();
  } else {
    if (micMode === "wake") stop();
    pauseWakeCapture();
    ready();
  }
};
button("replay").onclick = () => {
  pauseWakeCapture();
  const turn = begin();
  void speak(turn, latestReply, config.voice).then(
    () => {
      if (active === turn) stop();
    },
    (error) => failed(turn, error),
  );
};
button("minimize").onclick = () => bridge.windowAction("minimize");
button("quit").onclick = () => bridge.windowAction("close");

function showConnection(online: boolean) {
  button("connection").textContent = online
    ? "MODEL · CONNECTED"
    : "MODEL · SETUP";
}
function updateRecognizerInfo() {
  el("recognizer-info").textContent =
    el<HTMLSelectElement>("recognizer").value === "whisper"
      ? "English Whisper runs locally on the CPU. Install it with npm.cmd run setup:stt; audio stays on this PC."
      : "Uses the installed Windows English desktop recognizer. Recognition quality depends on the Windows speech engine.";
}
async function discover(inSheet: boolean) {
  const seq = ++discovery;
  const endpoint = inSheet ? input("endpoint").value.trim() : config.endpoint;
  const key = inSheet ? input("key").value : apiKey;
  el("model-info").textContent = "Connecting…";
  try {
    const ids = await request<string[]>({ op: "models", endpoint, key });
    if (seq !== discovery) return;
    const options = ids.map((id) => new Option(id, id));
    el("models").replaceChildren(...options);
    if (inSheet && !input("model").value)
      input("model").value = ids.find((id) => !/embed/i.test(id)) || "";
    el("model-info").textContent =
      `${ids.length} model IDs returned. Select a chat model or enter its ID.`;
    if (endpoint === config.endpoint && key === apiKey)
      showConnection(ids.length > 0);
  } catch (error) {
    if (seq !== discovery) return;
    el("model-info").textContent = errorText(error);
    if (endpoint === config.endpoint && key === apiKey) showConnection(false);
  }
}
function openSettings() {
  pauseWakeCapture();
  stop();
  input("endpoint").value = config.endpoint;
  input("key").value = apiKey;
  input("model").value = config.model;
  el<HTMLSelectElement>("recognizer").value = config.recognizer;
  updateRecognizerInfo();
  input("auto").checked = config.auto;
  input("headset-shortcut").checked = config.headsetShortcut;
  input("nano-gpu").checked = config.nanoGpu;
  el<HTMLSelectElement>("glass-blur").value = config.glassBlur;
  input("glass-tint").value = String(config.glassTint);
  el("glass-tint-value").textContent = `${config.glassTint}%`;
  input("liquid-glass").checked = config.liquidGlass;
  button("preview").disabled = false;
  el("voice-info").textContent =
    "Miranda uses Kokoro while Nano warms up or is unavailable.";
  const select = el<HTMLSelectElement>("voice");
  select.value = config.voice;
  settings.showModal();
  void discover(true);
  void request<string[]>({ op: "voices" }).then(
    (names) => {
      const previous = select.selectedIndex < 0 ? config.voice : select.value;
      el("windows-voices").replaceChildren(
        new Option("System default", ""),
        ...names.map((name) => new Option(name, name)),
      );
      select.value = previous;
      if (select.selectedIndex < 0) select.value = defaults.voice;
    },
    (error) => {
      el("voice-info").textContent = errorText(error);
    },
  );
}
button("connection").onclick = openSettings;
button("settings-open").onclick = openSettings;
el<HTMLSelectElement>("recognizer").onchange = updateRecognizerInfo;
input("glass-tint").oninput = () => {
  el("glass-tint-value").textContent = `${input("glass-tint").value}%`;
  previewGlassAppearance();
};
el<HTMLSelectElement>("glass-blur").onchange = previewGlassAppearance;
input("liquid-glass").onchange = () => {
  config.liquidGlass = input("liquid-glass").checked;
  localStorage.setItem("console.v1", JSON.stringify(config));
  applyLiquidGlass();
};
const desktopRefraction = input("desktop-refraction-toggle");
const desktopRefractionStatus = el("desktop-refraction-status");
let refraction: ReturnType<typeof createDesktopRefraction> | undefined;
let captureAttempt = 0;
let refractionPlacement: RefractionPlacement | undefined;

function stopDesktopRefraction(message: string) {
  captureAttempt++;
  refraction?.destroy();
  refraction = undefined;
  refractionPlacement = undefined;
  desktopRefraction.checked = false;
  desktopRefractionStatus.textContent = message;
  bridge.stopDesktopRefraction();
}

async function startDesktopRefraction(status: string) {
  const attempt = ++captureAttempt;
  desktopRefractionStatus.textContent = status;
  let stream: MediaStream | undefined;
  try {
    // The crop only covers Miranda, so full display-rate capture is unnecessary.
    stream = await navigator.mediaDevices.getDisplayMedia({ audio: false, video: { frameRate: { ideal: 24, max: 30 } } });
    if (attempt !== captureAttempt) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    refraction = createDesktopRefraction(stream, config.glassBlur, () => stopDesktopRefraction("Capture ended."));
    if (refractionPlacement) refraction.place(refractionPlacement);
    desktopRefractionStatus.textContent = "Capturing this display locally";
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    if (attempt === captureAttempt) {
      console.warn("Desktop refraction could not start:", error instanceof Error ? `${error.name}: ${error.message}` : error);
      stopDesktopRefraction("Live refraction is unavailable. Standard glass is active.");
    }
  }
}

desktopRefraction.onchange = () => {
  if (desktopRefraction.checked) {
    void startDesktopRefraction("Starting display capture…");
  } else {
    stopDesktopRefraction("Off");
  }
};

window.addEventListener("desktop-refraction-switch", () => {
  if (!desktopRefraction.checked) return;
  refraction?.destroy();
  refraction = undefined;
  refractionPlacement = undefined;
  void startDesktopRefraction("Switching displays…");
});
button("input-device-trigger").onclick = () => {
  const menu = el<HTMLDivElement>("input-device-menu");
  if (menu.hidden) {
    const selected = Math.max(
      0,
      inputOptions.findIndex((option) => option.id === config.inputDevice),
    );
    renderInputDevices(selected);
  } else {
    closeInputDevices(false);
  }
};
button("input-device-trigger").onkeydown = (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const selected = Math.max(
      0,
      inputOptions.findIndex((option) => option.id === config.inputDevice),
    );
    renderInputDevices(selected);
    event.preventDefault();
  } else if (event.key === "Escape") {
    closeInputDevices(false);
  }
};
window.addEventListener("pointerdown", (event) => {
  if (!(event.target instanceof Element) || !event.target.closest(".device-picker"))
    closeInputDevices(false);
});
window.addEventListener("resize", () => {
  if (!el<HTMLDivElement>("input-device-menu").hidden) positionInputDevices();
});
function previewGlassAppearance() {
  if (location.hash !== "#glass") return;
  const tint = Number(input("glass-tint").value);
  const blur = el<HTMLSelectElement>("glass-blur").value;
  config.glassBlur = blur;
  config.glassTint = tint;
  localStorage.setItem("console.v1", JSON.stringify(config));
  applyGlassAppearance(blur, tint);
}
function applyLiquidGlass() {
  if (config.liquidGlass && !removeLiquidGlass) {
    removeLiquidGlass = mountLiquidGlass();
  } else if (!config.liquidGlass && removeLiquidGlass) {
    removeLiquidGlass();
    removeLiquidGlass = undefined;
  }
}
function applyGlassAppearance(blur: string, tint: number) {
  if (location.hash !== "#glass") return;
  bridge.setGlassAppearance(blur, tint);
  refraction?.setBlur(blur);
  document.documentElement.style.setProperty("--glass-tint-factor", String(tint / 34));
  const tintStrength = tint / 75;
  document.documentElement.style.setProperty(
    "--glass-menu-tint-top",
    String(0.34 + tintStrength * 0.42),
  );
  document.documentElement.style.setProperty(
    "--glass-menu-tint-bottom",
    String(0.44 + tintStrength * 0.4),
  );
}
button("discover").onclick = () => void discover(true);
input("endpoint").oninput = () => {
  discovery++;
  input("key").value = "";
  input("model").value = "";
  el("models").replaceChildren();
  el("model-info").textContent =
    "Discover models at this address, or enter an ID.";
};
button("preview").onclick = async () => {
  const turn = begin();
  previewTurn = turn;
  button("preview").disabled = true;
  el("voice-info").textContent = "Preparing preview…";
  try {
    const voice = el<HTMLSelectElement>("voice").value;
    await speak(
      turn,
      voice === "miranda:auto"
        ? "Miranda here. [chuckle] Ready when you are."
        : "Miranda here. Ready when you are.",
      voice,
    );
    if (active === turn) el("voice-info").textContent = "Preview complete.";
  } catch (error) {
    if (active === turn) el("voice-info").textContent = errorText(error);
  } finally {
    if (previewTurn === turn) previewTurn = undefined;
    if (active === turn) {
      stop();
      button("preview").disabled = false;
    }
  }
};
async function applyHeadsetShortcut(enabled: boolean) {
  const info = el("headset-shortcut-info");
  try {
    const applied = await bridge.setHeadsetShortcut(enabled);
    info.textContent = applied
      ? "Press once to start listening and again to send. Takes over Play/Pause while Miranda is running."
      : "Play/Pause is unavailable. Close any app that has reserved the media key, or turn this setting off.";
    return applied;
  } catch (error) {
    info.textContent = errorText(error);
    return false;
  }
}
button("save").onclick = async () => {
  const endpoint = input("endpoint").value.trim();
  try {
    if (!["https:", "http:"].includes(new URL(endpoint).protocol))
      throw new Error();
  } catch {
    el("model-info").textContent = "Enter a valid HTTP or HTTPS API base URL.";
    return;
  }
  const headsetShortcut = input("headset-shortcut").checked;
  if (headsetShortcut !== config.headsetShortcut || headsetShortcut) {
    const save = button("save");
    save.disabled = true;
    const applied = await applyHeadsetShortcut(headsetShortcut);
    save.disabled = false;
    if (!applied) return;
  }
  Object.assign(config, {
    endpoint,
    model: input("model").value.trim(),
    recognizer: el<HTMLSelectElement>("recognizer").value,
    auto: input("auto").checked,
    headsetShortcut,
    nanoGpu: input("nano-gpu").checked,
    voice: el<HTMLSelectElement>("voice").value,
    glassBlur: el<HTMLSelectElement>("glass-blur").value,
    glassTint: Number(input("glass-tint").value),
  });
  apiKey = input("key").value;
  updateRecognizerInfo();
  localStorage.setItem("console.v1", JSON.stringify(config));
  bridge.setNanoGpu(config.nanoGpu && config.voice === defaults.voice);
  renderVoiceStage();
  applyGlassAppearance(config.glassBlur, config.glassTint);
  settings.close();
  void discover(false);
};
settings.addEventListener("close", () => {
  applyGlassAppearance(config.glassBlur, config.glassTint);
  if (previewTurn && active === previewTurn) stop();
  void ensureWakeArmed();
});
document.querySelectorAll<HTMLButtonElement>("[data-dismiss]").forEach((b) => {
  b.onclick = () => b.closest("dialog")?.close();
});
const calibrationButton = button("calibration-open");
calibrationButton.onclick = () => {
  void bridge.openCalibration().catch((error) => {
    caption("VOICE CALIBRATION", errorText(error));
  });
};
calibrationButton.oncontextmenu = (event) => {
  event.preventDefault();
  void bridge.copyCalibrationUrl().then(() => {
    caption("VOICE CALIBRATION", "Calibration URL copied to clipboard.");
  }).catch((error) => {
    caption("VOICE CALIBRATION", errorText(error));
  });
};
bridge.onCalibrationPresence((present) => {
  calibrationOpen = present;
  if (present) {
    pauseWakeCapture();
    if (micMode) stop();
    else if (!active) ready();
  } else {
    void ensureWakeArmed();
  }
});
function renderLog() {
  el("entries").replaceChildren(
    ...exchange.map((item) => {
      const entry = document.createElement("div");
      entry.className = "entry";
      const label = document.createElement("span");
      label.className = "eyebrow";
      label.textContent = item.role === "user" ? "YOU" : "MIRANDA";
      const content = document.createElement("p");
      content.textContent = item.content;
      entry.append(label, content);
      return entry;
    }),
  );
  if (!exchange.length)
    el("entries").textContent = "Completed turns will appear here.";
}
button("log-open").onclick = () => {
  if (micMode) stop();
  pauseWakeCapture();
  renderLog();
  log.showModal();
};
log.addEventListener("close", () => void ensureWakeArmed());

// An asymmetric pair of machined edges becomes a six-blade optical aperture.
const ns = "http://www.w3.org/2000/svg";
for (let i = 0; i < 6; i++) {
  const blade = document.createElementNS(ns, "path");
  blade.setAttribute(
    "d",
    "M-7 -70 C17 -72 45 -58 56 -37 L22 -42 L-9 -14 L4 -42 Z",
  );
  blade.setAttribute("transform", `rotate(${i * 60 + 11})`);
  el("blades").append(blade);
}
for (let i = 0; i < 72; i++) {
  const tick = document.createElementNS(ns, "path");
  tick.setAttribute("d", i % 6 ? "M0 -100v2" : "M0 -102v6");
  tick.setAttribute("transform", `rotate(${i * 5})`);
  tick.setAttribute("stroke", i % 6 ? "#718f9c" : "#bad8e0");
  el("calibration").append(tick);
}
caption("LIVE CAPTION", "");
if (location.hash === "#glass") {
  onSamples = mountGlass(bridge.setGlassShape);
  applyGlassAppearance(config.glassBlur, config.glassTint);
  applyLiquidGlass();
  bridge.onDesktopRefractionPlacement((placement) => {
    if (!placement) {
      if (desktopRefraction.checked) stopDesktopRefraction("Capture ended. Switch on to start again.");
      return;
    }
    if (!desktopRefraction.checked) return;
    refractionPlacement = placement;
    refraction?.place(placement);
  });
}
ready();
renderWakeControl();
void refreshInputDevices();
if (config.wakeEnabled) void ensureWakeArmed();
navigator.mediaDevices.addEventListener("devicechange", () => {
  const restartWake = config.wakeEnabled && captureOwner === "wake";
  if (restartWake) pauseWakeCapture();
  void refreshInputDevices().then(() => {
    if (restartWake) void ensureWakeArmed();
  });
});
bridge.onVoiceStage(setVoiceStage);
bridge.setNanoGpu(config.nanoGpu && config.voice === defaults.voice);
if (config.headsetShortcut) void applyHeadsetShortcut(true);
void bridge.voiceStage().then((stage) => {
  if (!voiceStage) setVoiceStage(stage);
});
void discover(false);
