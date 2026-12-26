import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ImagePlusIcon,
  PauseIcon,
  PlayIcon,
  PowerOffIcon,
  SearchIcon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  StarIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  ASCII_CATEGORY_DEFS,
  ASCII_CATEGORY_LABELS,
  ASCII_THEMES,
  type AsciiThemeCategory,
  type AsciiThemeDef,
} from "./asciiThemesCatalog";
import {
  type AsciiPerfProfile,
  asciiWallpaperActions,
  useAsciiWallpaperState,
} from "./asciiWallpaperStore";
import type { AsciiGlyphSet, AsciiGridScale } from "./wallpaperScenesEngine";

type FilterMode = "all" | "dark" | "light" | "minimal" | "favorites";

const GLYPH_OPTIONS: ReadonlyArray<{ readonly id: AsciiGlyphSet; readonly label: string }> = [
  { id: "ascii", label: "ASCII" },
  { id: "braille", label: "Braille" },
  { id: "blocks", label: "Blocks" },
  { id: "katakana", label: "Katakana" },
];

const SCALE_OPTIONS: ReadonlyArray<{ readonly id: AsciiGridScale; readonly label: string }> = [
  { id: "fine", label: "Fine" },
  { id: "normal", label: "Normal" },
  { id: "chunky", label: "Chunky" },
];

const FILTER_OPTIONS: ReadonlyArray<{ readonly id: FilterMode; readonly label: string }> = [
  { id: "all", label: "All" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "minimal", label: "Minimal" },
  { id: "favorites", label: "Fav" },
];

const PERF_OPTIONS: ReadonlyArray<{ readonly id: AsciiPerfProfile; readonly label: string }> = [
  { id: "lite", label: "Hemat · 30" },
  { id: "balanced", label: "Smooth · 60" },
  { id: "quality", label: "Ultra · HiDPI" },
];

const SWATCH_LINES: Readonly<Record<AsciiGlyphSet, readonly [string, string, string]>> = {
  ascii: [" .:-=+*#%S*+=-:.", ".:*S#%@+=-.:+*%:", ":=+*#%-..-=+*#%="],
  braille: [" ⠁⠃⠇⠏⠟⠿⡿⣿⠿⠏⠇⠃⠁", "·⠏⡿⣿⣷⣶⣤⣀⣤⣶⣷⣿⡿", "⠁⠇⠿⣿*  +  *⣿⠿⠇"],
  blocks: [" ·∙░▒▓█▓▒░∙· ·∙░", "░▒▓██▓▒░░▒▓██▓▒░", "·░▒▓█▄▀  ▀▄█▓▒░·"],
  katakana: [" ｡･ｰ+=*ﾅﾓﾐｼ#ﾐﾓﾅ=", "ｰ+=ﾅﾓﾐｼ#｡･ｰ+ﾅﾓﾐ*", "｡･+*ｼﾐﾓ=ｰ｡･+*ｼﾐ#"],
};

// Pure-CSS theme swatch card: zero <canvas> contexts, ~0 KB GPU RAM, instant open & scroll.
function ThemeMiniPreview({
  theme,
  glyphs,
  customMediaUrl,
  customMediaKind,
  customMediaDim,
  customHasMedia,
}: {
  readonly theme: AsciiThemeDef;
  readonly glyphs: AsciiGlyphSet;
  readonly customMediaUrl: string;
  readonly customMediaKind: "image" | "video" | null;
  readonly customMediaDim: number;
  readonly customHasMedia: boolean;
}) {
  const showCustomImg =
    theme.id === "custom" && customHasMedia && customMediaKind === "image" && Boolean(customMediaUrl);
  const lines = SWATCH_LINES[glyphs];

  return (
    <div
      className="relative flex h-16 w-full flex-col justify-between overflow-hidden rounded-md border border-border/50 px-1.5 py-1 font-mono text-[9px] leading-[1.25] select-none"
      style={{
        background: `radial-gradient(circle at 75% 28%, ${theme.beam}66, transparent 58%), linear-gradient(160deg, ${theme.sky} 0%, ${theme.panel} 52%, ${theme.floor} 100%)`,
        color: theme.ink || theme.accent,
      }}
    >
      {showCustomImg ? (
        <>
          <img
            src={customMediaUrl}
            alt=""
            loading="lazy"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          />
          {customMediaDim > 0 ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-black"
              style={{ opacity: Math.max(0, Math.min(0.85, customMediaDim / 100)) }}
            />
          ) : null}
        </>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none relative z-10 flex flex-col gap-0.5 whitespace-pre opacity-85"
          style={{ textShadow: theme.light ? "none" : `0 0 6px ${theme.accent}44` }}
        >
          <span style={{ color: theme.accent }}>{lines[0]}</span>
          <span style={{ color: theme.ink || theme.fg }}>{lines[1]}</span>
          <span style={{ color: theme.muted }}>{lines[2]}</span>
        </div>
      )}
      <span
        className="relative z-10 self-end rounded px-1 py-px font-sans text-[9px] font-medium leading-none"
        style={{
          background: theme.light ? "rgba(255,255,255,0.75)" : "rgba(0,0,0,0.45)",
          color: theme.fg,
        }}
      >
        {theme.id === "acrylic" ? "Glass" : theme.light ? "Light" : "Dark"}
      </span>
    </div>
  );
}

