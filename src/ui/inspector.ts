import { isPrimeNumber } from '../math/primes';
import {
  computeSignedBinomialWeights,
  formatCompactBigInt,
  formatPrettyBigInt,
  getCellBigInt,
  getParentCoords,
  type CellCoord,
  type DifferenceTriangle,
} from '../math/triangle';

export interface InspectorCallbacks {
  onSelectCell: (cell: CellCoord) => void;
  onPerturbColumn: (col: number, nextValue: number) => void;
  onResetColumn: (col: number) => void;
  onResetAllPerturbations: () => void;
  onResizeToCount: (count: number) => void;
  onCopyText: (text: string, label: string) => void;
}

/**
 * Escapes text safely for DOM rendering.
 */
function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Renders the top Apex Telemetry Card in the right panel.
 */
export function renderApexSummary(
  container: HTMLElement,
  tri: DifferenceTriangle
): void {
  const apexStr = formatPrettyBigInt(tri.apexValueExact);
  const digitCount = (tri.apexValueExact < 0n ? -tri.apexValueExact : tri.apexValueExact).toString()
    .length;
  const zeroPct = ((tri.totalZeroCells / Math.max(1, tri.totalDiffCells)) * 100).toFixed(1);

  let statusHtml = '';
  if (tri.mode === 'absolute') {
    if (tri.gilbreathHolds && tri.startIndex === 1 && tri.perturbedColumns.size === 0) {
      statusHtml = `<span class="badge badge-gold">Gilbreath Conjecture Holds ✓</span>`;
    } else if (tri.gilbreathHolds) {
      statusHtml = `<span class="badge badge-gold">All ${tri.n - 1} Leading Entries = 1</span>`;
    } else {
      statusHtml = `<span class="badge badge-rose">First ≠ 1 at Δ${tri.firstNonOneRow} (val ${tri.rowStats[tri.firstNonOneRow].leadingLabel})</span>`;
    }
  } else {
    statusHtml = `<span class="badge badge-cyan">Exact BigInt · ${digitCount} digit${digitCount === 1 ? '' : 's'}</span>`;
  }

  const maxDiffDisplay =
    tri.maxDiffLabel.length > 14
      ? `${tri.maxDiffLabel.slice(0, 10)}… (${tri.maxDiffLabel.length}d)`
      : formatPrettyBigInt(BigInt(tri.maxDiffLabel));

  const collapseText =
    tri.mode === 'absolute'
      ? tri.collapseDepth >= 1
        ? `Δ${tri.collapseDepth}`
        : 'None'
      : `±10^${tri.maxDiffLog.toFixed(1)}`;

  const collapseLabel = tri.mode === 'absolute' ? 'All ≤ 2 by' : 'Peak Scale';

  container.innerHTML = `
    <div class="apex-hero">
      <div class="apex-hero-top">
        <span class="micro-label">FINAL SINGLE NUMBER · Δ${tri.n - 1}</span>
        ${statusHtml}
      </div>
      <div class="apex-value-row">
        <output class="apex-big-value" title="${esc(apexStr)}">${esc(
          apexStr.length > 22 ? formatCompactBigInt(tri.apexValueExact, 16) : apexStr
        )}</output>
        <button type="button" class="btn-ghost btn-xs" data-action="copy-apex" aria-label="Copy exact apex value">
          Copy
        </button>
      </div>
      ${
        apexStr.length > 22
          ? `<div class="exact-scroll mono" aria-label="Exact digits of final number">${esc(apexStr)}</div>`
          : ''
      }
      <p class="apex-caption">
        ${tri.n} ${tri.perturbedColumns.size > 0 ? 'modified ' : ''}primes
        (<code>p<sub>${tri.startIndex}</sub>=${tri.seedValues[0]}</code> → <code>p<sub>${tri.startIndex + tri.n - 1}</sub>=${tri.seedValues[tri.n - 1]}</code>)
        reduced through ${tri.n - 1} difference steps.
      </p>
    </div>
    <dl class="metric-grid">
      <div class="metric-item">
        <dt>Diff Cells</dt>
        <dd class="mono">${tri.totalDiffCells.toLocaleString()}</dd>
      </div>
      <div class="metric-item">
        <dt>Zero Density</dt>
        <dd class="mono">${zeroPct}%</dd>
      </div>
      <div class="metric-item">
        <dt>Max |Δ|</dt>
        <dd class="mono" title="${esc(tri.maxDiffLabel)}">${esc(maxDiffDisplay)}</dd>
      </div>
      <div class="metric-item">
        <dt>${collapseLabel}</dt>
        <dd class="mono">${esc(collapseText)}</dd>
      </div>
    </dl>
  `;
}

/**
 * Renders the Cell & Lineage Inspector panel for the active (hovered or selected) cell.
 */
