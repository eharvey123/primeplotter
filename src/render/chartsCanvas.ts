import type { DifferenceTriangle } from '../math/triangle';

export interface ApexChartCallbacks {
  onSelectDepth: (row: number) => void;
  onHoverDepth?: (row: number | null) => void;
}

/**
 * Interactive high-DPI canvas chart showing the final single apex number A(k)
 * produced by taking the first k primes (k = 2 .. N) — which is identical to the
 * left spine (row = k - 1, col = 0) of the difference triangle!
 */
export class ApexSweepChart {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tri: DifferenceTriangle | null = null;
  private isDark = true;
  private selectedRow: number | null = null;
  private hoveredRow: number | null = null;
  private callbacks: ApexChartCallbacks;
  private cssW = 320;
  private cssH = 156;
  private dpr = 1;
  private resizeObserver: ResizeObserver;

  private readonly pad = { left: 42, right: 14, top: 18, bottom: 26 };

  constructor(canvas: HTMLCanvasElement, callbacks: ApexChartCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D context for ApexSweepChart');
    this.ctx = ctx;
    this.callbacks = callbacks;

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
    this.bindEvents();
  }

  public update(tri: DifferenceTriangle, isDark: boolean, selectedRow: number | null): void {
    this.tri = tri;
    this.isDark = isDark;
    this.selectedRow = selectedRow;
    this.render();
  }

