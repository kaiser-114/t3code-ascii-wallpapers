import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { AsciiThemeDef } from "./asciiThemesCatalog";
import {
  asciiWallpaperActions,
  getActiveAsciiTheme,
  getCustomMediaElement,
  type AsciiPerfProfile,
  useAsciiWallpaperState,
} from "./asciiWallpaperStore";
import type { AsciiWorkerInMessage, AsciiWorkerOutMessage } from "./asciiWallpaperWorker";
import {
  drawAsciiScene,
  type AsciiCalmColumn,
  type AsciiGlyphSet,
  type AsciiGridScale,
} from "./wallpaperScenesEngine";

function dprForProfile(profile: AsciiPerfProfile): number {
  if (profile === "lite") return 0.75;
  if (profile === "quality") return Math.min(window.devicePixelRatio || 1, 1.5);
  return 1;
}

function minFrameGap(profile: AsciiPerfProfile, focused: boolean): number {
  if (!focused) {
    return profile === "lite" ? 100 : 83;
  }
  return profile === "lite" ? 33 : 15.5;
}

function measureCalmColumn(viewportWidth: number): AsciiCalmColumn | null {
  const chatCol = document.querySelector<HTMLElement>("[data-chat-column]");
  if (!chatCol) return null;
  const rect = chatCol.getBoundingClientRect();
  if (rect.width < 120) return null;
  const center = rect.left + rect.width / 2;
  const halfCalm = Math.min(rect.width * 0.36, 380);
  return {
    l: Math.max(0, center - halfCalm),
    r: Math.min(viewportWidth, center + halfCalm),
    t: 44,
  };
}

function supportsOffscreenWorker(): boolean {
  return (
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    "transferControlToOffscreen" in HTMLCanvasElement.prototype
  );
}

interface ActiveCanvasProps {
  readonly theme: AsciiThemeDef;
  readonly intensity: number;
  readonly paused: boolean;
  readonly glyphs: AsciiGlyphSet;
  readonly scale: AsciiGridScale;
  readonly perfProfile: AsciiPerfProfile;
  readonly reportStats: boolean;
}

function WorkerAsciiCanvas(
  props: ActiveCanvasProps & { readonly onFallback: () => void },
) {
  const { theme, intensity, paused, glyphs, scale, perfProfile, reportStats, onFallback } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const transferredRef = useRef(false);
  const onFallbackRef = useRef(onFallback);
  const latestPropsRef = useRef(props);

  useEffect(() => {
    onFallbackRef.current = onFallback;
    latestPropsRef.current = props;
  });

  // Spawn worker once per mounted canvas element.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || transferredRef.current) return;
    transferredRef.current = true;

    let offscreen: OffscreenCanvas;
    try {
      offscreen = canvas.transferControlToOffscreen();
    } catch {
      onFallbackRef.current();
      return;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL("./asciiWallpaperWorker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      onFallbackRef.current();
      return;
    }

    workerRef.current = worker;

    const post = (msg: AsciiWorkerInMessage, transfer?: Transferable[]) => {
      try {
        if (transfer) worker.postMessage(msg, transfer);
        else worker.postMessage(msg);
      } catch {
        // worker may already be terminated
      }
    };

    worker.onmessage = (event: MessageEvent<AsciiWorkerOutMessage>) => {
      const msg = event.data;
      if (msg.type === "stats") {
        asciiWallpaperActions.setRendererStats({ backend: msg.backend, fps: msg.fps });
      } else if (msg.type === "fallback") {
        onFallbackRef.current();
      }
    };
    worker.onerror = () => {
      onFallbackRef.current();
    };

    const initial = latestPropsRef.current;
    const width = Math.max(1, window.innerWidth || 1280);
    const height = Math.max(1, window.innerHeight || 720);
    post(
      {
        type: "init",
        canvas: offscreen,
        width,
        height,
        devicePixelRatio: window.devicePixelRatio || 1,
        theme: initial.theme,
        intensity: initial.intensity,
        paused: initial.paused,
        glyphs: initial.glyphs,
        scale: initial.scale,
        perfProfile: initial.perfProfile,
        calm: measureCalmColumn(width),
        focused: document.hasFocus(),
        hidden: document.hidden,
        reportStats: initial.reportStats,
      },
      [offscreen],
    );

    let calmRaf = 0;
    let calmTarget: HTMLElement | null = document.querySelector<HTMLElement>("[data-chat-column]");
    let lastCalmKey = "";

    const pushCalm = () => {
      const w = Math.max(1, window.innerWidth || 1280);
      const nextTarget = document.querySelector<HTMLElement>("[data-chat-column]");
      if (nextTarget !== calmTarget) {
        calmObserver.disconnect();
        calmTarget = nextTarget;
        if (calmTarget) calmObserver.observe(calmTarget);
      }
      const next = measureCalmColumn(w);
      const key = next ? `${Math.round(next.l)},${Math.round(next.r)},${next.t ?? ""}` : "none";
      if (key === lastCalmKey) return;
      lastCalmKey = key;
      post({ type: "calm", calm: next });
    };

    const scheduleCalm = () => {
      if (calmRaf) return;
      calmRaf = requestAnimationFrame(() => {
        calmRaf = 0;
        pushCalm();
      });
    };

    const calmObserver = new ResizeObserver(scheduleCalm);
    if (calmTarget) calmObserver.observe(calmTarget);

    // Re-attach observer when navigating between chat and non-chat routes without polling.
    const routeObserver = new MutationObserver(() => {
      const nextTarget = document.querySelector<HTMLElement>("[data-chat-column]");
      if (nextTarget !== calmTarget) {
        scheduleCalm();
      }
    });
    routeObserver.observe(document.body, { childList: true, subtree: true });

    const onResize = () => {
      const w = Math.max(1, window.innerWidth || 1280);
      const h = Math.max(1, window.innerHeight || 720);
      post({ type: "resize", width: w, height: h, devicePixelRatio: window.devicePixelRatio || 1 });
      scheduleCalm();
    };
    const onActivity = () => {
      post({ type: "activity", focused: document.hasFocus(), hidden: document.hidden });
      if (!document.hidden) scheduleCalm();
    };

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onActivity);
    window.addEventListener("focus", onActivity);
    window.addEventListener("blur", onActivity);

    return () => {
      cancelAnimationFrame(calmRaf);
      calmObserver.disconnect();
      routeObserver.disconnect();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onActivity);
      window.removeEventListener("focus", onActivity);
      window.removeEventListener("blur", onActivity);
      post({ type: "dispose" });
      worker.terminate();
      workerRef.current = null;
      asciiWallpaperActions.setRendererStats({ backend: "idle", fps: 0 });
    };
  }, []);

  // Push config updates cheaply without recreating the worker.
  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;
    const msg: AsciiWorkerInMessage = {
      type: "config",
      theme,
      intensity,
      paused,
      glyphs,
      scale,
      perfProfile,
      reportStats,
    };
    try {
      worker.postMessage(msg);
    } catch {
      // ignore if worker already closed
    }
  }, [theme, intensity, paused, glyphs, scale, perfProfile, reportStats]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
      }}
    />
  );
}

