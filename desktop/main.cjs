const { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { glassWindowOptions, configureGlassBackdrop, configureGlassShape } = require("./glass.cjs");
const { configureDesktopRefraction } = require("./desktop-refraction.cjs");
const { createKokoroWorker } = require("./kokoro.cjs");
const { createNanoWorker } = require("./nano.cjs");
const { createWakeWorker } = require("./wake.cjs");
const { createSpeechWorker } = require("./speech.cjs");
const { createCalibrationStore } = require("./calibration.cjs");
const { createCalibrationWeb } = require("./calibration-web.cjs");

const root = path.resolve(__dirname, "..");
const page = path.join(root, "ui", "index.html");
const glassMode = process.argv.includes("--glass");
const pageURL = pathToFileURL(page).href + (glassMode ? "#glass" : "");
const headsetAccelerator = "MediaPlayPause";
if (glassMode && process.platform === "win32") {
  // The Windows Graphics Capture backend respects our window's capture exclusion.
  const features = app.commandLine.getSwitchValue("enable-features");
  app.commandLine.appendSwitch("enable-features", [features, "WebRtcAllowWgcScreenCapturer"].filter(Boolean).join(","));
}
const jobs = new Map();
let win;
let setGlassAppearance;
let setGlassShape;
const nano = createNanoWorker(root, publishVoiceStage);
const kokoro = createKokoroWorker(root, publishVoiceStage);
const speech = createSpeechWorker(root);
const calibration = createCalibrationStore(path.join(app.getPath("userData"), "voice-calibration"));
const wake = createWakeWorker(root, (channel, value) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
});
let gpu;
function voiceStage() {
  return { cpu: nano.state, gpu: gpu?.state ?? "off", kokoro: kokoro.state };
}
function publishVoiceStage() {
  if (win && !win.isDestroyed()) win.webContents.send("voice-stage", voiceStage());
}
const vocalizations = /\[(?:chuckle|sigh|gasp|laugh)\]/gi;

function fromPanel(event) {
  return (
    win &&
    event.sender === win.webContents &&
    event.senderFrame.url === pageURL
  );
}

const calibrationWeb = createCalibrationWeb(root, async (operation, data) => {
  switch (operation) {
    case "list": return calibration.list();
    case "create-mic": return calibration.createMic(data.type);
    case "update-mic": return calibration.updateMic(data);
    case "remove-mic": return calibration.removeMic(data.id);
    case "save": return calibration.save(data);
    case "audio": return calibration.audio(data.scenarioId, data.promptId);
    case "remove": return calibration.remove(data.scenarioId, data.promptId);
    case "export": {
      const selection = await dialog.showOpenDialog(win, {
        title: "Choose a folder for the calibration export",
        properties: ["openDirectory", "createDirectory"],
      });
      if (!selection.canceled) return calibration.exportTo(selection.filePaths[0]);
      return null;
    }
    default: throw new Error("Unknown calibration operation.");
  }
}, (present) => {
  if (win && !win.isDestroyed()) win.webContents.send("calibration-presence", present);
});

ipcMain.handle("calibration-open", async (event) => {
  if (!fromPanel(event)) throw new Error("Unknown panel.");
  await shell.openExternal(await calibrationWeb.url());
});
ipcMain.handle("calibration-copy-url", async (event) => {
  if (!fromPanel(event)) throw new Error("Unknown panel.");
  const url = await calibrationWeb.url();
  clipboard.writeText(url);
  return url;
});

ipcMain.handle("voice-stage", (event) => {
  if (!fromPanel(event)) throw new Error("Unknown panel.");
  return voiceStage();
});
ipcMain.on("wake-start", (event) => {
  if (fromPanel(event)) wake.start();
});
ipcMain.on("wake-stop", (event) => {
  if (fromPanel(event)) wake.stop();
});
ipcMain.on("wake-frame", (event, sequence, pcm) => {
  if (fromPanel(event)) wake.frame(sequence, pcm);
});
function releaseHeadsetShortcut() {
  if (globalShortcut.isRegistered(headsetAccelerator))
    globalShortcut.unregister(headsetAccelerator);
}
ipcMain.handle("headset-shortcut", (event, enabled) => {
  if (!fromPanel(event)) throw new Error("Unknown panel.");
  if (enabled !== true) {
    releaseHeadsetShortcut();
    return true;
  }
  return globalShortcut.isRegistered(headsetAccelerator) ||
    globalShortcut.register(headsetAccelerator, () => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
      win.webContents.send("headset-toggle");
    });
});
ipcMain.on("nano-gpu", (event, enabled) => {
  if (!fromPanel(event)) return;
  if (enabled === true && !gpu) {
    gpu = createNanoWorker(root, publishVoiceStage, ["--directml"]);
    gpu.start();
  } else if (enabled === false && gpu) {
    gpu.stop();
    gpu = undefined;
  }
  publishVoiceStage();
});

