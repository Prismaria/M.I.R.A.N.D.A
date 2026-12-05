const os = require("node:os");

const modernBackdrop =
  process.platform === "win32" && Number(os.release().split(".")[2]) >= 22621;

function glassWindowOptions() {
  return {
    width: 492, height: 336, useContentSize: true, resizable: false,
    maximizable: false, fullscreenable: false, hasShadow: false,
    transparent: !modernBackdrop, backgroundColor: "#00000000", show: false,
    ...(modernBackdrop && { backgroundMaterial: "acrylic" }),
  };
}

function configureGlassShape(win) {
  if (process.platform !== "win32") {
    return (rectangles, scale) => win.setShape(rectangles.map(({ x, y, width, height }) => {
      const left = Math.floor(x / scale);
      const top = Math.floor(y / scale);
      return {
        x: left, y: top,
        width: Math.ceil((x + width) / scale) - left,
        height: Math.ceil((y + height) / scale) - top,
      };
    }));
  }

  const ffi = require("koffi");
  const gdi32 = ffi.load("gdi32.dll");
  const user32 = ffi.load("user32.dll");
  const createRegion = gdi32.func("__stdcall", "ExtCreateRegion", "uintptr_t", ["void *", "uint32", "const void *"]);
  const deleteRegion = gdi32.func("__stdcall", "DeleteObject", "int", ["uintptr_t"]);
  const setWindowRegion = user32.func("__stdcall", "SetWindowRgn", "int", ["uintptr_t", "uintptr_t", "int"]);
  const handle = win.getNativeWindowHandle();
  const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
  let data;

  function apply() {
    if (!data || win.isDestroyed() || win.isMinimized()) return;
    const region = createRegion(null, data.length, data);
    if (!region) throw new Error("Windows could not create the glass window outline.");
    if (!setWindowRegion(hwnd, region, 1)) {
      deleteRegion(region);
      throw new Error("Windows could not apply the glass window outline.");
    }
    // SetWindowRgn owns the region on success.
  }

  // Chromium resets the HWND region when it processes a native size change.
  const reapply = () => setImmediate(apply);
  win.on("show", reapply);
  win.on("restore", reapply);
  win.on("resize", reapply);
  return (rectangles) => {
    // RGNDATAHEADER followed by non-overlapping RECTs, sorted by scanline.
    const headerSize = 32;
    const rectSize = 16;
    data = Buffer.alloc(headerSize + rectangles.length * rectSize);
    data.writeUInt32LE(headerSize, 0);
    data.writeUInt32LE(1, 4); // RDH_RECTANGLES
    data.writeUInt32LE(rectangles.length, 8);
    data.writeUInt32LE(rectangles.length * rectSize, 12);
    let left = Infinity, top = Infinity, right = 0, bottom = 0;
    rectangles.forEach(({ x, y, width, height }, index) => {
      const offset = headerSize + index * rectSize;
      data.writeInt32LE(x, offset);
      data.writeInt32LE(y, offset + 4);
      data.writeInt32LE(x + width, offset + 8);
      data.writeInt32LE(y + height, offset + 12);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + width);
      bottom = Math.max(bottom, y + height);
    });
    data.writeInt32LE(left, 16);
    data.writeInt32LE(top, 20);
    data.writeInt32LE(right, 24);
    data.writeInt32LE(bottom, 28);
    apply();
  };
}

function applyBackdrop(win, blur, tint) {
  if (modernBackdrop) {
    // Windows 11 exposes Mica as the softer alternative to Acrylic.
    const material =
      blur === "off" ? "none" : blur === "soft" ? "mica" : "acrylic";
    win.setBackgroundMaterial(material);
    return;
  }
  if (process.platform !== "win32") return;
  // Electron's backgroundMaterial starts at Windows 11 22H2. On Win10,
  // request desktop acrylic on this HWND from the Windows compositor.
  const ffi = require("koffi");
  const user32 = ffi.load("user32.dll");
  const policyType = ffi.struct({ state: "int", flags: "int", tint: "uint32", animation: "int" });
  const attributeType = ffi.struct({ attribute: "int", policy: ffi.pointer(policyType), size: "size_t" });
  const setComposition = user32.func("__stdcall", "SetWindowCompositionAttribute", "int", ["uintptr_t", ffi.pointer(attributeType)]);
  const handle = win.getNativeWindowHandle();
  const hwnd = handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
  // WCA_ACCENT_POLICY / ACCENT_ENABLE_ACRYLICBLURBEHIND; tint is AABBGGRR.
  // 0x10 clips the compositor's acrylic to the HWND region on Windows 10.
  // Without it, setShape clips input and content but the blur stays rectangular.
  const state = blur === "off" ? 0 : blur === "soft" ? 3 : 4;
  const alpha = Math.round((tint / 100) * 255);
  if (!setComposition(hwnd, {
    attribute: 19, policy: { state, flags: 0x10, tint: (alpha << 24) | 0x002a2016, animation: 0 },
    size: ffi.sizeof(policyType),
  })) throw new Error("Windows declined the acrylic backdrop.");
}

function configureGlassBackdrop(win) {
  let blur = "acrylic";
  let tint = 34;
  let moving = false;

  function update() {
    try {
      applyBackdrop(win, moving ? "off" : blur, tint);
    } catch (error) {
      console.warn("Could not update the Windows glass backdrop:", error.message);
    }
  }

  if (process.platform === "win32" && !modernBackdrop) {
    // Legacy Acrylic can lag in the native move loop as DWM recomputes the blur.
    const WM_ENTERSIZEMOVE = 0x0231;
    const WM_EXITSIZEMOVE = 0x0232;
    win.hookWindowMessage(WM_ENTERSIZEMOVE, () => {
      moving = true;
      if (blur !== "off") update();
    });
    win.hookWindowMessage(WM_EXITSIZEMOVE, () => {
      moving = false;
      if (blur !== "off") update();
    });
  }

  update();
  return (nextBlur, nextTint) => {
    blur = nextBlur;
    tint = nextTint;
    if (!moving) update();
  };
}

module.exports = { glassWindowOptions, configureGlassBackdrop, configureGlassShape };
