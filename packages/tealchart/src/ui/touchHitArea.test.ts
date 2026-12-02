// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import { ChartTopBar } from './ChartTopBar';
import { appendTouchHitArea, TOUCH_TARGET_SIZE } from './touchHitArea';

vi.setConfig({ testTimeout: 30_000 });

function stubPointer(coarse: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: coarse && query === '(pointer: coarse)', media: query })),
  );
}

function hitArea(el: Element | null): HTMLElement | null {
  return el?.querySelector<HTMLElement>(':scope > [data-tealchart-touch-hit-area]') ?? null;
}

describe('touch hit areas (GLYDE-484)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    clearChartStoreCache();
  });

  it('adds an invisible 44 px hit area only on a coarse pointer', () => {
    stubPointer(false);
    const fine = document.createElement('button');
    expect(appendTouchHitArea(fine, { right: '0', bottom: '0' })).toBeNull();
    expect(hitArea(fine)).toBeNull();

    stubPointer(true);
    const coarse = document.createElement('button');
    document.body.appendChild(coarse);
    appendTouchHitArea(coarse, { right: '0', bottom: '0' });
    const area = hitArea(coarse)!;
    expect(area.style.width).toBe(`${TOUCH_TARGET_SIZE}px`);
    expect(area.style.height).toBe(`${TOUCH_TARGET_SIZE}px`);
    expect(area.style.position).toBe('absolute');
    expect(area.getAttribute('aria-hidden')).toBe('true');
    expect(coarse.style.position).toBe('relative');
  });

  it('gives the drawing rail 44 px targets on touch and leaves tool menus to the tool button', () => {
    stubPointer(true);
    const topBar = new ChartTopBar({
      chartKey: 'topbar-touch-targets',
      symbol: 'BTCUSDT',
      userDrawingState: {
        version: 1,
        activeTool: 'select',
        selection: null,
        draft: null,
        textEdit: null,
        drawings: [],
      },
      onUserDrawingToolSelect: () => undefined,
    });
    topBar.mount(document.body);

    expect(hitArea(document.querySelector('button[aria-label="Collapse drawing toolbar"]'))).not.toBeNull();
    const lines = document.querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]');
    expect(hitArea(lines)?.style.width).toBe(`${TOUCH_TARGET_SIZE}px`);
    // The 12 px menu arrow is invisible on touch; its taps fall to the tool
    // button, which opens the same menu.
    const linesMenu = document.querySelector<HTMLButtonElement>('button[aria-label="Lines menu"]');
    expect(linesMenu?.style.pointerEvents).toBe('none');
    lines?.click();
    expect(lines?.getAttribute('aria-expanded')).toBe('true');
  });
});
