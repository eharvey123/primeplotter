import { getPrimeSlice } from './primes';

export type DifferenceMode = 'absolute' | 'signed';

export interface CellCoord {
  row: number;
  col: number;
}

export interface RowStats {
  row: number;
  length: number;
  leadingLabel: string;
  leadingNumeric: number; // exact for absolute; signed log10(1 + |v|) for signed if huge
  leadingSignedLog: number;
  zeroCount: number;
  zeroRatio: number;
  maxAbsLog: number;
  maxAbsLabel: string;
  maxAbsValue: number; // capped at Infinity for very large BigInt
}

export interface HistogramBin {
  label: string;
  valueKey: number; // -1 means 10+ (or bucketed)
  count: number;
  ratio: number;
}

export interface DifferenceTriangle {
  mode: DifferenceMode;
  n: number;
  startIndex: number;
  totalCells: number;
  seedValues: number[];
  originalPrimes: number[];
  perturbedColumns: Set<number>;
  /** Populated for mode === 'absolute' (fast 32-bit storage up to N = 1000+). */
  absData: Int32Array | null;
  /** Populated for mode === 'signed' (100% exact arbitrary precision). */
  signedData: BigInt64Array | BigInt[] | null;
  /** Fast signed log10(1 + |v|) for rendering & charts across both modes. */
  signedLogData: Float64Array;
  rowStats: RowStats[];
  apexLabel: string;
  apexValueExact: bigint;
  /** True iff every row r >= 1 starts with 1 (Gilbreath's conjecture check). */
  gilbreathHolds: boolean;
  /** First row r >= 1 whose leading entry is not 1, or -1 if all are 1. */
  firstNonOneRow: number;
  /** First row r >= 1 where every cell in row r is <= 2, or -1 if none. */
  collapseDepth: number;
  maxDiffLabel: string;
  maxDiffLog: number;
  totalDiffCells: number;
  totalZeroCells: number;
  histogram: HistogramBin[];
}

export const MAX_COUNT_ABSOLUTE = 1000;
export const MAX_COUNT_SIGNED = 220;

/**
 * O(1) flat array index for (row, col) in an inverted triangle of width n.
 * Row r has (n - r) entries: col in [0, n - r - 1].
 */
export function cellIndex(n: number, row: number, col: number): number {
  return row * n - ((row * (row - 1)) >> 1) + col;
}

/**
 * Returns the two parent cells in row - 1 that combine to form (row, col).
 */
export function getParentCoords(row: number, col: number): [CellCoord, CellCoord] | null {
  if (row <= 0) return null;
  return [
    { row: row - 1, col },
    { row: row - 1, col: col + 1 },
  ];
}

/**
 * Returns true if (r, c) is an ancestor of (targetRow, targetCol) (inclusive).
 */
export function isAncestorCell(
  targetRow: number,
  targetCol: number,
  r: number,
  c: number
): boolean {
  if (r < 0 || r > targetRow) return false;
  const dr = targetRow - r;
  return c >= targetCol && c <= targetCol + dr;
}

/**
 * Returns true if (r, c) is a descendant of (sourceRow, sourceCol) (inclusive).
 */
export function isDescendantCell(
  n: number,
  sourceRow: number,
  sourceCol: number,
  r: number,
  c: number
): boolean {
  if (r < sourceRow || r >= n) return false;
  if (c < 0 || c >= n - r) return false;
  const dr = r - sourceRow;
  return c <= sourceCol && c >= sourceCol - dr;
}

/**
 * Signed log10(1 + |v|) for BigInt without losing range for very large values.
 */
export function bigIntSignedLog10(val: bigint): number {
  if (val === 0n) return 0;
  const neg = val < 0n;
  const abs = neg ? -val : val;
  if (abs < 1_000_000_000_000n) {
    const mag = Math.log10(1 + Number(abs));
    return neg ? -mag : mag;
  }
  const str = abs.toString();
  const lead = Number(str.slice(0, 12)) / 1e11; // in [1, 10)
  const mag = (str.length - 1) + Math.log10(lead);
  return neg ? -mag : mag;
}

/**
 * Formats a BigInt compactly for tile labels when space is limited.
 */
export function formatCompactBigInt(val: bigint, maxChars = 7): string {
  const str = val.toString();
  if (str.length <= maxChars) return str;
  const neg = val < 0n;
  const digits = neg ? str.slice(1) : str;
  const exp = digits.length - 1;
  const prefix = neg ? '−' : '';
  const lead = digits.length >= 2 ? `${digits[0]}.${digits[1]}` : digits[0];
  return `${prefix}${lead}e${exp}`;
}

/**
 * Formats a BigInt with thousands separators for readable display in inspectors.
 */
export function formatPrettyBigInt(val: bigint): string {
  const neg = val < 0n;
  const digits = (neg ? -val : val).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return neg ? `−${grouped}` : grouped;
}

/**
 * Computes exact signed binomial weights (-1)^(row - j) * C(row, j) for j = 0..row.
 * Satisfies: Δ^row a_c = sum_{j=0..row} weight[j] * a_{c + j}.
 */