  private handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.cssW = rect.width;
    this.cssH = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.render();
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointermove', (e) => {
      const row = this.hitTestRow(e.clientX);
      if (row !== this.hoveredRow) {
        this.hoveredRow = row;
        this.canvas.style.cursor = row !== null ? 'pointer' : 'default';
        this.callbacks.onHoverDepth?.(row);
        this.render();
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      if (this.hoveredRow !== null) {
        this.hoveredRow = null;
        this.callbacks.onHoverDepth?.(null);
        this.render();
      }
    });

    this.canvas.addEventListener('click', (e) => {
      const row = this.hitTestRow(e.clientX);
      if (row !== null) {
        this.callbacks.onSelectDepth(row);
      }
    });
  }

  private hitTestRow(clientX: number): number | null {
    if (!this.tri || this.tri.n < 2) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const plotW = this.cssW - this.pad.left - this.pad.right;
    if (x < this.pad.left - 6 || x > this.cssW - this.pad.right + 6 || plotW <= 0) return null;

    const count = this.tri.n - 1; // rows 1 .. n-1
    const t = Math.max(0, Math.min(1, (x - this.pad.left) / plotW));
    const idx = count === 1 ? 0 : Math.round(t * (count - 1));
    return idx + 1;
  }

  public render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.cssW, this.cssH);

    const tri = this.tri;
    if (!tri || tri.n < 2) {
      ctx.restore();
      return;
    }

    const { left, right, top, bottom } = this.pad;
    const plotW = Math.max(10, this.cssW - left - right);
    const plotH = Math.max(10, this.cssH - top - bottom);

    const gridColor = this.isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    const textColor = this.isDark ? 'rgba(203, 213, 225, 0.78)' : 'rgba(51, 65, 85, 0.85)';
    const goldColor = this.isDark ? '#f59e0b' : '#d97706';
    const cyanColor = this.isDark ? '#38bdf8' : '#0284c7';
    const roseColor = this.isDark ? '#fb7185' : '#e11d48';

    const rows = tri.rowStats.slice(1); // rows 1 .. n-1 (corresponding to N = 2 .. n)
    const count = rows.length;
    const xOf = (i: number) => left + (count === 1 ? plotW * 0.5 : (i / (count - 1)) * plotW);

    if (tri.mode === 'absolute') {
      let maxVal = 2;
      for (const r of rows) {
        if (r.leadingNumeric > maxVal) maxVal = r.leadingNumeric;
      }
      const yMax = Math.max(2, Math.ceil(maxVal * 1.15));
      const yOf = (v: number) => top + plotH - (v / yMax) * plotH;

      // Grid lines: 0, 1, yMax
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      for (const tick of [0, 1, yMax]) {
        const y = yOf(tick);
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(left + plotW, y);
        ctx.stroke();

        ctx.fillStyle = tick === 1 ? goldColor : textColor;
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(tick), left - 6, y);
      }

      // Highlight Gilbreath y = 1 reference line
      const y1 = yOf(1);
      ctx.save();
      ctx.strokeStyle = this.isDark ? 'rgba(245, 158, 11, 0.4)' : 'rgba(217, 119, 6, 0.45)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(left, y1);
      ctx.lineTo(left + plotW, y1);
      ctx.stroke();
      ctx.restore();

      // Line series
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const x = xOf(i);
        const y = yOf(rows[i].leadingNumeric);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = tri.gilbreathHolds ? goldColor : cyanColor;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Points (when count <= 80, draw every dot; otherwise draw non-1 outliers + active)
      for (let i = 0; i < count; i++) {
        const v = rows[i].leadingNumeric;
        const r = rows[i].row;
        const isActive = r === this.hoveredRow || r === this.selectedRow;
        if (count > 85 && v === 1 && !isActive && i !== count - 1) continue;
        const x = xOf(i);
        const y = yOf(v);
        ctx.beginPath();
        ctx.arc(x, y, isActive ? 4.5 : count > 45 ? 2 : 3, 0, Math.PI * 2);
        ctx.fillStyle = v === 1 ? goldColor : roseColor;
        ctx.fill();
        if (isActive) {
          ctx.strokeStyle = this.isDark ? '#f8fafc' : '#0f172a';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    } else {
      // Signed mode: diverging signed-log10 scale
      let maxLog = 1;
      for (const r of rows) {
        const a = Math.abs(r.leadingSignedLog);
        if (a > maxLog) maxLog = a;
      }
      const yMid = top + plotH * 0.5;
      const yOf = (slog: number) => yMid - (slog / (maxLog * 1.1)) * (plotH * 0.48);

      // Zero axis
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, yMid);
      ctx.lineTo(left + plotW, yMid);
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const topTick =
        maxLog >= 2
          ? `+10^${Math.round(maxLog)}`
          : `+${Math.max(1, Math.round(Math.pow(10, maxLog) - 1))}`;
      const botTick =
        maxLog >= 2
          ? `−10^${Math.round(maxLog)}`
          : `−${Math.max(1, Math.round(Math.pow(10, maxLog) - 1))}`;
      ctx.fillText('0', left - 6, yMid);
      ctx.fillText(topTick, left - 4, top + 6);
      ctx.fillText(botTick, left - 4, top + plotH - 4);

      const barW = Math.max(1.5, Math.min(8, plotW / Math.max(1, count) - 1));
      for (let i = 0; i < count; i++) {
        const slog = rows[i].leadingSignedLog;
        const x = xOf(i);
        const y = yOf(slog);
        const r = rows[i].row;
        const isActive = r === this.hoveredRow || r === this.selectedRow;
        ctx.fillStyle = slog >= 0 ? goldColor : cyanColor;
        ctx.globalAlpha = isActive ? 1 : 0.82;
        const rectY = Math.min(y, yMid);
        const rectH = Math.max(1.5, Math.abs(y - yMid));
        ctx.fillRect(x - barW * 0.5, rectY, barW, rectH);
        if (isActive) {
          ctx.strokeStyle = this.isDark ? '#f8fafc' : '#0f172a';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(x - barW * 0.5 - 0.5, rectY - 0.5, barW + 1, rectH + 1);
        }
      }
      ctx.globalAlpha = 1;
    }

    // X-axis ticks
    ctx.fillStyle = textColor;
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('N=2', left, top + plotH + 7);
    ctx.textAlign = 'center';
    ctx.fillText(`N=${Math.ceil((tri.n + 2) * 0.5)}`, left + plotW * 0.5, top + plotH + 7);
    ctx.textAlign = 'right';
    ctx.fillText(`N=${tri.n}`, left + plotW, top + plotH + 7);

    // Hover callout label at top-right
    const focusRow = this.hoveredRow ?? this.selectedRow;
    if (focusRow !== null && focusRow >= 1 && focusRow < tri.n) {
      const stat = tri.rowStats[focusRow];
      const valText =
        stat.leadingLabel.length > 14
          ? `${stat.leadingLabel.slice(0, 12)}…`
          : stat.leadingLabel;
      const caption = `N=${focusRow + 1} → Apex ${valText}`;
      ctx.fillStyle = this.isDark ? '#f1f5f9' : '#0f172a';
      ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(caption, left + plotW, 2);
    }

    ctx.restore();
  }

  public destroy(): void {
    this.resizeObserver.disconnect();
  }
}