function Fallback2DAsciiCanvas(props: ActiveCanvasProps & { readonly customGen: number }) {
  const { theme, intensity, paused, glyphs, scale, perfProfile, reportStats, customGen } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let raf = 0;
    let calmRaf = 0;
    let time = 0;
    let lastTs = performance.now();
    let statsFrames = 0;
    let statsStartTs = lastTs;
    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let calm: AsciiCalmColumn | null = measureCalmColumn(width);
    let calmTarget: HTMLElement | null = document.querySelector<HTMLElement>("[data-chat-column]");
    let focused = document.hasFocus();

    const resize = () => {
      width = Math.max(1, window.innerWidth || 1280);
      height = Math.max(1, window.innerHeight || 720);
      const dpr = dprForProfile(propsRef.current.perfProfile);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      calm = measureCalmColumn(width);
    };

    const scheduleCalm = () => {
      if (calmRaf) return;
      calmRaf = requestAnimationFrame(() => {
        calmRaf = 0;
        const nextTarget = document.querySelector<HTMLElement>("[data-chat-column]");
        if (nextTarget !== calmTarget) {
          calmObserver.disconnect();
          calmTarget = nextTarget;
          if (calmTarget) calmObserver.observe(calmTarget);
        }
        calm = measureCalmColumn(width);
      });
    };

    const calmObserver = new ResizeObserver(scheduleCalm);
    if (calmTarget) calmObserver.observe(calmTarget);

    const render = () => {
      const snap = propsRef.current;
      const strength = 0.35 + (0.65 * snap.intensity) / 100;
      drawAsciiScene(ctx, width, height, snap.theme, time, strength, calm, {
        glyphs: snap.glyphs,
        scale: snap.scale,
      });
    };

    const tick = (now: number) => {
      raf = 0;
      const snap = propsRef.current;
      if (document.hidden || snap.paused) return;
      const gap = minFrameGap(snap.perfProfile, focused);
      if (now - lastTs >= gap) {
        const dt = Math.min((now - lastTs) / 1000, 0.3);
        lastTs = now;
        time += dt;
        render();
        if (snap.reportStats) {
          statsFrames += 1;
          const span = now - statsStartTs;
          if (span >= 750) {
            asciiWallpaperActions.setRendererStats({
              backend: "main-2d",
              fps: Math.round((statsFrames * 1000) / span),
            });
            statsFrames = 0;
            statsStartTs = now;
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      const now = performance.now();
      lastTs = now;
      statsFrames = 0;
      statsStartTs = now;
      if (!document.hidden && !propsRef.current.paused) {
        raf = requestAnimationFrame(tick);
      } else {
        asciiWallpaperActions.setRendererStats({ backend: "main-2d", fps: 0 });
      }
    };

    const onResize = () => {
      resize();
      render();
    };
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else {
        calm = measureCalmColumn(width);
        render();
        schedule();
      }
    };
    const onFocus = () => {
      focused = true;
    };
    const onBlur = () => {
      focused = false;
    };

    resize();
    render();
    asciiWallpaperActions.setRendererStats({
      backend: "main-2d",
      fps: paused || document.hidden ? 0 : focused ? (perfProfile === "lite" ? 30 : 60) : 12,
    });
    schedule();

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(calmRaf);
      calmObserver.disconnect();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      drawAsciiScene.release?.(ctx, true);
      canvas.width = 0;
      canvas.height = 0;
      asciiWallpaperActions.setRendererStats({ backend: "idle", fps: 0 });
    };
  }, [theme, intensity, paused, glyphs, scale, perfProfile, reportStats, customGen]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
      }}
    />
  );
}