export function AsciiWallpaperDrawer() {
  const state = useAsciiWallpaperState();
  const { prefs, pickerOpen, customMedia } = state;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [controlsOpen, setControlsOpen] = useState(true);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<AsciiThemeCategory>>(() => new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        asciiWallpaperActions.setPickerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(() => searchInputRef.current?.focus(), 30);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [pickerOpen]);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const byCat = new Map<AsciiThemeCategory, AsciiThemeDef[]>();
    for (const [cat] of ASCII_CATEGORY_DEFS) {
      byCat.set(cat, []);
    }

    for (const rawTheme of ASCII_THEMES) {
      const theme = rawTheme.id === "custom" ? customMedia.theme : rawTheme;
      const isFav = prefs.favorites.includes(theme.id);
      const isMin = theme.category === "minimal";
      const modeOk =
        filter === "all" ||
        (filter === "favorites"
          ? isFav
          : filter === "minimal"
            ? isMin
            : (filter === "light") === theme.light);
      if (!modeOk) continue;

      if (terms.length > 0) {
        const hay = [
          theme.name,
          theme.id,
          theme.category,
          ASCII_CATEGORY_LABELS[theme.category],
          theme.light ? "light" : "dark",
          isFav ? "favorite fav star" : "",
          theme.tags,
        ]
          .join(" ")
          .toLowerCase();
        if (!terms.every((term) => hay.includes(term))) continue;
      }

      byCat.get(theme.category)?.push(theme);
    }

    return ASCII_CATEGORY_DEFS.map(([cat, label]) => ({
      cat,
      label,
      items: byCat.get(cat) ?? [],
    })).filter((section) => section.items.length > 0);
  }, [search, filter, prefs.favorites, customMedia.theme]);

  const totalMatches = grouped.reduce((acc, s) => acc + s.items.length, 0);

  if (!pickerOpen || typeof document === "undefined") return null;

  const toggleCategory = (cat: AsciiThemeCategory) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    const err = await asciiWallpaperActions.uploadCustomMedia(file);
    if (err) setUploadError(err);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex justify-end pt-[var(--workspace-topbar-height,44px)]"
      role="dialog"
      aria-modal="true"
      aria-label="ASCII Wallpapers"
    >
      <div
        className="absolute inset-0 bg-black/35"
        onClick={() => asciiWallpaperActions.setPickerOpen(false)}
      />

      <aside className="relative z-10 flex h-full w-[380px] max-w-[calc(100vw-1rem)] flex-col rounded-tl-xl border-t border-l border-border bg-popover text-popover-foreground shadow-2xl [-webkit-app-region:no-drag]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border/80 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold">ASCII Wallpapers</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
              {ASCII_THEMES.length}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => asciiWallpaperActions.shuffleTheme()}
              title="Acak tema"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <ShuffleIcon className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => asciiWallpaperActions.togglePaused()}
              title={prefs.paused ? "Lanjutkan animasi" : "Jeda animasi"}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              {prefs.paused ? <PlayIcon className="size-3.5" /> : <PauseIcon className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => asciiWallpaperActions.setTheme("off")}
              title="Matikan wallpaper"
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition ${
                prefs.theme === "off"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <PowerOffIcon className="size-3.5" />
              <span>Off</span>
            </button>
            <button
              type="button"
              onClick={() => asciiWallpaperActions.setPickerOpen(false)}
              title="Tutup (Esc)"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <XIcon className="size-4" />
            </button>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col gap-2 border-b border-border/70 px-4 py-3">
          <div className="relative flex items-center">
            <SearchIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari tema (aurora, japan, planet, ocean...)"
              className="h-8 w-full rounded-md border border-input bg-background/60 pl-8 pr-7 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-ring"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 text-muted-foreground hover:text-foreground"
                aria-label="Hapus pencarian"
              >
                <XIcon className="size-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition ${
                    filter === opt.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/80 text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  {opt.id === "favorites" ? <StarIcon className="size-2.5" /> : null}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <SlidersHorizontalIcon className="size-3" />
              <span>Controls</span>
            </button>
          </div>
        </div>

        {/* Controls */}
        {controlsOpen ? (
          <div className="flex flex-col gap-3 border-b border-border/70 bg-muted/25 px-4 py-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Intensity</span>
                  <span className="tabular-nums text-foreground">{prefs.intensity}%</span>
                </span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={prefs.intensity}
                  onChange={(e) => asciiWallpaperActions.setIntensity(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-primary"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Backdrop Dim</span>
                  <span className="tabular-nums text-foreground">{prefs.scrim}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={85}
                  value={prefs.scrim}
                  onChange={(e) => asciiWallpaperActions.setScrim(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-primary"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-muted-foreground">Glyphs</span>
              <div className="grid grid-cols-4 gap-1">
                {GLYPH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => asciiWallpaperActions.setGlyphs(opt.id)}
                    className={`h-6 rounded-md text-[11px] font-medium transition ${
                      prefs.glyphs === opt.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-background/60 text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-muted-foreground">Density</span>
              <div className="grid grid-cols-3 gap-1">
                {SCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => asciiWallpaperActions.setScale(opt.id)}
                    className={`h-6 rounded-md text-[11px] font-medium transition ${
                      prefs.scale === opt.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-background/60 text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-0.5">
              <label className="flex cursor-pointer items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={prefs.recolor}
                  onChange={(e) => asciiWallpaperActions.setRecolor(e.target.checked)}
                  className="accent-primary"
                />
                <span>Theme app</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={prefs.showQuotaButton}
                  onChange={(e) => asciiWallpaperActions.setShowQuotaButton(e.target.checked)}
                  className="accent-primary"
                />
                <span>Tombol Kuota AI</span>
              </label>
            </div>

            {/* Performance */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">Performance</span>
                {(() => {
                  const isPic =
                    prefs.theme === "custom" &&
                    customMedia.hasMedia &&
                    prefs.customMediaMode === "picture";
                  const { backend, fps } = state.rendererStats;
                  let dotClass = "bg-muted-foreground/60";
                  let text = "Starting...";
                  if (prefs.theme === "off") {
                    text = "Off";
                  } else if (prefs.theme === "acrylic") {
                    dotClass = "bg-sky-400";
                    text = "Acrylic CSS";
                  } else if (isPic) {
                    dotClass = "bg-sky-400";
                    text = "Picture";
                  } else if (prefs.paused) {
                    text = "Paused · 0 FPS";
                  } else if (backend === "webgl2-worker") {
                    dotClass = "bg-emerald-400";
                    text = `WebGL2 · ${fps > 0 ? `${fps} FPS` : "60 FPS"}`;
                  } else if (backend === "worker-2d") {
                    dotClass = "bg-sky-400";
                    text = `Worker 2D · ${fps > 0 ? `${fps} FPS` : "ready"}`;
                  } else if (backend === "main-2d") {
                    dotClass = "bg-amber-400";
                    text = `Canvas 2D · ${fps > 0 ? `${fps} FPS` : "ready"}`;
                  }
                  return (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/55 px-2 py-0.5 text-[10px] font-medium text-foreground/85 tabular-nums">
                      <span aria-hidden="true" className={`size-1.5 rounded-full ${dotClass}`} />
                      <span>{text}</span>
                    </span>
                  );
                })()}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {PERF_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={prefs.perfProfile === opt.id}
                    onClick={() => asciiWallpaperActions.setPerfProfile(opt.id)}
                    className={`h-6 rounded-md text-[11px] font-medium transition ${
                      prefs.perfProfile === opt.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-background/60 text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom media upload */}
            <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-background/45 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-medium">
                  {customMedia.hasMedia ? customMedia.meta?.name ?? "Custom media" : "Your background"}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-6 items-center gap-1 rounded-md bg-primary px-2 text-[11px] font-medium text-primary-foreground transition hover:opacity-90"
                  >
                    <ImagePlusIcon className="size-3" />
                    <span>Upload</span>
                  </button>
                  {customMedia.hasMedia ? (
                    <button
                      type="button"
                      onClick={() => asciiWallpaperActions.clearCustomMedia()}
                      title="Hapus media custom"
                      className="inline-flex size-6 items-center justify-center rounded-md bg-muted text-muted-foreground transition hover:bg-destructive/20 hover:text-destructive"
                    >
                      <Trash2Icon className="size-3" />
                    </button>
                  ) : null}
                </div>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void handleFileChange(f);
                }}
              />
              {customMedia.hasMedia ? (
                <div className="flex items-center gap-2">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => asciiWallpaperActions.setCustomMediaMode("ascii")}
                      className={`h-6 rounded px-2 text-[10px] font-medium ${
                        prefs.customMediaMode === "ascii"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      ASCII
                    </button>
                    <button
                      type="button"
                      onClick={() => asciiWallpaperActions.setCustomMediaMode("picture")}
                      className={`h-6 rounded px-2 text-[10px] font-medium ${
                        prefs.customMediaMode === "picture"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      Picture
                    </button>
                  </div>
                  {prefs.customMediaMode === "picture" ? (
                    <label className="flex flex-1 items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span>Dim</span>
                      <input
                        type="range"
                        min={0}
                        max={85}
                        value={prefs.customMediaDim}
                        onChange={(e) => asciiWallpaperActions.setCustomMediaDim(Number(e.target.value))}
                        className="h-1 flex-1 accent-primary"
                      />
                      <span className="tabular-nums">{prefs.customMediaDim}%</span>
                    </label>
                  ) : null}
                </div>
              ) : null}
              {uploadError ? <p className="text-[11px] text-destructive">{uploadError}</p> : null}
            </div>
          </div>
        ) : null}

        {/* Themes list */}
        <div className="flex-1 overflow-y-auto px-3 py-3">
          {totalMatches === 0 ? (
            <div className="flex h-40 items-center justify-center text-xs text-muted-foreground">
              Tidak ada tema yang cocok.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {grouped.map(({ cat, label, items }) => {
                const isCollapsed = !search.trim() && filter !== "favorites" && collapsed.has(cat);
                return (
                  <section key={cat} className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className="flex items-center gap-1.5 px-1 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition hover:text-foreground"
                    >
                      {isCollapsed ? (
                        <ChevronRightIcon className="size-3.5" />
                      ) : (
                        <ChevronDownIcon className="size-3.5" />
                      )}
                      <span>{label}</span>
                      <span className="h-px flex-1 bg-border/60" />
                      <span className="tabular-nums">{items.length}</span>
                    </button>
                    {!isCollapsed ? (
                      <div className="grid grid-cols-2 gap-2">
                        {items.map((theme) => {
                          const active = prefs.theme === theme.id;
                          const isFav = prefs.favorites.includes(theme.id);
                          return (
                            <div
                              key={theme.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => asciiWallpaperActions.setTheme(theme.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  asciiWallpaperActions.setTheme(theme.id);
                                }
                              }}
                              className={`group relative flex cursor-pointer flex-col gap-1.5 rounded-lg border p-1.5 text-left transition ${
                                active
                                  ? "border-primary bg-accent/60 ring-1 ring-primary"
                                  : "border-border/60 bg-background/40 hover:border-border hover:bg-accent/35"
                              }`}
                            >
                              <ThemeMiniPreview
                                theme={theme}
                                glyphs={prefs.glyphs}
                                customMediaUrl={customMedia.url}
                                customMediaKind={customMedia.meta?.kind ?? null}
                                customMediaDim={prefs.customMediaDim}
                                customHasMedia={customMedia.hasMedia}
                              />
                              <div className="flex items-center justify-between gap-1 px-0.5">
                                <span className="truncate text-[11px] font-medium">{theme.name}</span>
                                <div className="flex shrink-0 items-center gap-0.5">
                                  {active ? <CheckIcon className="size-3 text-primary" /> : null}
                                  <button
                                    type="button"
                                    aria-label={isFav ? "Hapus favorit" : "Tambah favorit"}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      asciiWallpaperActions.toggleFavorite(theme.id);
                                    }}
                                    className={`inline-flex size-5 items-center justify-center rounded transition ${
                                      isFav
                                        ? "text-amber-400"
                                        : "text-muted-foreground opacity-50 hover:opacity-100"
                                    }`}
                                  >
                                    <StarIcon className="size-3" fill={isFav ? "currentColor" : "none"} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border/70 px-4 py-2 text-[10px] text-muted-foreground">
          <span>Shortcut: Ctrl+Alt+W</span>
          <span>Ported from erlttt0 (MIT)</span>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
