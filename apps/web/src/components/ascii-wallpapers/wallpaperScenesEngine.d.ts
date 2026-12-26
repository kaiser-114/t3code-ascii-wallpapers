export type AsciiGlyphSet = "ascii" | "braille" | "blocks" | "katakana";
export type AsciiGridScale = "fine" | "normal" | "chunky";

export interface AsciiSceneThemeColors {
  readonly id: string;
  readonly name: string;
  readonly light: boolean;
  readonly sky: string;
  readonly floor: string;
  readonly beam: string;
  readonly chrome: string;
  readonly panel: string;
  readonly card: string;
  readonly fg: string;
  readonly muted: string;
  readonly border: string;
  readonly accent: string;
  readonly ink: string;
  readonly glyph: string;
}

export interface AsciiDrawFx {
  readonly energy?: number;
  readonly pulse?: number;
  readonly glyphs?: AsciiGlyphSet;
  readonly scale?: AsciiGridScale;
}

export interface AsciiCalmColumn {
  readonly l: number;
  readonly r: number;
  readonly t?: number;
}

export interface AsciiComputedGrid {
  readonly cols: number;
  readonly rows: number;
  readonly aw: number;
  readonly ah: number;
  readonly gap: number;
  readonly glyphCount: number;
  readonly inkRow: number;
  readonly inkA: number;
  readonly bgWidth: number;
  readonly bgHeight: number;
  readonly bgCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  readonly atlasCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  readonly paletteRgba: Float32Array;
  readonly grid: Uint16Array;
  readonly assetsChanged: boolean;
  readonly dirty: boolean;
}

export interface DrawAsciiSceneFn {
  (
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    width: number,
    height: number,
    theme: AsciiSceneThemeColors,
    seconds: number,
    strength?: number,
    calm?: AsciiCalmColumn | null,
    fx?: AsciiDrawFx,
  ): void;
  computeGrid: (
    state: Record<string, unknown>,
    width: number,
    height: number,
    dpr: number,
    theme: AsciiSceneThemeColors,
    seconds: number,
    calm?: AsciiCalmColumn | null,
    fx?: AsciiDrawFx,
  ) => AsciiComputedGrid | null;
  releaseGrid: (state: Record<string, unknown> | null) => void;
  setCustomPalette: (pal: readonly string[]) => void;
  release?: (
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null,
    clearAtlases?: boolean,
  ) => void;
}

export const drawAsciiScene: DrawAsciiSceneFn;
