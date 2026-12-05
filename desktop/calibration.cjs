const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const commands = [
  { id: "quick", focus: "Short question", level: "Soft", text: "What’s on my calendar today?" },
  { id: "numbers", focus: "Numbers and times", level: "Soft", text: "Set a timer for thirteen minutes and forty seconds." },
  { id: "names", focus: "Names and places", level: "Soft", text: "Remind me to call Priya Shah before I leave for Worcester." },
  { id: "contrast", focus: "Negation and similar numbers", level: "Slightly below normal", text: "Move my alarm to seven fifteen, not seven fifty." },
  { id: "technical", focus: "Technical vocabulary", level: "Slightly below normal", text: "Explain the difference between TypeScript and JavaScript in one sentence." },
  { id: "sequence", focus: "Longer request", level: "Slightly below normal", text: "Summarize the first two paragraphs, then list the three most important changes." },
];
const legacyScenarios = [
  { id: "mic-a-usual", title: "Mic A · usual", guidance: "Use your main mic at its everyday position.", prompts: commands },
  { id: "mic-a-farther", title: "Mic A · farther", guidance: "Use the same mic, farther away or with the boom a little farther from your mouth.", prompts: commands },
  { id: "mic-b-usual", title: "Mic B · usual", guidance: "Use your second mic at its everyday position. For a headset, use normal boom placement.", prompts: commands },
  { id: "mic-b-farther", title: "Mic B · farther", guidance: "Keep Mic B and increase the distance. For a headset, move the boom rather than taking the headset off.", prompts: commands },
  { id: "wake", title: "Wake · optional", guidance: "Use your main mic at its usual position. Both cards use the same command to isolate the pause.", prompts: [
    { id: "same-breath", focus: "Same breath", level: "Soft", text: "Hey Miranda, what’s the weather in Toronto tomorrow?", direction: "Say the whole line continuously." },
    { id: "pause", focus: "Pause after wake phrase", level: "Soft", text: "Hey Miranda. What’s the weather in Toronto tomorrow?", direction: "Pause for about one second after “Hey Miranda.”" },
  ] },
];

const templates = [
  { id: "headset", title: "Headset / boom", placements: [
    { id: "usual", title: "Normal fit", guidance: "Wear the headset normally and keep the boom in its usual position." },
  ] },
  { id: "desk", title: "Desk / stand mic", placements: [
    { id: "usual", title: "Usual position", guidance: "Use your everyday speaking position." },
    { id: "farther", title: "Farther away", guidance: "Keep the mic fixed and move farther away, as you might when leaning back." },
  ] },
  { id: "room", title: "Built-in / room mic", placements: [
    { id: "usual", title: "Usual position", guidance: "Sit or stand where you normally speak to this mic." },
    { id: "farther", title: "Across the room", guidance: "Move to another realistic speaking position and note the approximate distance." },
  ] },
  { id: "fixed", title: "Other / fixed placement", placements: [
    { id: "usual", title: "Normal placement", guidance: "Use your normal placement and note it if useful." },
  ] },
];
const placementIds = ["usual", "farther"];

function getTemplate(type) {
  const template = templates.find(({ id }) => id === type);
  if (!template) throw new Error("Unknown microphone type.");
  return template;
}

function displayName(mic) {
  return mic.name || mic.deviceLabel.replace(/^(?:Microphone(?: Array)?|Headset Microphone|Headset|Mic|Default)\s*\((.+)\)$/i, "$1")
    || "System default microphone";
}

function takeKey(scenarios, scenarioId, promptId) {
  const scenario = scenarios.find(({ id }) => id === scenarioId);
  const prompt = scenario?.prompts.find(({ id }) => id === promptId);
  if (!prompt) throw new Error("Unknown calibration prompt.");
  return { key: `${scenario.id}--${prompt.id}`, prompt };
}

