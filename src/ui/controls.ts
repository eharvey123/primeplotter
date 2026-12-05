/**
 * Modern Web Guidance compliant UI primitives:
 * - Two-state color scheme toggle (System default vs explicit opposite override)
 * - Native range slider CSS custom property synchronization (--attr-min, --attr-max, --control-value)
 * - Toolbar roving-tabindex fallback when native `focusgroup` is unsupported
 * - Light-dismiss fallback for <dialog closedby="any"> when native `closedBy` is unsupported
 */

const STORAGE_KEY = 'color-scheme';

export function getEffectiveIsDark(): boolean {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = meta?.content.trim() ?? 'light dark';
  if (content === 'dark') return true;
  if (content === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function initColorSchemeController(
  toggleBtn: HTMLButtonElement,
  onSchemeChange: (isDark: boolean) => void
): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const mq = window.matchMedia('(prefers-color-scheme: dark)');

  const readStored = (): 'light' | 'dark' | null => {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch {
      return null;
    }
  };

  const applyMeta = (stored: 'light' | 'dark' | null) => {
    if (meta) {
      meta.content = stored ?? 'light dark';
    }
    onSchemeChange(getEffectiveIsDark());
  };

  toggleBtn.addEventListener('click', () => {
    const currentlyDark = getEffectiveIsDark();
    const target: 'light' | 'dark' = currentlyDark ? 'light' : 'dark';
    const system: 'light' | 'dark' = mq.matches ? 'dark' : 'light';

    // Modern Web Guidance two-state rule:
    // Store explicit override only when diverging from system; remove when returning to system.
    const nextStored = target === system ? null : target;
    try {
      if (nextStored === null) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, nextStored);
      }
    } catch {
      // Proceed even if storage is blocked
    }
    applyMeta(nextStored);
  });

  // React to OS scheme changes without deleting explicit stored overrides
  mq.addEventListener('change', () => {
    onSchemeChange(getEffectiveIsDark());
  });

  // Keep multiple tabs synchronized
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      applyMeta(readStored());
    }
  });
}

/**
 * Syncs range slider custom properties for cross-browser filled-track rendering
 * (works with CSS `progress()` and the `@supports not` `calc()` fallback).
 */
export function syncRangeSlider(slider: HTMLInputElement): void {
  slider.style.setProperty('--attr-min', slider.min || '0');
  slider.style.setProperty('--attr-max', slider.max || '100');
  slider.style.setProperty('--control-value', slider.value);
}

export function initAllRangeSliders(root: ParentNode = document): void {
  const sliders = root.querySelectorAll<HTMLInputElement>('input[type="range"]');
  sliders.forEach((slider) => {
    syncRangeSlider(slider);
    slider.addEventListener('input', () => syncRangeSlider(slider));
  });
}

/**
 * Installs a roving-tabindex fallback ONLY when native `focusgroup` is unsupported.
 */
export function initToolbarFocusgroupFallback(toolbar: HTMLElement): void {
  if ('focusGroup' in HTMLElement.prototype) {
    return;
  }

  const getItems = () =>
    Array.from(
      toolbar.querySelectorAll<HTMLElement>(
        'button:not([hidden]), input:not([hidden]), select:not([hidden])'
      )
    );

  const items = getItems();
  items.forEach((el, i) => {
    el.tabIndex = i === 0 ? 0 : -1;
  });

  toolbar.addEventListener('focusin', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const currentItems = getItems();
    if (currentItems.includes(target)) {
      currentItems.forEach((el) => {
        el.tabIndex = el === target ? 0 : -1;
      });
    }
  });

  toolbar.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Let range sliders handle their own ArrowLeft/ArrowRight adjustments
    if (target instanceof HTMLInputElement && target.type === 'range') {
      return;
    }
    const currentItems = getItems();
    const idx = currentItems.indexOf(target);
    if (idx === -1) return;

    const vertical = toolbar.getAttribute('aria-orientation') === 'vertical';
    const rtl = getComputedStyle(toolbar).direction === 'rtl';

    let nextIdx = -1;
    if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = currentItems.length - 1;
    } else if (!vertical && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const step = (e.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
      nextIdx = (idx + step + currentItems.length) % currentItems.length;
    } else if (vertical && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      nextIdx = (idx + step + currentItems.length) % currentItems.length;
    }

    if (nextIdx !== -1) {
      e.preventDefault();
      currentItems[nextIdx].focus();
    }
  });
}

/**
 * Installs click-outside light-dismiss fallback for <dialog closedby="any">
 * only when the browser does not natively support `HTMLDialogElement.prototype.closedBy`.
 */
export function initDialogLightDismissFallback(): void {
  if ('closedBy' in HTMLDialogElement.prototype) {
    return;
  }

  const isOutside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]').forEach((dialog) => {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  });
}
