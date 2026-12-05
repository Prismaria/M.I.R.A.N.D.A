const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");

function createWakeWorker(root, notify) {
  let child;
  let ready = false;
  let intentionalStop = new WeakSet();
  let state = "off";

  function publish(next) {
    if (state === next) return;
    state = next;
    notify("wake-state", state);
  }

  function start() {
    if (child) return;
    publish("loading");
    const python =
      process.env.MIRANDA_WAKE_PYTHON ||
      process.env.MIRANDA_TTS_PYTHON ||
      path.join(root, ".venv-tts", "Scripts", "python.exe");
    const worker = spawn(python, [path.join(root, "backend", "wake_worker.py")], {
      windowsHide: true,
      stdio: "pipe",
    });
    child = worker;
    ready = false;
    createInterface({ input: worker.stdout }).on("line", (line) => {
      try {
        const { kind, value } = JSON.parse(line);
        if (kind === "state" && value === "ready") {
          ready = true;
          publish("armed");
        } else if (kind === "activity") {
          notify("wake-activity", value);
        } else if (kind === "wake") {
          publish("active");
          notify("wake-triggered", value);
        } else if (kind === "error") {
          ready = false;
          publish("error");
          notify("wake-error", value);
        }
      } catch {
        ready = false;
        publish("error");
        notify("wake-error", "The local wake worker returned unreadable output.");
      }
    });
    worker.stderr.setEncoding("utf8").on("data", (data) => {
      console.error("Wake worker:", data.trimEnd());
    });
    worker.stdin.on("error", (error) => {
      if (child !== worker || intentionalStop.has(worker)) return;
      ready = false;
      publish("error");
      notify("wake-error", error.message);
    });
    worker.on("error", (error) => {
      if (child !== worker) return;
      ready = false;
      publish("error");
      notify("wake-error", error.message);
    });
    worker.on("close", (code) => {
      if (child !== worker) return;
      child = undefined;
      ready = false;
      if (intentionalStop.has(worker)) {
        publish("off");
      } else if (code !== 0) {
        publish("error");
        notify("wake-error", "The local wake worker stopped unexpectedly.");
      } else {
        publish("off");
      }
    });
  }

  function frame(sequence, pcm) {
    if (!child || !ready) return;
    const audio = Buffer.from(pcm);
    const packet = Buffer.allocUnsafe(4 + audio.length);
    packet.writeUInt32LE(sequence);
    audio.copy(packet, 4);
    child.stdin.write(packet);
  }

  function stop() {
    const worker = child;
    if (!worker) {
      publish("off");
      return;
    }
    intentionalStop.add(worker);
    child = undefined;
    ready = false;
    worker.kill();
    publish("off");
  }

  return { start, frame, stop };
}

module.exports = { createWakeWorker };
