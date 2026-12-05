import type { DifferenceMode } from '../math/triangle';

export type ColorSchemeMode = 'spectrum' | 'parity' | 'zeros' | 'heat';

export interface CellColor {
  fill: string;
  text: string;
  border: string;
  rgb: [number, number, number];
}

export interface CanvasTheme {
  isDark: boolean;
  bg: string;
  gridLine: string;
  row0Fill: string;
  row0Border: string;
  row0Text: string;
  row0PerturbedFill: string;
  row0PerturbedBorder: string;
  labelMuted: string;
  labelStrong: string;
  selectionRing: string;
  hoverRing: string;
  parentLine: string;
  ancestorGlow: string;
  descendantGlow: string;
  apexGlow: string;
  apexBadgeBg: string;
  apexBadgeBorder: string;
  apexBadgeText: string;
  dimAlpha: number;
}

export interface LegendItem {
  label: string;
  swatch: string;
}

export function getCanvasTheme(isDark: boolean): CanvasTheme {
  if (isDark) {
    return {
      isDark: true,
      bg: '#0b0f17',
      gridLine: 'rgba(148, 163, 184, 0.14)',
      row0Fill: '#1a2335',
      row0Border: '#3b4c6b',
      row0Text: '#f1f5f9',
      row0PerturbedFill: '#3b2414',
      row0PerturbedBorder: '#f59e0b',
      labelMuted: 'rgba(148, 163, 184, 0.65)',
      labelStrong: '#e2e8f0',
      selectionRing: '#f8fafc',
      hoverRing: 'rgba(248, 250, 252, 0.75)',
      parentLine: '#fbbf24',
      ancestorGlow: 'rgba(56, 189, 248, 0.22)',
      descendantGlow: 'rgba(245, 158, 11, 0.2)',
      apexGlow: '#f59e0b',
      apexBadgeBg: 'rgba(15, 23, 42, 0.92)',
      apexBadgeBorder: '#f59e0b',
      apexBadgeText: '#fef3c7',
      dimAlpha: 0.2,
    };
  }
  return {
    isDark: false,
    bg: '#f5f6fa',
    gridLine: 'rgba(15, 23, 42, 0.12)',
    row0Fill: '#ffffff',
    row0Border: '#94a3b8',
    row0Text: '#0f172a',
    row0PerturbedFill: '#fef3c7',
    row0PerturbedBorder: '#d97706',
    labelMuted: 'rgba(71, 85, 105, 0.78)',
    labelStrong: '#0f172a',
    selectionRing: '#0f172a',
    hoverRing: 'rgba(15, 23, 42, 0.65)',
    parentLine: '#d97706',
    ancestorGlow: 'rgba(2, 132, 199, 0.16)',
    descendantGlow: 'rgba(217, 119, 6, 0.16)',
    apexGlow: '#d97706',
    apexBadgeBg: 'rgba(255, 255, 255, 0.95)',
    apexBadgeBorder: '#d97706',
    apexBadgeText: '#92400e',
    dimAlpha: 0.22,
  };
}

function rgbToHex(rgb: readonly [number, number, number]): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function textForRgb(rgb: [number, number, number]): string {
  // Relative luminance (sRGB approx)
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return lum > 0.56 ? '#0b0f17' : '#f8fafc';
}

function makeColor(rgb: [number, number, number], borderAlpha = 0.22): CellColor {
  const text = textForRgb(rgb);
  const border =
    text === '#0b0f17'
      ? `rgba(15, 23, 42, ${borderAlpha})`
      : `rgba(255, 255, 255, ${borderAlpha})`;
  return {
    fill: rgbToHex(rgb),
    text,
    border,
    rgb,
  };
}

