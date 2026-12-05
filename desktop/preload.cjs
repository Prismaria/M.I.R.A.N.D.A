const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("miranda", {
  request: (id, job) => ipcRenderer.invoke("request", id, job),
  openCalibration: () => ipcRenderer.invoke("calibration-open"),
  copyCalibrationUrl: () => ipcRenderer.invoke("calibration-copy-url"),
  onCalibrationPresence: (callback) =>
    ipcRenderer.on("calibration-presence", (_, present) => callback(present)),
  voiceStage: () => ipcRenderer.invoke("voice-stage"),
  setHeadsetShortcut: (enabled) => ipcRenderer.invoke("headset-shortcut", enabled),
  onHeadsetToggle: (callback) => {
    ipcRenderer.on("headset-toggle", () => callback());
  },
  setNanoGpu: (enabled) => ipcRenderer.send("nano-gpu", enabled),
  startWake: () => ipcRenderer.send("wake-start"),
  stopWake: () => ipcRenderer.send("wake-stop"),
  wakeFrame: (sequence, pcm) => ipcRenderer.send("wake-frame", sequence, pcm),
  onWakeState: (callback) => {
    const listener = (_, state) => callback(state);
    ipcRenderer.on("wake-state", listener);
    return () => ipcRenderer.removeListener("wake-state", listener);
  },
  onWakeActivity: (callback) => {
    const listener = (_, activity) => callback(activity);
    ipcRenderer.on("wake-activity", listener);
    return () => ipcRenderer.removeListener("wake-activity", listener);
  },
  onWakeTriggered: (callback) => {
    const listener = (_, details) => callback(details);
    ipcRenderer.on("wake-triggered", listener);
    return () => ipcRenderer.removeListener("wake-triggered", listener);
  },
  onWakeError: (callback) => {
    const listener = (_, message) => callback(message);
    ipcRenderer.on("wake-error", listener);
    return () => ipcRenderer.removeListener("wake-error", listener);
  },
  onVoiceStage: (callback) => {
    ipcRenderer.on("voice-stage", (_, stage) => callback(stage));
  },
  cancel: (id) => ipcRenderer.send("cancel", id),
  windowAction: (action) => ipcRenderer.send("window", action),
  setGlassShape: (rectangles, scale) => ipcRenderer.send("glass-shape", rectangles, scale),
  setGlassAppearance: (blur, tint) => ipcRenderer.send("glass-appearance", blur, tint),
  stopDesktopRefraction: () => ipcRenderer.send("desktop-refraction-stop"),
  onDesktopRefractionPlacement: (callback) => {
    const listener = (_, placement) => callback(placement);
    ipcRenderer.on("desktop-refraction-placement", listener);
    return () => ipcRenderer.removeListener("desktop-refraction-placement", listener);
  },
  onDelta: (callback) => {
    const listener = (_, id, text) => callback(id, text);
    ipcRenderer.on("delta", listener);
    return () => ipcRenderer.removeListener("delta", listener);
  },
});
