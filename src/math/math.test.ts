import { describe, expect, it } from 'vitest';
import {
  EXPLORER_PRESETS,
  ensurePrimes,
  findPrimeIndexAtOrAbove,
  getNthPrime,
  getPrimeSlice,
  isPrimeNumber,
} from './primes';
import {
  buildDifferenceTriangle,
  cellIndex,
  computeSignedBinomialWeights,
  formatCompactBigInt,
  formatPrettyBigInt,
  getCellBigInt,
  isAncestorCell,
  isDescendantCell,
} from './triangle';
import { getDiffCellColor, getLegendItems, type ColorSchemeMode } from '../render/palette';

describe('Prime sieve and utilities', () => {
  it('computes accurate small and large indexed primes', () => {
    const firstTen = Array.from(getPrimeSlice(1, 10));
    expect(firstTen).toEqual([2, 3, 5, 7, 11, 13, 17, 19, 23, 29]);
    expect(getNthPrime(100)).toBe(541);
    expect(getNthPrime(1000)).toBe(7919);
    expect(getNthPrime(10000)).toBe(104729);
  });

  it('finds the index of the smallest prime >= target value', () => {
    expect(findPrimeIndexAtOrAbove(2)).toBe(1);
    expect(findPrimeIndexAtOrAbove(10)).toBe(5); // p_5 = 11
    expect(findPrimeIndexAtOrAbove(11)).toBe(5);
    expect(findPrimeIndexAtOrAbove(100)).toBe(26); // p_26 = 101
    expect(getNthPrime(findPrimeIndexAtOrAbove(1000))).toBe(1009);
  });

  it('checks primality accurately', () => {
    expect(isPrimeNumber(1)).toBe(false);
    expect(isPrimeNumber(2)).toBe(true);
    expect(isPrimeNumber(4)).toBe(false);
    expect(isPrimeNumber(113)).toBe(true);
    expect(isPrimeNumber(121)).toBe(false);
    expect(ensurePrimes(25)[24]).toBe(97);
  });
});

describe('DifferenceTriangle — Absolute mode (Gilbreath)', () => {
  it('reproduces exact Gilbreath rows for the first 10 primes down to 1', () => {
    const tri = buildDifferenceTriangle(1, 10, 'absolute');
    expect(tri.totalCells).toBe(55);

    const getRow = (r: number): number[] => {
      const len = tri.n - r;
      const out: number[] = [];
      for (let c = 0; c < len; c++) {
        out.push(tri.absData![cellIndex(tri.n, r, c)]);
      }
      return out;
    };

    expect(getRow(0)).toEqual([2, 3, 5, 7, 11, 13, 17, 19, 23, 29]);
    expect(getRow(1)).toEqual([1, 2, 2, 4, 2, 4, 2, 4, 6]);
    expect(getRow(2)).toEqual([1, 0, 2, 2, 2, 2, 2, 2]);
    expect(getRow(3)).toEqual([1, 2, 0, 0, 0, 0, 0]);
    expect(getRow(4)).toEqual([1, 2, 0, 0, 0, 0]);
    expect(getRow(9)).toEqual([1]);
    expect(tri.apexValueExact).toBe(1n);
    expect(tri.gilbreathHolds).toBe(true);
    expect(tri.firstNonOneRow).toBe(-1);
    expect(tri.collapseDepth).toBe(2);
  });

  it('verifies Gilbreath conjecture up to N = 500 primes', () => {
    const tri = buildDifferenceTriangle(1, 500, 'absolute');
    expect(tri.apexValueExact).toBe(1n);
    expect(tri.gilbreathHolds).toBe(true);
    expect(tri.rowStats.length).toBe(500);
    for (let r = 1; r < 500; r++) {
      expect(tri.rowStats[r].leadingNumeric).toBe(1);
    }
  });

  it('breaks the leading-1 invariant when starting at p_2 = 3', () => {
    const tri = buildDifferenceTriangle(2, 12, 'absolute');
    expect(tri.seedValues[0]).toBe(3);
    expect(tri.gilbreathHolds).toBe(false);
    expect(tri.firstNonOneRow).toBe(1);
    // All primes >= 3 are odd, so every difference cell is even
    for (let r = 1; r < tri.n; r++) {
      for (let c = 0; c < tri.n - r; c++) {
        expect(Number(getCellBigInt(tri, r, c)) % 2).toBe(0);
      }
    }
  });

  it('propagates Row 0 perturbations strictly along the descendant cone', () => {
    const base = buildDifferenceTriangle(1, 10, 'absolute');

    // Changing 2 -> 4 preserves |3 - 4| = 1 so Gilbreath still holds!
    const perturbed4 = buildDifferenceTriangle(1, 10, 'absolute', new Map([[0, 4]]));
    expect(perturbed4.perturbedColumns.has(0)).toBe(true);
    expect(perturbed4.gilbreathHolds).toBe(true);

    // Changing 2 -> 1 makes all Row 0 entries odd, breaking Gilbreath immediately
    const perturbed1 = buildDifferenceTriangle(1, 10, 'absolute', new Map([[0, 1]]));
    expect(perturbed1.perturbedColumns.has(0)).toBe(true);
    expect(perturbed1.gilbreathHolds).toBe(false);
    expect(perturbed1.firstNonOneRow).toBe(1);

    // Changing interior prime p_3 = 5 -> 10 only alters cells inside its descendant cone
    const perturbedMid = buildDifferenceTriangle(1, 10, 'absolute', new Map([[2, 10]]));
    expect(perturbedMid.perturbedColumns.has(2)).toBe(true);
    for (let r = 0; r < base.n; r++) {
      for (let c = 0; c < base.n - r; c++) {
        if (!isDescendantCell(base.n, 0, 2, r, c)) {
          expect(getCellBigInt(perturbedMid, r, c)).toBe(getCellBigInt(base, r, c));
        }
      }
    }
  });
});

