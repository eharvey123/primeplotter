import {
  cellIndex,
  formatCompactBigInt,
  getCellBigInt,
  getParentCoords,
  isAncestorCell,
  isDescendantCell,
  type CellCoord,
  type DifferenceTriangle,
} from '../math/triangle';
import {
  getCanvasTheme,
  getDiffCellColor,
  getDiffCellRgb,
  type ColorSchemeMode,
} from './palette';

export type NumberDisplayMode = 'auto' | 'always' | 'off';

export interface TriangleViewOptions {
  colorScheme: ColorSchemeMode;
  showCones: boolean;
  showNumbers: NumberDisplayMode;
  revealRow: number; // 0 .. n-1
  isDark: boolean;
}

export interface TriangleCanvasCallbacks {
  onHoverCell: (cell: CellCoord | null) => void;
  onSelectCell: (cell: CellCoord | null) => void;
  onEditSeedCell: (col: number) => void;
  onViewportChange?: (zoomPercent: number) => void;
}

const UNIT_X = 1.0;
const UNIT_Y = 0.9;
const ROW0_GAP = 0.22;

/**
 * World-space center of cell (row, col).
 */
function cellWorldCenter(row: number, col: number): { x: number; y: number } {
  const x = (col + row * 0.5) * UNIT_X;
  const y = row === 0 ? 0 : row * UNIT_Y + ROW0_GAP;
  return { x, y };
}

