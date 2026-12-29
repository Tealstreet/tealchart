import type { UserDrawing, UserDrawingState } from '../drawings';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveUserDrawingPropertiesSurface } from '../drawings';
import { clearChartStoreCache } from '../state/chartState';
import { UserDrawingPropertiesPanel } from './UserDrawingPropertiesPanel';

const state: UserDrawingState = {
  version: 1,
  activeTool: 'select',
  selection: { drawingId: 'line' },
  draft: null,
  textEdit: null,
  drawings: [
    {
      id: 'line',
      name: 'Breakout',
      kind: 'horizontalLine',
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
      price: 50,
    },
  ],
};

describe('UserDrawingPropertiesPanel', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    clearChartStoreCache();
  });

  it('keeps the built-in panel inside the chart and isolates chart events', () => {
    const onDispatch = vi.fn(() => true);
    const onClose = vi.fn();
    const onChartClick = vi.fn();
    const onChartContextMenu = vi.fn();
    document.body.addEventListener('click', onChartClick);
    document.body.addEventListener('contextmenu', onChartContextMenu);
    const overlayRoot = document.createElement('div');
    overlayRoot.style.pointerEvents = 'none';
    document.body.append(overlayRoot);

    new UserDrawingPropertiesPanel({
      parent: overlayRoot,
      surface: resolveUserDrawingPropertiesSurface(state),
      onDispatch,
      onClose,
    });

    const element = document.querySelector<HTMLElement>('[data-tealchart-user-drawing-properties-panel="true"]');
    expect(element).not.toBeNull();
    // Sized and placed by the chart, not the page, so it never covers the host's own controls.
    expect(element?.parentElement).toBe(overlayRoot);
    expect(element?.style.position).toBe('absolute');
    expect(element?.style.right).toBe('16px');
    expect(element?.style.maxWidth).toBe('calc(100% - 32px)');
    expect(element?.style.maxHeight).toBe('min(620px, 100% - 72px)');
    expect(element?.style.pointerEvents).toBe('auto');
    expect(element?.style.overflow).toBe('hidden');

    const lineControls = element?.querySelector<HTMLElement>('[data-tealchart-user-drawing-properties-controls="line"]');
    expect(lineControls?.style.flexWrap).toBe('wrap');

    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    element?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onChartClick).not.toHaveBeenCalled();
    expect(onChartContextMenu).not.toHaveBeenCalled();

    element?.querySelector<HTMLButtonElement>('[aria-label="Blue line color"]')?.click();
    expect(onDispatch).toHaveBeenCalledWith({ type: 'updateStyle', style: { lineColor: '#38bdf8' } });

    element?.querySelector<HTMLButtonElement>('[aria-label="Close drawing properties"]')?.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('names the drawing and every control in plain words', () => {
    const drawing = { ...state.drawings[0]!, kind: 'shortPosition' } as unknown as UserDrawing;
    const position = {
      ...drawing,
      points: [
        { time: 1, price: 50 },
        { time: 2, price: 45 },
        { time: 1, price: 55 },
      ],
    } as unknown as UserDrawing;
    const parent = document.createElement('div');
    document.body.append(parent);
    new UserDrawingPropertiesPanel({
      parent,
      surface: resolveUserDrawingPropertiesSurface({ ...state, drawings: [position] }),
      onDispatch: vi.fn(() => true),
    });

    expect(parent.textContent).toContain('Short position properties');
    const controls = Array.from(
      parent.querySelectorAll<HTMLButtonElement>('[data-tealchart-user-drawing-properties-controls] button'),
    );
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) expect(control.title).toBe(control.getAttribute('aria-label'));

    const text = (label: string) => controls.find((control) => control.title === label)?.textContent;
    expect(text('75 percent opacity')).toBe('75%');
    expect(text('Hide generated labels')).toBe('Labels');
    expect(text('Regular text')).toBe('Regular');
    expect(text('Strike-through text')).toBe('Strike');
    expect(text('sans-serif font family')).toBe('Sans');
    expect(text('2 pixel line width')).toBe('2 px');
    // No raw values or repeated single letters.
    expect(controls.map((control) => control.textContent).filter((shown) => /^(true|false|[A-Z]|0\.\d+)$/.test(shown!))).toEqual([]);
  });
});
