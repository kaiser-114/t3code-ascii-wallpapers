/// <reference lib="webworker" />

import type { AsciiPerfProfile } from "./asciiWallpaperStore";
import {
  drawAsciiScene,
  type AsciiCalmColumn,
  type AsciiGlyphSet,
  type AsciiGridScale,
  type AsciiSceneThemeColors,
} from "./wallpaperScenesEngine";

export type WorkerRendererBackend = "webgl2-worker" | "worker-2d";

export type AsciiWorkerInMessage =
  | {
      readonly type: "init";
      readonly canvas: OffscreenCanvas;
      readonly width: number;
      readonly height: number;
      readonly devicePixelRatio: number;
      readonly theme: AsciiSceneThemeColors;
      readonly intensity: number;
      readonly paused: boolean;
      readonly glyphs: AsciiGlyphSet;
      readonly scale: AsciiGridScale;
      readonly perfProfile: AsciiPerfProfile;
      readonly calm: AsciiCalmColumn | null;
      readonly focused: boolean;
      readonly hidden: boolean;
      readonly reportStats: boolean;
    }
  | {
      readonly type: "config";
      readonly theme: AsciiSceneThemeColors;
      readonly intensity: number;
      readonly paused: boolean;
      readonly glyphs: AsciiGlyphSet;
      readonly scale: AsciiGridScale;
      readonly perfProfile: AsciiPerfProfile;
      readonly reportStats: boolean;
    }
  | {
      readonly type: "resize";
      readonly width: number;
      readonly height: number;
      readonly devicePixelRatio: number;
    }
  | {
      readonly type: "calm";
      readonly calm: AsciiCalmColumn | null;
    }
  | {
      readonly type: "activity";
      readonly focused: boolean;
      readonly hidden: boolean;
    }
  | {
      readonly type: "dispose";
    };

export type AsciiWorkerOutMessage =
  | {
      readonly type: "stats";
      readonly backend: WorkerRendererBackend;
      readonly fps: number;
    }
  | {
      readonly type: "fallback";
      readonly reason: string;
    };

const VERT_SHADER = `#version 300 es
precision highp float;
void main() {
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FRAG_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform sampler2D uBgTex;
uniform sampler2D uAtlasTex;
uniform usampler2D uGridTex;
uniform vec2 uCanvasSize;
uniform vec2 uBgSize;
uniform ivec2 uCellSize;
uniform ivec2 uGridSize;
uniform int uGap;
uniform int uInkRow;
uniform float uInkA;
uniform float uStrength;
uniform vec4 uPal[16];

out vec4 fragColor;

void main() {
  vec2 pix = vec2(gl_FragCoord.x, uCanvasSize.y - gl_FragCoord.y);
  ivec2 ipix = ivec2(floor(pix));
  vec4 bg = texture(uBgTex, clamp(pix / uBgSize, 0.0, 1.0));

  int col = ipix.x / uCellSize.x;
  int row = ipix.y / uCellSize.y;
  if (col < 0 || col >= uGridSize.x || row < 0 || row >= uGridSize.y) {
    fragColor = vec4(bg.rgb, 1.0);
    return;
  }

  uint kk = texelFetch(uGridTex, ivec2(col, row), 0).r;
  if (kk == 0u) {
    fragColor = vec4(bg.rgb, 1.0);
    return;
  }

  int g = int(kk & 31u);
  int c = int((kk >> 5u) & 15u);
  bool isTile = ((kk >> 9u) & 1u) != 0u;
  int b = int((kk >> 10u) & 3u);
  bool shade = ((kk >> 12u) & 1u) != 0u;
  int dl = int((kk >> 13u) & 3u);

  int lx = ipix.x - col * uCellSize.x;
  int ly = ipix.y - row * uCellSize.y;

  const float ALPHA_LUT[4] = float[4](0.45, 0.65, 0.85, 1.0);
  const float DIM_LUT[4] = float[4](0.22, 0.50, 0.66, 1.0);

  if (isTile) {
    float tileA = (lx >= uGap && ly >= uGap) ? (shade ? 0.78 : 0.94) : 0.0;
    vec3 tileRgb = uPal[c].rgb;
    vec4 inkTex = texelFetch(
      uAtlasTex,
      ivec2(g * uCellSize.x + lx, uInkRow * uCellSize.y + ly),
      0
    );
    float srcA = inkTex.a * uInkA;
    float outA = srcA + tileA * (1.0 - srcA);
    vec3 outRgb = outA > 0.0001
      ? (inkTex.rgb * srcA + tileRgb * tileA * (1.0 - srcA)) / outA
      : vec3(0.0);
    fragColor = vec4(mix(bg.rgb, outRgb, outA * uStrength), 1.0);
  } else {
    vec4 glyphTex = texelFetch(
      uAtlasTex,
      ivec2(g * uCellSize.x + lx, c * uCellSize.y + ly),
      0
    );
    float outA = glyphTex.a * ALPHA_LUT[b] * DIM_LUT[dl] * uStrength;
    fragColor = vec4(mix(bg.rgb, glyphTex.rgb, outA), 1.0);
  }
}
`;