// Precomputed absolute spectrum entries for ultra-fast lookup
const ABS_DARK: Record<number, [number, number, number]> = {
  0: [24, 33, 49],
  1: [245, 158, 11], // Luminous amber/gold (Gilbreath 1s)
  2: [14, 165, 233], // Crisp sky blue
  3: [251, 146, 60], // Warm orange (odd intrusion)
  4: [16, 185, 129], // Emerald
  5: [249, 115, 22], // Deep orange
  6: [139, 92, 246], // Violet
  7: [244, 63, 94],  // Rose
  8: [236, 72, 153], // Magenta
};

const ABS_LIGHT: Record<number, [number, number, number]> = {
  0: [226, 232, 240],
  1: [217, 119, 6],  // Rich amber/gold
  2: [2, 132, 199],  // Deep sky blue
  3: [234, 88, 12],  // Vivid orange
  4: [5, 150, 105],  // Deep emerald
  5: [194, 65, 12],  // Burnt orange
  6: [124, 58, 237], // Rich violet
  7: [225, 29, 72],  // Crimson rose
  8: [219, 39, 119], // Deep magenta
};

/**
 * Computes the RGB triplet for a difference cell (row >= 1) for both vector & ImageData raster paths.
 */
export function getDiffCellRgb(
  absOrSignedVal: number, // Exact int for absolute mode; NaN or clamped for huge BigInts
  signedLog: number,
  isZero: boolean,
  isOdd: boolean,
  mode: DifferenceMode,
  colorScheme: ColorSchemeMode,
  maxDiffLog: number,
  isDark: boolean
): [number, number, number] {
  if (colorScheme === 'parity') {
    if (isZero) return isDark ? [24, 33, 49] : [226, 232, 240];
    if (isOdd) return isDark ? [245, 158, 11] : [217, 119, 6];
    return isDark ? [56, 189, 248] : [2, 132, 199];
  }

  if (colorScheme === 'zeros') {
    if (isZero) return isDark ? [20, 184, 166] : [13, 148, 136];
    if (absOrSignedVal === 1 || absOrSignedVal === -1) {
      return isDark ? [245, 158, 11] : [217, 119, 6];
    }
    return isDark ? [34, 43, 62] : [203, 213, 225];
  }

  if (colorScheme === 'heat') {
    const t = maxDiffLog > 0 ? Math.min(1, Math.abs(signedLog) / maxDiffLog) : 0;
    if (isZero) return isDark ? [18, 23, 36] : [235, 240, 247];
    const stops: [number, number, number][] = isDark
      ? [
          [30, 58, 138],
          [13, 148, 136],
          [234, 179, 8],
          [239, 68, 68],
          [254, 240, 138],
        ]
      : [
          [191, 219, 254],
          [56, 189, 248],
          [16, 185, 129],
          [245, 158, 11],
          [185, 28, 28],
        ];
    const scaled = t * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    return lerpRgb(stops[idx], stops[idx + 1], scaled - idx);
  }

  // Default: 'spectrum'
  if (mode === 'signed') {
    if (isZero) return isDark ? [26, 35, 52] : [226, 232, 240];
    const norm = maxDiffLog > 0 ? Math.min(1, Math.abs(signedLog) / maxDiffLog) : 0.5;
    if (signedLog > 0) {
      // Positive: Amber -> Coral -> Crimson
      const low: [number, number, number] = isDark ? [180, 115, 24] : [253, 224, 71];
      const mid: [number, number, number] = isDark ? [245, 158, 11] : [249, 115, 22];
      const high: [number, number, number] = isDark ? [239, 68, 68] : [185, 28, 28];
      return norm < 0.5 ? lerpRgb(low, mid, norm * 2) : lerpRgb(mid, high, (norm - 0.5) * 2);
    } else {
      // Negative: Teal -> Sky -> Indigo
      const low: [number, number, number] = isDark ? [24, 118, 148] : [125, 211, 252];
      const mid: [number, number, number] = isDark ? [56, 189, 248] : [2, 132, 199];
      const high: [number, number, number] = isDark ? [99, 102, 241] : [67, 56, 202];
      return norm < 0.5 ? lerpRgb(low, mid, norm * 2) : lerpRgb(mid, high, (norm - 0.5) * 2);
    }
  }

  // Absolute spectrum
  const table = isDark ? ABS_DARK : ABS_LIGHT;
  if (absOrSignedVal >= 0 && absOrSignedVal <= 8 && table[absOrSignedVal]) {
    return table[absOrSignedVal];
  }
  // Values >= 9: smooth coral-to-crimson ramp
  const t = Math.min(1, Math.max(0, (Math.log2(Math.max(9, absOrSignedVal)) - 3.17) / 4));
  return isDark
    ? lerpRgb([244, 63, 94], [251, 113, 133], t)
    : lerpRgb([225, 29, 72], [136, 19, 55], t);
}

