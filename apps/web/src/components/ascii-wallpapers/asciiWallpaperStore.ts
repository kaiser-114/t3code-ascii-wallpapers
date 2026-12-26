// State & persistence for T3 Code ASCII Wallpapers & quick AI Quota UI.
// Ported from https://github.com/erlttt0/antigravity-ascii-wallpapers (MIT License)
import { useSyncExternalStore } from "react";

import {
  ASCII_THEMES,
  DEFAULT_CUSTOM_PALETTE,
  DEFAULT_CUSTOM_THEME,
  findAsciiTheme,
  type AsciiThemeDef,
} from "./asciiThemesCatalog";
import {
  drawAsciiScene,
  type AsciiGlyphSet,
  type AsciiGridScale,
} from "./wallpaperScenesEngine";

export const WALLPAPER_PREFS_KEY = "t3code.asciiWallpapers.v1";

export type AsciiPerfProfile = "lite" | "balanced" | "quality";
export type AsciiRendererBackend = "webgl2-worker" | "worker-2d" | "main-2d" | "idle";

export interface AsciiRendererStats {
  readonly backend: AsciiRendererBackend;
  readonly fps: number;
}

const PREFS_SCHEMA_VERSION = 2;

export interface AsciiWallpaperPrefs {
  readonly theme: string; // theme id or "off"
  readonly intensity: number; // 10..100
  readonly scrim: number; // 0..85
  readonly paused: boolean;
  readonly recolor: boolean;
  readonly glyphs: AsciiGlyphSet;
  readonly scale: AsciiGridScale;
  readonly perfProfile: AsciiPerfProfile;
  readonly favorites: readonly string[];
  readonly customMediaMode: "ascii" | "picture";
  readonly customMediaDim: number; // 0..85
  readonly showQuotaButton: boolean;
}

export interface CustomMediaMeta {
  readonly kind: "image" | "video";
  readonly mime: string;
  readonly name: string;
  readonly size: number;
}

export interface CustomMediaSnapshot {
  readonly hasMedia: boolean;
  readonly url: string;
  readonly meta: CustomMediaMeta | null;
  readonly palette: readonly string[];
  readonly theme: AsciiThemeDef;
  readonly gen: number;
}

export interface ActiveThreadQuotaContext {
  readonly providerInstanceId: string | null;
  readonly providerDriver: string | null;
  readonly model: string | null;
  readonly usedTokens: number | null;
  readonly maxTokens: number | null;
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
}

export interface AsciiWallpaperState {
  readonly prefs: AsciiWallpaperPrefs;
  readonly pickerOpen: boolean;
  readonly quotaOpen: boolean;
  readonly customMedia: CustomMediaSnapshot;
  readonly threadContext: ActiveThreadQuotaContext;
  readonly rendererStats: AsciiRendererStats;
}

