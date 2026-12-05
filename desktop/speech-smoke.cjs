const fs = require("node:fs");
const path = require("node:path");
const { createSpeechWorker } = require("./speech.cjs");

async function main() {
  const audioPath = process.argv[2];
  if (!audioPath) throw new Error("Provide a 16 kHz smoke-test WAV.");
  const worker = createSpeechWorker(path.resolve(__dirname, ".."));
  try {
    const audio = fs.readFileSync(audioPath).toString("base64");
    const text = await worker.transcribe("speech-smoke", audio);
    if (!text.toLowerCase().includes("meeting") || !text.toLowerCase().includes("morning"))
      throw new Error(`Unexpected desktop-worker transcript: ${text}`);
    console.log(`Desktop speech adapter passed: ${text}`);
  } finally {
    worker.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