export function AsciiWallpaperCanvas() {
  const state = useAsciiWallpaperState();
  const activeTheme = getActiveAsciiTheme(state);
  const [workerFailed, setWorkerFailed] = useState(false);

  const isPictureMode =
    state.prefs.theme === "custom" &&
    state.customMedia.hasMedia &&
    state.prefs.customMediaMode === "picture";
  const isAcrylic = state.prefs.theme === "acrylic";
  const hideCanvas = !activeTheme || isPictureMode || isAcrylic;

  useEffect(() => {
    const el = getCustomMediaElement();
    if (!el || state.customMedia.meta?.kind !== "video") return;
    const vid = el as HTMLVideoElement;
    const shouldPlay =
      state.prefs.theme === "custom" &&
      state.customMedia.hasMedia &&
      !state.prefs.paused &&
      !document.hidden;
    try {
      if (shouldPlay) {
        if (vid.paused) void vid.play().catch(() => {});
      } else if (!vid.paused) {
        vid.pause();
      }
    } catch {
      // ignore playback errors
    }
  }, [
    state.prefs.theme,
    state.prefs.paused,
    state.customMedia.hasMedia,
    state.customMedia.meta?.kind,
    state.customMedia.gen,
  ]);

  if (!activeTheme) return null;

  const portalTarget = typeof document !== "undefined" ? document.body : null;
  if (!portalTarget) return null;

  const useWorker =
    !hideCanvas &&
    state.prefs.theme !== "custom" &&
    !workerFailed &&
    supportsOffscreenWorker();

  return createPortal(
    <div
      aria-hidden="true"
      data-ascii-wallpaper-layer=""
      style={{
        position: "fixed",
        inset: 0,
        zIndex: -1,
        pointerEvents: "none",
        overflow: "hidden",
        contain: "strict",
        background: isAcrylic
          ? `radial-gradient(circle at 18% 22%, ${activeTheme.beam}44, transparent 48%), radial-gradient(circle at 82% 76%, ${activeTheme.accent}33, transparent 52%), linear-gradient(145deg, ${activeTheme.sky}, ${activeTheme.floor})`
          : activeTheme.sky,
      }}
    >
      {isPictureMode && state.customMedia.url ? (
        state.customMedia.meta?.kind === "video" ? (
          <video
            key={state.customMedia.url}
            src={state.customMedia.url}
            autoPlay={!state.prefs.paused}
            loop
            muted
            playsInline
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        ) : (
          <img
            key={state.customMedia.url}
            src={state.customMedia.url}
            alt=""
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        )
      ) : null}

      {isPictureMode && state.prefs.customMediaDim > 0 ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "#000",
            opacity: Math.max(0, Math.min(0.85, state.prefs.customMediaDim / 100)),
          }}
        />
      ) : null}

      {!hideCanvas ? (
        useWorker ? (
          <WorkerAsciiCanvas
            key="worker"
            theme={activeTheme}
            intensity={state.prefs.intensity}
            paused={state.prefs.paused}
            glyphs={state.prefs.glyphs}
            scale={state.prefs.scale}
            perfProfile={state.prefs.perfProfile}
            reportStats={state.pickerOpen}
            onFallback={() => setWorkerFailed(true)}
          />
        ) : (
          <Fallback2DAsciiCanvas
            key="fallback"
            theme={activeTheme}
            intensity={state.prefs.intensity}
            paused={state.prefs.paused}
            glyphs={state.prefs.glyphs}
            scale={state.prefs.scale}
            perfProfile={state.prefs.perfProfile}
            reportStats={state.pickerOpen}
            customGen={state.customMedia.gen}
          />
        )
      ) : null}
    </div>,
    portalTarget,
  );
}