const VALID_GLYPHS = new Set<AsciiGlyphSet>(["ascii", "braille", "blocks", "katakana"]);
const VALID_SCALES = new Set<AsciiGridScale>(["fine", "normal", "chunky"]);
const VALID_PERF_PROFILES = new Set<AsciiPerfProfile>(["lite", "balanced", "quality"]);

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function defaultPrefs(): AsciiWallpaperPrefs {
  return {
    theme: "aurora",
    intensity: 85,
    scrim: 38,
    paused: prefersReducedMotion(),
    recolor: true,
    glyphs: "ascii",
    scale: "normal",
    perfProfile: "balanced",
    favorites: [],
    customMediaMode: "ascii",
    customMediaDim: 35,
    showQuotaButton: true,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function validatePrefs(raw: unknown): AsciiWallpaperPrefs {
  const base = defaultPrefs();
  if (!raw || typeof raw !== "object") return base;
  const p = raw as Partial<AsciiWallpaperPrefs> & { prefsVersion?: number };
  const theme =
    typeof p.theme === "string" && (p.theme === "off" || findAsciiTheme(p.theme))
      ? p.theme
      : base.theme;
  const intensity = Number.isFinite(p.intensity) ? clamp(Number(p.intensity), 10, 100) : base.intensity;
  const scrim = Number.isFinite(p.scrim) ? clamp(Number(p.scrim), 0, 85) : base.scrim;
  const paused = typeof p.paused === "boolean" ? p.paused : base.paused;
  const recolor = typeof p.recolor === "boolean" ? p.recolor : base.recolor;
  const glyphs =
    typeof p.glyphs === "string" && VALID_GLYPHS.has(p.glyphs as AsciiGlyphSet)
      ? (p.glyphs as AsciiGlyphSet)
      : base.glyphs;
  const scale =
    typeof p.scale === "string" && VALID_SCALES.has(p.scale as AsciiGridScale)
      ? (p.scale as AsciiGridScale)
      : base.scale;
  const legacyVersion = typeof p.prefsVersion === "number" ? p.prefsVersion : 1;
  let perfProfile =
    typeof p.perfProfile === "string" && VALID_PERF_PROFILES.has(p.perfProfile as AsciiPerfProfile)
      ? (p.perfProfile as AsciiPerfProfile)
      : base.perfProfile;
  if (legacyVersion < PREFS_SCHEMA_VERSION && perfProfile === "lite") {
    perfProfile = "balanced";
  }
  const favorites = Array.isArray(p.favorites)
    ? [...new Set(p.favorites.filter((id): id is string => typeof id === "string" && Boolean(findAsciiTheme(id))))]
    : base.favorites;
  const customMediaMode = p.customMediaMode === "picture" ? "picture" : "ascii";
  const customMediaDim = Number.isFinite(p.customMediaDim)
    ? clamp(Number(p.customMediaDim), 0, 85)
    : base.customMediaDim;
  const showQuotaButton = typeof p.showQuotaButton === "boolean" ? p.showQuotaButton : base.showQuotaButton;

  return {
    theme,
    intensity,
    scrim,
    paused,
    recolor,
    glyphs,
    scale,
    perfProfile,
    favorites,
    customMediaMode,
    customMediaDim,
    showQuotaButton,
  };
}

function loadPrefs(): AsciiWallpaperPrefs {
  if (typeof window === "undefined") return defaultPrefs();
  try {
    const saved = window.localStorage.getItem(WALLPAPER_PREFS_KEY);
    if (!saved) return defaultPrefs();
    const parsed = JSON.parse(saved) as Record<string, unknown>;
    const validated = validatePrefs(parsed);
    if (typeof parsed?.prefsVersion !== "number" || parsed.prefsVersion < PREFS_SCHEMA_VERSION) {
      savePrefs(validated);
    }
    return validated;
  } catch {
    return defaultPrefs();
  }
}

function savePrefs(prefs: AsciiWallpaperPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      WALLPAPER_PREFS_KEY,
      JSON.stringify({ ...prefs, prefsVersion: PREFS_SCHEMA_VERSION }),
    );
  } catch {
    // ignore storage quota errors
  }
}