function createCalibrationStore(directory) {
  async function read(key) {
    try {
      return JSON.parse(await fs.readFile(path.join(directory, `${key}.json`), "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return null;
    }
  }

  async function write(key, value) {
    await fs.mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, JSON.stringify(value));
      await fs.rename(temporary, path.join(directory, `${key}.json`));
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  async function microphones() {
    return (await read("microphones")) ?? [];
  }

  function microphoneScenarios(mic) {
    const { placements } = getTemplate(mic.type);
    const placementScenarios = placementIds.map((id) => {
      const placement = placements.find((item) => item.id === id);
      return {
        id: `${mic.id}-${id}`, microphoneId: mic.id, placement: id, prompts: commands,
        title: placement?.title ?? "Previous farther placement",
        guidance: placement?.guidance ?? "Review or delete recordings made with the previous mic type.",
        reviewOnly: !placement,
      };
    });
    return [
      ...placementScenarios,
      {
        id: `${mic.id}-wake`, microphoneId: mic.id, placement: "wake",
        title: "Wake · optional",
        guidance: "Use this microphone and its usual placement. Both prompts use the same command to isolate the pause.",
        prompts: legacyScenarios.find(({ id }) => id === "wake").prompts,
      },
    ];
  }

  function allScenarios(mics) {
    return [...mics.flatMap(microphoneScenarios), ...legacyScenarios];
  }

  async function recordings(scenarios) {
    const keys = scenarios.flatMap(({ id, prompts }) =>
      prompts.map((prompt) => `${id}--${prompt.id}`));
    return (await Promise.all(keys.map(read))).filter(Boolean);
  }

  // Multiple browser tabs share the same store. Serialize mutations so profile
  // edits cannot overwrite each other or race a save against removal.
  let writing = Promise.resolve();
  function mutate(action) {
    const result = writing.then(action);
    writing = result.catch(() => {});
    return result;
  }

  return {
    async list() {
      await writing;
      const mics = await microphones();
      const scenarios = allScenarios(mics);
      const takes = (await recordings(scenarios)).map(({ audio, ...take }) => take);
      const used = new Set(takes.map(({ scenarioId }) => scenarioId));
      return {
        microphones: mics.map((mic) => ({ ...mic, title: displayName(mic) })), templates, takes,
        scenarios: scenarios.filter((scenario) =>
          (scenario.microphoneId && !scenario.reviewOnly) || used.has(scenario.id)),
      };
    },
    createMic(type) {
      return mutate(async () => {
        getTemplate(type);
        const mics = await microphones();
        const mic = { id: randomUUID(), type, name: "", deviceId: "", deviceLabel: "" };
        await write("microphones", [...mics, mic]);
        return mic.id;
      });
    },
    updateMic({ id, name, type, deviceId, deviceLabel }) {
      return mutate(async () => {
        const mics = await microphones();
        const mic = mics.find((item) => item.id === id);
        if (!mic) throw new Error("This microphone tab has been removed.");
        if (type !== undefined) mic.type = getTemplate(type).id;
        if (name !== undefined) mic.name = name.trim();
        if (deviceId !== undefined) {
          mic.deviceId = deviceId;
          mic.deviceLabel = deviceLabel;
        }
        await write("microphones", mics);
      });
    },
    removeMic(id) {
      return mutate(async () => {
        const mics = await microphones();
        const mic = mics.find((item) => item.id === id);
        if (!mic) return;
        for (const scenario of microphoneScenarios(mic)) {
          for (const prompt of scenario.prompts)
            await fs.rm(path.join(directory, `${scenario.id}--${prompt.id}.json`), { force: true });
        }
        await write("microphones", mics.filter((item) => item.id !== id));
      });
    },
    save(data) {
      return mutate(async () => {
        const { scenarioId, promptId, deviceId, deviceLabel, distance, audio } = data;
        const mics = await microphones();
        const scenarios = allScenarios(mics);
        const scenario = scenarios.find(({ id }) => id === scenarioId);
        if (scenario?.reviewOnly)
          throw new Error("Select a microphone type with this placement to record here.");
        const { key, prompt } = takeKey(scenarios, scenarioId, promptId);
        const wav = Buffer.from(audio);
        // Match the canonical PCM WAV emitted by ui/audio.ts.
        if (wav.length <= 44 || wav.length % 2 || wav.toString("ascii", 0, 4) !== "RIFF" ||
            wav.readUInt32LE(4) !== wav.length - 8 || wav.toString("ascii", 8, 16) !== "WAVEfmt " ||
            wav.readUInt32LE(16) !== 16 || wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 ||
            wav.readUInt32LE(24) !== 16000 || wav.readUInt32LE(28) !== 32000 ||
            wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16 ||
            wav.toString("ascii", 36, 40) !== "data" || wav.readUInt32LE(40) !== wav.length - 44)
          throw new Error("Expected a nonempty mono 16 kHz PCM recording.");
        const mic = mics.find(({ id }) => id === scenario.microphoneId);
        const take = {
          scenarioId, promptId, reference: prompt.text, delivery: prompt.level,
          deviceId, deviceLabel, distance: distance.trim(),
          recordedAt: new Date().toISOString(), duration: (wav.length - 44) / 32000,
          ...(mic && { microphoneType: mic.type, placement: scenario.placement }),
        };
        await write(key, { ...take, audio: wav.toString("base64") });
        return take;
      });
    },
    async audio(scenarioId, promptId) {
      const take = await read(takeKey(allScenarios(await microphones()), scenarioId, promptId).key);
      if (!take) throw new Error("This recording has been deleted.");
      return Buffer.from(take.audio, "base64");
    },
    remove(scenarioId, promptId) {
      return mutate(async () => {
        const { key } = takeKey(allScenarios(await microphones()), scenarioId, promptId);
        await fs.rm(path.join(directory, `${key}.json`), { force: true });
      });
    },
    async exportTo(parent) {
      await writing;
      const mics = await microphones();
      const scenarios = allScenarios(mics);
      const takes = await recordings(scenarios);
      if (!takes.length) throw new Error("Record a take before exporting.");
      const destination = await fs.mkdtemp(path.join(parent, "Miranda-calibration-"));
      const manifest = [];
      try {
        for (const { audio, deviceId, ...take } of takes) {
          const scenario = scenarios.find(({ id }) => id === take.scenarioId);
          const mic = mics.find(({ id }) => id === scenario.microphoneId);
          const filename = `${takeKey(scenarios, take.scenarioId, take.promptId).key}.wav`;
          await fs.writeFile(path.join(destination, filename), Buffer.from(audio, "base64"));
          manifest.push({ filename, ...take, ...(mic && {
            microphoneId: mic.id, microphoneName: displayName(mic),
            microphoneType: take.microphoneType ?? mic.type, placement: scenario.placement,
          }) });
        }
        await fs.writeFile(path.join(destination, "manifest.json"), JSON.stringify({
          version: 1, sampleRate: 16000, takes: manifest,
        }, null, 2));
      } catch (error) {
        await fs.rm(destination, { recursive: true, force: true });
        throw error;
      }
      return destination;
    },
  };
}

module.exports = { createCalibrationStore };
