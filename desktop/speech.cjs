const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");

function createSpeechWorker(root) {
  let child;
  let state = "off";
  let running;
  let stopping = false;
  const queued = new Map();

  function rejectQueued(error) {
    for (const request of queued.values()) request.reject(error);
    queued.clear();
  }

  function fail(worker, error) {
    if (worker && child !== worker) return;
    state = "failed";
    child = undefined;
    running?.reject(error);
    running = undefined;
    rejectQueued(error);
    if (!stopping) console.error("Whisper worker:", error.message);
  }

  function dispatch() {
    if (state !== "ready" || running || !queued.size) return;
    const [id, request] = queued.entries().next().value;
    queued.delete(id);
    running = { id, ...request, cancelled: false };
    try {
      child.stdin.write(JSON.stringify({ op: "transcribe", id, audio: request.audio }) + "\n");
    } catch (error) {
      fail(child, error);
    }
  }

  function start() {
    if (child || stopping) return;
    const python =
      process.env.MIRANDA_SPEECH_PYTHON ||
      path.join(process.env.LOCALAPPDATA, "MIRANDA", "speech", ".venv", "Scripts", "python.exe");
    const worker = spawn(python, ["-u", path.join(root, "backend", "speech_worker.py")], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    child = worker;
    state = "starting";
    worker.on("error", (error) => fail(worker, error));
    worker.stdin.on("error", (error) => fail(worker, error));
    worker.stderr.setEncoding("utf8").on("data", (data) => {
      console.error("Whisper worker:", data.trimEnd());
    });
    worker.on("close", (code) => {
      if (child !== worker) return;
      fail(worker, new Error(`Whisper worker exited${code === null ? "" : ` (${code})`}.`));
    });
    createInterface({ input: worker.stdout }).on("line", (line) => {
      if (child !== worker) return;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        fail(worker, new Error("Whisper worker returned unreadable output."));
        worker.kill();
        return;
      }
      if (message.kind === "ready") {
        state = "ready";
        dispatch();
      } else if (message.kind === "error" && message.id === undefined) {
        fail(worker, new Error(message.value));
        worker.kill();
      } else if (running?.id === message.id) {
        const request = running;
        running = undefined;
        if (!request.cancelled) {
          if (message.kind === "result") request.resolve(message.value);
          else request.reject(new Error(message.value));
        }
        dispatch();
      }
    });
  }

  return {
    transcribe(id, audio) {
      return new Promise((resolve, reject) => {
        queued.set(id, { audio, resolve, reject });
        start();
        dispatch();
      });
    },
    cancel(id) {
      const queuedRequest = queued.get(id);
      if (queuedRequest) {
        queued.delete(id);
        queuedRequest.reject(new Error("Request stopped before completion."));
      }
      if (running?.id === id && !running.cancelled) {
        running.cancelled = true;
        running.reject(new Error("Request stopped before completion."));
      }
    },
    stop() {
      stopping = true;
      rejectQueued(new Error("Speech worker stopped."));
      running?.reject(new Error("Speech worker stopped."));
      running = undefined;
      child?.kill();
      child = undefined;
      state = "off";
    },
  };
}

module.exports = { createSpeechWorker };