// ---------- Color helpers for custom media palette extraction ----------
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function rgbHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function hexRgb(h: string): [number, number, number] {
  const m = String(h || "").match(/^#?([0-9a-f]{6})$/i);
  if (!m || !m[1]) return [128, 128, 128];
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const mx = Math.max(rn, gn, bn);
  const mn = Math.min(rn, gn, bn);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h =
    mx === rn
      ? (gn - bn) / d + (gn < bn ? 6 : 0)
      : mx === gn
        ? (bn - rn) / d + 2
        : (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const tn = ((t % 1) + 1) % 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 0.5) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

function hslHex(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgb(((h % 1) + 1) % 1, clamp01(s), clamp01(l));
  return rgbHex(r, g, b);
}

interface ExtractedPalette {
  readonly theme: AsciiThemeDef;
  readonly palette: readonly string[];
}

function extractThemeFromSource(source: HTMLImageElement | HTMLVideoElement): ExtractedPalette {
  const w = 64;
  const h = 40;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return { theme: DEFAULT_CUSTOM_THEME, palette: DEFAULT_CUSTOM_PALETTE };
  try {
    g.drawImage(source, 0, 0, w, h);
  } catch {
    return { theme: DEFAULT_CUSTOM_THEME, palette: DEFAULT_CUSTOM_PALETTE };
  }
  let data: Uint8ClampedArray;
  try {
    data = g.getImageData(0, 0, w, h).data;
  } catch {
    return { theme: DEFAULT_CUSTOM_THEME, palette: DEFAULT_CUSTOM_PALETTE };
  }
  const bins = new Map<number, { r: number; g: number; b: number; n: number }>();
  let lumSum = 0;
  let count = 0;
  let bestScore = -1;
  let bestRgb: [number, number, number] = [141, 156, 184];

  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < 128) continue;
    const r = data[i] ?? 0;
    const gr = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    lumSum += (0.2126 * r + 0.7152 * gr + 0.0722 * b) / 255;
    count++;
    const [, s, l] = rgbToHsl(r, gr, b);
    const score = s * (1 - Math.abs(l - 0.52) * 1.6);
    if (score > bestScore) {
      bestScore = score;
      bestRgb = [r, gr, b];
    }
    const key = ((r >> 5) << 6) | ((gr >> 5) << 3) | (b >> 5);
    const entry = bins.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    entry.r += r;
    entry.g += gr;
    entry.b += b;
    entry.n++;
    bins.set(key, entry);
  }

  if (!count) return { theme: DEFAULT_CUSTOM_THEME, palette: DEFAULT_CUSTOM_PALETTE };
  const light = lumSum / count > 0.58;
  const clusters = [...bins.values()]
    .map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n }))
    .sort((a, b) => b.n - a.n);
  const picked: Array<{ r: number; g: number; b: number; n: number }> = [];
  for (const cl of clusters) {
    if (picked.length >= 6) break;
    if (picked.every((p) => Math.hypot(p.r - cl.r, p.g - cl.g, p.b - cl.b) > 38)) {
      picked.push(cl);
    }
  }
  for (const cl of clusters) {
    if (picked.length >= 6) break;
    if (!picked.includes(cl)) picked.push(cl);
  }
  while (picked.length < 6) {
    picked.push(picked[picked.length - 1] ?? { r: 120, g: 130, b: 150, n: 1 });
  }
  picked.sort(
    (a, b) =>
      0.2126 * a.r + 0.7152 * a.g + 0.0722 * a.b - (0.2126 * b.r + 0.7152 * b.g + 0.0722 * b.b),
  );
  const pal = picked.map((p) => rgbHex(p.r, p.g, p.b));
  const dom = clusters[0] ?? { r: bestRgb[0], g: bestRgb[1], b: bestRgb[2] };
  const [dh, ds] = rgbToHsl(dom.r, dom.g, dom.b);
  const [ah, as] = rgbToHsl(bestRgb[0], bestRgb[1], bestRgb[2]);
  const baseS = Math.min(0.45, Math.max(0.08, ds * 0.65));
  const accS = Math.min(0.85, Math.max(0.32, as * 0.95));
  const accH = bestScore > 0.08 ? ah : dh;

  const theme: AsciiThemeDef = light
    ? {
        ...DEFAULT_CUSTOM_THEME,
        light: true,
        sky: hslHex(dh, baseS, 0.88),
        floor: hslHex(dh, baseS * 0.85, 0.93),
        beam: hslHex(accH, accS * 0.7, 0.72),
        chrome: hslHex(dh, baseS, 0.9),
        panel: hslHex(dh, baseS * 0.7, 0.97),
        card: hslHex(dh, baseS * 0.75, 0.94),
        fg: hslHex(dh, Math.min(0.35, baseS), 0.15),
        muted: hslHex(dh, Math.min(0.28, baseS), 0.36),
        border: hslHex(dh, baseS * 0.8, 0.78),
        accent: hslHex(accH, accS, 0.4),
        ink: "#ffffff",
        glyph: hslHex(dh, baseS * 0.7, 0.48),
      }
    : {
        ...DEFAULT_CUSTOM_THEME,
        light: false,
        sky: hslHex(dh, baseS, 0.08),
        floor: hslHex(dh, baseS, 0.13),
        beam: hslHex(accH, accS * 0.8, 0.45),
        chrome: hslHex(dh, baseS, 0.09),
        panel: hslHex(dh, baseS, 0.11),
        card: hslHex(dh, baseS * 0.9, 0.17),
        fg: hslHex(dh, Math.min(0.22, baseS), 0.94),
        muted: hslHex(dh, Math.min(0.24, baseS), 0.68),
        border: hslHex(dh, baseS * 0.85, 0.28),
        accent: hslHex(accH, accS, 0.68),
        ink: hslHex(accH, accS * 0.85, 0.76),
        glyph: hslHex(dh, baseS * 0.8, 0.22),
      };

  return { theme, palette: pal };
}

// ---------- IndexedDB persistence for custom media blob ----------
const IDB_NAME = "t3code-ascii-media";
const IDB_STORE = "media";
const IDB_KEY = "current";

