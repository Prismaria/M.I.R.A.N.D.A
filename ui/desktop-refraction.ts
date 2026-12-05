interface Rect { x: number; y: number; width: number; height: number }
export interface RefractionPlacement { windowBounds: Rect; displayBounds: Rect }

const vertexSource = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = position * vec2(0.5, -0.5) + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragmentSource = `
precision mediump float;
uniform sampler2D desktop;
uniform vec2 size;
uniform float padding;
varying vec2 uv;
void main() {
  vec2 p = uv * 2.0 - 1.0;
  // A convex center and steep rim pull the image in opposite directions.
  float radius = length(p);
  float rim = pow(max(abs(p.x), abs(p.y)), 5.0);
  vec2 bend = p * (15.0 * radius * radius - 30.0 * rim);
  bend += vec2(sin(uv.y * 8.0), sin(uv.x * 7.0)) * (3.0 + 8.0 * rim);
  vec2 texel = 1.0 / (size + 2.0 * padding);
  vec2 sampleAt = (uv * size + padding + bend) * texel;
  vec3 color = texture2D(desktop, sampleAt).rgb;
  gl_FragColor = vec4(color * 0.65, 1.0);
}`;

function createLens(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false });
  if (!gl) throw new Error("GPU rendering is unavailable.");
  const program = gl.createProgram()!;
  const buffer = gl.createBuffer()!;
  const texture = gl.createTexture()!;
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("The refraction shader could not start.");
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const size = gl.getUniformLocation(program, "size");
  const padding = gl.getUniformLocation(program, "padding");

  return {
    draw(source: HTMLCanvasElement, width: number, height: number, inset: number) {
      gl.viewport(0, 0, width, height);
      gl.uniform2f(size, width, height);
      gl.uniform1f(padding, inset);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    destroy() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

export function createDesktopRefraction(
  stream: MediaStream,
  blur: string,
  onError: () => void,
) {
  const canvas = document.createElement("canvas");
  canvas.id = "desktop-refraction";
  canvas.setAttribute("aria-hidden", "true");
  canvas.hidden = true;
  const lens = createLens(canvas);
  const crop = document.createElement("canvas");
  const context = crop.getContext("2d", { alpha: false })!;
  const video = document.createElement("video");
  video.srcObject = stream;
  video.muted = true;
  const track = stream.getVideoTracks()[0];
  let placement: RefractionPlacement | undefined;
  let frame = 0;
  let redraw = 0;
  let frost = 0;

  function setBlur(mode: string) {
    frost = mode === "acrylic" ? 10 : mode === "soft" ? 5 : 0;
    scheduleDraw();
  }

  function draw() {
    if (!placement || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const { windowBounds: win, displayBounds: display } = placement;
    const scaleX = video.videoWidth / display.width;
    const scaleY = video.videoHeight / display.height;
    // Keep the lens's maximum displacement and the Gaussian's three-sigma
    // footprint inside the crop, so frost does not darken the window rim.
    const inset = 32 + 3 * frost;
    const width = win.width;
    const height = win.height;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    if (crop.width !== width + 2 * inset || crop.height !== height + 2 * inset) {
      crop.width = width + 2 * inset;
      crop.height = height + 2 * inset;
    }
    const x = (win.x - display.x - inset) * scaleX;
    const y = (win.y - display.y - inset) * scaleY;
    context.filter = "none";
    context.fillRect(0, 0, crop.width, crop.height);
    // Blur the crop once before displacement. Keep the resulting layer opaque
    // so the undistorted Windows backdrop never doubles the image.
    if (frost) context.filter = `blur(${frost}px)`;
    context.drawImage(video, x, y, crop.width * scaleX, crop.height * scaleY, 0, 0, crop.width, crop.height);
    lens.draw(crop, width, height, inset);
    canvas.hidden = false;
  }

  function nextFrame() {
    draw();
    frame = video.requestVideoFrameCallback(nextFrame);
  }

  function scheduleDraw() {
    if (redraw) return;
    redraw = requestAnimationFrame(() => {
      redraw = 0;
      draw();
    });
  }
  canvas.addEventListener("webglcontextlost", onError);
  track.addEventListener("ended", onError);
  document.body.prepend(canvas);
  setBlur(blur);
  frame = video.requestVideoFrameCallback(nextFrame);
  void video.play().catch(() => {
    if (canvas.isConnected) onError();
  });
  return {
    setBlur,
    place(next: RefractionPlacement) {
      placement = next;
      scheduleDraw();
    },
    destroy() {
      canvas.remove();
      track.removeEventListener("ended", onError);
      stream.getTracks().forEach((item) => item.stop());
      video.cancelVideoFrameCallback(frame);
      cancelAnimationFrame(redraw);
      video.pause();
      video.srcObject = null;
      lens.destroy();
    },
  };
}