interface GlPipeline {
  readonly gl: WebGL2RenderingContext;
  readonly program: WebGLProgram;
  readonly vao: WebGLVertexArrayObject;
  readonly bgTex: WebGLTexture;
  readonly atlasTex: WebGLTexture;
  readonly gridTex: WebGLTexture;
  readonly uniforms: {
    readonly uBgTex: WebGLUniformLocation | null;
    readonly uAtlasTex: WebGLUniformLocation | null;
    readonly uGridTex: WebGLUniformLocation | null;
    readonly uCanvasSize: WebGLUniformLocation | null;
    readonly uBgSize: WebGLUniformLocation | null;
    readonly uCellSize: WebGLUniformLocation | null;
    readonly uGridSize: WebGLUniformLocation | null;
    readonly uGap: WebGLUniformLocation | null;
    readonly uInkRow: WebGLUniformLocation | null;
    readonly uInkA: WebGLUniformLocation | null;
    readonly uStrength: WebGLUniformLocation | null;
    readonly uPal: WebGLUniformLocation | null;
  };
  gridW: number;
  gridH: number;
  bgW: number;
  bgH: number;
}

function dprForProfile(profile: AsciiPerfProfile, devicePixelRatio: number): number {
  if (profile === "lite") return 0.75;
  if (profile === "quality") return Math.min(devicePixelRatio || 1, 1.5);
  return 1;
}

