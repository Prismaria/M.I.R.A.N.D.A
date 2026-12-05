const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");

function createNanoWorker(root, onStatus, args = []) {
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
    child.stdin.write(JSON.stringify({ id, text: request.text }) + "\n");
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
      console.warn("Chatterbox Nano unavailable:", error.message);
      onStatus(state);
    }
  }

  return {
    get state() { return state; },
    start() {
      const python = path.join(
        process.env.LOCALAPPDATA, "MIRANDA", "chatterbox", ".venv", "Scripts", "python.exe",
      );
      child = spawn(python, ["-u", path.join(root, "backend", "nano_voice.py"), ...args], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      child.on("error", unavailable);
      child.stdin.on("error", unavailable);
      child.on("close", () => unavailable(new Error("Nano worker exited.")));
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (state === "fallback") return;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          unavailable(new Error("Nano worker returned unreadable output."));
          return;
        }
        if (message.kind === "ready") {
          state = "ready";
          onStatus(state);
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
    speak(id, text) {
      return new Promise((resolve, reject) => {
        queued.set(id, { text, resolve, reject });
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
      for (const request of queued.values()) request.reject(new Error("Nano worker switched."));
      queued.clear();
      child?.stdin.end();
    },
  };
}

module.exports = { createNanoWorker };