/**
 * Dual-metric chart showing per-row Zero Density (%) and Max Magnitude across Δ¹ .. Δ^(N-1).
 */
export class RowDecayChart {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tri: DifferenceTriangle | null = null;
  private isDark = true;
  private cssW = 320;
  private cssH = 148;
  private dpr = 1;
  private resizeObserver: ResizeObserver;
  private readonly pad = { left: 38, right: 14, top: 18, bottom: 26 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D context for RowDecayChart');
    this.ctx = ctx;

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
  }

  public update(tri: DifferenceTriangle, isDark: boolean): void {
    this.tri = tri;
    this.isDark = isDark;
    this.render();
  }

  private handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.cssW = rect.width;
    this.cssH = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.render();
  }

  public render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.cssW, this.cssH);

    const tri = this.tri;
    if (!tri || tri.n < 2) {
      ctx.restore();
      return;
    }

    const { left, right, top, bottom } = this.pad;
    const plotW = Math.max(10, this.cssW - left - right);
    const plotH = Math.max(10, this.cssH - top - bottom);

    const rows = tri.rowStats.slice(1);
    const count = rows.length;
    const xOf = (i: number) => left + (count === 1 ? plotW * 0.5 : (i / (count - 1)) * plotW);

    const gridColor = this.isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    const textColor = this.isDark ? 'rgba(203, 213, 225, 0.78)' : 'rgba(51, 65, 85, 0.85)';
    const zeroColor = this.isDark ? '#14b8a6' : '#0d9488';
    const maxColor = this.isDark ? '#f59e0b' : '#d97706';

    // Grid lines: 0%, 50%, 100%
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (const pct of [0, 0.5, 1]) {
      const y = top + plotH - pct * plotH;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + plotW, y);
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(pct * 100)}%`, left - 6, y);
    }

    // Series 1: Zero ratio area
    ctx.beginPath();
    ctx.moveTo(xOf(0), top + plotH);
    for (let i = 0; i < count; i++) {
      ctx.lineTo(xOf(i), top + plotH - rows[i].zeroRatio * plotH);
    }
    ctx.lineTo(xOf(count - 1), top + plotH);
    ctx.closePath();
    ctx.fillStyle = this.isDark ? 'rgba(20, 184, 166, 0.2)' : 'rgba(13, 148, 136, 0.16)';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xOf(i);
      const y = top + plotH - rows[i].zeroRatio * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = zeroColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Series 2: Normalized Max Magnitude (log scale)
    const maxLog = Math.max(0.5, tri.maxDiffLog);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = xOf(i);
      const norm = Math.min(1, rows[i].maxAbsLog / maxLog);
      const y = top + plotH - norm * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = maxColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Collapse depth marker (if applicable in absolute mode)
    if (tri.mode === 'absolute' && tri.collapseDepth >= 1 && tri.collapseDepth < tri.n) {
      const cx = xOf(tri.collapseDepth - 1);
      ctx.save();
      ctx.strokeStyle = this.isDark ? 'rgba(248, 250, 252, 0.45)' : 'rgba(15, 23, 42, 0.4)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, top);
      ctx.lineTo(cx, top + plotH);
      ctx.stroke();
      ctx.restore();
    }

    // Legend header
    ctx.font = '600 10px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = zeroColor;
    ctx.fillText('● Zero %', left, 2);
    ctx.fillStyle = maxColor;
    ctx.fillText('● Max |Δ| (log)', left + 60, 2);

    // X-axis ticks
    ctx.fillStyle = textColor;
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('Δ¹', left, top + plotH + 7);
    ctx.textAlign = 'right';
    ctx.fillText(`Δ${tri.n - 1}`, left + plotW, top + plotH + 7);

    ctx.restore();
  }

  public destroy(): void {
    this.resizeObserver.disconnect();
  }
}
