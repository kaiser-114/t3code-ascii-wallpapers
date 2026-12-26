import type { AsciiThemeDef } from "./asciiThemesCatalog";

const STYLE_ELEMENT_ID = "t3-ascii-wallpaper-style";

function relativeLuminance(hex: string): number {
  const m = String(hex).match(/^#?([0-9a-f]{6})$/i);
  if (!m || !m[1]) return 0.5;
  const n = Number.parseInt(m[1], 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722;
}

function accentForeground(accentHex: string): string {
  return relativeLuminance(accentHex) > 0.45 ? "#0b1118" : "#f8fafc";
}

function hexToRgba(hex: string, alpha: number): string {
  const m = String(hex).match(/^#?([0-9a-f]{6})$/i);
  if (!m || !m[1]) return `rgba(12, 16, 24, ${alpha})`;
  const n = Number.parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

export function buildAsciiWallpaperCss(
  theme: AsciiThemeDef,
  scrimPercent: number,
  recolor: boolean,
): string {
  const scrimAlpha = Math.max(0, Math.min(0.88, scrimPercent / 100));
  const headerAlpha = Math.max(0.28, Math.min(0.86, scrimAlpha + 0.16));
  const sidebarAlpha = Math.max(0.42, Math.min(0.9, scrimAlpha + 0.24));
  const composerAlpha = Math.max(0.68, Math.min(0.94, scrimAlpha + 0.42));
  const isAcrylic = theme.id === "acrylic";
  const effectiveScrim = isAcrylic ? Math.max(0.18, scrimAlpha * 0.7) : scrimAlpha;

  const chatColumnBg = hexToRgba(theme.panel, effectiveScrim);
  const sidebarBg = hexToRgba(theme.chrome, isAcrylic ? Math.max(0.32, sidebarAlpha * 0.75) : sidebarAlpha);
  const headerBg = hexToRgba(theme.chrome, isAcrylic ? Math.max(0.22, headerAlpha * 0.65) : headerAlpha);
  const cardBg = hexToRgba(theme.card, isAcrylic ? Math.max(0.45, composerAlpha * 0.78) : composerAlpha);
  const popoverBg = hexToRgba(theme.card, theme.light ? 0.96 : 0.95);
  const primaryFg = accentForeground(theme.accent);
  const borderColor = recolor
    ? hexToRgba(theme.border, theme.light ? 0.55 : 0.4)
    : "color-mix(in srgb, var(--border) 60%, transparent)";
  const popupBorder = recolor
    ? hexToRgba(theme.border, theme.light ? 0.6 : 0.48)
    : "var(--border)";

  const recolorVars = recolor
    ? `
html[data-ascii-wallpaper="on"][data-ascii-recolor="true"],
html[data-ascii-wallpaper="on"][data-ascii-recolor="true"][data-theme-id]:not([data-theme-id=""]) {
  color-scheme: ${theme.light ? "light" : "dark"};
  --background: ${theme.panel};
  --app-chrome-background: ${theme.chrome};
  --toolbar-background: ${headerBg};
  --toolbar-foreground: ${theme.fg};
  --toolbar-border: ${theme.border};
  --toolbar-control: ${theme.card};
  --toolbar-control-foreground: ${theme.fg};
  --toolbar-control-hover: ${hexToRgba(theme.accent, theme.light ? 0.14 : 0.18)};
  --surface-raised: ${theme.card};
  --foreground: ${theme.fg};
  --contrast-foreground: ${theme.fg};
  --card: ${theme.card};
  --card-foreground: ${theme.fg};
  --contrast-card-foreground: ${theme.fg};
  --popover: ${popoverBg};
  --popover-foreground: ${theme.fg};
  --contrast-popover-foreground: ${theme.fg};
  --primary: ${theme.accent};
  --primary-foreground: ${primaryFg};
  --secondary: ${hexToRgba(theme.card, 0.78)};
  --secondary-foreground: ${theme.fg};
  --muted: ${hexToRgba(theme.panel, 0.68)};
  --muted-foreground: ${theme.muted};
  --contrast-muted-foreground: ${theme.muted};
  --placeholder: ${theme.muted};
  --contrast-placeholder: ${theme.muted};
  --secondary-label: ${theme.muted};
  --contrast-secondary-label: ${theme.muted};
  --icon-muted: ${theme.muted};
  --contrast-icon-muted: ${theme.muted};
  --accent: ${hexToRgba(theme.accent, theme.light ? 0.16 : 0.2)};
  --contrast-accent: ${hexToRgba(theme.accent, theme.light ? 0.16 : 0.2)};
  --accent-foreground: ${theme.fg};
  --contrast-accent-foreground: ${theme.fg};
  --border: ${hexToRgba(theme.border, theme.light ? 0.72 : 0.62)};
  --contrast-border: ${hexToRgba(theme.border, theme.light ? 0.72 : 0.62)};
  --input: ${hexToRgba(theme.border, theme.light ? 0.85 : 0.75)};
  --contrast-input: ${hexToRgba(theme.border, theme.light ? 0.85 : 0.75)};
  --ring: ${theme.accent};
  --contrast-ring: ${theme.accent};
  --message-surface: ${hexToRgba(theme.card, theme.light ? 0.88 : 0.82)};
  --message-foreground: ${theme.fg};
  --contrast-message-foreground: ${theme.fg};
  --message-action: ${theme.accent};
  --message-action-foreground: ${primaryFg};
  --code-background: ${hexToRgba(theme.sky, theme.light ? 0.85 : 0.82)};
  --code-foreground: ${theme.fg};
  --sidebar: ${theme.chrome};
  --sidebar-foreground: ${theme.fg};
  --contrast-sidebar-foreground: ${theme.fg};
  --sidebar-muted-foreground: ${theme.muted};
  --contrast-sidebar-muted-foreground: ${theme.muted};
  --sidebar-control-surface: ${hexToRgba(theme.card, 0.78)};
  --sidebar-row-hover: ${hexToRgba(theme.accent, theme.light ? 0.12 : 0.14)};
  --contrast-sidebar-row-hover: ${hexToRgba(theme.accent, theme.light ? 0.12 : 0.14)};
  --sidebar-row-active: ${hexToRgba(theme.accent, theme.light ? 0.2 : 0.22)};
  --contrast-sidebar-row-active: ${hexToRgba(theme.accent, theme.light ? 0.2 : 0.22)};
  --sidebar-row-selected: ${hexToRgba(theme.accent, theme.light ? 0.16 : 0.18)};
  --contrast-sidebar-row-selected: ${hexToRgba(theme.accent, theme.light ? 0.16 : 0.18)};
  --sidebar-border: ${hexToRgba(theme.border, theme.light ? 0.65 : 0.52)};
  --contrast-sidebar-border: ${hexToRgba(theme.border, theme.light ? 0.65 : 0.52)};
  --sidebar-stage-fade: ${theme.chrome};
}

html[data-ascii-wallpaper="on"][data-ascii-recolor="true"] [data-app-sidebar] {
  --background: transparent;
  --foreground: ${theme.fg};
  --card: ${sidebarBg};
  --card-foreground: ${theme.fg};
  --sidebar: ${sidebarBg};
  --sidebar-foreground: ${theme.fg};
  --sidebar-muted-foreground: ${theme.muted};
  --sidebar-border: ${hexToRgba(theme.border, theme.light ? 0.65 : 0.52)};
  --border: ${hexToRgba(theme.border, theme.light ? 0.65 : 0.52)};
  --accent: ${hexToRgba(theme.accent, theme.light ? 0.14 : 0.18)};
  --accent-foreground: ${theme.fg};
  --muted: ${hexToRgba(theme.panel, 0.58)};
  --muted-foreground: ${theme.muted};
  --secondary-label: ${theme.muted};
  --sidebar-stage-fade: transparent;
}
`
    : "";

  const baseHeaderBg = recolor ? headerBg : `color-mix(in srgb, var(--background) ${Math.round(headerAlpha * 100)}%, transparent)`;
  const baseSidebarBg = recolor ? sidebarBg : `color-mix(in srgb, var(--sidebar) ${Math.round(sidebarAlpha * 100)}%, transparent)`;
  const baseComposerBg = recolor ? cardBg : `color-mix(in srgb, var(--card) ${Math.round(composerAlpha * 100)}%, transparent)`;

  return `${recolorVars}
html[data-ascii-wallpaper="on"] {
  background: ${theme.sky} !important;
}

html[data-ascii-wallpaper="on"] body {
  background: transparent !important;
}

html[data-ascii-wallpaper="on"] #root {
  background: transparent !important;
}

html[data-ascii-wallpaper="on"] [data-chat-root],
html[data-ascii-wallpaper="on"] [data-slot="sidebar-wrapper"],
html[data-ascii-wallpaper="on"] [data-slot="sidebar-inset"],
html[data-ascii-wallpaper="on"] [data-workspace-area="conversation"],
html[data-ascii-wallpaper="on"] [data-workspace-area="conversation"] > div {
  background: transparent !important;
  background-color: transparent !important;
}

html[data-ascii-wallpaper="on"] [data-chat-column] {
  background: ${chatColumnBg} !important;
}

html[data-ascii-wallpaper="on"] [data-slot="sidebar-inner"],
html[data-ascii-wallpaper="on"] [data-app-sidebar] > div {
  background: ${baseSidebarBg} !important;
}

html[data-ascii-wallpaper="on"] [data-slot="sidebar-inner"] {
  border-right: 1px solid ${borderColor};
}

html[data-ascii-wallpaper="on"] [data-chat-header] {
  background: ${baseHeaderBg} !important;
  border-bottom: 1px solid ${borderColor};
}

html[data-ascii-wallpaper="on"] [data-workspace-area="panel"] {
  background: ${baseSidebarBg} !important;
  border-left: 1px solid ${borderColor};
}

html[data-ascii-wallpaper="on"] [data-slot="composer-surface"],
html[data-ascii-wallpaper="on"] form[data-composer] {
  background: ${baseComposerBg} !important;
  border: 1px solid ${borderColor};
}

html[data-ascii-wallpaper="on"] [data-chat-column] > div.relative.flex.min-h-0.min-w-0.flex-1 {
  background: transparent;
}

html[data-ascii-wallpaper="on"] [data-workspace-titlebar-controls],
html[data-ascii-wallpaper="on"] [data-panel-layout-controls],
html[data-ascii-wallpaper="on"] [data-sidebar-control],
html[data-ascii-wallpaper="on"] [data-slot="sidebar-footer"] {
  background: transparent !important;
}

/* Keep dialogs, popovers, and menus clearly legible without blur readbacks */
html[data-ascii-wallpaper="on"] [data-slot="popover-popup"],
html[data-ascii-wallpaper="on"] [data-slot="menu-popup"],
html[data-ascii-wallpaper="on"] [data-slot="dialog-popup"],
html[data-ascii-wallpaper="on"] [data-slot="select-popup"] {
  background: var(--popover) !important;
  color: var(--popover-foreground);
  border: 1px solid ${popupBorder};
}
`;
}

export function applyAsciiWallpaperStyle(
  theme: AsciiThemeDef | null,
  scrim: number,
  recolor: boolean,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  let styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;

  if (!theme) {
    styleEl?.remove();
    delete root.dataset.asciiWallpaper;
    delete root.dataset.asciiRecolor;
    delete root.dataset.asciiLight;
    delete root.dataset.asciiTheme;
    return;
  }

  root.dataset.asciiWallpaper = "on";
  root.dataset.asciiRecolor = recolor ? "true" : "false";
  root.dataset.asciiLight = theme.light ? "true" : "false";
  root.dataset.asciiTheme = theme.id;

  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_ELEMENT_ID;
    document.head.appendChild(styleEl);
  }
  const css = buildAsciiWallpaperCss(theme, scrim, recolor);
  if (styleEl.textContent !== css) {
    styleEl.textContent = css;
  }
}