export class TriangleCanvasController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: TriangleCanvasCallbacks;

  private tri: DifferenceTriangle | null = null;
  private options: TriangleViewOptions;

  // Camera: world (x, y) -> screen (x * scale + offsetX, y * scale + offsetY)
  private scale = 42;
  private offsetX = 0;
  private offsetY = 0;
  private cssWidth = 800;
  private cssHeight = 600;
  private dpr = 1;

  private selectedCell: CellCoord | null = null;
  private hoveredCell: CellCoord | null = null;

  // Pointer drag state
  private isDragging = false;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragOriginOffsetX = 0;
  private dragOriginOffsetY = 0;
  private activePointerId: number | null = null;

  // Offscreen macro raster cache for huge N zoomed out (cellPx < 5)
  private macroCanvas: HTMLCanvasElement | null = null;
  private macroKey = '';

  private rafPending = false;
  private resizeObserver: ResizeObserver;

  constructor(
    canvas: HTMLCanvasElement,
    initialOptions: TriangleViewOptions,
    callbacks: TriangleCanvasCallbacks
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context.');
    }
    this.ctx = context;
    this.options = { ...initialOptions };
    this.callbacks = callbacks;

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
    this.bindEvents();
  }

  public setTriangle(tri: DifferenceTriangle, refit = true): void {
    this.tri = tri;
    this.macroKey = '';
    if (this.selectedCell) {
      if (
        this.selectedCell.row >= tri.n ||
        this.selectedCell.col >= tri.n - this.selectedCell.row
      ) {
        this.selectedCell = { row: tri.n - 1, col: 0 };
      }
    }
    if (refit) {
      this.fitToView();
    } else {
      this.requestRender();
    }
  }

  public setOptions(partial: Partial<TriangleViewOptions>): void {
    const prevScheme = this.options.colorScheme;
    const prevDark = this.options.isDark;
    const prevReveal = this.options.revealRow;
    this.options = { ...this.options, ...partial };
    if (
      prevScheme !== this.options.colorScheme ||
      prevDark !== this.options.isDark ||
      prevReveal !== this.options.revealRow
    ) {
      this.macroKey = '';
    }
    this.requestRender();
  }

  public setSelectedCell(cell: CellCoord | null): void {
    this.selectedCell = cell;
    this.requestRender();
  }

  public getSelectedCell(): CellCoord | null {
    return this.selectedCell;
  }

  public fitToView(): void {
    if (!this.tri) return;
    const n = this.tri.n;
    const worldW = Math.max(1, n) * UNIT_X + 1.4;
    const worldH = Math.max(1, n - 1) * UNIT_Y + ROW0_GAP + 2.4;

    const padX = Math.max(36, this.cssWidth * 0.06);
    const padTop = Math.max(42, this.cssHeight * 0.07);
    const padBottom = Math.max(70, this.cssHeight * 0.11);

    const availW = Math.max(120, this.cssWidth - padX * 2);
    const availH = Math.max(120, this.cssHeight - padTop - padBottom);

    const fitScale = Math.min(availW / worldW, availH / worldH);
    this.scale = Math.max(0.75, Math.min(82, fitScale));

    const triCenterX = ((n - 1) * 0.5) * UNIT_X;
    const triMinY = -0.5;
    const triMaxY = (n - 1) * UNIT_Y + ROW0_GAP + 0.5;
    const triCenterY = (triMinY + triMaxY) * 0.5;

    this.offsetX = this.cssWidth * 0.5 - triCenterX * this.scale;
    this.offsetY = padTop + availH * 0.5 - triCenterY * this.scale;

    this.emitZoom();
    this.requestRender();
  }

  public focusCell(row: number, col: number, targetScale?: number): void {
    if (!this.tri) return;
    const { x, y } = cellWorldCenter(row, col);
    if (targetScale !== undefined) {
      this.scale = Math.max(0.75, Math.min(140, targetScale));
    } else if (this.scale < 36) {
      this.scale = 48;
    }
    this.offsetX = this.cssWidth * 0.5 - x * this.scale;
    this.offsetY = this.cssHeight * 0.48 - y * this.scale;
    this.emitZoom();
    this.requestRender();
  }

  public focusApex(): void {
    if (!this.tri) return;
    const apexRow = this.tri.n - 1;
    this.focusCell(apexRow, 0, Math.max(this.scale, 52));
  }

  public zoomBy(factor: number, anchorX?: number, anchorY?: number): void {
    const cx = anchorX ?? this.cssWidth * 0.5;
    const cy = anchorY ?? this.cssHeight * 0.5;
    const prevScale = this.scale;
    const nextScale = Math.max(0.6, Math.min(150, prevScale * factor));
    if (nextScale === prevScale) return;

    const wx = (cx - this.offsetX) / prevScale;
    const wy = (cy - this.offsetY) / prevScale;
    this.scale = nextScale;
    this.offsetX = cx - wx * nextScale;
    this.offsetY = cy - wy * nextScale;

    this.emitZoom();
    this.requestRender();
  }

  public exportPNG(): string {
    // Force synchronous render before capture
    this.render();
    return this.canvas.toDataURL('image/png');
  }

  public destroy(): void {
    this.resizeObserver.disconnect();
  }

  private emitZoom(): void {
    if (this.callbacks.onViewportChange) {
      this.callbacks.onViewportChange(Math.round((this.scale / 40) * 100));
    }
  }

  private handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.cssWidth = rect.width;
    this.cssHeight = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssWidth * this.dpr);
    this.canvas.height = Math.round(this.cssHeight * this.dpr);
    if (this.tri) {
      this.fitToView();
    } else {
      this.requestRender();
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.activePointerId = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.dragMoved = false;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragOriginOffsetX = this.offsetX;
      this.dragOriginOffsetY = this.offsetY;
      this.canvas.style.cursor = 'grabbing';
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.isDragging && e.pointerId === this.activePointerId) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          this.dragMoved = true;
        }
        this.offsetX = this.dragOriginOffsetX + dx;
        this.offsetY = this.dragOriginOffsetY + dy;
        this.requestRender();
        return;
      }

      const hit = this.hitTest(sx, sy);
      const changed =
        hit?.row !== this.hoveredCell?.row || hit?.col !== this.hoveredCell?.col;
      if (changed) {
        this.hoveredCell = hit;
        this.canvas.style.cursor = hit ? 'pointer' : 'grab';
        this.callbacks.onHoverCell(hit);
        this.requestRender();
      }
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.isDragging || e.pointerId !== this.activePointerId) return;
      this.isDragging = false;
      this.activePointerId = null;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already released
      }

      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = this.hitTest(sx, sy);
      this.canvas.style.cursor = hit ? 'pointer' : 'grab';

      if (!this.dragMoved) {
        this.selectedCell = hit;
        this.callbacks.onSelectCell(hit);
        this.requestRender();
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('pointerleave', () => {
      if (!this.isDragging && this.hoveredCell !== null) {
        this.hoveredCell = null;
        this.callbacks.onHoverCell(null);
        this.requestRender();
      }
    });

    this.canvas.addEventListener('dblclick', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = this.hitTest(sx, sy);
      if (hit && hit.row === 0) {
        this.callbacks.onEditSeedCell(hit.col);
      } else if (hit) {
        this.focusCell(hit.row, hit.col, Math.max(this.scale * 1.8, 46));
      } else {
        this.fitToView();
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        this.zoomBy(factor, sx, sy);
      },
      { passive: false }
    );
  }

  private hitTest(sx: number, sy: number): CellCoord | null {
    if (!this.tri) return null;
    const n = this.tri.n;
    const maxRow = Math.min(n - 1, this.options.revealRow);

    const wx = (sx - this.offsetX) / this.scale;
    const wy = (sy - this.offsetY) / this.scale;

    let row: number;
    if (wy < 0.5 + ROW0_GAP * 0.5) {
      if (wy < -0.55) return null;
      row = 0;
    } else {
      row = Math.round((wy - ROW0_GAP) / UNIT_Y);
    }

    if (row < 0 || row > maxRow) return null;

    const col = Math.round(wx / UNIT_X - row * 0.5);
    if (col < 0 || col >= n - row) return null;

    // Verify pointer is within reasonable tile bounds
    const center = cellWorldCenter(row, col);
    if (Math.abs(wx - center.x) > 0.54 || Math.abs(wy - center.y) > 0.52) {
      return null;
    }

    return { row, col };
  }

  private requestRender(): void {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.render();
    });
  }

  private ensureMacroCache(tri: DifferenceTriangle, isDark: boolean): HTMLCanvasElement {
    const maxRow = Math.min(tri.n - 1, this.options.revealRow);
    const key = `${tri.n}:${tri.startIndex}:${tri.mode}:${this.options.colorScheme}:${isDark}:${maxRow}:${tri.perturbedColumns.size}`;
    if (this.macroCanvas && this.macroKey === key) {
      return this.macroCanvas;
    }

    const n = tri.n;
    // Double-width grid (2*n pixels wide, n pixels tall) so each row shifts cleanly by 1 half-unit!
    const w = n * 2;
    const h = n;
    if (!this.macroCanvas) {
      this.macroCanvas = document.createElement('canvas');
    }
    this.macroCanvas.width = w;
    this.macroCanvas.height = h;
    const mctx = this.macroCanvas.getContext('2d')!;
    const img = mctx.createImageData(w, h);
    const data = img.data;

    const row0Rgb: [number, number, number] = isDark ? [148, 163, 184] : [71, 85, 105];
    const row0PerturbRgb: [number, number, number] = [245, 158, 11];

    // Row 0
    for (let c = 0; c < n; c++) {
      const rgb = tri.perturbedColumns.has(c) ? row0PerturbRgb : row0Rgb;
      const px = c * 2;
      for (let dx = 0; dx < 2; dx++) {
        const off = (px + dx) * 4;
        data[off] = rgb[0];
        data[off + 1] = rgb[1];
        data[off + 2] = rgb[2];
        data[off + 3] = 255;
      }
    }

    // Difference rows 1 .. maxRow
    const absData = tri.absData;
    const signedData = tri.signedData as bigint[] | null;
    const slogData = tri.signedLogData;

    for (let r = 1; r <= maxRow; r++) {
      const len = n - r;
      const rowOff = cellIndex(n, r, 0);
      const yBase = r * w;
      for (let c = 0; c < len; c++) {
        const idx = rowOff + c;
        let numVal: number;
        let isZero: boolean;
        let isOdd: boolean;

        if (absData) {
          numVal = absData[idx];
          isZero = numVal === 0;
          isOdd = (numVal & 1) === 1;
        } else {
          const bv = signedData![idx];
          isZero = bv === 0n;
          isOdd = (bv & 1n) !== 0n;
          numVal = bv === 1n ? 1 : bv === -1n ? -1 : 2;
        }

        const rgb = getDiffCellRgb(
          numVal,
          slogData[idx],
          isZero,
          isOdd,
          tri.mode,
          this.options.colorScheme,
          tri.maxDiffLog,
          isDark
        );

        const px = c * 2 + r;
        for (let dx = 0; dx < 2; dx++) {
          const off = (yBase + px + dx) * 4;
          data[off] = rgb[0];
          data[off + 1] = rgb[1];
          data[off + 2] = rgb[2];
          data[off + 3] = 255;
        }
      }
    }

    mctx.putImageData(img, 0, 0);
    this.macroKey = key;
    return this.macroCanvas;
  }

  private render(): void {
    const ctx = this.ctx;
    const theme = getCanvasTheme(this.options.isDark);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Clear canvas with theme background
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    const tri = this.tri;
    if (!tri) {
      ctx.restore();
      return;
    }

    const n = tri.n;
    const maxRow = Math.min(n - 1, this.options.revealRow);
    const activeCell = this.hoveredCell ?? this.selectedCell;
    const useCones = this.options.showCones && activeCell !== null;
    const cellPx = this.scale * UNIT_X;

    // Subtle background radial vignette for depth
    const grad = ctx.createRadialGradient(
      this.cssWidth * 0.5,
      this.cssHeight * 0.45,
      20,
      this.cssWidth * 0.5,
      this.cssHeight * 0.45,
      Math.max(this.cssWidth, this.cssHeight) * 0.72
    );
    grad.addColorStop(
      0,
      this.options.isDark ? 'rgba(56, 189, 248, 0.04)' : 'rgba(2, 132, 199, 0.035)'
    );
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // 1. Draw the pyramid cells: macro raster when zoomed far out, vector tiles otherwise
    if (cellPx < 5.5) {
      this.drawMacroPyramid(ctx, tri, maxRow, theme, activeCell, useCones);
    } else {
      this.drawVectorPyramid(ctx, tri, maxRow, theme, activeCell, useCones, cellPx);
    }

    // 2. Draw row depth labels along the left slope when zoomed enough
    if (cellPx >= 15) {
      this.drawSlopeLabels(ctx, tri, maxRow, theme, cellPx);
    }

    // 3. Draw parent connector arrows for hovered or selected cell
    if (activeCell && activeCell.row > 0 && activeCell.row <= maxRow) {
      this.drawParentLinks(ctx, activeCell, theme, cellPx);
    }

    // 4. Draw selection and hover rings
    if (this.selectedCell && this.selectedCell.row <= maxRow) {
      this.drawCellOutline(ctx, this.selectedCell, theme.selectionRing, cellPx, 2.5);
    }
    if (
      this.hoveredCell &&
      this.hoveredCell.row <= maxRow &&
      (this.hoveredCell.row !== this.selectedCell?.row ||
        this.hoveredCell.col !== this.selectedCell?.col)
    ) {
      this.drawCellOutline(ctx, this.hoveredCell, theme.hoverRing, cellPx, 2);
    }

    // 5. Draw Apex callout badge beneath the final single cell (n-1, 0) when revealed
    if (maxRow === n - 1) {
      this.drawApexCallout(ctx, tri, theme, cellPx);
    } else {
      this.drawFrontierBanner(ctx, tri, maxRow, theme);
    }

    ctx.restore();
  }

  private drawMacroPyramid(
    ctx: CanvasRenderingContext2D,
    tri: DifferenceTriangle,
    maxRow: number,
    theme: ReturnType<typeof getCanvasTheme>,
    activeCell: CellCoord | null,
    useCones: boolean
  ): void {
    const n = tri.n;
    const macro = this.ensureMacroCache(tri, theme.isDark);

    const x0 = this.offsetX - 0.5 * this.scale * UNIT_X;
    const drawW = n * UNIT_X * this.scale;
    const rowH = UNIT_Y * this.scale;
    const y0Row0 = this.offsetY - 0.5 * rowH;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    // Row 0 slice (exact alignment with cellWorldCenter(0, c).y = 0)
    ctx.drawImage(macro, 0, 0, n * 2, 1, x0, y0Row0, drawW, rowH);
    // Difference rows 1 .. n-1 slice (exact alignment with cellWorldCenter(r, c).y = r * UNIT_Y + ROW0_GAP)
    if (n > 1) {
      const y0Diff = this.offsetY + (ROW0_GAP + 0.5 * UNIT_Y) * this.scale;
      ctx.drawImage(macro, 0, 1, n * 2, n - 1, x0, y0Diff, drawW, (n - 1) * rowH);
    }
    ctx.restore();

    // Draw crisp translucent ancestor & descendant cones over macro view
    if (useCones && activeCell && activeCell.row <= maxRow) {
      const target = cellWorldCenter(activeCell.row, activeCell.col);
      const tx = target.x * this.scale + this.offsetX;
      const ty = target.y * this.scale + this.offsetY;

      // Ancestor triangle up to Row 0
      if (activeCell.row > 0) {
        const leftTop = cellWorldCenter(0, activeCell.col);
        const rightTop = cellWorldCenter(0, activeCell.col + activeCell.row);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(leftTop.x * this.scale + this.offsetX, leftTop.y * this.scale + this.offsetY);
        ctx.lineTo(rightTop.x * this.scale + this.offsetX, rightTop.y * this.scale + this.offsetY);
        ctx.closePath();
        ctx.fillStyle = theme.ancestorGlow;
        ctx.fill();
        ctx.strokeStyle = theme.isDark ? 'rgba(56, 189, 248, 0.85)' : 'rgba(2, 132, 199, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      // Descendant funnel down to maxRow
      if (activeCell.row < maxRow) {
        const dr = maxRow - activeCell.row;
        const leftCol = Math.max(0, activeCell.col - dr);
        const rightCol = Math.min(n - 1 - maxRow, activeCell.col);
        const bLeft = cellWorldCenter(maxRow, leftCol);
        const bRight = cellWorldCenter(maxRow, rightCol);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(bLeft.x * this.scale + this.offsetX, bLeft.y * this.scale + this.offsetY);
        ctx.lineTo(bRight.x * this.scale + this.offsetX, bRight.y * this.scale + this.offsetY);
        ctx.closePath();
        ctx.fillStyle = theme.descendantGlow;
        ctx.fill();
        ctx.strokeStyle = theme.isDark ? 'rgba(245, 158, 11, 0.7)' : 'rgba(217, 119, 6, 0.7)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawVectorPyramid(
    ctx: CanvasRenderingContext2D,
    tri: DifferenceTriangle,
    maxRow: number,
    theme: ReturnType<typeof getCanvasTheme>,
    activeCell: CellCoord | null,
    useCones: boolean,
    cellPx: number
  ): void {
    const n = tri.n;
    const gap = cellPx >= 20 ? Math.min(4, cellPx * 0.1) : cellPx >= 10 ? 1.5 : 0.6;
    const tileW = Math.max(1, cellPx - gap);
    const tileH = Math.max(1, this.scale * UNIT_Y - gap);
    const radius = cellPx >= 18 ? Math.min(9, tileW * 0.22) : cellPx >= 9 ? 2.5 : 0;

    const showText =
      this.options.showNumbers === 'always'
        ? cellPx >= 14
        : this.options.showNumbers === 'auto'
          ? cellPx >= 22
          : false;

    const showPrimeIndex = cellPx >= 42;

    // Compute visible world bounds for viewport culling
    const minWorldX = -this.offsetX / this.scale - 1.5;
    const maxWorldX = (this.cssWidth - this.offsetX) / this.scale + 1.5;
    const minWorldY = -this.offsetY / this.scale - 1.5;
    const maxWorldY = (this.cssHeight - this.offsetY) / this.scale + 1.5;

    const minRow = Math.max(0, Math.floor((minWorldY - ROW0_GAP) / UNIT_Y));
    const visMaxRow = Math.min(maxRow, Math.ceil((maxWorldY - ROW0_GAP) / UNIT_Y));

    // Draw subtle divider bar between Row 0 (Primes) and Row 1 (Differences)
    if (minRow === 0 && maxRow >= 1) {
      const divY = (0.5 * UNIT_Y + ROW0_GAP * 0.5) * this.scale + this.offsetY;
      const leftX = (0 - 0.5) * UNIT_X * this.scale + this.offsetX;
      const rightX = (n - 0.5) * UNIT_X * this.scale + this.offsetX;
      ctx.save();
      ctx.strokeStyle = theme.gridLine;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(leftX, divY);
      ctx.lineTo(rightX, divY);
      ctx.stroke();
      ctx.restore();
    }

    const baseFontSize = Math.max(9, Math.min(18, tileW * 0.36));
    const absData = tri.absData;
    const signedData = tri.signedData as bigint[] | null;
    const slogData = tri.signedLogData;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let r = minRow; r <= visMaxRow; r++) {
      const rowLen = n - r;
      const minCol = Math.max(0, Math.floor(minWorldX / UNIT_X - r * 0.5));
      const maxCol = Math.min(rowLen - 1, Math.ceil(maxWorldX / UNIT_X - r * 0.5));
      if (minCol > maxCol) continue;

      const rowOff = cellIndex(n, r, 0);
      const isFrontier = maxRow < n - 1 && r === maxRow;

      for (let c = minCol; c <= maxCol; c++) {
        const { x: wx, y: wy } = cellWorldCenter(r, c);
        const sx = wx * this.scale + this.offsetX;
        const sy = wy * this.scale + this.offsetY;
        const left = sx - tileW * 0.5;
        const top = sy - tileH * 0.5;

        let alpha = 1;
        if (useCones && activeCell) {
          const inAnc = isAncestorCell(activeCell.row, activeCell.col, r, c);
          const inDesc = isDescendantCell(n, activeCell.row, activeCell.col, r, c);
          if (!inAnc && !inDesc) {
            alpha = theme.dimAlpha;
          }
        }

        ctx.globalAlpha = alpha;

        if (r === 0) {
          const perturbed = tri.perturbedColumns.has(c);
          const fill = perturbed ? theme.row0PerturbedFill : theme.row0Fill;
          const border = perturbed ? theme.row0PerturbedBorder : theme.row0Border;

          this.fillRoundedRect(ctx, left, top, tileW, tileH, radius, fill, border, perturbed ? 1.8 : 1);

          if (showText) {
            const label = String(tri.seedValues[c]);
            ctx.fillStyle = theme.row0Text;
            const fs = this.fitFontSize(label, tileW * 0.84, baseFontSize);
            ctx.font = `600 ${fs}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
            ctx.fillText(label, sx, showPrimeIndex ? sy + tileH * 0.1 : sy);

            if (showPrimeIndex) {
              ctx.fillStyle = perturbed ? theme.row0PerturbedBorder : theme.labelMuted;
              const idxFs = Math.max(8, Math.min(10.5, tileW * 0.19));
              ctx.font = `500 ${idxFs}px system-ui, -apple-system, sans-serif`;
              ctx.fillText(
                perturbed ? `p${tri.startIndex + c}*` : `p${tri.startIndex + c}`,
                sx,
                top + tileH * 0.22
              );
            }
          }
        } else {
          const idx = rowOff + c;
          let numVal: number;
          let isZero: boolean;
          let isOdd: boolean;
          let label = '';

          if (absData) {
            numVal = absData[idx];
            isZero = numVal === 0;
            isOdd = (numVal & 1) === 1;
            if (showText) label = String(numVal);
          } else {
            const bv = signedData![idx];
            isZero = bv === 0n;
            isOdd = (bv & 1n) !== 0n;
            numVal = bv === 1n ? 1 : bv === -1n ? -1 : 2;
            if (showText) label = formatCompactBigInt(bv, tileW >= 48 ? 7 : 5);
          }

          const color = getDiffCellColor(
            numVal,
            slogData[idx],
            isZero,
            isOdd,
            tri.mode,
            this.options.colorScheme,
            tri.maxDiffLog,
            theme.isDark
          );

          const isApex = r === n - 1 && c === 0;
          const stroke = isApex
            ? theme.apexGlow
            : isFrontier
              ? theme.parentLine
              : cellPx >= 12
                ? color.border
                : '';

          this.fillRoundedRect(
            ctx,
            left,
            top,
            tileW,
            tileH,
            radius,
            color.fill,
            stroke,
            isApex ? 2.4 : isFrontier ? 1.5 : 1
          );

          if (showText) {
            ctx.fillStyle = color.text;
            const fs = this.fitFontSize(label, tileW * 0.86, baseFontSize);
            ctx.font = `${isApex || (c === 0 && numVal === 1) ? 700 : 600} ${fs}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
            ctx.fillText(label, sx, sy + 0.5);
          }
        }
      }
    }

    ctx.globalAlpha = 1;
  }

  private drawSlopeLabels(
    ctx: CanvasRenderingContext2D,
    tri: DifferenceTriangle,
    maxRow: number,
    theme: ReturnType<typeof getCanvasTheme>,
    cellPx: number
  ): void {
    const step = cellPx >= 26 ? 1 : cellPx >= 18 ? 2 : 5;
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const fs = Math.max(9.5, Math.min(12, cellPx * 0.28));
    ctx.font = `600 ${fs}px "JetBrains Mono", ui-monospace, monospace`;

    for (let r = 0; r <= maxRow; r++) {
      if (r !== 0 && r !== maxRow && r % step !== 0) continue;
      const { x: wx, y: wy } = cellWorldCenter(r, 0);
      const sx = (wx - 0.68) * this.scale + this.offsetX;
      const sy = wy * this.scale + this.offsetY;
      if (sy < -20 || sy > this.cssHeight + 20) continue;

      ctx.fillStyle = r === 0 || r === tri.n - 1 ? theme.labelStrong : theme.labelMuted;
      const txt = r === 0 ? 'Primes' : r === tri.n - 1 ? `Δ${r} · Apex` : `Δ${r}`;
      ctx.fillText(txt, sx, sy);
    }
    ctx.restore();
  }

  private drawParentLinks(
    ctx: CanvasRenderingContext2D,
    cell: CellCoord,
    theme: ReturnType<typeof getCanvasTheme>,
    cellPx: number
  ): void {
    const parents = getParentCoords(cell.row, cell.col);
    if (!parents) return;
    const childPos = cellWorldCenter(cell.row, cell.col);
    const cx = childPos.x * this.scale + this.offsetX;
    const cy = childPos.y * this.scale + this.offsetY;

    ctx.save();
    ctx.strokeStyle = theme.parentLine;
    ctx.lineWidth = Math.max(1.5, Math.min(2.6, cellPx * 0.06));
    ctx.lineCap = 'round';

    for (const p of parents) {
      const pPos = cellWorldCenter(p.row, p.col);
      const px = pPos.x * this.scale + this.offsetX;
      const py = pPos.y * this.scale + this.offsetY;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(cx, cy);
      ctx.stroke();

      if (cellPx >= 10) {
        this.drawCellOutline(ctx, p, theme.parentLine, cellPx, 1.8);
      }
    }
    ctx.restore();
  }

  private drawCellOutline(
    ctx: CanvasRenderingContext2D,
    cell: CellCoord,
    strokeColor: string,
    cellPx: number,
    lineWidth: number
  ): void {
    const { x: wx, y: wy } = cellWorldCenter(cell.row, cell.col);
    const sx = wx * this.scale + this.offsetX;
    const sy = wy * this.scale + this.offsetY;
    const gap = cellPx >= 20 ? Math.min(4, cellPx * 0.1) : cellPx >= 10 ? 1.5 : 0.6;
    const w = Math.max(5, cellPx - gap) + 3;
    const h = Math.max(5, this.scale * UNIT_Y - gap) + 3;
    const r = cellPx >= 18 ? Math.min(10, w * 0.24) : 2.5;

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    this.roundedRectPath(ctx, sx - w * 0.5, sy - h * 0.5, w, h, r);
    ctx.stroke();
    ctx.restore();
  }

  private drawApexCallout(
    ctx: CanvasRenderingContext2D,
    tri: DifferenceTriangle,
    theme: ReturnType<typeof getCanvasTheme>,
    cellPx: number
  ): void {
    const apexRow = tri.n - 1;
    const { x: wx, y: wy } = cellWorldCenter(apexRow, 0);
    const sx = wx * this.scale + this.offsetX;
    const sy = wy * this.scale + this.offsetY;

    // Skip if wildly offscreen
    if (sx < -220 || sx > this.cssWidth + 220 || sy < -100 || sy > this.cssHeight + 120) {
      return;
    }

    const halfH = Math.max(6, (this.scale * UNIT_Y) * 0.5);
    const badgeY = sy + halfH + 22;
    const apexVal = getCellBigInt(tri, apexRow, 0);
    const compact = formatCompactBigInt(apexVal, 16);
    const badgeText = `APEX  Δ${apexRow} = ${compact}`;

    ctx.save();
    // Connector stem
    ctx.strokeStyle = theme.apexBadgeBorder;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx, sy + halfH + 2);
    ctx.lineTo(sx, badgeY - 12);
    ctx.stroke();

    // Outer highlight ring on the apex cell when zoomed out
    if (cellPx < 14) {
      ctx.strokeStyle = theme.apexGlow;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(6, cellPx * 0.75), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.font = '700 12px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    const textW = ctx.measureText(badgeText).width;
    const padX = 12;
    const boxW = textW + padX * 2;
    const boxH = 26;

    this.fillRoundedRect(
      ctx,
      sx - boxW * 0.5,
      badgeY - boxH * 0.5,
      boxW,
      boxH,
      999,
      theme.apexBadgeBg,
      theme.apexBadgeBorder,
      1.5
    );

    ctx.fillStyle = theme.apexBadgeText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, sx, badgeY + 0.5);
    ctx.restore();
  }

  private drawFrontierBanner(
    ctx: CanvasRenderingContext2D,
    tri: DifferenceTriangle,
    maxRow: number,
    theme: ReturnType<typeof getCanvasTheme>
  ): void {
    const remaining = tri.n - maxRow;
    const text = `Depth Δ${maxRow} of Δ${tri.n - 1} · ${remaining} number${remaining === 1 ? '' : 's'} remaining`;
    ctx.save();
    ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
    const tw = ctx.measureText(text).width;
    const bw = tw + 24;
    const bh = 28;
    const bx = this.cssWidth * 0.5 - bw * 0.5;
    const by = this.cssHeight - 44;

    this.fillRoundedRect(ctx, bx, by, bw, bh, 999, theme.apexBadgeBg, theme.parentLine, 1.3);
    ctx.fillStyle = theme.labelStrong;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, this.cssWidth * 0.5, by + bh * 0.5 + 0.5);
    ctx.restore();
  }

  private fitFontSize(text: string, maxWidth: number, idealSize: number): number {
    // Approximate monospace character width = 0.62 * fontSize
    const estimated = text.length * idealSize * 0.62;
    if (estimated <= maxWidth) return idealSize;
    return Math.max(8, (maxWidth / Math.max(1, text.length * 0.62)));
  }

  private fillRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    stroke: string,
    lineWidth = 1
  ): void {
    if (r <= 0.5) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.strokeRect(x, y, w, h);
      }
      return;
    }

    this.roundedRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  private roundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
