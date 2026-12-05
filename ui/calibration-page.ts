import { mountCalibration } from "./calibration";

const page = document.querySelector<HTMLElement>("#calibration-page")!;
const connection = new EventSource("./presence");

function encodeAudio(audio: Uint8Array) {
  let binary = "";
  for (const byte of audio) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const open = mountCalibration(page, async (operation, data) => {
  const response = await fetch("./api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operation,
      data: data && "audio" in data ? { ...data, audio: encodeAudio(data.audio as Uint8Array) } : data,
    }),
  });
  if (!response.ok) throw new Error(await response.text());
  if (operation === "audio") return new Uint8Array(await response.arrayBuffer());
  return response.json();
});

connection.addEventListener("ready", () => void open(), { once: true });
connection.onerror = () => {
  document.querySelector("#calibration-status")!.textContent =
    "Cannot reach Miranda. Open Voice calibration again from the running app.";
};
window.addEventListener("pagehide", () => connection.close());
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
