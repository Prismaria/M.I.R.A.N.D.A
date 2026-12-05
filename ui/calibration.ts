import { openMic, type MicCapture } from "./audio";

type Prompt = { id: string; focus: string; level: string; text: string; direction?: string };
type Scenario = { id: string; title: string; guidance: string; prompts: Prompt[]; microphoneId?: string; placement?: string; reviewOnly?: boolean };
type Microphone = { id: string; title: string; name: string; type: string; deviceId: string; deviceLabel: string };
type Take = {
  scenarioId: string;
  promptId: string;
  deviceId: string;
  deviceLabel: string;
  distance: string;
  duration: number;
  recordedAt: string;
};
type Catalog = { scenarios: Scenario[]; takes: Take[]; microphones: Microphone[]; templates: { id: string; title: string }[] };
type Operation = "list" | "save" | "audio" | "remove" | "export" | "create-mic" | "update-mic" | "remove-mic";

export function mountCalibration(
  dialog: HTMLElement,
  request: (operation: Operation, data?: object) => Promise<unknown>,
) {
  const part = <T extends HTMLElement>(id: string) => dialog.querySelector<T>(`#calibration-${id}`)!;
  const nav = part("scenarios");
  const tabs = part("microphones");
  const addMic = part<HTMLButtonElement>("add-mic");
  const removeMic = part<HTMLButtonElement>("remove-mic");
  const type = part<HTMLSelectElement>("type");
  const name = part<HTMLInputElement>("name");
  const saveName = part<HTMLButtonElement>("save-name");
  const cards = part("cards");
  const device = part<HTMLSelectElement>("device");
  const distance = part<HTMLInputElement>("distance");
  const exportButton = part<HTMLButtonElement>("export");
  const enableMic = part<HTMLButtonElement>("enable-mic");
  const status = part("status");
  const selections = new Map<string, { deviceId: string; distance: string }>();
  let page: AbortController;
  let scenarios: Scenario[] = [];
  let microphones: Microphone[] = [];
  let microphone: Microphone | undefined;
  let tab = "legacy";
  let takes: Take[] = [];
  let scenario: Scenario | undefined;
  let recording: { controller: AbortController; scenarioId: string; promptId: string; mic?: MicCapture } | undefined;
  let playing: { promptId: string; player: HTMLAudioElement; url: string } | undefined;
  let busy = false;
  let deviceRefresh = 0;
  let pendingWrite: Promise<unknown> | undefined;

  function showError(error: unknown) {
    status.textContent = (error instanceof Error ? error.message : String(error))
      .replace(/^Error invoking remote method 'voice-calibration': Error: /, "");
  }

  function stopPlayback() {
    if (!playing) return;
    const { player, url } = playing;
    playing = undefined;
    player.pause();
    URL.revokeObjectURL(url);
  }

  async function updateDevices(view: AbortController, selected: string, label = "") {
    const refresh = ++deviceRefresh;
    const inputs = await navigator.mediaDevices.enumerateDevices();
    if (view.signal.aborted || refresh !== deviceRefresh) return;
    const options = inputs.filter(({ kind, deviceId }) =>
      kind === "audioinput" && deviceId && deviceId !== "default");
    device.replaceChildren(
      new Option("System default microphone", ""),
      ...options.map(({ deviceId, label }, index) => new Option(label || `Microphone ${index + 1}`, deviceId)),
    );
    if (selected && !options.some(({ deviceId }) => deviceId === selected)) {
      // Browser device IDs can change when Miranda opens on a new local port.
      const matches = label ? options.filter((option) => option.label === label) : [];
      if (matches.length === 1) selected = matches[0].deviceId;
      else {
        const unavailable = new Option(label ? `${label} (unavailable)` : "Previously selected microphone (unavailable)", selected);
        unavailable.disabled = true;
        device.add(unavailable);
      }
    }
    device.value = selected;
  }

  function pick(next: Scenario) {
    stopPlayback();
    scenario = next;
    const latest = takes.filter((take) => take.scenarioId === next.id)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
    const selection = selections.get(next.id) ?? {
      deviceId: latest?.deviceId ?? "",
      distance: latest?.distance ?? "",
    };
    distance.value = selection.distance;
    const selected = microphone?.deviceId ?? selection.deviceId;
    if (selected && !Array.from(device.options).some(({ value }) => value === selected)) {
      const option = new Option(microphone?.deviceLabel || "Selected microphone", selected);
      option.disabled = true;
      device.add(option);
    }
    device.value = selected;
    part("guidance").textContent = next.guidance;
    status.textContent = "";
    const view = page;
    void updateDevices(view, selected, microphone?.deviceLabel ?? latest?.deviceLabel).catch((error) => {
      if (!view.signal.aborted && scenario === next) showError(error);
    });
    render();
  }

  function placements() {
    if (tab === "legacy") return scenarios.filter((item) => !item.microphoneId);
    return scenarios.filter((item) => item.microphoneId === tab && item.placement !== "wake");
  }

  function selectTab(id: string, preferred?: string) {
    tab = id;
    microphone = microphones.find((item) => item.id === id);
    name.value = microphone?.name ?? "";
    name.placeholder = microphone?.title ?? "Use the input’s name";
    type.value = microphone?.type ?? "";
    const options = placements();
    const selected = options.find((item) => item.id === preferred) ?? options[0];
    if (selected) pick(selected);
  }

  async function loadCatalog(preferredTab?: string, preferredScenario?: string) {
    const view = page;
    const catalog = await request("list") as Catalog;
    if (view.signal.aborted) return;
    ({ microphones, scenarios, takes } = catalog);
    type.replaceChildren(...catalog.templates.map((item) => new Option(item.title, item.id)));
    const fallback = microphones[0]?.id ?? "legacy";
    const hasTab = microphones.some(({ id }) => id === preferredTab) ||
      (preferredTab === "legacy" && scenarios.some((item) => !item.microphoneId));
    selectTab(hasTab ? preferredTab! : fallback, preferredScenario);
  }

  async function editMic(operation: "create-mic" | "update-mic" | "remove-mic", data: object) {
    stopPlayback();
    const view = page;
    busy = true;
    render();
    try {
      pendingWrite = request(operation, data);
      const result = await pendingWrite;
      if (!view.signal.aborted)
        await loadCatalog(operation === "create-mic" ? result as string : tab, scenario?.id);
    } catch (error) {
      if (!view.signal.aborted) showError(error);
    } finally {
      if (!view.signal.aborted) {
        busy = false;
        render();
      }
    }
  }

  function remember() {
    if (scenario) selections.set(scenario.id, { deviceId: device.value, distance: distance.value });
  }

  function control(label: string, action: () => void, disabled = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.disabled = disabled;
    button.onclick = action;
    return button;
  }

  function render() {
    const locked = busy || !!recording;
    const focusedAction = (document.activeElement as HTMLElement | null)?.dataset.calibrationAction;
    device.disabled = distance.disabled = locked || !scenario;
    enableMic.disabled = locked || !scenario;
    addMic.disabled = locked;
    part("profile").hidden = !microphone;
    type.disabled = name.disabled = saveName.disabled = removeMic.disabled = locked;
    exportButton.disabled = locked || !takes.length;
    const currentPlacements = placements();
    const savedCount = takes.filter(({ scenarioId }) => currentPlacements.some(({ id }) => id === scenarioId)).length;
    const total = currentPlacements.reduce((count, item) => count + item.prompts.length, 0);
    const micId = microphone?.id;
    const wakeScenario = micId ? scenarios.find(({ id }) => id === `${micId}-wake`) : undefined;
    const wakeSaved = wakeScenario
      ? takes.filter(({ scenarioId }) => scenarioId === wakeScenario.id).length : 0;
    part("progress").textContent = total
      ? `${savedCount}/${total}${wakeScenario ? ` · wake ${wakeSaved}/${wakeScenario.prompts.length}` : ""}` : "";
    const tabButtons = microphones.map(({ id, title }) => ({ id, title }));
    if (scenarios.some((item) => !item.microphoneId))
      tabButtons.push({ id: "legacy", title: "Previous recordings" });
    tabs.replaceChildren(...tabButtons.map(({ id, title }) => {
      const button = control(title, () => selectTab(id), locked);
      button.setAttribute("aria-pressed", String(id === tab));
      button.dataset.calibrationAction = `tab-${id}`;
      return button;
    }));
    nav.hidden = currentPlacements.length < 2;
    nav.replaceChildren(...currentPlacements.map((item) => {
      const count = takes.filter(({ scenarioId }) => scenarioId === item.id).length;
      const button = control(`${item.title} · ${count}/${item.prompts.length}`, () => pick(item), locked);
      button.setAttribute("aria-pressed", String(item === scenario));
      button.dataset.calibrationAction = item.id;
      return button;
    }));
    function renderCards(forScenario: Scenario | undefined) {
      const scenarioId = forScenario?.id;
      return (forScenario?.prompts ?? []).map((prompt) => {
      const key = { scenarioId: scenarioId!, promptId: prompt.id };
      const take = takes.find((item) => item.scenarioId === scenarioId && item.promptId === prompt.id);
      const current = recording?.scenarioId === scenarioId && recording?.promptId === prompt.id;
      const article = document.createElement("article");
      article.className = "calibration-card";
      const heading = document.createElement("h3");
      heading.textContent = prompt.focus;
      const level = document.createElement("span");
      level.className = "eyebrow";
      level.textContent = prompt.level;
      const text = document.createElement("blockquote");
      text.textContent = prompt.text;
      const detail = document.createElement("p");
      detail.className = "note";
      detail.textContent = [
        prompt.direction,
        take && `Saved · ${take.duration.toFixed(1)} s · ${take.deviceLabel}${take.distance ? ` · ${take.distance}` : ""}`,
      ].filter(Boolean).join(" ");
      const actions = document.createElement("div");
      actions.className = "calibration-actions";
      const record = control(
        current ? (recording?.mic ? "Stop & save" : "Cancel opening") : take ? "Retake" : "Record",
        () => current ? void finish(key) : void start(scenarioId!, prompt.id),
        !!forScenario?.reviewOnly || busy || (locked && !current),
      );
      record.className = "primary";
      record.dataset.calibrationAction = `${prompt.id}-record`;
      record.dataset.scenarioId = scenarioId!;
      record.dataset.promptId = prompt.id;
      record.setAttribute("aria-label", `${record.textContent}: ${prompt.focus}`);
      actions.append(record);
      if (current && recording?.mic && !busy)
        actions.append(control("Discard", discardRecording));
      if (take) {
        const play = control(playing?.promptId === prompt.id ? "Stop playback" : "Play",
          () => void playTake(key), locked);
        const remove = control("Delete", () => void removeTake(key), locked || !!playing);
        play.dataset.calibrationAction = `${prompt.id}-play`;
        remove.dataset.calibrationAction = `${prompt.id}-delete`;
        play.setAttribute("aria-label", `${play.textContent}: ${prompt.focus}`);
        remove.setAttribute("aria-label", `Delete: ${prompt.focus}`);
        actions.append(play, remove);
      }
      article.append(heading, level, text, detail, actions);
      return article;
      });
    }
    cards.replaceChildren(...renderCards(scenario));
    const wakeSection = part("wake-section");
    wakeSection.hidden = !wakeScenario;
    part("wake-cards").replaceChildren(...renderCards(wakeScenario));
    if (focusedAction)
      dialog.querySelector<HTMLButtonElement>(`[data-calibration-action="${focusedAction}"]`)?.focus();
  }

  async function start(scenarioId: string, promptId: string) {
    if (busy || recording) return;
    if (device.selectedOptions[0]?.disabled) {
      status.textContent = "Choose a connected microphone before recording.";
      return;
    }
    stopPlayback();
    remember();
    const selected = device.value;
    const view = page;
    const attempt = { controller: new AbortController(), scenarioId, promptId, mic: undefined as MicCapture | undefined };
    recording = attempt;
    status.textContent = "Opening microphone…";
    render();
    try {
      const mic = await openMic(attempt.controller.signal, undefined, selected);
      if (recording !== attempt) {
        mic.close();
        return;
      }
      attempt.mic = mic;
      mic.startRecording();
      status.textContent = "Recording · Leave a short pause, read the line, then leave another short pause before stopping.";
      void updateDevices(view, selected).catch((error) => {
        if (!view.signal.aborted && recording === attempt) showError(error);
      });
    } catch (error) {
      if (recording !== attempt) return;
      recording = undefined;
      showError(error);
    }
    if (!view.signal.aborted) render();
  }

  function discardRecording() {
    recording?.controller.abort();
    recording = undefined;
    status.textContent = "Recording discarded.";
    render();
  }

  async function finish(key: { scenarioId: string; promptId: string }) {
    const attempt = recording;
    if (!attempt) return;
    if (!attempt.mic) {
      discardRecording();
      return;
    }
    const view = page;
    const { mic } = attempt;
    const metadata = {
      ...key, deviceId: device.value, distance: distance.value,
      deviceLabel: mic.deviceLabel || device.selectedOptions[0]?.text || "Microphone",
    };
    busy = true;
    status.textContent = "Saving recording…";
    render();
    try {
      const audio = await mic.finishRecording();
      if (view.signal.aborted) return;
      pendingWrite = request("save", { ...metadata, audio });
      const take = await pendingWrite as Take;
      if (view.signal.aborted) return;
      takes = takes.filter((item) => item.scenarioId !== key.scenarioId || item.promptId !== key.promptId);
      takes.push(take);
      status.textContent = "Take saved locally.";
    } catch (error) {
      if (!view.signal.aborted) showError(error);
    } finally {
      if (!view.signal.aborted) {
        recording = undefined;
        busy = false;
        render();
        dialog.querySelector<HTMLButtonElement>(`[data-scenario-id="${key.scenarioId}"][data-prompt-id="${key.promptId}"]`)?.focus();
      }
    }
  }

  async function playTake(key: { scenarioId: string; promptId: string }) {
    const alreadyPlaying = playing?.promptId === key.promptId;
    stopPlayback();
    if (alreadyPlaying) {
      render();
      return;
    }
    const view = page;
    busy = true;
    render();
    try {
      const bytes = await request("audio", key) as Uint8Array<ArrayBuffer>;
      if (view.signal.aborted) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      const player = new Audio(url);
      playing = { promptId: key.promptId, player, url };
      player.onended = () => {
        if (playing?.player !== player) return;
        stopPlayback();
        render();
      };
      await player.play();
    } catch (error) {
      if (!view.signal.aborted) {
        stopPlayback();
        showError(error);
      }
    } finally {
      if (!view.signal.aborted) {
        busy = false;
        render();
      }
    }
  }

  async function removeTake(key: { scenarioId: string; promptId: string }) {
    if (!window.confirm("Delete this local take? Any exported copies will remain.")) return;
    const view = page;
    busy = true;
    render();
    try {
      pendingWrite = request("remove", key);
      await pendingWrite;
      if (view.signal.aborted) return;
      await loadCatalog(tab, scenario?.id);
      if (view.signal.aborted) return;
      status.textContent = "Take deleted.";
    } catch (error) {
      if (!view.signal.aborted) showError(error);
    } finally {
      if (!view.signal.aborted) {
        busy = false;
        render();
      }
    }
  }

  addMic.onclick = () => void editMic("create-mic", { type: "desk" });
  removeMic.onclick = () => {
    if (!microphone) return;
    const count = takes.filter(({ scenarioId }) => placements().some(({ id }) => id === scenarioId)).length;
    if (count && !window.confirm(`Remove “${microphone.title}” and delete its ${count} saved ${count === 1 ? "take" : "takes"}? Exported copies will remain.`)) return;
    void editMic("remove-mic", { id: microphone.id });
  };
  type.onchange = () => void editMic("update-mic", { id: microphone?.id, type: type.value });
  saveName.onclick = () => void editMic("update-mic", { id: microphone?.id, name: name.value });
  name.onkeydown = (event) => {
    if (event.key === "Enter") saveName.click();
  };
  distance.oninput = remember;
  device.onchange = () => {
    remember();
    if (microphone) {
      void editMic("update-mic", {
        id: microphone.id, deviceId: device.value, deviceLabel: device.selectedOptions[0]?.text ?? "",
      });
    }
  };
  enableMic.onclick = async () => {
    const view = page;
    busy = true;
    render();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      try {
        if (!view.signal.aborted) {
          await updateDevices(view, device.value, microphone?.deviceLabel);
          if (!view.signal.aborted) status.textContent = "Microphone access enabled. Choose an input for this scenario.";
        }
      } finally {
        stream.getTracks().forEach((track) => track.stop());
      }
    } catch (error) {
      if (!view.signal.aborted) showError(error);
    } finally {
      if (!view.signal.aborted) {
        busy = false;
        render();
      }
    }
  };
  exportButton.onclick = async () => {
    const view = page;
    stopPlayback();
    busy = true;
    render();
    try {
      const destination = await request("export");
      if (destination && !view.signal.aborted) status.textContent = `Exported to ${destination}`;
    } catch (error) {
      if (!view.signal.aborted) showError(error);
    } finally {
      if (!view.signal.aborted) {
        busy = false;
        render();
      }
    }
  };
  function closeCapture() {
    page?.abort();
    recording?.controller.abort();
    recording = undefined;
    stopPlayback();
  }
  window.addEventListener("pagehide", closeCapture);

  return async function open() {
    closeCapture();
    const view = new AbortController();
    page = view;
    const previous = scenario?.id;
    scenario = undefined;
    scenarios = [];
    takes = [];
    busy = true;
    part("guidance").textContent = "";
    status.textContent = "Loading calibration…";
    render();
    try {
      await pendingWrite?.catch(() => {});
      if (view.signal.aborted) return;
          await loadCatalog(previous ? tab : undefined, previous);
      if (view.signal.aborted) return;
      busy = false;
      render();
    } catch (error) {
      if (!view.signal.aborted) {
        busy = false;
        showError(error);
        render();
      }
    }
  };
}