describe('DifferenceTriangle — Signed mode (Exact BigInt)', () => {
  it('computes exact signed forward differences matching binomial theorem', () => {
    const tri = buildDifferenceTriangle(1, 12, 'signed');
    // Row 0: 2, 3, 5, 7, 11, 13
    // Row 1: 1, 2, 2, 4, 2
    // Row 2: 1, 0, 2, -2
    // Row 3: -1, 2, -4
    // Row 4: 3, -6
    // Row 5: -9
    expect(getCellBigInt(tri, 1, 0)).toBe(1n);
    expect(getCellBigInt(tri, 2, 3)).toBe(-2n);
    expect(getCellBigInt(tri, 3, 0)).toBe(-1n);
    expect(getCellBigInt(tri, 4, 0)).toBe(3n);
    expect(getCellBigInt(tri, 5, 0)).toBe(-9n);

    // Verify binomial expansion matches every cell in row 11 (apex)
    const weights = computeSignedBinomialWeights(11);
    let sum = 0n;
    for (let j = 0; j <= 11; j++) {
      sum += weights[j] * BigInt(tri.seedValues[j]);
    }
    expect(sum).toBe(tri.apexValueExact);
  });

  it('maintains full BigInt precision beyond Number.MAX_SAFE_INTEGER at N = 70', () => {
    const tri = buildDifferenceTriangle(1, 70, 'signed');
    const weights = computeSignedBinomialWeights(69);
    let expected = 0n;
    for (let j = 0; j <= 69; j++) {
      expected += weights[j] * BigInt(tri.seedValues[j]);
    }
    expect(tri.apexValueExact).toBe(expected);
    const absApex = expected < 0n ? -expected : expected;
    expect(absApex > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
  });
});

describe('Lineage cone geometry', () => {
  it('identifies ancestor and descendant cones symmetrically', () => {
    const n = 10;
    for (let r1 = 0; r1 < n; r1++) {
      for (let c1 = 0; c1 < n - r1; c1++) {
        for (let r2 = 0; r2 < n; r2++) {
          for (let c2 = 0; c2 < n - r2; c2++) {
            expect(isAncestorCell(r2, c2, r1, c1)).toBe(isDescendantCell(n, r1, c1, r2, c2));
          }
        }
      }
    }
  });
});

describe('Presets, formatting, and palette integrity', () => {
  it('evaluates every explorer preset cleanly down to 1 apex number', () => {
    for (const preset of EXPLORER_PRESETS) {
      const overrides = preset.overrides
        ? new Map(Object.entries(preset.overrides).map(([k, v]) => [Number(k), v]))
        : undefined;
      const tri = buildDifferenceTriangle(preset.startIndex, preset.count, preset.mode, overrides);
      expect(tri.n).toBe(preset.count);
      expect(tri.rowStats[tri.n - 1].length).toBe(1);
      expect(tri.apexLabel).toBe(tri.apexValueExact.toString());
    }
  });

  it('formats large positive and negative BigInts compactly and legibly', () => {
    expect(formatPrettyBigInt(1234567n)).toBe('1,234,567');
    expect(formatPrettyBigInt(-987654321n)).toBe('−987,654,321');
    expect(formatCompactBigInt(123456789012n, 7)).toBe('1.2e11');
    expect(formatCompactBigInt(-9876543210n, 7)).toBe('−9.8e9');
  });

  it('produces valid hex colors and legends across all color schemes and themes', () => {
    const schemes: ColorSchemeMode[] = ['spectrum', 'parity', 'zeros', 'heat'];
    for (const isDark of [true, false]) {
      for (const scheme of schemes) {
        const legend = getLegendItems('absolute', scheme, isDark);
        expect(legend.length).toBeGreaterThanOrEqual(3);
        const c = getDiffCellColor(1, Math.log10(2), false, true, 'absolute', scheme, 3, isDark);
        expect(c.fill).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });
});
