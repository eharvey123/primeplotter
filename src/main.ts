import {
  EXPLORER_PRESETS,
  findPrimeIndexAtOrAbove,
  getNthPrime,
  type ExplorerPreset,
} from './math/primes';
import {
  MAX_COUNT_ABSOLUTE,
  MAX_COUNT_SIGNED,
  buildDifferenceTriangle,
  cellIndex,
  formatCompactBigInt,
  getCellBigInt,
  getParentCoords,
  type CellCoord,
  type DifferenceMode,
  type DifferenceTriangle,
} from './math/triangle';
import { ApexSweepChart, RowDecayChart } from './render/chartsCanvas';
import { getLegendItems, type ColorSchemeMode } from './render/palette';
import {
  TriangleCanvasController,
  type NumberDisplayMode,
} from './render/triangleCanvas';
import {
  getEffectiveIsDark,
  initAllRangeSliders,
  initColorSchemeController,
  initDialogLightDismissFallback,
  initToolbarFocusgroupFallback,
  syncRangeSlider,
} from './ui/controls';
import {
  renderApexSummary,
  renderCellInspector,
  renderHistogram,
} from './ui/inspector';

interface AppState {
  mode: DifferenceMode;
  startIndex: number;
  count: number;
  overrides: Map<number, number>;
  colorScheme: ColorSchemeMode;
  showCones: boolean;
  showNumbers: NumberDisplayMode;
  revealRow: number;
  selectedCell: CellCoord | null;
  hoveredCell: CellCoord | null;
  isDark: boolean;
  isPlaying: boolean;
  playSpeedMs: number;
}

function parseInitialParams(): Partial<Pick<AppState, 'mode' | 'startIndex' | 'count'>> {
  const params = new URLSearchParams(window.location.search);
  const out: Partial<Pick<AppState, 'mode' | 'startIndex' | 'count'>> = {};
  const m = params.get('mode');
  if (m === 'absolute' || m === 'signed') out.mode = m;
  const s = Number(params.get('start'));
  if (Number.isInteger(s) && s >= 1 && s <= 10000) out.startIndex = s;
  const n = Number(params.get('n'));
  if (Number.isInteger(n) && n >= 2 && n <= MAX_COUNT_ABSOLUTE) out.count = n;
  return out;
}