interface StoredMediaRecord {
  readonly blob: Blob;
  readonly meta: CustomMediaMeta;
  readonly palette: readonly string[];
  readonly theme: AsciiThemeDef;
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveMediaRecord(record: StoredMediaRecord): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(record, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

async function loadMediaRecord(): Promise<StoredMediaRecord | null> {
  try {
    const db = await openMediaDb();
    const record = await new Promise<StoredMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result as StoredMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record ?? null;
  } catch {
    return null;
  }
}

async function deleteMediaRecord(): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

// ---------- Runtime media sampler for ASCII mode ----------
let mediaEl: HTMLImageElement | HTMLVideoElement | null = null;
let palRgb: Array<[number, number, number]> = DEFAULT_CUSTOM_PALETTE.map(hexRgb);
let sampleCanvas: HTMLCanvasElement | null = null;
let sampleCtx: CanvasRenderingContext2D | null = null;
let sampleCacheKey = "";
let sampleCacheBuf: { cols: number; rows: number; lum: Float32Array; idx: Uint8Array } | null = null;

function sampleCustomGrid(cols: number, rows: number, cellAspect?: number) {
  if (!mediaEl || !state.customMedia.url || cols <= 0 || rows <= 0) return null;
  const isVid = state.customMedia.meta?.kind === "video";
  const sw = isVid
    ? (mediaEl as HTMLVideoElement).videoWidth
    : (mediaEl as HTMLImageElement).naturalWidth;
  const sh = isVid
    ? (mediaEl as HTMLVideoElement).videoHeight
    : (mediaEl as HTMLImageElement).naturalHeight;
  if (!sw || !sh) return null;
  if (isVid && (mediaEl as HTMLVideoElement).readyState < 2) {
    return sampleCacheBuf && sampleCacheBuf.cols === cols && sampleCacheBuf.rows === rows
      ? sampleCacheBuf
      : null;
  }
  const key = `${cols}|${rows}|${state.customMedia.gen}`;
  if (!isVid && sampleCacheKey === key && sampleCacheBuf) return sampleCacheBuf;
  if (!sampleCanvas) {
    sampleCanvas = document.createElement("canvas");
    sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (!sampleCtx) return null;
  if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
    sampleCanvas.width = cols;
    sampleCanvas.height = rows;
  }
  const targetAspect = (cols * (cellAspect || 0.66)) / rows;
  const srcAspect = sw / sh;
  let sx = 0;
  let sy = 0;
  let cw = sw;
  let ch = sh;
  if (srcAspect > targetAspect) {
    cw = sh * targetAspect;
    sx = (sw - cw) / 2;
  } else {
    ch = sw / targetAspect;
    sy = (sh - ch) / 2;
  }
  try {
    sampleCtx.drawImage(mediaEl, sx, sy, cw, ch, 0, 0, cols, rows);
  } catch {
    return null;
  }
  let px: Uint8ClampedArray;
  try {
    px = sampleCtx.getImageData(0, 0, cols, rows).data;
  } catch {
    return null;
  }
  const n = cols * rows;
  if (!sampleCacheBuf || sampleCacheBuf.cols !== cols || sampleCacheBuf.rows !== rows) {
    sampleCacheBuf = { cols, rows, lum: new Float32Array(n), idx: new Uint8Array(n) };
  }
  const { lum, idx } = sampleCacheBuf;
  const pn = palRgb.length;
  for (let p = 0, o = 0; p < n; p++, o += 4) {
    const r = px[o] ?? 0;
    const g = px[o + 1] ?? 0;
    const b = px[o + 2] ?? 0;
    lum[p] = Math.min(1, Math.max(0.08, ((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * 1.12));
    let best = 0;
    let bd = 1e9;
    for (let k = 0; k < pn; k++) {
      const pk = palRgb[k];
      if (!pk) continue;
      const dr = r - pk[0];
      const dg = g - pk[1];
      const db = b - pk[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    idx[p] = best;
  }
  if (!isVid) sampleCacheKey = key;
  return sampleCacheBuf;
}

if (typeof globalThis !== "undefined") {
  (globalThis as Record<string, unknown>).__agyCustomSample = sampleCustomGrid;
}

// ---------- Store core ----------
const EMPTY_THREAD_CONTEXT: ActiveThreadQuotaContext = {
  providerInstanceId: null,
  providerDriver: null,
  model: null,
  usedTokens: null,
  maxTokens: null,
  inputTokens: null,
  cachedInputTokens: null,
  outputTokens: null,
};

let state: AsciiWallpaperState = {
  prefs: loadPrefs(),
  pickerOpen: false,
  quotaOpen: false,
  customMedia: {
    hasMedia: false,
    url: "",
    meta: null,
    palette: DEFAULT_CUSTOM_PALETTE,
    theme: DEFAULT_CUSTOM_THEME,
    gen: 0,
  },
  threadContext: EMPTY_THREAD_CONTEXT,
  rendererStats: { backend: "idle", fps: 0 },
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updatePrefs(patch: Partial<AsciiWallpaperPrefs>): void {
  const next = validatePrefs({ ...state.prefs, ...patch, prefsVersion: PREFS_SCHEMA_VERSION });
  state = { ...state, prefs: next };
  savePrefs(next);
  emit();
}

export function getAsciiWallpaperState(): AsciiWallpaperState {
  return state;
}

export function subscribeAsciiWallpaper(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAsciiWallpaperState(): AsciiWallpaperState {
  return useSyncExternalStore(subscribeAsciiWallpaper, getAsciiWallpaperState, getAsciiWallpaperState);
}

export function getActiveAsciiTheme(current: AsciiWallpaperState = state): AsciiThemeDef | null {
  if (current.prefs.theme === "off") return null;
  if (current.prefs.theme === "custom") return current.customMedia.theme;
  return findAsciiTheme(current.prefs.theme) ?? ASCII_THEMES[0] ?? null;
}

export function getCustomMediaElement(): HTMLImageElement | HTMLVideoElement | null {
  return mediaEl;
}

export const asciiWallpaperActions = {
  setTheme(id: string) {
    updatePrefs({ theme: id });
  },
  setIntensity(intensity: number) {
    updatePrefs({ intensity });
  },
  setScrim(scrim: number) {
    updatePrefs({ scrim });
  },
  togglePaused() {
    updatePrefs({ paused: !state.prefs.paused });
  },
  setPaused(paused: boolean) {
    updatePrefs({ paused });
  },
  setRecolor(recolor: boolean) {
    updatePrefs({ recolor });
  },
  setGlyphs(glyphs: AsciiGlyphSet) {
    updatePrefs({ glyphs });
  },
  setScale(scale: AsciiGridScale) {
    updatePrefs({ scale });
  },
  setPerfProfile(perfProfile: AsciiPerfProfile) {
    updatePrefs({ perfProfile });
  },
  setShowQuotaButton(showQuotaButton: boolean) {
    updatePrefs({ showQuotaButton });
  },
  setCustomMediaMode(customMediaMode: "ascii" | "picture") {
    updatePrefs({ customMediaMode });
  },
  setCustomMediaDim(customMediaDim: number) {
    updatePrefs({ customMediaDim });
  },
  toggleFavorite(id: string) {
    const exists = state.prefs.favorites.includes(id);
    const favorites = exists
      ? state.prefs.favorites.filter((item) => item !== id)
      : [...state.prefs.favorites, id];
    updatePrefs({ favorites });
  },
  shuffleTheme() {
    const candidates = ASCII_THEMES.filter(
      (t) => t.id !== state.prefs.theme && t.id !== "custom" && t.id !== "acrylic",
    );
    if (candidates.length === 0) return;
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    if (picked) updatePrefs({ theme: picked.id });
  },
  setPickerOpen(pickerOpen: boolean) {
    if (state.pickerOpen === pickerOpen) return;
    state = { ...state, pickerOpen, quotaOpen: pickerOpen ? false : state.quotaOpen };
    emit();
  },
  togglePicker() {
    asciiWallpaperActions.setPickerOpen(!state.pickerOpen);
  },
  setQuotaOpen(quotaOpen: boolean) {
    if (state.quotaOpen === quotaOpen) return;
    state = { ...state, quotaOpen, pickerOpen: quotaOpen ? false : state.pickerOpen };
    emit();
  },
  toggleQuota() {
    asciiWallpaperActions.setQuotaOpen(!state.quotaOpen);
  },
  setThreadContext(ctx: ActiveThreadQuotaContext) {
    const prev = state.threadContext;
    if (
      prev.providerInstanceId === ctx.providerInstanceId &&
      prev.providerDriver === ctx.providerDriver &&
      prev.model === ctx.model &&
      prev.usedTokens === ctx.usedTokens &&
      prev.maxTokens === ctx.maxTokens &&
      prev.inputTokens === ctx.inputTokens &&
      prev.cachedInputTokens === ctx.cachedInputTokens &&
      prev.outputTokens === ctx.outputTokens
    ) {
      return;
    }
    state = { ...state, threadContext: ctx };
    emit();
  },
  setRendererStats(stats: AsciiRendererStats) {
    const prev = state.rendererStats;
    if (prev.backend === stats.backend && prev.fps === stats.fps) return;
    state = { ...state, rendererStats: stats };
    emit();
  },
  async uploadCustomMedia(file: File): Promise<string | null> {
    const mime = file.type;
    const kind: "image" | "video" | null =
      mime === "video/mp4" || mime === "video/webm"
        ? "video"
        : mime === "image/png" ||
            mime === "image/jpeg" ||
            mime === "image/webp" ||
            mime === "image/gif"
          ? "image"
          : null;
    if (!kind) {
      return "Format tidak didukung. Gunakan PNG, JPEG, WebP, GIF, MP4, atau WebM.";
    }
    const limit = kind === "video" ? 80 * 1024 * 1024 : 25 * 1024 * 1024;
    if (file.size > limit) {
      return kind === "video"
        ? "Ukuran video maksimal 80 MB."
        : "Ukuran gambar maksimal 25 MB.";
    }
    const url = URL.createObjectURL(file);
    try {
      const el = await loadMediaElement(url, kind);
      const extracted = extractThemeFromSource(el);
      disposeMediaElement();
      mediaEl = el;
      palRgb = extracted.palette.map(hexRgb);
      sampleCacheKey = "";
      drawAsciiScene.setCustomPalette(extracted.palette);
      const meta: CustomMediaMeta = { kind, mime, name: file.name, size: file.size };
      state = {
        ...state,
        prefs: { ...state.prefs, theme: "custom" },
        customMedia: {
          hasMedia: true,
          url,
          meta,
          palette: extracted.palette,
          theme: extracted.theme,
          gen: state.customMedia.gen + 1,
        },
      };
      savePrefs(state.prefs);
      emit();
      void saveMediaRecord({ blob: file, meta, palette: extracted.palette, theme: extracted.theme });
      return null;
    } catch {
      URL.revokeObjectURL(url);
      return "Gagal membaca file gambar/video tersebut.";
    }
  },
  clearCustomMedia() {
    disposeMediaElement();
    palRgb = DEFAULT_CUSTOM_PALETTE.map(hexRgb);
    sampleCacheKey = "";
    drawAsciiScene.setCustomPalette(DEFAULT_CUSTOM_PALETTE);
    state = {
      ...state,
      prefs: state.prefs.theme === "custom" ? { ...state.prefs, theme: "aurora" } : state.prefs,
      customMedia: {
        hasMedia: false,
        url: "",
        meta: null,
        palette: DEFAULT_CUSTOM_PALETTE,
        theme: DEFAULT_CUSTOM_THEME,
        gen: state.customMedia.gen + 1,
      },
    };
    savePrefs(state.prefs);
    emit();
    void deleteMediaRecord();
  },
  async hydrateCustomMedia(): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const record = await loadMediaRecord();
    if (!record || !record.blob) return;
    const url = URL.createObjectURL(record.blob);
    try {
      const el = await loadMediaElement(url, record.meta.kind);
      disposeMediaElement();
      mediaEl = el;
      palRgb = record.palette.map(hexRgb);
      sampleCacheKey = "";
      drawAsciiScene.setCustomPalette(record.palette);
      state = {
        ...state,
        customMedia: {
          hasMedia: true,
          url,
          meta: record.meta,
          palette: record.palette,
          theme: record.theme,
          gen: state.customMedia.gen + 1,
        },
      };
      emit();
    } catch {
      URL.revokeObjectURL(url);
    }
  },
};

function disposeMediaElement(): void {
  if (mediaEl && state.customMedia.meta?.kind === "video") {
    try {
      (mediaEl as HTMLVideoElement).pause();
    } catch {
      // ignore
    }
  }
  mediaEl = null;
  if (state.customMedia.url) {
    try {
      URL.revokeObjectURL(state.customMedia.url);
    } catch {
      // ignore
    }
  }
}

function loadMediaElement(
  url: string,
  kind: "image" | "video",
): Promise<HTMLImageElement | HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    if (kind === "video") {
      const v = document.createElement("video");
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.preload = "auto";
      v.onloadeddata = () => resolve(v);
      v.onerror = () => reject(new Error("video load failed"));
      v.src = url;
      return;
    }
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = url;
  });
}