export function renderCellInspector(
  container: HTMLElement,
  tri: DifferenceTriangle,
  cell: CellCoord | null,
  isPinned: boolean,
  callbacks: InspectorCallbacks
): void {
  if (!cell || cell.row < 0 || cell.row >= tri.n || cell.col < 0 || cell.col >= tri.n - cell.row) {
    container.innerHTML = `
      <p class="empty-hint">
        Hover or click any cell in the triangle to trace its exact parent formula, ancestor primes, and path down to the final number.
      </p>
    `;
    return;
  }

  const { row, col } = cell;
  const val = getCellBigInt(tri, row, col);
  const prettyVal = formatPrettyBigInt(val);
  const isApex = row === tri.n - 1 && col === 0;
  const isLeftSpine = row >= 1 && col === 0;
  const parents = getParentCoords(row, col);

  const firstPrimeIdx = tri.startIndex + col;
  const lastPrimeIdx = tri.startIndex + col + row;
  const firstPrimeVal = tri.seedValues[col];
  const lastPrimeVal = tri.seedValues[col + row];
  const spanCount = row + 1;

  // Parent arithmetic formula
  let formulaHtml = '';
  if (parents) {
    const [pLeft, pRight] = parents;
    const lv = getCellBigInt(tri, pLeft.row, pLeft.col);
    const rv = getCellBigInt(tri, pRight.row, pRight.col);
    const lCompact = formatCompactBigInt(lv, 11);
    const rCompact = formatCompactBigInt(rv, 11);
    const vCompact = formatCompactBigInt(val, 11);

    const expr =
      tri.mode === 'absolute'
        ? `|${esc(rCompact)} − ${esc(lCompact)}|`
        : `${esc(rCompact)} − ${lv < 0n ? `(${esc(lCompact)})` : esc(lCompact)}`;

    formulaHtml = `
      <div class="formula-box">
        <span class="formula-expr mono">${expr} = <strong>${esc(vCompact)}</strong></span>
        <div class="parent-jump-row">
          <button type="button" class="chip-btn" data-jump-row="${pLeft.row}" data-jump-col="${pLeft.col}">
            ↖ Left parent (${esc(lCompact)})
          </button>
          <button type="button" class="chip-btn" data-jump-row="${pRight.row}" data-jump-col="${pRight.col}">
            ↗ Right parent (${esc(rCompact)})
          </button>
        </div>
      </div>
    `;
  } else {
    const origPrime = tri.originalPrimes[col];
    const isPerturbed = tri.perturbedColumns.has(col);
    const currentlyPrime = isPrimeNumber(tri.seedValues[col]);
    formulaHtml = `
      <div class="seed-editor">
        <div class="seed-editor-head">
          <span>Prime Slot <code>p<sub>${firstPrimeIdx}</sub></code> ${
            isPerturbed
              ? `<span class="badge badge-amber">Edited (was ${origPrime})</span>`
              : `<span class="badge badge-subtle">Prime</span>`
          }</span>
          ${
            !currentlyPrime
              ? `<span class="badge badge-rose">Composite</span>`
              : ''
          }
        </div>
        <p class="micro-note">Perturb this Row 0 number to watch the ripple cascade all the way down to the Apex:</p>
        <div class="seed-editor-controls">
          <button type="button" class="chip-btn" data-delta="-2">−2</button>
          <button type="button" class="chip-btn" data-delta="-1">−1</button>
          <label for="inline-seed-input" class="visually-hidden">Value for column ${col}</label>
          <input id="inline-seed-input" type="number" class="seed-num-input mono" value="${tri.seedValues[col]}" step="1" />
          <button type="button" class="chip-btn" data-delta="1">+1</button>
          <button type="button" class="chip-btn" data-delta="2">+2</button>
        </div>
        ${
          isPerturbed
            ? `<button type="button" class="btn-ghost btn-xs" data-action="reset-col">Restore p<sub>${firstPrimeIdx}</sub> = ${origPrime}</button>`
            : ''
        }
      </div>
    `;
  }

  // Signed Binomial Expansion (when mode === 'signed' and row is 1..14)
  let binomialHtml = '';
  if (tri.mode === 'signed' && row >= 1 && row <= 12) {
    const weights = computeSignedBinomialWeights(row);
    const terms = weights
      .map((w, j) => {
        const seed = tri.seedValues[col + j];
        const sign = j === 0 ? (w < 0n ? '−' : '') : w < 0n ? ' − ' : ' + ';
        const absW = w < 0n ? -w : w;
        const coeff = absW === 1n ? '' : `${absW.toString()}·`;
        return `${sign}${coeff}${seed}`;
      })
      .join('');
    binomialHtml = `
      <div class="binomial-card">
        <span class="micro-label">BINOMIAL EXPANSION FROM ROW 0</span>
        <div class="binomial-eq mono">${esc(terms)} = ${esc(prettyVal)}</div>
      </div>
    `;
  }

  // Left-spine sub-triangle insight
  let spineActionHtml = '';
  if (isLeftSpine && !isApex) {
    spineActionHtml = `
      <div class="spine-callout">
        <p>Left-edge cell <code>Δ${row}[0]</code> is the exact final Apex if you use only the first <strong>${row + 1}</strong> primes.</p>
        <button type="button" class="btn-subtle btn-xs" data-action="resize-to-depth" data-target-n="${row + 1}">
          Slice triangle to N = ${row + 1}
        </button>
      </div>
    `;
  }

  const badgeTitle =
    row === 0
      ? `Row 0 · p${firstPrimeIdx}`
      : isApex
        ? `Apex · Δ${row}[0]`
        : `Depth Δ${row} · Col ${col}`;

  container.innerHTML = `
    <div class="inspector-header">
      <div class="inspector-title-group">
        <span class="badge ${isApex ? 'badge-gold' : 'badge-subtle'}">${esc(badgeTitle)}</span>
        <span class="pin-indicator">${isPinned ? 'Pinned' : 'Hover preview'}</span>
      </div>
      <button type="button" class="btn-ghost btn-xs" data-action="copy-cell" aria-label="Copy cell value">
        Copy
      </button>
    </div>

    <div class="inspector-value mono" title="${esc(prettyVal)}">
      ${esc(prettyVal.length > 26 ? formatCompactBigInt(val, 18) : prettyVal)}
    </div>
    ${
      prettyVal.length > 26
        ? `<div class="exact-scroll mono">${esc(prettyVal)}</div>`
        : ''
    }

    ${formulaHtml}
    ${binomialHtml}
    ${spineActionHtml}

    <div class="lineage-summary">
      <div class="lineage-row">
        <span class="lineage-key">Ancestor Primes</span>
        <span class="lineage-val mono">
          ${
            spanCount === 1
              ? `p<sub>${firstPrimeIdx}</sub> (${firstPrimeVal})`
              : `${spanCount} primes · p<sub>${firstPrimeIdx}</sub> (${firstPrimeVal}) … p<sub>${lastPrimeIdx}</sub> (${lastPrimeVal})`
          }
        </span>
      </div>
      <div class="lineage-row">
        <span class="lineage-key">Steps to Apex</span>
        <span class="lineage-val mono">${tri.n - 1 - row} step${tri.n - 1 - row === 1 ? '' : 's'} below</span>
      </div>
    </div>

    ${
      tri.perturbedColumns.size > 0
        ? `<div class="perturb-banner">
             <span>${tri.perturbedColumns.size} Row 0 value${tri.perturbedColumns.size === 1 ? '' : 's'} modified</span>
             <button type="button" class="btn-ghost btn-xs" data-action="reset-all">Restore all primes</button>
           </div>`
        : ''
    }
  `;

  // Wire buttons inside inspector
  container.querySelector('[data-action="copy-cell"]')?.addEventListener('click', () => {
    callbacks.onCopyText(val.toString(), `Cell ${badgeTitle} copied`);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-jump-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = Number(btn.dataset.jumpRow);
      const c = Number(btn.dataset.jumpCol);
      callbacks.onSelectCell({ row: r, col: c });
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-delta]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.dataset.delta);
      callbacks.onPerturbColumn(col, tri.seedValues[col] + delta);
    });
  });

  const seedInput = container.querySelector<HTMLInputElement>('#inline-seed-input');
  seedInput?.addEventListener('change', () => {
    const parsed = parseInt(seedInput.value, 10);
    if (Number.isFinite(parsed)) {
      callbacks.onPerturbColumn(col, parsed);
    }
  });

  container.querySelector('[data-action="reset-col"]')?.addEventListener('click', () => {
    callbacks.onResetColumn(col);
  });

  container.querySelector('[data-action="reset-all"]')?.addEventListener('click', () => {
    callbacks.onResetAllPerturbations();
  });

  container
    .querySelector<HTMLButtonElement>('[data-action="resize-to-depth"]')
    ?.addEventListener('click', (e) => {
      const targetN = Number((e.currentTarget as HTMLButtonElement).dataset.targetN);
      if (targetN >= 2) callbacks.onResizeToCount(targetN);
    });
}

/**
 * Renders the frequency histogram bars of difference values across rows 1 .. N-1.
 */
export function renderHistogram(container: HTMLElement, tri: DifferenceTriangle): void {
  const maxRatio = Math.max(0.05, ...tri.histogram.map((b) => b.ratio));

  const rowsHtml = tri.histogram
    .map((bin) => {
      const pct = (bin.ratio * 100).toFixed(1);
      const widthPct = Math.max(bin.count > 0 ? 3 : 0, (bin.ratio / maxRatio) * 100);
      const toneClass =
        bin.valueKey === 1
          ? 'bar-gold'
          : bin.valueKey === 0
            ? 'bar-teal'
            : bin.valueKey === 2
              ? 'bar-sky'
              : bin.valueKey === 4
                ? 'bar-emerald'
                : 'bar-violet';
      return `
        <div class="hist-row">
          <span class="hist-label mono">${esc(bin.label)}</span>
          <div class="hist-track" aria-hidden="true">
            <div class="hist-fill ${toneClass}" style="inline-size: ${widthPct.toFixed(1)}%"></div>
          </div>
          <span class="hist-stat mono">${pct}% <small>(${bin.count.toLocaleString()})</small></span>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `<div class="hist-list">${rowsHtml}</div>`;
}