export function getDiffCellColor(
  absOrSignedVal: number,
  signedLog: number,
  isZero: boolean,
  isOdd: boolean,
  mode: DifferenceMode,
  colorScheme: ColorSchemeMode,
  maxDiffLog: number,
  isDark: boolean
): CellColor {
  const rgb = getDiffCellRgb(
    absOrSignedVal,
    signedLog,
    isZero,
    isOdd,
    mode,
    colorScheme,
    maxDiffLog,
    isDark
  );
  return makeColor(rgb, isZero ? 0.14 : 0.22);
}

export function getLegendItems(
  mode: DifferenceMode,
  colorScheme: ColorSchemeMode,
  isDark: boolean
): LegendItem[] {
  const pick = (
    dark: readonly [number, number, number],
    light: readonly [number, number, number]
  ) => rgbToHex(isDark ? dark : light);

  if (colorScheme === 'parity') {
    return [
      { label: '0', swatch: pick([24, 33, 49], [226, 232, 240]) },
      { label: 'Odd (1, 3…)', swatch: pick([245, 158, 11], [217, 119, 6]) },
      { label: 'Even (2, 4…)', swatch: pick([56, 189, 248], [2, 132, 199]) },
    ];
  }
  if (colorScheme === 'zeros') {
    return [
      { label: '0 (Zero cascade)', swatch: pick([20, 184, 166], [13, 148, 136]) },
      { label: '±1 (Unit)', swatch: pick([245, 158, 11], [217, 119, 6]) },
      { label: '|v| ≥ 2', swatch: pick([34, 43, 62], [203, 213, 225]) },
    ];
  }
  if (colorScheme === 'heat') {
    return [
      { label: '0', swatch: pick([18, 23, 36], [235, 240, 247]) },
      { label: 'Low', swatch: pick([13, 148, 136], [56, 189, 248]) },
      { label: 'Mid', swatch: pick([234, 179, 8], [245, 158, 11]) },
      { label: 'Max', swatch: pick([239, 68, 68], [185, 28, 28]) },
    ];
  }
  if (mode === 'signed') {
    return [
      { label: 'Large −', swatch: pick([99, 102, 241], [67, 56, 202]) },
      { label: 'Small −', swatch: pick([56, 189, 248], [2, 132, 199]) },
      { label: '0', swatch: pick([26, 35, 52], [226, 232, 240]) },
      { label: 'Small +', swatch: pick([245, 158, 11], [249, 115, 22]) },
      { label: 'Large +', swatch: pick([239, 68, 68], [185, 28, 28]) },
    ];
  }
  const t = isDark ? ABS_DARK : ABS_LIGHT;
  return [
    { label: '0', swatch: rgbToHex(t[0]) },
    { label: '1', swatch: rgbToHex(t[1]) },
    { label: '2', swatch: rgbToHex(t[2]) },
    { label: '4', swatch: rgbToHex(t[4]) },
    { label: '6', swatch: rgbToHex(t[6]) },
    { label: '8', swatch: rgbToHex(t[8]) },
    { label: '10+', swatch: pick([244, 63, 94], [225, 29, 72]) },
  ];
}
