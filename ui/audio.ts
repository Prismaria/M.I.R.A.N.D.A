export type SampleListener = (samples?: Float32Array) => void;
export type AudioFrameListener = (samples: Float32Array) => void;

export interface MicCapture {
  readonly deviceLabel: string;
  startRecording(preRoll?: Float32Array[]): void;
  finishRecording(): Promise<Uint8Array>;
  close(): void;
}

// Chromium resamples the input device to this context rate before the worklet.
const sampleRate = 16000;
const processor = `
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = true;
    this.port.onmessage = () => {
      this.active = false;
      this.port.postMessage(null);
    };
  }
  process(inputs) {
    const channel = inputs[0][0];
    if (this.active && channel) this.port.postMessage(channel);
    return this.active;
  }
}
registerProcessor('capture', Capture);`;

function wave(chunks: Float32Array[]) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  if (!length)
    throw new Error(
      "No audio captured. Hold the mic until you finish speaking.",
    );
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  function tag(offset: number, value: string) {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  }
  tag(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, 2 * sampleRate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, length * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      view.setInt16(offset, Math.max(-1, Math.min(1, sample)) * 32767, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

function meter(node: AudioNode, signal: AbortSignal, onSamples?: SampleListener) {
  const analyser = node.context.createAnalyser();
  node.connect(analyser);
  analyser.fftSize = 512;
  const samples = new Float32Array(analyser.fftSize);
  let frame = 0;
  function draw() {
    analyser.getFloatTimeDomainData(samples);
    onSamples?.(samples);
    let sum = 0;
    for (const value of samples) sum += value * value;
    document.body.style.setProperty(
      "--level",
      String(Math.min(1, 6 * Math.sqrt(sum / samples.length))),
    );
    frame = requestAnimationFrame(draw);
  }
  draw();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    signal.removeEventListener("abort", stop);
    cancelAnimationFrame(frame);
    node.disconnect(analyser);
    analyser.disconnect();
    onSamples?.();
    document.body.style.removeProperty("--level");
  };
  signal.addEventListener("abort", stop, { once: true });
  return stop;
}

export async function openMic(
  signal: AbortSignal,
  onSamples?: SampleListener,
  deviceId = "",
  onAudioFrame?: AudioFrameListener,
): Promise<MicCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
  });
  const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
  if (signal.aborted) {
    stopTracks();
    signal.throwIfAborted();
  }
  const context = new AudioContext({ sampleRate });
  const lifetime = new AbortController();
  const close = () => {
    lifetime.abort();
    stopTracks();
    if (context.state !== "closed") void context.close();
  };
  signal.addEventListener("abort", close, { once: true });
  const url = URL.createObjectURL(
    new Blob([processor], { type: "text/javascript" }),
  );
  try {
    await context.audioWorklet.addModule(url);
    await context.resume();
    signal.throwIfAborted();
    const input = context.createMediaStreamSource(stream);
    const gain = context.createGain();
    // Keep both the selected device and system default at unity gain.
    gain.gain.value = 1;
    input.connect(gain);
    let processed: AudioNode = gain;
    if (deviceId) {
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;
      processed.connect(limiter);
      processed = limiter;
    }
    const capture = new AudioWorkletNode(context, "capture");
    // Keep the processing graph live while preventing microphone monitoring.
    const silent = context.createGain();
    silent.gain.value = 0;
    processed.connect(capture).connect(silent).connect(context.destination);
    meter(processed, lifetime.signal, onSamples);
    let chunks: Float32Array[] | undefined;
    let resolveFinish: (() => void) | undefined;
    lifetime.signal.addEventListener("abort", () => resolveFinish?.(), { once: true });
    capture.port.onmessage = ({ data }) => {
      if (data === null) resolveFinish?.();
      else {
        chunks?.push(data);
        onAudioFrame?.(data);
      }
    };
    return {
      deviceLabel: stream.getAudioTracks()[0].label,
      startRecording(preRoll = []) {
        chunks = preRoll.slice();
      },
      async finishRecording() {
        if (!chunks) throw new Error("Microphone recording has not started.");
        const recorded = chunks;
        const flushed = new Promise<void>((resolve) => {
          resolveFinish = resolve;
        });
        capture.port.postMessage("finish");
        await flushed;
        resolveFinish = undefined;
        chunks = undefined;
        signal.removeEventListener("abort", close);
        close();
        signal.throwIfAborted();
        return wave(recorded);
      },
      close() {
        signal.removeEventListener("abort", close);
        close();
      },
    };
  } catch (error) {
    close();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createWavePlayer(signal: AbortSignal, onSamples?: SampleListener) {
  const context = new AudioContext();
  const lifetime = new AbortController();
  let end = () => {};
  const close = () => {
    lifetime.abort();
    if (context.state !== "closed") void context.close();
    end();
  };
  signal.addEventListener("abort", close, { once: true });
  return {
    async play(base64: string, started: () => void) {
      signal.throwIfAborted();
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const audio = await context.decodeAudioData(bytes.buffer);
      await context.resume();
      signal.throwIfAborted();
      const source = context.createBufferSource();
      const finished = new Promise<void>((resolve) => {
        end = resolve;
      });
      source.buffer = audio;
      source.playbackRate.value = 0.95;
      source.connect(context.destination);
      const stopMeter = meter(source, lifetime.signal, onSamples);
      source.onended = () => {
        stopMeter();
        end();
      };
      source.start();
      started();
      await finished;
      signal.throwIfAborted();
    },
    close() {
      signal.removeEventListener("abort", close);
      close();
    },
  };
}

export async function playWave(
  base64: string,
  signal: AbortSignal,
  started: () => void,
  onSamples?: SampleListener,
) {
  const player = createWavePlayer(signal, onSamples);
  try {
    await player.play(base64, started);
  } finally {
    player.close();
  }
}
