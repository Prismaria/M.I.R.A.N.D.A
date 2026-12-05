export interface RegionRect { x: number; y: number; width: number; height: number }

// Three cut-glass pieces in one window: the body, the crown and the input rail.
// The same paths paint the glass and delimit its native blur and mouse region.
const body = "M22 2 H282 Q289 2 294 8 L313 29 Q318 35 326 35 H463 Q470 35 475 41 L486 55 Q490 60 490 67 V204 Q490 211 485 216 L467 234 Q462 239 455 239 H203 Q197 239 192 244 L183 252 Q178 256 171 256 H25 Q18 256 14 250 L5 236 Q2 231 2 224 V28 Q2 22 6 16 L13 7 Q17 2 22 2 Z";
const crown = "M305 2 H468 Q474 2 478 7 L487 18 Q493 28 483 28 H328 Q322 28 318 24 L301 7 Q297 2 305 2 Z";
const dock = "M24 262 H175 Q183 262 189 257 L198 249 Q203 245 210 245 H465 Q477 245 477 255 V294 Q477 301 472 306 L450 328 Q446 333 438 333 H45 Q39 333 34 329 L13 309 Q9 305 9 298 V277 Q9 269 15 265 Q19 262 24 262 Z";
const sheet = "M18 2 H458 Q464 2 469 7 L485 23 Q490 28 490 35 V311 Q490 319 484 324 L479 329 Q475 334 466 334 H33 Q26 334 21 329 L7 315 Q2 310 2 303 V18 Q2 2 18 2 Z";
const pieces = [body, crown, dock];
const ns = "http://www.w3.org/2000/svg";

function region(paths: string[], scale: number, menuRect?: DOMRect) {
  const width = Math.round(innerWidth * scale);
  const height = Math.round(innerHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(width / 492, height / 336);
  for (const path of paths) ctx.fill(new Path2D(path));
  if (menuRect) {
    ctx.resetTransform();
    const left = Math.floor(menuRect.left * scale);
    const top = Math.floor(menuRect.top * scale);
    const right = Math.ceil(menuRect.right * scale);
    const bottom = Math.ceil(menuRect.bottom * scale);
    ctx.fillRect(left, top, right - left, bottom - top);
  }
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const rects: RegionRect[] = [];
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const inside = x < width && pixels[(y * width + x) * 4 + 3] >= 128;
      if (inside && start < 0) start = x;
      if (!inside && start >= 0) {
        rects.push({ x: start, y, width: x - start, height: 1 });
        start = -1;
      }
    }
  }
  return rects;
}