function main(): void {
  const initial = parseInitialParams();
  const initialMode: DifferenceMode = initial.mode ?? 'absolute';
  const maxForInit = initialMode === 'absolute' ? MAX_COUNT_ABSOLUTE : MAX_COUNT_SIGNED;
  const initialCount = Math.min(maxForInit, Math.max(2, initial.count ?? 16));

  const state: AppState = {
    mode: initialMode,
    startIndex: initial.startIndex ?? 1,
    count: initialCount,
    overrides: new Map<number, number>(),
    colorScheme: 'spectrum',
    showCones: true,
    showNumbers: 'auto',
    revealRow: initialCount - 1,
    selectedCell: { row: initialCount - 1, col: 0 }, // Default to pinning the single Apex cell
    hoveredCell: null,
    isDark: getEffectiveIsDark(),
    isPlaying: false,
    playSpeedMs: 200,
  };

  // DOM References
  const modeAbsBtn = document.getElementById('mode-absolute') as HTMLButtonElement;
  const modeSignedBtn = document.getElementById('mode-signed') as HTMLButtonElement;
  const modeHint = document.getElementById('mode-hint') as HTMLElement;

  const countSlider = document.getElementById('count-slider') as HTMLInputElement;
  const countNumber = document.getElementById('count-number') as HTMLInputElement;
  const quickCountBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-quick-count]')
  );

  const startSlider = document.getElementById('start-slider') as HTMLInputElement;
  const startIndexNumber = document.getElementById('start-index-number') as HTMLInputElement;
  const jumpPrimeInput = document.getElementById('jump-prime-value') as HTMLInputElement;
  const startPrimePill = document.getElementById('start-prime-pill') as HTMLElement;

  const presetsContainer = document.getElementById('presets-container') as HTMLElement;
  const colorSchemeSelect = document.getElementById('color-scheme-select') as HTMLSelectElement;
  const numbersModeSelect = document.getElementById('numbers-mode-select') as HTMLSelectElement;
  const toggleCones = document.getElementById('toggle-cones') as HTMLInputElement;

  const canvasToolbar = document.getElementById('canvas-toolbar') as HTMLElement;
  const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
  const btnStepBack = document.getElementById('btn-step-back') as HTMLButtonElement;
  const btnStepFwd = document.getElementById('btn-step-fwd') as HTMLButtonElement;
  const depthSlider = document.getElementById('depth-slider') as HTMLInputElement;
  const depthReadout = document.getElementById('depth-readout') as HTMLElement;
  const speedSelect = document.getElementById('speed-select') as HTMLSelectElement;

  const btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
  const btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
  const btnFit = document.getElementById('btn-fit') as HTMLButtonElement;
  const btnApex = document.getElementById('btn-apex') as HTMLButtonElement;
  const btnCopyRows = document.getElementById('btn-copy-rows') as HTMLButtonElement;
  const btnSavePng = document.getElementById('btn-save-png') as HTMLButtonElement;

  const hoverHud = document.getElementById('hover-hud') as HTMLElement;
  const canvasLegend = document.getElementById('canvas-legend') as HTMLElement;
  const apexSummaryEl = document.getElementById('apex-summary') as HTMLElement;
  const cellInspectorEl = document.getElementById('cell-inspector') as HTMLElement;
  const histogramEl = document.getElementById('histogram-container') as HTMLElement;
  const liveStatusEl = document.getElementById('live-status') as HTMLElement;

  const guideDialog = document.getElementById('guide-dialog') as HTMLDialogElement;
  const btnOpenGuide = document.getElementById('btn-open-guide') as HTMLButtonElement;
  const btnThemeToggle = document.getElementById('btn-theme-toggle') as HTMLButtonElement;

  const editCellDialog = document.getElementById('edit-cell-dialog') as HTMLDialogElement;
  const editCellDesc = document.getElementById('edit-cell-desc') as HTMLElement;
  const editCellInput = document.getElementById('edit-cell-input') as HTMLInputElement;
  let editingCol: number | null = null;

  let triangle: DifferenceTriangle = buildDifferenceTriangle(
    state.startIndex,
    state.count,
    state.mode,
    state.overrides
  );

  let playTimer: number | null = null;

  function announce(msg: string): void {
    liveStatusEl.textContent = '';
    requestAnimationFrame(() => {
      liveStatusEl.textContent = msg;
    });
  }

  async function copyToClipboard(text: string, successMessage: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      announce(successMessage);
    } catch {
      announce('Clipboard copy unavailable in this browser context');
    }
  }

  // Renderers
  const triCanvas = new TriangleCanvasController(
    document.getElementById('triangle-canvas') as HTMLCanvasElement,
    {
      colorScheme: state.colorScheme,
      showCones: state.showCones,
      showNumbers: state.showNumbers,
      revealRow: state.revealRow,
      isDark: state.isDark,
    },
    {
      onHoverCell(cell) {
        state.hoveredCell = cell;
        updateHoverHud();
        updateInspector();
      },
      onSelectCell(cell) {
        state.selectedCell = cell;
        updateInspector();
        updateCharts();
      },
      onEditSeedCell(col) {
        openEditSeedDialog(col);
      },
    }
  );

  const apexChart = new ApexSweepChart(
    document.getElementById('apex-chart') as HTMLCanvasElement,
    {
      onSelectDepth(row) {
        stopPlayback();
        if (row > state.revealRow) {
          state.revealRow = row;
          syncDepthControls();
          triCanvas.setOptions({ revealRow: state.revealRow });
        }
        state.selectedCell = { row, col: 0 };
        triCanvas.setSelectedCell(state.selectedCell);
        triCanvas.focusCell(row, 0);
        updateInspector();
        updateCharts();
      },
    }
  );

  const decayChart = new RowDecayChart(
    document.getElementById('decay-chart') as HTMLCanvasElement
  );

  function stopPlayback(): void {
    if (playTimer !== null) {
      window.clearTimeout(playTimer);
      playTimer = null;
    }
    if (state.isPlaying) {
      state.isPlaying = false;
      btnPlay.textContent = '▶ Animate';
    }
  }

  function stepPlaybackTick(): void {
    if (!state.isPlaying) return;
    if (state.revealRow < triangle.n - 1) {
      // Scale step stride for large N so huge triangles animate smoothly in a few seconds
      const stride = triangle.n > 250 && state.playSpeedMs <= 85 ? Math.ceil(triangle.n / 80) : 1;
      state.revealRow = Math.min(triangle.n - 1, state.revealRow + stride);
      syncDepthControls();
      triCanvas.setOptions({ revealRow: state.revealRow });
      playTimer = window.setTimeout(stepPlaybackTick, state.playSpeedMs);
    } else {
      stopPlayback();
      announce(`Cascade complete. Final single apex number is ${triangle.apexLabel}`);
    }
  }

  function togglePlayback(): void {
    if (state.isPlaying) {
      stopPlayback();
      return;
    }
    if (state.revealRow >= triangle.n - 1) {
      state.revealRow = 0;
      syncDepthControls();
      triCanvas.setOptions({ revealRow: 0 });
    }
    state.isPlaying = true;
    btnPlay.textContent = '⏸ Pause';
    playTimer = window.setTimeout(stepPlaybackTick, state.playSpeedMs);
  }

  function syncDepthControls(): void {
    const maxR = Math.max(1, triangle.n - 1);
    depthSlider.max = String(maxR);
    depthSlider.value = String(state.revealRow);
    syncRangeSlider(depthSlider);
    depthReadout.textContent = `Δ${state.revealRow} / ${maxR}`;
  }

  function syncSequenceInputs(): void {
    const maxN = state.mode === 'absolute' ? MAX_COUNT_ABSOLUTE : MAX_COUNT_SIGNED;
    countSlider.max = String(maxN);
    countNumber.max = String(maxN);
    countSlider.value = String(state.count);
    countNumber.value = String(state.count);
    syncRangeSlider(countSlider);

    quickCountBtns.forEach((btn) => {
      const q = Number(btn.dataset.quickCount);
      btn.hidden = q > maxN;
      btn.setAttribute('aria-pressed', String(q === state.count));
    });

    const pVal = getNthPrime(state.startIndex);
    startSlider.value = String(Math.min(Number(startSlider.max), state.startIndex));
    syncRangeSlider(startSlider);
    startIndexNumber.value = String(state.startIndex);
    jumpPrimeInput.value = String(pVal);
    startPrimePill.innerHTML = `p<sub>${state.startIndex}</sub> = ${pVal.toLocaleString()}`;

    modeAbsBtn.setAttribute('aria-pressed', String(state.mode === 'absolute'));
    modeSignedBtn.setAttribute('aria-pressed', String(state.mode === 'signed'));
    modeHint.textContent =
      state.mode === 'absolute'
        ? 'Absolute gaps |b − a| (Gilbreath’s triangle). Starting from 2, every row is conjectured to begin with 1.'
        : 'Signed forward differences (b − a) with exact BigInt precision. Values oscillate and grow exponentially.';
  }

  function updateLegend(): void {
    const items = getLegendItems(state.mode, state.colorScheme, state.isDark);
    canvasLegend.innerHTML = items
      .map(
        (it) =>
          `<span class="legend-item"><span class="legend-swatch" style="background:${it.swatch}"></span>${it.label}</span>`
      )
      .join('');
  }

  function updateHoverHud(): void {
    const cell = state.hoveredCell ?? state.selectedCell;
    if (!cell || cell.row >= triangle.n || cell.col >= triangle.n - cell.row) {
      hoverHud.textContent =
        'Click any cell to trace lineage · Double-click any Row 0 prime to perturb';
      return;
    }

    const val = getCellBigInt(triangle, cell.row, cell.col);
    const valShort = formatCompactBigInt(val, 14);
    if (cell.row === 0) {
      const pIdx = triangle.startIndex + cell.col;
      const perturbed = triangle.perturbedColumns.has(cell.col);
      hoverHud.innerHTML = `Row 0 · <strong>p<sub>${pIdx}</sub> = ${valShort}</strong>${
        perturbed ? ' (modified)' : ''
      } · Double-click to edit`;
    } else {
      const parents = getParentCoords(cell.row, cell.col)!;
      const lv = formatCompactBigInt(getCellBigInt(triangle, parents[0].row, parents[0].col), 10);
      const rv = formatCompactBigInt(getCellBigInt(triangle, parents[1].row, parents[1].col), 10);
      const op = triangle.mode === 'absolute' ? `|${rv} − ${lv}|` : `${rv} − ${lv}`;
      const label = cell.row === triangle.n - 1 ? `APEX Δ${cell.row}` : `Δ${cell.row}[${cell.col}]`;
      hoverHud.innerHTML = `${label}: <strong>${op} = ${valShort}</strong>`;
    }
  }

  function updateInspector(): void {
    const activeCell = state.hoveredCell ?? state.selectedCell;
    const isPinned = state.hoveredCell === null && state.selectedCell !== null;
    renderCellInspector(cellInspectorEl, triangle, activeCell, isPinned, {
      onSelectCell(cell) {
        state.selectedCell = cell;
        triCanvas.setSelectedCell(cell);
        updateInspector();
        updateHoverHud();
        updateCharts();
      },
      onPerturbColumn(col, nextVal) {
        if (nextVal === triangle.originalPrimes[col]) {
          state.overrides.delete(col);
        } else {
          state.overrides.set(col, nextVal);
        }
        rebuildTriangle(false);
        announce(`Updated Row 0 column ${col} to ${nextVal}`);
      },
      onResetColumn(col) {
        state.overrides.delete(col);
        rebuildTriangle(false);
        announce(`Restored Row 0 column ${col} to original prime`);
      },
      onResetAllPerturbations() {
        state.overrides.clear();
        rebuildTriangle(false);
        announce('Restored all Row 0 values to true primes');
      },
      onResizeToCount(nextCount) {
        setCount(nextCount);
        announce(`Resized triangle to ${nextCount} primes`);
      },
      onCopyText(text, label) {
        void copyToClipboard(text, label);
      },
    });
  }

  function updateCharts(): void {
    const selRow =
      state.selectedCell && state.selectedCell.col === 0 && state.selectedCell.row >= 1
        ? state.selectedCell.row
        : null;
    apexChart.update(triangle, state.isDark, selRow);
    decayChart.update(triangle, state.isDark);
  }

  function updateUrlParams(): void {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('mode', state.mode);
      url.searchParams.set('start', String(state.startIndex));
      url.searchParams.set('n', String(state.count));
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore in sandboxed URL contexts
    }
  }

  function rebuildTriangle(refit: boolean, keepSelection = false): void {
    stopPlayback();
    triangle = buildDifferenceTriangle(
      state.startIndex,
      state.count,
      state.mode,
      state.overrides
    );
    state.count = triangle.n;
    state.revealRow = triangle.n - 1;

    if (!keepSelection || !state.selectedCell) {
      state.selectedCell = { row: triangle.n - 1, col: 0 };
    } else if (
      state.selectedCell.row >= triangle.n ||
      state.selectedCell.col >= triangle.n - state.selectedCell.row
    ) {
      state.selectedCell = { row: triangle.n - 1, col: 0 };
    }

    syncSequenceInputs();
    syncDepthControls();
    triCanvas.setOptions({ revealRow: state.revealRow });
    triCanvas.setSelectedCell(state.selectedCell);
    triCanvas.setTriangle(triangle, refit);

    renderApexSummary(apexSummaryEl, triangle);
    apexSummaryEl.querySelector('[data-action="copy-apex"]')?.addEventListener('click', () => {
      void copyToClipboard(triangle.apexLabel, 'Exact apex number copied');
    });

    renderHistogram(histogramEl, triangle);
    updateInspector();
    updateHoverHud();
    updateLegend();
    updateCharts();
    updateUrlParams();
  }

  function setCount(next: number): void {
    const maxN = state.mode === 'absolute' ? MAX_COUNT_ABSOLUTE : MAX_COUNT_SIGNED;
    const clamped = Math.max(2, Math.min(maxN, Math.floor(next)));
    if (clamped === state.count) return;
    state.count = clamped;
    rebuildTriangle(true);
  }

  function setStartIndex(nextIdx: number): void {
    const clamped = Math.max(1, Math.min(10000, Math.floor(nextIdx)));
    if (clamped === state.startIndex) return;
    state.startIndex = clamped;
    state.overrides.clear();
    rebuildTriangle(true);
  }

  function applyPreset(preset: ExplorerPreset): void {
    state.mode = preset.mode;
    state.startIndex = preset.startIndex;
    state.count = preset.count;
    state.overrides.clear();
    if (preset.overrides) {
      for (const [k, v] of Object.entries(preset.overrides)) {
        state.overrides.set(Number(k), v);
      }
    }
    rebuildTriangle(true);
    announce(`Loaded preset ${preset.label}. Final apex number is ${triangle.apexLabel}`);
  }

  function openEditSeedDialog(col: number): void {
    editingCol = col;
    const orig = triangle.originalPrimes[col];
    const cur = triangle.seedValues[col];
    const pIdx = triangle.startIndex + col;
    editCellDesc.textContent = `Original prime at slot p${pIdx} is ${orig}. Enter any integer to test how modifying this single value cascades down through every difference layer to the final Apex number.`;
    editCellInput.value = String(cur);
    editCellDialog.returnValue = '';
    editCellDialog.showModal();
  }

  // Render Preset Cards
  presetsContainer.innerHTML = EXPLORER_PRESETS.map(
    (p) => `
      <button type="button" class="preset-btn" data-preset-id="${p.id}" title="${p.shortDesc}">
        <span class="preset-name">${p.label}</span>
        <span class="preset-meta">${p.mode === 'signed' ? 'Signed' : 'Abs'} · N=${p.count}</span>
      </button>
    `
  ).join('');

  presetsContainer.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-preset-id]');
    if (!btn) return;
    const preset = EXPLORER_PRESETS.find((p) => p.id === btn.dataset.presetId);
    if (preset) applyPreset(preset);
  });

  // Event Listeners — Mode
  modeAbsBtn.addEventListener('click', () => {
    if (state.mode === 'absolute') return;
    state.mode = 'absolute';
    rebuildTriangle(false, true);
  });

  modeSignedBtn.addEventListener('click', () => {
    if (state.mode === 'signed') return;
    state.mode = 'signed';
    if (state.count > MAX_COUNT_SIGNED) {
      state.count = MAX_COUNT_SIGNED;
    }
    rebuildTriangle(state.count === MAX_COUNT_SIGNED, true);
  });

  // Event Listeners — Count & Start Prime
  countSlider.addEventListener('input', () => {
    setCount(Number(countSlider.value));
  });

  countNumber.addEventListener('change', () => {
    const val = parseInt(countNumber.value, 10);
    if (Number.isFinite(val)) setCount(val);
    else countNumber.value = String(state.count);
  });

  quickCountBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setCount(Number(btn.dataset.quickCount));
    });
  });

  startSlider.addEventListener('input', () => {
    setStartIndex(Number(startSlider.value));
  });

  startIndexNumber.addEventListener('change', () => {
    const val = parseInt(startIndexNumber.value, 10);
    if (Number.isFinite(val)) setStartIndex(val);
    else startIndexNumber.value = String(state.startIndex);
  });

  jumpPrimeInput.addEventListener('change', () => {
    const val = parseInt(jumpPrimeInput.value, 10);
    if (Number.isFinite(val) && val >= 2) {
      const idx = findPrimeIndexAtOrAbove(val);
      setStartIndex(idx);
    } else {
      jumpPrimeInput.value = String(getNthPrime(state.startIndex));
    }
  });

  // Color & Overlays
  colorSchemeSelect.addEventListener('change', () => {
    state.colorScheme = colorSchemeSelect.value as ColorSchemeMode;
    triCanvas.setOptions({ colorScheme: state.colorScheme });
    updateLegend();
  });

  numbersModeSelect.addEventListener('change', () => {
    state.showNumbers = numbersModeSelect.value as NumberDisplayMode;
    triCanvas.setOptions({ showNumbers: state.showNumbers });
  });

  toggleCones.addEventListener('change', () => {
    state.showCones = toggleCones.checked;
    triCanvas.setOptions({ showCones: state.showCones });
  });

  // Playback & Depth Controls
  btnPlay.addEventListener('click', togglePlayback);

  btnStepBack.addEventListener('click', () => {
    stopPlayback();
    if (state.revealRow > 0) {
      state.revealRow--;
      syncDepthControls();
      triCanvas.setOptions({ revealRow: state.revealRow });
    }
  });

  btnStepFwd.addEventListener('click', () => {
    stopPlayback();
    if (state.revealRow < triangle.n - 1) {
      state.revealRow++;
      syncDepthControls();
      triCanvas.setOptions({ revealRow: state.revealRow });
    }
  });

  depthSlider.addEventListener('input', () => {
    stopPlayback();
    state.revealRow = Number(depthSlider.value);
    syncDepthControls();
    triCanvas.setOptions({ revealRow: state.revealRow });
  });

  speedSelect.addEventListener('change', () => {
    state.playSpeedMs = Number(speedSelect.value);
  });

  // Viewport Controls
  btnZoomIn.addEventListener('click', () => triCanvas.zoomBy(1.28));
  btnZoomOut.addEventListener('click', () => triCanvas.zoomBy(1 / 1.28));
  btnFit.addEventListener('click', () => triCanvas.fitToView());
  btnApex.addEventListener('click', () => {
    stopPlayback();
    state.revealRow = triangle.n - 1;
    syncDepthControls();
    state.selectedCell = { row: triangle.n - 1, col: 0 };
    triCanvas.setOptions({ revealRow: state.revealRow });
    triCanvas.setSelectedCell(state.selectedCell);
    triCanvas.focusApex();
    updateInspector();
    updateHoverHud();
    updateCharts();
  });

  // Export CSV / PNG
  btnCopyRows.addEventListener('click', () => {
    const maxExportRows = Math.min(triangle.n, 120);
    const lines: string[] = [];
    for (let r = 0; r < maxExportRows; r++) {
      const len = triangle.n - r;
      const rowOffset = cellIndex(triangle.n, r, 0);
      const vals: string[] = [];
      for (let c = 0; c < len; c++) {
        if (triangle.absData) {
          vals.push(String(triangle.absData[rowOffset + c]));
        } else {
          vals.push((triangle.signedData as bigint[])[rowOffset + c].toString());
        }
      }
      lines.push(vals.join(','));
    }
    if (triangle.n > maxExportRows) {
      lines.push(`... (${triangle.n - maxExportRows} more rows down to apex ${triangle.apexLabel})`);
    }
    void copyToClipboard(lines.join('\n'), `Copied ${maxExportRows} difference rows as CSV`);
  });

  btnSavePng.addEventListener('click', () => {
    const dataUrl = triCanvas.exportPNG();
    const link = document.createElement('a');
    link.download = `primeplotter-${state.mode}-p${state.startIndex}-n${state.count}.png`;
    link.href = dataUrl;
    link.click();
    announce('Saved triangle PNG snapshot');
  });

  // Dialogs
  btnOpenGuide.addEventListener('click', () => {
    guideDialog.returnValue = '';
    guideDialog.showModal();
  });

  guideDialog.addEventListener('close', () => {
    guideDialog.returnValue = '';
  });

  editCellDialog.addEventListener('close', () => {
    const action = editCellDialog.returnValue;
    editCellDialog.returnValue = '';
    if (editingCol === null) return;
    const col = editingCol;
    editingCol = null;

    if (action === 'reset') {
      state.overrides.delete(col);
      rebuildTriangle(false, true);
      announce(`Restored prime at column ${col}`);
    } else if (action === 'apply') {
      const parsed = parseInt(editCellInput.value, 10);
      if (Number.isFinite(parsed)) {
        if (parsed === triangle.originalPrimes[col]) {
          state.overrides.delete(col);
        } else {
          state.overrides.set(col, parsed);
        }
        rebuildTriangle(false, true);
        announce(`Set Row 0 column ${col} to ${parsed}. Apex is now ${triangle.apexLabel}`);
      }
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (guideDialog.open || editCellDialog.open) return;
    const activeEl = document.activeElement;
    if (
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement
    ) {
      return;
    }

    if (e.key === ' ') {
      // Avoid hijacking Space when focused on a button
      if (activeEl instanceof HTMLButtonElement) return;
      e.preventDefault();
      togglePlayback();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      triCanvas.fitToView();
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      btnApex.click();
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      triCanvas.zoomBy(1.25);
    } else if (e.key === '-') {
      e.preventDefault();
      triCanvas.zoomBy(1 / 1.25);
    } else if (e.key === 'Escape') {
      state.selectedCell = null;
      triCanvas.setSelectedCell(null);
      updateInspector();
      updateHoverHud();
      updateCharts();
    } else if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight'
    ) {
      // Do not interfere when navigating inside the toolbar
      if (activeEl && canvasToolbar.contains(activeEl)) return;
      e.preventDefault();
      const cur = state.selectedCell ?? { row: triangle.n - 1, col: 0 };
      let nextRow = cur.row;
      let nextCol = cur.col;
      const maxR = Math.min(triangle.n - 1, state.revealRow);

      if (e.key === 'ArrowUp' && nextRow > 0) {
        nextRow--;
      } else if (e.key === 'ArrowDown' && nextRow < maxR) {
        nextRow++;
        nextCol = Math.min(nextCol, triangle.n - 1 - nextRow);
      } else if (e.key === 'ArrowLeft' && nextCol > 0) {
        nextCol--;
      } else if (e.key === 'ArrowRight' && nextCol < triangle.n - 1 - nextRow) {
        nextCol++;
      }

      state.selectedCell = { row: nextRow, col: nextCol };
      triCanvas.setSelectedCell(state.selectedCell);
      updateInspector();
      updateHoverHud();
      updateCharts();
    }
  });

  // Theme & Modern Web Guidance UI initializers
  initColorSchemeController(btnThemeToggle, (isDark) => {
    state.isDark = isDark;
    triCanvas.setOptions({ isDark });
    updateLegend();
    updateCharts();
  });
  initAllRangeSliders();
  initToolbarFocusgroupFallback(canvasToolbar);
  initDialogLightDismissFallback();

  // Initial Build & Paint
  rebuildTriangle(true);
}

main();