ipcMain.handle("request", async (event, id, job) => {
  if (!fromPanel(event)) throw new Error("Unknown panel.");
  if (jobs.has(id)) throw new Error("Duplicate request.");
  if (job.op === "speak" && job.voice === "miranda:auto") {
    for (const worker of [gpu, nano]) {
      if (worker?.state !== "ready") continue;
      let cancelled = false;
      jobs.set(id, { kill() {
        cancelled = true;
        worker.cancel(id);
      } });
      try {
        return await worker.speak(id, job.text);
      } catch (error) {
        if (cancelled) throw error;
        console.warn("Nano synthesis failed:", error.message);
      } finally {
        jobs.delete(id);
      }
    }
    job = { ...job, voice: "kokoro:bf_emma" };
  }
  if (job.op === "speak" && job.voice?.startsWith("kokoro:")) {
    let cancelled = false;
    jobs.set(id, { kill() {
      cancelled = true;
      kokoro.cancel(id);
    } });
    try {
      return await kokoro.speak(
        id,
        job.text.replace(vocalizations, "").trim(),
        job.voice,
      );
    } catch (error) {
      if (cancelled || kokoro.state === "ready") throw error;
      console.warn("Persistent Kokoro synthesis failed:", error.message);
    } finally {
      jobs.delete(id);
    }
  }
  if (job.op === "speak") {
    job.text = job.text.replace(vocalizations, "").trim();
  }
  return runJob(event, id, job);
});

function runJob(event, id, job) {
  if (job.op === "transcribe" && job.recognizer === "whisper") {
    const control = { kill: () => speech.cancel(id) };
    jobs.set(id, control);
    return speech.transcribe(id, Buffer.from(job.audio).toString("base64"))
      .finally(() => {
        if (jobs.get(id) === control) jobs.delete(id);
      });
  }
  const isSpeechJob = ["voices", "transcribe", "speak"].includes(job.op);
  if (!isSpeechJob && !["models", "chat"].includes(job.op))
    throw new Error("Unknown operation.");
  if (job.op === "transcribe")
    job.audio = Buffer.from(job.audio).toString("base64");
  const kokoro = job.op === "speak" && job.voice?.startsWith("kokoro:");
  const command = kokoro
    ? process.env.MIRANDA_TTS_PYTHON ||
      path.join(root, ".venv-tts", "Scripts", "python.exe")
    : isSpeechJob
      ? "powershell.exe"
      : process.env.MIRANDA_PYTHON || "python";
  const args = kokoro
    ? [path.join(root, "backend", "tts.py")]
    : isSpeechJob
      ? [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(root, "backend", "speech.ps1"),
      ]
      : [path.join(root, "backend", "lm.py")];
  const child = spawn(command, args, { windowsHide: true, stdio: "pipe" });
  jobs.set(id, child);
  return new Promise((resolve, reject) => {
    let result,
      problem = "";
    const fail = (error) => {
      problem = error.message;
    };
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.stderr.setEncoding("utf8").on("data", (data) => {
      problem += data;
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      try {
        const { kind, value } = JSON.parse(line);
        if (kind === "error") problem = value;
        if (kind === "result") result = value;
        if (kind === "delta" && !event.sender.isDestroyed())
          event.sender.send("delta", id, value);
      } catch {
        problem = "The local worker returned unreadable output.";
      }
    });
    child.on("close", (code) => {
      jobs.delete(id);
      if (problem || code !== 0 || result === undefined) {
        reject(new Error(problem || "Request stopped before completion."));
      } else {
        resolve(result);
      }
    });
    child.stdin.end(JSON.stringify(job));
  });
}

ipcMain.on("cancel", (event, id) => {
  if (fromPanel(event)) jobs.get(id)?.kill();
});
ipcMain.on("glass-shape", (event, rectangles, scale) => {
  if (!glassMode || !fromPanel(event)) return;
  setGlassShape(rectangles, scale);
  if (!win.isVisible() && !win.isMinimized()) win.show();
});
ipcMain.on("glass-appearance", (event, blur, tint) => {
  if (!glassMode || !fromPanel(event)) return;
  setGlassAppearance(blur, tint);
});
ipcMain.on("window", (event, action) => {
  if (!fromPanel(event)) return;
  if (action === "minimize") win.minimize();
  if (action === "close") win.close();
});

app.whenReady().then(() => {
  win = new BrowserWindow({
    ...(glassMode ? glassWindowOptions() :
      { width: 690, height: 730, minWidth: 410, minHeight: 550, backgroundColor: "#101a25" }),
    center: true,
    frame: false,
    title: "M.I.R.A.N.D.A.",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
    },
  });
  if (glassMode) {
    setGlassShape = configureGlassShape(win);
    setGlassAppearance = configureGlassBackdrop(win);
    configureDesktopRefraction(win, pageURL);
  }
  const permitMedia = (contents, permission, details) =>
    contents === win.webContents &&
    contents.getURL() === pageURL &&
    ((glassMode && permission === "display-capture" && details.isMainFrame) ||
      (permission === "media" && !details.mediaTypes?.includes("video") &&
        details.mediaType !== "video"));
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback, details) =>
      callback(permitMedia(contents, permission, details)),
  );
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, origin, details) =>
      permitMedia(contents, permission, details),
  );
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.on("render-process-gone", () => {
    releaseHeadsetShortcut();
    wake.stop();
    for (const child of jobs.values()) child.kill();
  });
  win.loadURL(pageURL);
  kokoro.start();
  nano.start();
});
app.on("window-all-closed", () => app.quit());
app.on("will-quit", releaseHeadsetShortcut);
app.on("before-quit", () => {
  calibrationWeb.stop();
  for (const child of jobs.values()) child.kill();
  wake.stop();
  speech.stop();
  nano.stop();
  kokoro.stop();
  gpu?.stop();
});