export function mountGlass(setShape: (rectangles: RegionRect[], scale: number) => void) {
  document.documentElement.classList.add("glass-console");
  const shell = document.createElementNS(ns, "svg");
  shell.id = "facets";
  shell.setAttribute("aria-hidden", "true");
  shell.setAttribute("viewBox", "0 0 492 336");
  shell.setAttribute("preserveAspectRatio", "none");
  shell.innerHTML = `<defs>
    <clipPath id="desktop-refraction-clip" clipPathUnits="objectBoundingBox"></clipPath>
    <filter id="facet-edge-feather">
      <feGaussianBlur stdDeviation=".45"/>
    </filter>
    <mask id="facet-detail-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="492" height="336">
      <g fill="white" stroke="black" stroke-width="2" stroke-linejoin="round" filter="url(#facet-edge-feather)"></g>
    </mask>
    <filter id="glass-backdrop-blur" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB">
      <feComponentTransfer in="SourceGraphic" result="opaque"><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>
      <feMorphology in="opaque" operator="dilate" radius="0.5" result="thickened"/>
      <feGaussianBlur in="thickened" stdDeviation="30" edgeMode="duplicate" result="blurred"/>
      <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="alpha-only"/>
      <feMorphology in="alpha-only" operator="dilate" radius="8" result="alpha-dilated"/>
      <feGaussianBlur in="alpha-dilated" stdDeviation="30" edgeMode="duplicate" result="alpha-blurred"/>
      <feComposite in="blurred" in2="alpha-blurred" operator="in" result="blurred-clipped"/>
      <feComponentTransfer in="blurred-clipped"><feFuncA type="linear" slope="1.8"/></feComponentTransfer>
    </filter>
    <linearGradient id="surface" x2=".92" y2="1" gradientUnits="objectBoundingBox">
      <stop stop-color="#4b7982" stop-opacity=".40"/><stop offset=".36" stop-color="#152b36" stop-opacity=".43"/>
      <stop offset=".78" stop-color="#172738" stop-opacity=".39"/><stop offset="1" stop-color="#6e698a" stop-opacity=".30"/>
    </linearGradient>
    <linearGradient id="rim" x2="1" y2=".68">
      <stop stop-color="#edffff" stop-opacity=".85"/><stop offset=".26" stop-color="#baf6ff" stop-opacity=".25"/>
      <stop offset=".64" stop-color="#e7dcff" stop-opacity=".67"/><stop offset="1" stop-color="#d1e2fc" stop-opacity=".26"/>
    </linearGradient>
    <linearGradient id="liquid-bevel" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#d1ffff" stop-opacity=".74"/>
      <stop offset=".28" stop-color="#80c8ff" stop-opacity=".28"/>
      <stop offset=".54" stop-color="#05162d" stop-opacity=".48"/>
      <stop offset=".82" stop-color="#c1a3ff" stop-opacity=".60"/>
      <stop offset="1" stop-color="#e9eaff" stop-opacity=".87"/>
    </linearGradient>
    <linearGradient id="liquid-sheen" x1="0" y1="0" x2=".42" y2="1">
      <stop stop-color="#b5f8ff" stop-opacity=".23"/>
      <stop offset=".35" stop-color="#b5f8ff" stop-opacity="0"/>
      <stop offset=".66" stop-color="#d4baff" stop-opacity="0"/>
      <stop offset="1" stop-color="#bca9ff" stop-opacity=".22"/>
    </linearGradient>
    <radialGradient id="liquid-highlight" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="95">
      <stop stop-color="#ffffff" stop-opacity=".95"/>
      <stop offset=".48" stop-color="#bafaff" stop-opacity=".62"/>
      <stop offset="1" stop-color="#b3b7ff" stop-opacity="0"/>
    </radialGradient>
    </defs>`;
  const layers = document.createElementNS(ns, "g");
  const details = document.createElementNS(ns, "g");
  details.setAttribute("mask", "url(#facet-detail-mask)");
  const detailMask = shell.querySelector("#facet-detail-mask g")!;
  const clip = shell.querySelector("#desktop-refraction-clip")!;
  shell.append(layers, details);
  document.body.prepend(shell);

  const stage = document.querySelector(".stage")!;
  const wave = document.createElementNS(ns, "svg");
  wave.id = "ribbon";
  wave.setAttribute("viewBox", "0 0 420 66");
  wave.setAttribute("aria-hidden", "true");
  wave.innerHTML = `<defs><linearGradient id="spectrum">
    <stop stop-color="#83f4de" stop-opacity=".35"/><stop offset=".24" stop-color="#95fff0"/>
    <stop offset=".56" stop-color="#d4efff"/><stop offset=".8" stop-color="#ccc7ff"/>
    <stop offset="1" stop-color="#c9c4ff" stop-opacity=".35"/></linearGradient></defs>
    <path class="baseline" d="M2 33H418"/><g class="traces"><path/><path/><path/></g>`;
  stage.append(wave);
  const traces = Array.from(wave.querySelectorAll<SVGPathElement>(".traces path"));
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const idle = () => drawWave(traces);
  motion.addEventListener("change", idle);
  idle();

  let geometry = "";
  function syncShape() {
    const modal = !!document.querySelector("dialog[open]");
    const menu = document.querySelector<HTMLElement>("#input-device-menu");
    const menuRect = !modal && menu && !menu.hidden ? menu.getBoundingClientRect() : undefined;
    const menuKey = menuRect
      ? `${menuRect.left}:${menuRect.top}:${menuRect.width}:${menuRect.height}`
      : "closed";
    const key = `${innerWidth}:${innerHeight}:${devicePixelRatio}:${modal}:${menuKey}`;
    if (key === geometry) return;
    geometry = key;
    const paths = modal ? [sheet] : pieces;
    clip.replaceChildren(...paths.map((d) => {
      const shape = document.createElementNS(ns, "path");
      shape.setAttribute("d", d);
      shape.setAttribute("transform", `scale(${1 / 492} ${1 / 336})`);
      return shape;
    }));
    const facets = paths.map((d) => {
      const facet = document.createElementNS(ns, "path");
      facet.setAttribute("d", d);
      return facet;
    });
    // Fade the bright details inside the hard Windows window region.
    detailMask.replaceChildren(...facets.map((facet) => facet.cloneNode()));
    details.replaceChildren(...facets.flatMap((facet) => {
      return ["facet-rim", "liquid-bevel", "liquid-highlight"].map((style) => {
        const detail = facet.cloneNode() as SVGPathElement;
        detail.classList.add(style);
        return detail;
      });
    }));
    facets.forEach((facet) => facet.classList.add("facet-base"));
    layers.replaceChildren(...facets);
    const scale = devicePixelRatio;
    setShape(region(paths, scale, menuRect), scale);
  }
  const observer = new MutationObserver(syncShape);
  document.querySelectorAll("dialog").forEach(dialog =>
    observer.observe(dialog, { attributes: true, attributeFilter: ["open"] }));
  const menu = document.querySelector("#input-device-menu");
  if (menu) observer.observe(menu, { attributes: true, attributeFilter: ["hidden", "style"], childList: true });
  window.addEventListener("resize", syncShape);
  function watchDisplayScale() {
    const resolution = window.matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    resolution.addEventListener("change", () => {
      syncShape();
      watchDisplayScale();
    }, { once: true });
  }
  watchDisplayScale();
  syncShape();
  return (samples?: Float32Array) => {
    if (!samples || !motion.matches) drawWave(traces, samples);
  };
}

function drawWave(traces: SVGPathElement[], samples?: Float32Array) {
  // Align to a rising zero-crossing so voiced vowels read as a stable trace.
  let offset = 0;
  if (samples) {
    while (offset < samples.length / 4 && !(samples[offset] <= 0 && samples[offset + 1] > 0)) offset++;
  }
  traces.forEach((path, layer) => {
    const points: string[] = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const envelope = Math.sin(Math.PI * t) ** 1.5;
      let displacement = Math.sin(2 * Math.PI * t * 1.75 + layer * 1.3) * (6 + layer * 2);
      if (samples) {
        const sample = samples[offset + Math.floor(t * (samples.length / 2)) + layer * 8];
        displacement = 29 * Math.tanh(sample * 6) * (1 - layer * .16);
      }
      points.push(`${i ? "L" : "M"}${(4 + t * 412).toFixed(1)} ${(33 - displacement * envelope).toFixed(1)}`);
    }
    path.setAttribute("d", points.join(" "));
  });
}