export function computeSignedBinomialWeights(row: number): bigint[] {
  const weights: bigint[] = new Array(row + 1);
  let binom = 1n;
  for (let j = 0; j <= row; j++) {
    const sign = (row - j) % 2 === 0 ? 1n : -1n;
    weights[j] = sign * binom;
    binom = (binom * BigInt(row - j)) / BigInt(j + 1);
  }
  return weights;
}

/**
 * Reads the exact BigInt value at (row, col) from either triangle mode.
 */
export function getCellBigInt(tri: DifferenceTriangle, row: number, col: number): bigint {
  const idx = cellIndex(tri.n, row, col);
  if (tri.absData) {
    return BigInt(tri.absData[idx]);
  }
  return (tri.signedData as bigint[])[idx];
}

/**
 * Reads the exact string representation at (row, col).
 */
export function getCellString(tri: DifferenceTriangle, row: number, col: number): string {
  const idx = cellIndex(tri.n, row, col);
  if (tri.absData) {
    return String(tri.absData[idx]);
  }
  return (tri.signedData as bigint[])[idx].toString();
}

/**
 * Builds the complete iterated difference triangle from N primes (with optional Row 0 overrides)
 * all the way down to row N - 1 (the single apex number).
 */
export function buildDifferenceTriangle(
  startIndex: number,
  count: number,
  mode: DifferenceMode,
  overrides?: ReadonlyMap<number, number>
): DifferenceTriangle {
  const maxAllowed = mode === 'absolute' ? MAX_COUNT_ABSOLUTE : MAX_COUNT_SIGNED;
  const n = Math.max(2, Math.min(maxAllowed, Math.floor(count)));
  const start = Math.max(1, Math.floor(startIndex));

  const primeSlice = getPrimeSlice(start, n);
  const originalPrimes = Array.from(primeSlice);
  const seedValues = originalPrimes.slice();
  const perturbedColumns = new Set<number>();

  if (overrides && overrides.size > 0) {
    for (const [col, val] of overrides.entries()) {
      if (col >= 0 && col < n && Number.isFinite(val)) {
        const clean = Math.trunc(val);
        if (clean !== seedValues[col]) {
          seedValues[col] = clean;
          perturbedColumns.add(col);
        }
      }
    }
  }

  const totalCells = (n * (n + 1)) >> 1;
  const signedLogData = new Float64Array(totalCells);
  const rowStats: RowStats[] = new Array(n);

  let absData: Int32Array | null = null;
  let signedData: bigint[] | null = null;

  let gilbreathHolds = true;
  let firstNonOneRow = -1;
  let collapseDepth = -1;
  let totalZeroCells = 0;
  const totalDiffCells = totalCells - n;

  // Histogram buckets for absolute difference cells (r >= 1): 0, 1, 2, 4, 6, 8, 10+ (and odd >= 3 if perturbed)
  const histCounts = new Map<number, number>();
  let histOverflow = 0;
  let maxDiffLog = 0;
  let maxDiffLabel = '0';

  if (mode === 'absolute') {
    absData = new Int32Array(totalCells);

    // Row 0
    let r0Max = 0;
    let r0Zeros = 0;
    for (let c = 0; c < n; c++) {
      const v = seedValues[c];
      absData[c] = v;
      const slog = v === 0 ? 0 : Math.sign(v) * Math.log10(1 + Math.abs(v));
      signedLogData[c] = slog;
      const av = Math.abs(v);
      if (av > r0Max) r0Max = av;
      if (v === 0) r0Zeros++;
    }
    rowStats[0] = {
      row: 0,
      length: n,
      leadingLabel: String(absData[0]),
      leadingNumeric: absData[0],
      leadingSignedLog: signedLogData[0],
      zeroCount: r0Zeros,
      zeroRatio: r0Zeros / n,
      maxAbsLog: Math.log10(1 + r0Max),
      maxAbsLabel: String(r0Max),
      maxAbsValue: r0Max,
    };

    let prevOffset = 0;
    let curOffset = n;
    let maxDiffNum = 0;

    for (let r = 1; r < n; r++) {
      const len = n - r;
      let zeros = 0;
      let rowMax = 0;

      for (let c = 0; c < len; c++) {
        const diff = Math.abs(absData[prevOffset + c + 1] - absData[prevOffset + c]);
        absData[curOffset + c] = diff;
        signedLogData[curOffset + c] = diff === 0 ? 0 : Math.log10(1 + diff);

        if (diff === 0) {
          zeros++;
          totalZeroCells++;
        }
        if (diff > rowMax) rowMax = diff;

        if (diff <= 8) {
          histCounts.set(diff, (histCounts.get(diff) ?? 0) + 1);
        } else {
          histOverflow++;
        }
      }

      if (rowMax > maxDiffNum) maxDiffNum = rowMax;

      const lead = absData[curOffset];
      if (lead !== 1) {
        gilbreathHolds = false;
        if (firstNonOneRow === -1) firstNonOneRow = r;
      }
      if (collapseDepth === -1 && rowMax <= 2) {
        collapseDepth = r;
      }

      rowStats[r] = {
        row: r,
        length: len,
        leadingLabel: String(lead),
        leadingNumeric: lead,
        leadingSignedLog: signedLogData[curOffset],
        zeroCount: zeros,
        zeroRatio: zeros / len,
        maxAbsLog: Math.log10(1 + rowMax),
        maxAbsLabel: String(rowMax),
        maxAbsValue: rowMax,
      };

      prevOffset = curOffset;
      curOffset += len;
    }

    maxDiffLog = Math.log10(1 + maxDiffNum);
    maxDiffLabel = String(maxDiffNum);
  } else {
    // Signed exact BigInt finite difference mode: Δa[c] = a[c+1] - a[c]
    signedData = new Array<bigint>(totalCells);

    let r0Max = 0n;
    let r0Zeros = 0;
    for (let c = 0; c < n; c++) {
      const bv = BigInt(seedValues[c]);
      signedData[c] = bv;
      signedLogData[c] = bigIntSignedLog10(bv);
      const abv = bv < 0n ? -bv : bv;
      if (abv > r0Max) r0Max = abv;
      if (bv === 0n) r0Zeros++;
    }
    rowStats[0] = {
      row: 0,
      length: n,
      leadingLabel: signedData[0].toString(),
      leadingNumeric: Number(signedData[0]),
      leadingSignedLog: signedLogData[0],
      zeroCount: r0Zeros,
      zeroRatio: r0Zeros / n,
      maxAbsLog: Math.abs(bigIntSignedLog10(r0Max)),
      maxAbsLabel: r0Max.toString(),
      maxAbsValue: Number(r0Max),
    };

    let prevOffset = 0;
    let curOffset = n;
    let maxDiffBig = 0n;

    for (let r = 1; r < n; r++) {
      const len = n - r;
      let zeros = 0;
      let rowMax = 0n;

      for (let c = 0; c < len; c++) {
        const diff = signedData[prevOffset + c + 1] - signedData[prevOffset + c];
        signedData[curOffset + c] = diff;
        const slog = bigIntSignedLog10(diff);
        signedLogData[curOffset + c] = slog;

        if (diff === 0n) {
          zeros++;
          totalZeroCells++;
        }
        const adiff = diff < 0n ? -diff : diff;
        if (adiff > rowMax) rowMax = adiff;

        if (adiff <= 8n) {
          const k = Number(adiff);
          histCounts.set(k, (histCounts.get(k) ?? 0) + 1);
        } else {
          histOverflow++;
        }
      }

      if (rowMax > maxDiffBig) maxDiffBig = rowMax;

      const lead = signedData[curOffset];
      if (lead !== 1n) {
        gilbreathHolds = false;
        if (firstNonOneRow === -1) firstNonOneRow = r;
      }
      if (collapseDepth === -1 && rowMax <= 2n) {
        collapseDepth = r;
      }

      const maxLog = Math.abs(bigIntSignedLog10(rowMax));
      rowStats[r] = {
        row: r,
        length: len,
        leadingLabel: lead.toString(),
        leadingNumeric: Math.abs(signedLogData[curOffset]) < 15 ? Number(lead) : NaN,
        leadingSignedLog: signedLogData[curOffset],
        zeroCount: zeros,
        zeroRatio: zeros / len,
        maxAbsLog: maxLog,
        maxAbsLabel: rowMax.toString(),
        maxAbsValue: maxLog < 300 ? Number(rowMax) : Infinity,
      };

      prevOffset = curOffset;
      curOffset += len;
    }

    maxDiffLog = Math.abs(bigIntSignedLog10(maxDiffBig));
    maxDiffLabel = maxDiffBig.toString();
  }

  const apexIdx = totalCells - 1;
  const apexValueExact = absData ? BigInt(absData[apexIdx]) : (signedData as bigint[])[apexIdx];
  const apexLabel = apexValueExact.toString();

  // Build ordered histogram bins
  const histogram: HistogramBin[] = [];
  const denom = Math.max(1, totalDiffCells);
  const candidateKeys = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  for (const k of candidateKeys) {
    const cnt = histCounts.get(k) ?? 0;
    if (cnt > 0 || k === 0 || k === 1 || k === 2 || k === 4 || k === 6) {
      histogram.push({
        label: mode === 'signed' && k > 0 ? `±${k}` : String(k),
        valueKey: k,
        count: cnt,
        ratio: cnt / denom,
      });
    }
  }
  if (histOverflow > 0) {
    histogram.push({
      label: mode === 'signed' ? '|v| ≥ 9' : '≥ 9',
      valueKey: 9,
      count: histOverflow,
      ratio: histOverflow / denom,
    });
  }

  return {
    mode,
    n,
    startIndex: start,
    totalCells,
    seedValues,
    originalPrimes,
    perturbedColumns,
    absData,
    signedData,
    signedLogData,
    rowStats,
    apexLabel,
    apexValueExact,
    gilbreathHolds,
    firstNonOneRow,
    collapseDepth,
    maxDiffLabel,
    maxDiffLog,
    totalDiffCells,
    totalZeroCells,
    histogram,
  };
}
