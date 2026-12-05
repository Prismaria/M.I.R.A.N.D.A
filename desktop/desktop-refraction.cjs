const os = require("node:os");
const { desktopCapturer, ipcMain, screen } = require("electron");

function configureDesktopRefraction(win, pageURL) {
  const supported = process.platform === "win32" && Number(os.release().split(".")[2]) >= 19041;
  let display;
  let pending;
  let switching = false;
  let interrupted = false;

  function send(placement) {
    if (!win.webContents.isDestroyed()) win.webContents.send("desktop-refraction-placement", placement);
  }

  function stop() {
    pending = undefined;
    switching = false;
    interrupted = false;
    if (!display) return;
    display = undefined;
    win.setContentProtection(false);
  }

  function interrupt() {
    pending = undefined;
    switching = false;
    if (display && !interrupted) {
      interrupted = true;
      send(null);
    }
  }

  function update() {
    if (!display || switching || interrupted || pending || win.isMinimized()) return;
    const windowBounds = win.getContentBounds();
    if (screen.getDisplayMatching(windowBounds).id !== display.id) {
      switching = true;
      // Continue the user's active opt-in. Chromium requires a gesture for
      // each display stream, even when only the capture source is changing.
      void win.webContents.executeJavaScript(
        'window.dispatchEvent(new Event("desktop-refraction-switch")); void 0',
        true,
      ).catch(interrupt);
      return;
    }
    send({ windowBounds, displayBounds: display.bounds });
  }

  win.webContents.session.setDisplayMediaRequestHandler(async (request, reply) => {
    const frame = win.webContents.mainFrame;
    if (!supported || pending || (display && !switching) || request.frame !== frame ||
        frame.url !== pageURL || !request.userGesture || !request.videoRequested || request.audioRequested) {
      reply(null);
      return;
    }
    const requestId = Symbol();
    pending = requestId;
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen"], thumbnailSize: { width: 0, height: 0 },
      });
      if (pending !== requestId || win.isDestroyed()) {
        reply(null);
        return;
      }
      const selected = screen.getDisplayMatching(win.getContentBounds());
      const source = sources.find(({ display_id }) => display_id === String(selected.id));
      if (!source) throw new Error("Current display is unavailable");
      if (!display) {
        win.setContentProtection(true);
        if (!win.isContentProtected()) throw new Error("This window cannot be excluded from capture");
      }
      display = selected;
      switching = false;
      pending = undefined;
      reply({ video: source });
      update();
    } catch (error) {
      console.warn("Could not start desktop refraction:", error.message);
      reply(null);
    } finally {
      if (pending === requestId) pending = undefined;
    }
  });

  const onStop = (event) => {
    if (event.sender === win.webContents && event.senderFrame?.url === pageURL) stop();
  };
  ipcMain.on("desktop-refraction-stop", onStop);
  win.on("move", update);
  win.on("resize", update);
  win.on("minimize", interrupt);
  win.webContents.on("render-process-gone", stop);
  win.webContents.on("did-start-navigation", (event) => {
    if (event.isMainFrame && !event.isSameDocument) stop();
  });
  const displayChanged = (_event, changed) => {
    if (changed.id === display?.id) interrupt();
  };
  screen.on("display-removed", displayChanged);
  screen.on("display-metrics-changed", displayChanged);
  win.once("closed", () => {
    ipcMain.off("desktop-refraction-stop", onStop);
    screen.off("display-removed", displayChanged);
    screen.off("display-metrics-changed", displayChanged);
  });
}

module.exports = { configureDesktopRefraction };
