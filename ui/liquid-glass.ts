import { buildMaps, createFilterSVG, injectImages, nextFilterId } from "@avenra/liquid-glass";

export function mountLiquidGlass() {
  const root = document.documentElement;
  const shell = document.querySelector<SVGSVGElement>("#facets")!;
  const highlight = shell.querySelector("#liquid-highlight")!;
  const view = shell.viewBox.baseVal;
  root.classList.add("liquid-glass");

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let pointer: PointerEvent;
  function move(event: PointerEvent) {
    if (motion.matches) return;
    pointer = event;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      highlight.setAttribute("cx", String(pointer.clientX * view.width / shell.clientWidth));
      highlight.setAttribute("cy", String(pointer.clientY * view.height / shell.clientHeight));
      shell.classList.add("liquid-hover");
    });
  }
  function clearHighlight() {
    cancelAnimationFrame(frame);
    frame = 0;
    shell.classList.remove("liquid-hover");
  }
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerleave", clearHighlight);
  motion.addEventListener("change", clearHighlight);

  const surfaces = [
    { element: document.getElementById("compose")!, bezelWidth: 7, blur: 3 },
    { element: document.getElementById("input-device-menu")!, bezelWidth: 12, blur: 8 },
  ];
  const cleanups = surfaces.map(({ element, bezelWidth, blur }) => {
    const filterId = nextFilterId("miranda-liquid");
    let filter: SVGSVGElement | undefined;
    let size = "";

    function render() {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const nextSize = `${width}:${height}`;
      if (!width || !height || nextSize === size) return;

      const { dispUrl, specUrl, maxDisplacement } = buildMaps({
        width,
        height,
        radius: parseFloat(getComputedStyle(element).borderTopLeftRadius),
        bezelWidth,
        glassThickness: 36,
        refractiveIndex: 1.5,
        profile: "convexSquircle",
      });
      const { svg, refs } = createFilterSVG({
        filterId, width, height, blur, scale: maxDisplacement, specularSlope: 0.45,
      });
      injectImages(refs, dispUrl, specUrl);
      // Boost the filtered alpha so the transparent window doesn't leave a sharp copy behind it.
      const transfer = document.createElementNS(svg.namespaceURI, "feComponentTransfer");
      const alpha = document.createElementNS(svg.namespaceURI, "feFuncA");
      alpha.setAttribute("type", "linear");
      alpha.setAttribute("slope", "2");
      transfer.append(alpha);
      svg.querySelector("filter")!.append(transfer);

      filter?.remove();
      document.body.append(svg);
      filter = svg;
      size = nextSize;
      element.style.setProperty("--liquid-backdrop", `url(#${filterId})`);
    }

    const observer = new ResizeObserver(render);
    observer.observe(element);
    render();
    return () => {
      observer.disconnect();
      filter?.remove();
      element.style.removeProperty("--liquid-backdrop");
    };
  });
  return () => {
    cleanups.forEach((cleanup) => cleanup());
    root.removeEventListener("pointermove", move);
    root.removeEventListener("pointerleave", clearHighlight);
    motion.removeEventListener("change", clearHighlight);
    clearHighlight();
    root.classList.remove("liquid-glass");
  };
}
