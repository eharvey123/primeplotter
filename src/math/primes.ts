/**
 * Fast Sieve of Eratosthenes with lazy growth and caching.
 * Provides 1-based prime indexing (p_1 = 2, p_2 = 3, p_3 = 5, ...).
 */

let cachedPrimes: Int32Array = new Int32Array(0);

/**
 * Upper bound on the n-th prime (Rosser-Schoenfeld bound with safe margin for small n).
 */
function nthPrimeUpperBound(n: number): number {
  if (n < 6) return 15;
  const ln = Math.log(n);
  const lnln = Math.log(ln);
  return Math.ceil(n * (ln + lnln + 0.5)) + 32;
}

/**
 * Generates at least `count` prime numbers and caches them.
 */
export function ensurePrimes(count: number): Int32Array {
  const target = Math.max(1, Math.floor(count));
  if (cachedPrimes.length >= target) {
    return cachedPrimes;
  }

  let limit = nthPrimeUpperBound(Math.max(target, 1024));
  let primes: number[] = [];

  while (primes.length < target) {
    const isComposite = new Uint8Array(limit + 1);
    const sqrtLimit = Math.floor(Math.sqrt(limit));

    for (let i = 3; i <= sqrtLimit; i += 2) {
      if (isComposite[i] === 0) {
        for (let j = i * i; j <= limit; j += i * 2) {
          isComposite[j] = 1;
        }
      }
    }

    primes = [2];
    for (let i = 3; i <= limit; i += 2) {
      if (isComposite[i] === 0) {
        primes.push(i);
      }
    }

    if (primes.length < target) {
      limit = Math.ceil(limit * 1.35) + 64;
    }
  }

  cachedPrimes = Int32Array.from(primes);
  return cachedPrimes;
}

/**
 * Returns the 1-based k-th prime (k = 1 -> 2, k = 2 -> 3, ...).
 */
export function getNthPrime(k: number): number {
  const idx = Math.max(1, Math.floor(k));
  const primes = ensurePrimes(idx);
  return primes[idx - 1];
}

/**
 * Returns `count` consecutive primes starting at 1-based index `startIndex`.
 */
export function getPrimeSlice(startIndex: number, count: number): Int32Array {
  const start = Math.max(1, Math.floor(startIndex));
  const n = Math.max(1, Math.floor(count));
  const primes = ensurePrimes(start + n - 1);
  return primes.slice(start - 1, start - 1 + n);
}

/**
 * Finds the 1-based index of the smallest prime >= targetValue.
 */
export function findPrimeIndexAtOrAbove(targetValue: number): number {
  const val = Math.max(2, Math.floor(targetValue));
  // Prime number theorem estimate for pi(x) with headroom
  const est = val < 20 ? 10 : Math.ceil((val / Math.max(1, Math.log(val) - 1.1)) * 1.15) + 16;
  let primes = ensurePrimes(est);
  while (primes[primes.length - 1] < val) {
    primes = ensurePrimes(Math.ceil(primes.length * 1.4) + 32);
  }

  let lo = 0;
  let hi = primes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (primes[mid] < val) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo + 1;
}

/**
 * Exact deterministic trial-division primality test for UI badges on perturbed cells.
 */
export function isPrimeNumber(n: number): boolean {
  if (!Number.isInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (n % 2 === 0 || n % 3 === 0) return false;
  for (let i = 5; i * i <= n; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) return false;
  }
  return true;
}

export interface ExplorerPreset {
  id: string;
  label: string;
  shortDesc: string;
  mode: 'absolute' | 'signed';
  startIndex: number;
  count: number;
  overrides?: Record<number, number>;
}

export const EXPLORER_PRESETS: ExplorerPreset[] = [
  {
    id: 'gilbreath-classic',
    label: 'Gilbreath Classic',
    shortDesc: 'First 16 primes (starting at 2) reducing step-by-step to a single 1.',
    mode: 'absolute',
    startIndex: 1,
    count: 16,
  },
  {
    id: 'gilbreath-macro',
    label: 'Macro Fractal (300)',
    shortDesc: '300 primes (45,150 difference cells) revealing Sierpiński-like zero cascades.',
    mode: 'absolute',
    startIndex: 1,
    count: 300,
  },
  {
    id: 'skip-two',
    label: 'Skip Prime 2',
    shortDesc: 'Start at p₂ = 3. Removing the only even prime frees the apex from 1!',
    mode: 'absolute',
    startIndex: 2,
    count: 24,
  },
  {
    id: 'big-gap-113',
    label: 'Gap 113 → 127',
    shortDesc: 'Starts at p₃₀ = 113 where a gap of 14 ripples down through the pyramid.',
    mode: 'absolute',
    startIndex: 30,
    count: 28,
  },
  {
    id: 'signed-waves',
    label: 'Signed Waves',
    shortDesc: 'Forward differences (b − a) amplify with alternating signs into huge BigInts.',
    mode: 'signed',
    startIndex: 1,
    count: 16,
  },
  {
    id: 'broken-seed',
    label: 'What if 2 → 1?',
    shortDesc: 'Swap the only even prime 2 with 1 and watch Gilbreath’s leading 1s vanish.',
    mode: 'absolute',
    startIndex: 1,
    count: 16,
    overrides: { 0: 1 },
  },
];