function minFrameGapMs(profile: AsciiPerfProfile, focused: boolean): number {
  if (!focused) {
    return profile === "lite" ? 100 : 83;
  }
  return profile === "lite" ? 33 : 15.5;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createGlPipeline(gl: WebGL2RenderingContext): GlPipeline | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SHADER);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const vao = gl.createVertexArray();
  const bgTex = gl.createTexture();
  const atlasTex = gl.createTexture();
  const gridTex = gl.createTexture();
  if (!vao || !bgTex || !atlasTex || !gridTex) {
    if (vao) gl.deleteVertexArray(vao);
    if (bgTex) gl.deleteTexture(bgTex);
    if (atlasTex) gl.deleteTexture(atlasTex);
    if (gridTex) gl.deleteTexture(gridTex);
    gl.deleteProgram(program);
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, bgTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.bindTexture(gl.TEXTURE_2D, gridTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.useProgram(program);
  const uniforms = {
    uBgTex: gl.getUniformLocation(program, "uBgTex"),
    uAtlasTex: gl.getUniformLocation(program, "uAtlasTex"),
    uGridTex: gl.getUniformLocation(program, "uGridTex"),
    uCanvasSize: gl.getUniformLocation(program, "uCanvasSize"),
    uBgSize: gl.getUniformLocation(program, "uBgSize"),
    uCellSize: gl.getUniformLocation(program, "uCellSize"),
    uGridSize: gl.getUniformLocation(program, "uGridSize"),
    uGap: gl.getUniformLocation(program, "uGap"),
    uInkRow: gl.getUniformLocation(program, "uInkRow"),
    uInkA: gl.getUniformLocation(program, "uInkA"),
    uStrength: gl.getUniformLocation(program, "uStrength"),
    uPal: gl.getUniformLocation(program, "uPal"),
  };
  gl.uniform1i(uniforms.uBgTex, 0);
  gl.uniform1i(uniforms.uAtlasTex, 1);
  gl.uniform1i(uniforms.uGridTex, 2);

  return {
    gl,
    program,
    vao,
    bgTex,
    atlasTex,
    gridTex,
    uniforms,
    gridW: 0,
    gridH: 0,
    bgW: 1,
    bgH: 1,
  };
}

function disposeGlPipeline(pipeline: GlPipeline | null): void {
  if (!pipeline) return;
  const { gl } = pipeline;
  gl.deleteTexture(pipeline.bgTex);
  gl.deleteTexture(pipeline.atlasTex);
  gl.deleteTexture(pipeline.gridTex);
  gl.deleteVertexArray(pipeline.vao);
  gl.deleteProgram(pipeline.program);
}

const workerScope: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

let canvas: OffscreenCanvas | null = null;
let glPipeline: GlPipeline | null = null;
let ctx2d: OffscreenCanvasRenderingContext2D | null = null;
let backend: WorkerRendererBackend | null = null;
let contextLost = false;
let gridState: Record<string, unknown> = {};

let width = 1280;
let height = 720;
let devicePixelRatio = 1;
let theme: AsciiSceneThemeColors | null = null;
let intensity = 85;
let paused = false;
let glyphs: AsciiGlyphSet = "ascii";
let scale: AsciiGridScale = "normal";
let perfProfile: AsciiPerfProfile = "balanced";
let calm: AsciiCalmColumn | null = null;
let focused = true;
let hidden = false;
let reportStats = false;

let raf = 0;
let simTime = 0;
let lastFrameTs = 0;
let statsFrames = 0;
let statsStartTs = 0;
let forceReupload = false;

function post(msg: AsciiWorkerOutMessage): void {
  workerScope.postMessage(msg);
}

function emitStats(fps: number): void {
  if (!backend) return;
  post({ type: "stats", backend, fps });
}

function applyCanvasSize(): void {
  if (!canvas) return;
  const dpr = dprForProfile(perfProfile, devicePixelRatio);
  const pw = Math.max(1, Math.round(width * dpr));
  const ph = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  if (glPipeline) {
    glPipeline.gl.viewport(0, 0, pw, ph);
  } else if (ctx2d) {
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function renderOneFrame(): boolean {
  if (!canvas || !theme || contextLost) return false;
  const dpr = dprForProfile(perfProfile, devicePixelRatio);
  const strength = 0.35 + (0.65 * intensity) / 100;

  if (glPipeline) {
    if (forceReupload) {
      gridState = {};
      forceReupload = false;
    }
    const res = drawAsciiScene.computeGrid(gridState, width, height, dpr, theme, simTime, calm, {
      glyphs,
      scale,
    });
    if (!res) return false;

    const { gl, uniforms } = glPipeline;

    if (res.assetsChanged) {
      if (res.bgCanvas) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, glPipeline.bgTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, res.bgCanvas);
        glPipeline.bgW = res.bgWidth;
        glPipeline.bgH = res.bgHeight;
        res.bgCanvas.width = 0;
        res.bgCanvas.height = 0;
      }
      if (res.atlasCanvas) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, glPipeline.atlasTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, res.atlasCanvas);
        res.atlasCanvas.width = 0;
        res.atlasCanvas.height = 0;
      }
    }

    if (res.assetsChanged || glPipeline.gridW !== res.cols || glPipeline.gridH !== res.rows) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, glPipeline.gridTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R16UI,
        res.cols,
        res.rows,
        0,
        gl.RED_INTEGER,
        gl.UNSIGNED_SHORT,
        res.grid,
      );
      glPipeline.gridW = res.cols;
      glPipeline.gridH = res.rows;
    } else if (res.dirty) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, glPipeline.gridTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        res.cols,
        res.rows,
        gl.RED_INTEGER,
        gl.UNSIGNED_SHORT,
        res.grid,
      );
    }

    gl.useProgram(glPipeline.program);
    gl.bindVertexArray(glPipeline.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, glPipeline.bgTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, glPipeline.atlasTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glPipeline.gridTex);

    gl.uniform2f(uniforms.uCanvasSize, canvas.width, canvas.height);
    gl.uniform2f(uniforms.uBgSize, glPipeline.bgW, glPipeline.bgH);
    gl.uniform2i(uniforms.uCellSize, res.aw, res.ah);
    gl.uniform2i(uniforms.uGridSize, res.cols, res.rows);
    gl.uniform1i(uniforms.uGap, res.gap);
    gl.uniform1i(uniforms.uInkRow, res.inkRow);
    gl.uniform1f(uniforms.uInkA, res.inkA);
    gl.uniform1f(uniforms.uStrength, strength);
    gl.uniform4fv(uniforms.uPal, res.paletteRgba);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  if (ctx2d) {
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawAsciiScene(ctx2d, width, height, theme, simTime, strength, calm, {
      glyphs,
      scale,
    });
    return true;
  }

  return false;
}

