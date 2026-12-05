const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");

function createKokoroWorker(root, onStatus) {
  let child;
  let state = "warming";
  let running;
  let stopping = false;
  const queued = new Map();

  function dispatch() {
    if (stopping || state !== "ready" || running || !queued.size) return;
    const [id, request] = queued.entries().next().value;
    queued.delete(id);
    running = { id, ...request };
    child.stdin.write(JSON.stringify({
      id,
      text: request.text,
      voice: request.voice,
    }) + "\n");
  }

  function unavailable(error) {
    if (state === "fallback") return;
    state = "fallback";
    child?.kill();
    running?.reject(error);
    running = undefined;
    for (const request of queued.values()) request.reject(error);
    queued.clear();
    if (!stopping) {
      console.warn("Kokoro worker unavailable:", error.message);
      onStatus(state);
    }
  }

  return {
    get state() { return state; },
    start() {
      const python = process.env.MIRANDA_TTS_PYTHON ||
        path.join(root, ".venv-tts", "Scripts", "python.exe");
      child = spawn(python, [
        "-u",
        path.join(root, "backend", "kokoro_voice.py"),
      ], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      child.on("error", unavailable);
      child.stdin.on("error", unavailable);
      child.on("close", () => unavailable(new Error("Kokoro worker exited.")));
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (state === "fallback") return;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          unavailable(new Error("Kokoro worker returned unreadable output."));
          return;
        }
        if (message.kind === "ready") {
          state = "ready";
          onStatus(state);
          dispatch();
        } else if (message.id === undefined && message.kind === "error") {
          unavailable(new Error(message.value));
        } else if (running && running.id === message.id) {
          const request = running;
          running = undefined;
          if (message.kind === "result") request.resolve(message.value);
          else request.reject(new Error(message.value));
          dispatch();
        }
      });
    },
    speak(id, text, voice) {
      return new Promise((resolve, reject) => {
        if (state === "fallback" || stopping) {
          reject(new Error("Kokoro worker is unavailable."));
          return;
        }
        queued.set(id, { text, voice, resolve, reject });
        dispatch();
      });
    },
    cancel(id) {
      const request = queued.get(id) || (running?.id === id ? running : undefined);
      queued.delete(id);
      request?.reject(new Error("Request stopped before completion."));
    },
    stop() {
      stopping = true;
      for (const request of queued.values())
        request.reject(new Error("Kokoro worker stopped."));
      queued.clear();
      running?.reject(new Error("Kokoro worker stopped."));
      running = undefined;
      child?.stdin.end();
    },
  };
}

module.exports = { createKokoroWorker };