function stopLoop(): void {
  if (raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
}

function tick(now: number): void {
  raf = 0;
  if (hidden || paused || contextLost || !theme) {
    return;
  }
  const gap = minFrameGapMs(perfProfile, focused);
  if (now - lastFrameTs >= gap) {
    const dt = Math.min((now - lastFrameTs) / 1000, 0.3);
    lastFrameTs = now;
    simTime += dt;
    if (renderOneFrame() && reportStats) {
      statsFrames += 1;
      const span = now - statsStartTs;
      if (span >= 750) {
        const fps = Math.round((statsFrames * 1000) / span);
        statsFrames = 0;
        statsStartTs = now;
        emitStats(fps);
      }
    }
  }
  raf = requestAnimationFrame(tick);
}

function scheduleLoop(): void {
  stopLoop();
  if (hidden || paused || contextLost || !theme) {
    if (reportStats) emitStats(0);
    return;
  }
  const now = performance.now();
  lastFrameTs = now;
  statsFrames = 0;
  statsStartTs = now;
  raf = requestAnimationFrame(tick);
}

function cleanup(): void {
  stopLoop();
  drawAsciiScene.releaseGrid(gridState);
  gridState = {};
  if (ctx2d) {
    drawAsciiScene.release?.(ctx2d, true);
    ctx2d = null;
  }
  disposeGlPipeline(glPipeline);
  glPipeline = null;
  if (canvas) {
    canvas.width = 0;
    canvas.height = 0;
    canvas = null;
  }
  backend = null;
}

function initRenderer(target: OffscreenCanvas): boolean {
  const gl = target.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "default",
    preserveDrawingBuffer: false,
    desynchronized: true,
  });
  if (gl) {
    const pipeline = createGlPipeline(gl);
    if (pipeline) {
      glPipeline = pipeline;
      backend = "webgl2-worker";
      target.addEventListener("webglcontextlost", (ev) => {
        ev.preventDefault();
        contextLost = true;
        stopLoop();
      });
      target.addEventListener("webglcontextrestored", () => {
        contextLost = false;
        disposeGlPipeline(glPipeline);
        const restored = createGlPipeline(gl);
        if (restored) {
          glPipeline = restored;
          forceReupload = true;
          applyCanvasSize();
          renderOneFrame();
          scheduleLoop();
        } else {
          post({ type: "fallback", reason: "webgl2-restore-failed" });
        }
      });
      return true;
    }
  }

  const d2 = target.getContext("2d", { alpha: false });
  if (d2) {
    ctx2d = d2;
    backend = "worker-2d";
    return true;
  }

  return false;
}

workerScope.onmessage = (event: MessageEvent<AsciiWorkerInMessage>) => {
  const msg = event.data;
  switch (msg.type) {
    case "init": {
      cleanup();
      canvas = msg.canvas;
      width = Math.max(1, msg.width);
      height = Math.max(1, msg.height);
      devicePixelRatio = msg.devicePixelRatio || 1;
      theme = msg.theme;
      intensity = msg.intensity;
      paused = msg.paused;
      glyphs = msg.glyphs;
      scale = msg.scale;
      perfProfile = msg.perfProfile;
      calm = msg.calm;
      focused = msg.focused;
      hidden = msg.hidden;
      reportStats = msg.reportStats;
      contextLost = false;

      if (!initRenderer(canvas)) {
        cleanup();
        post({ type: "fallback", reason: "no-offscreen-context" });
        return;
      }

      applyCanvasSize();
      renderOneFrame();
      emitStats(paused || hidden ? 0 : focused ? (perfProfile === "lite" ? 30 : 60) : 12);
      scheduleLoop();
      return;
    }
    case "config": {
      const prevProfile = perfProfile;
      theme = msg.theme;
      intensity = msg.intensity;
      paused = msg.paused;
      glyphs = msg.glyphs;
      scale = msg.scale;
      perfProfile = msg.perfProfile;
      reportStats = msg.reportStats;
      if (prevProfile !== perfProfile) {
        applyCanvasSize();
      }
      renderOneFrame();
      scheduleLoop();
      return;
    }
    case "resize": {
      width = Math.max(1, msg.width);
      height = Math.max(1, msg.height);
      devicePixelRatio = msg.devicePixelRatio || 1;
      applyCanvasSize();
      renderOneFrame();
      return;
    }
    case "calm": {
      calm = msg.calm;
      renderOneFrame();
      return;
    }
    case "activity": {
      const wasHidden = hidden;
      focused = msg.focused;
      hidden = msg.hidden;
      if (hidden) {
        stopLoop();
        if (reportStats) emitStats(0);
      } else if (wasHidden) {
        renderOneFrame();
        scheduleLoop();
      }
      return;
    }
    case "dispose": {
      cleanup();
      return;
    }
  }
};
