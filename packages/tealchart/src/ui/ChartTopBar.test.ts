// @vitest-environment jsdom

import type { UserDrawingState, UserDrawingTool } from '../drawings';
import type { ResolutionString } from '../types';

import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { resolveDrawingToolIconName } from '../drawings';
import { isChartChromeTarget } from '../interaction/chartChrome';
import { clearChartStoreCache, getChartStore } from '../state/chartState';
import { ChartTopBar } from './ChartTopBar';
import { renderDrawingIcon } from './dom';
import { Modal } from './Modal';

// The heaviest file in the suite: each case builds the whole toolbar DOM, and
// under the full run's parallelism the slowest were tipping past the 5s default
// and failing as timeouts rather than assertions.
vi.setConfig({ testTimeout: 30_000 });

const baseDrawingState: UserDrawingState = {
  version: 1,
  activeTool: 'select',
  selection: null,
  draft: null,
  textEdit: null,
  drawings: [],
};

const auditedPlacementToolbarTools: Array<{ tool: UserDrawingTool; label: string; categoryLabel: string }> = [
  { tool: 'trendLine', label: 'Trend line', categoryLabel: 'Lines' },
  { tool: 'rectangle', label: 'Rectangle', categoryLabel: 'Geometric Shapes' },
  { tool: 'circle', label: 'Circle', categoryLabel: 'Geometric Shapes' },
  { tool: 'ellipse', label: 'Ellipse', categoryLabel: 'Geometric Shapes' },
  { tool: 'priceRange', label: 'Price range', categoryLabel: 'Forecasting and Measurement' },
  { tool: 'datePriceRange', label: 'Date and price range', categoryLabel: 'Forecasting and Measurement' },
  { tool: 'longPosition', label: 'Long position', categoryLabel: 'Forecasting and Measurement' },
  { tool: 'brush', label: 'Brush', categoryLabel: 'Brushes' },
  { tool: 'textLabel', label: 'Text label', categoryLabel: 'Annotations' },
];

const selectionActionAnchor = {
  anchor: { x: 160, y: 80 },
  bounds: { x: 120, y: 80, width: 80, height: 40 },
  drawingIds: ['h'],
  paneIds: ['main'],
  primaryPaneId: 'main',
};

describe('ChartTopBar drawing toolbar', () => {
  function openSelectedDrawingStylePopover(): HTMLButtonElement {
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="Style selected drawing"]');
    expect(trigger).not.toBeNull();
    if (trigger?.getAttribute('aria-expanded') !== 'true') {
      trigger?.click();
    }
    const expandedTrigger = document.querySelector<HTMLButtonElement>('button[aria-label="Style selected drawing"]');
    expect(expandedTrigger?.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector<HTMLElement>('[aria-label="Selected drawing style controls"]')).not.toBeNull();
    return expandedTrigger!;
  }

  function pressEscape(): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    return event;
  }

  afterEach(() => {
    document.body.innerHTML = '';
    if (typeof window.localStorage.clear === 'function') {
      window.localStorage.clear();
    }
    clearChartStoreCache();
    vi.restoreAllMocks();
  });

  it('dispatches symbol clicks only when a symbol callback is wired', () => {
    const onSymbolClick = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-symbol-click',
      symbol: 'BTCUSDT',
      onSymbolClick,
    });
    topBar.mount(document.body);

    const symbolButton = document.querySelector<HTMLButtonElement>('button[aria-label="Change symbol"]');
    expect(symbolButton).not.toBeNull();
    expect(symbolButton?.textContent).toContain('BTCUSDT');
    symbolButton?.click();
    expect(onSymbolClick).toHaveBeenCalledTimes(1);

    topBar.unmount();
    document.body.innerHTML = '';

    const inertTopBar = new ChartTopBar({
      chartKey: 'topbar-symbol-inert',
      symbol: 'ETHUSDT',
    });
    inertTopBar.mount(document.body);
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Change symbol"]')).toBeNull();
    expect(document.body.textContent).toContain('ETHUSDT');

    inertTopBar.unmount();
  });

  it('acts on the live drawing state when a state change skipped the rail render (TEAL-855)', () => {
    const onMeasure = vi.fn();
    const onMagnet = vi.fn();
    const onStay = vi.fn();
    const onLocked = vi.fn();
    const onVisibility = vi.fn();
    const line = {
      id: 'line',
      kind: 'horizontalLine' as const,
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' as const },
      price: 10,
    };
    const topBar = new ChartTopBar({
      chartKey: 'topbar-rail-live-state',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, drawings: [line] },
      onUserDrawingMeasureModeChange: onMeasure,
      onUserDrawingMagnetModeChange: onMagnet,
      onUserDrawingStayInDrawingModeChange: onStay,
      onUserDrawingLockedChange: onLocked,
      onUserDrawingVisibilityChange: onVisibility,
    });
    topBar.mount(document.body);
    topBar.setUserDrawingState(
      {
        ...baseDrawingState,
        measureMode: 'on',
        magnetMode: 'strong',
        stayInDrawingMode: true,
        drawings: [{ ...line, locked: true, visible: false }],
      },
      { render: false },
    );

    const click = (label: string) =>
      document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click();
    click('Measure date and price range');
    click('Magnet snap off');
    click('Keep drawing mode off');
    click('Lock all drawings');
    click('Hide all drawings');
    expect(onMeasure).toHaveBeenCalledWith(false);
    expect(onMagnet).toHaveBeenCalledWith('off');
    expect(onStay).toHaveBeenCalledWith(false);
    expect(onLocked).toHaveBeenCalledWith(false, { drawingIds: ['line'], includeLocked: true });
    expect(onVisibility).toHaveBeenCalledWith(true, { drawingIds: ['line'], includeLocked: true });
    topBar.unmount();
  });

  it('keeps the layout selector readable instead of shrinking in the overflow row', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-layout-selector-overflow',
      symbol: 'BTCUSDT',
      layoutCallbacks: {
        getAllLayouts: vi.fn().mockResolvedValue([]),
        onSave: vi.fn(),
        onSaveAs: vi.fn(),
        onLoad: vi.fn(),
        onDelete: vi.fn(),
        onRename: vi.fn(),
      },
    });
    topBar.mount(document.body);
    topBar.setCurrentLayout('layout-1', 'Scalp layout with a very long display name');

    const layoutButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent?.includes('Scalp layout'),
    );
    const layoutLabel = layoutButton?.querySelector('span');

    expect(layoutButton).not.toBeUndefined();
    expect(topBar.getElement().style.overflowX).toBe('auto');
    expect(layoutButton?.style.flexShrink).toBe('0');
    expect(layoutButton?.style.maxWidth).toBe('160px');
    expect(layoutLabel?.style.overflow).toBe('hidden');
    expect(layoutLabel?.style.textOverflow).toBe('ellipsis');
    expect(layoutLabel?.style.minWidth).toBe('0px');

    topBar.unmount();
  });

  it('puts the indicator templates button right after Indicators only when templates are wired', () => {
    const plainTopBar = new ChartTopBar({ chartKey: 'topbar-templates-off', symbol: 'BTCUSDT' });
    plainTopBar.mount(document.body);
    expect(document.querySelector('button[aria-label="Indicator templates"]')).toBeNull();
    expect(plainTopBar.getIndicatorTemplateSelector()).toBeNull();
    plainTopBar.unmount();
    document.body.innerHTML = '';

    const topBar = new ChartTopBar({
      chartKey: 'topbar-templates-on',
      symbol: 'BTCUSDT',
      indicatorTemplateCallbacks: {
        getAll: vi.fn().mockResolvedValue([]),
        save: vi.fn(),
        apply: vi.fn(),
        remove: vi.fn(),
      },
    });
    topBar.mount(document.body);
    const templatesButton = document.querySelector<HTMLButtonElement>('button[aria-label="Indicator templates"]');
    expect(templatesButton).not.toBeNull();
    expect(templatesButton?.previousElementSibling?.textContent).toContain('Indicators');
    expect(templatesButton?.style.flexShrink).toBe('0');

    topBar.unmount();
  });

  it('renders pinned TradingView intervals and selects from the grouped dropdown', () => {
    const onIntervalChange = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-timeframe-dropdown',
      symbol: 'BTCUSDT',
      onIntervalChange,
    });
    topBar.mount(document.body);
    topBar.setSupportedResolutions(['1', '3', '5', '15', '30', '60', '120', '240', '360', '1D']);

    expect(topBar.getElement().textContent).toContain('1m');
    expect(topBar.getElement().textContent).toContain('2h');
    expect(topBar.getElement().textContent).not.toContain('6h');

    const intervalButton = document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]');
    expect(intervalButton?.getAttribute('aria-expanded')).toBe('false');
    const closedIcon = intervalButton?.querySelector('svg');
    expect(closedIcon?.getAttribute('width')).toBe('13');
    expect(closedIcon?.style.transform).toBe('rotate(0deg)');

    intervalButton?.click();
    const dropdown = document.querySelector<HTMLElement>('[role="menu"]');

    expect(dropdown).not.toBeNull();
    const openIntervalButton = document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]');
    expect(openIntervalButton?.getAttribute('aria-expanded')).toBe('true');
    expect(openIntervalButton?.querySelector('svg')?.style.transform).toBe('rotate(180deg)');
    expect(dropdown?.textContent).toContain('Add custom interval...');
    expect(dropdown?.textContent).toContain('Minutes');
    expect(dropdown?.textContent).toContain('Hours');

    const activeItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')).find(
      (item) => item.getAttribute('aria-checked') === 'true',
    );
    expect(activeItem).not.toBeNull();
    expect(activeItem?.style.backgroundColor).toBe('var(--tc-active-bg, rgba(255, 255, 255, 0.12))');
    expect(activeItem?.style.color).toBe('var(--tc-text, #d1d4dc)');

    const sixHourItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')).find((item) =>
      item.textContent?.includes('6 hours'),
    );
    expect(sixHourItem).not.toBeNull();
    sixHourItem?.click();

    expect(onIntervalChange).toHaveBeenLastCalledWith('360');
    expect(topBar.getElement().textContent).toContain('6h');
    expect(document.querySelector<HTMLElement>('[role="menu"]')).toBeNull();

    topBar.unmount();
  });

  it('marks the chosen interval for high-contrast themes, which replace its fill and text colour', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-timeframe-high-contrast',
      symbol: 'BTCUSDT',
      renderOptions: { backgroundColor: '#131722', textColor: '#d1d4dc' },
      onIntervalChange: () => {},
    });
    topBar.mount(document.body);
    topBar.setSupportedResolutions(['1', '5', '15', '60']);
    const rule = document.getElementById('tealchart-dom-styles')!.textContent!;
    const [, selector] = /@media \(forced-colors: active\) \{\s*([^{]+?)\s*\{[^}]*outline:[^}]*Highlight/.exec(rule)!;
    const marked = () => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim());

    topBar.setInterval('5' as ResolutionString);
    expect(marked()).toEqual(['5m']);
    topBar.setInterval('15' as ResolutionString);
    expect(marked()).toEqual(['15m']);
    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    expect(marked()).toEqual(['15m', expect.stringContaining('15 minutes')]);

    // An outline replaces the browser's focus ring, so a focused one needs a look of its own.
    const [selected, focused] = [...rule.matchAll(/outline: ([^;]+);/g)].map((match) => match[1]);
    expect(rule).toContain(`${selector}:focus-visible {`);
    expect(focused).toContain('Highlight');
    expect(focused).not.toBe(selected);

    // The host page's own pressed buttons are not the chart's to style.
    const foreign = document.body.appendChild(document.createElement('button'));
    foreign.setAttribute('aria-pressed', 'true');
    expect(foreign.matches(selector)).toBe(false);
    foreign.remove();
    topBar.unmount();
  });

  it('applies resolved chrome theme vars to the portaled interval dropdown', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-timeframe-dropdown-theme',
      symbol: 'BTCUSDT',
      renderOptions: {
        backgroundColor: '#0b0d10',
        textColor: '#eef2f8',
        gridColor: 'rgba(255, 255, 255, 0.11)',
        chromeTheme: {
          menuBackgroundColor: '#10141c',
        },
      },
    });
    topBar.mount(document.body);

    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    const dropdown = document.querySelector<HTMLElement>('[role="menu"]');

    expect(dropdown).not.toBeNull();
    expect(dropdown?.style.getPropertyValue('--tc-canvas-bg')).toBe('#0b0d10');
    expect(dropdown?.style.getPropertyValue('--tc-menu-bg')).toBe('#10141c');
    expect(dropdown?.style.getPropertyValue('--tc-text')).toBe('#eef2f8');

    topBar.setRenderOptions({
      backgroundColor: '#050608',
      textColor: '#f8fafc',
      gridColor: 'rgba(255, 255, 255, 0.08)',
    });

    expect(dropdown?.style.getPropertyValue('--tc-canvas-bg')).toBe('#050608');
    expect(dropdown?.style.getPropertyValue('--tc-menu-bg')).toBe('#050608');
    expect(dropdown?.style.getPropertyValue('--tc-text')).toBe('#f8fafc');

    topBar.unmount();
  });

  function openCustomIntervalDialog(chartKey: string, supported: string[], onIntervalChange = vi.fn()) {
    const topBar = new ChartTopBar({ chartKey, symbol: 'BTCUSDT', onIntervalChange });
    topBar.mount(document.body);
    topBar.setSupportedResolutions(supported);
    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.includes('Add custom interval...'))
      ?.click();
    // Each request renders a fresh form, so look the input up every time.
    const currentInput = () => document.querySelector<HTMLInputElement>('input[aria-label="Custom interval"]')!;
    const input = currentInput();
    const submit = async (value: string) => {
      const field = currentInput();
      field.value = value;
      field.form!.requestSubmit();
      await Promise.resolve();
    };
    const error = () => document.querySelector<HTMLElement>('[role="alert"]');
    return { topBar, input, currentInput, submit, error, onIntervalChange };
  }

  it('selects supported custom intervals through the same interval path', async () => {
    const prompt = vi.spyOn(window, 'prompt');
    const { topBar, input, submit, onIntervalChange } = openCustomIntervalDialog('topbar-custom-timeframe', [
      '1',
      '60',
      '240',
    ]);

    expect(input.value).toBe('1h');
    expect(input.closest('[role="dialog"]')!.querySelector('h2')?.textContent).toBe('Custom interval');
    expect(document.querySelector<HTMLElement>('[role="menu"]')).toBeNull();
    await submit('4h');

    expect(onIntervalChange).toHaveBeenLastCalledWith('240');
    expect(topBar.getElement().textContent).toContain('4h');
    expect(input.closest<HTMLElement>('[role="dialog"]')!.style.display).toBe('none');
    expect(prompt).not.toHaveBeenCalled();

    topBar.unmount();
  });

  it('keeps uppercase custom month intervals distinct from minutes', async () => {
    const { topBar, submit, onIntervalChange } = openCustomIntervalDialog('topbar-custom-timeframe-month', ['1', '1M']);
    await submit('1M');

    expect(onIntervalChange).toHaveBeenLastCalledWith('1M');

    topBar.unmount();
  });

  it('changes nothing when the custom interval dialog is cancelled, and says what to type when it is left empty', async () => {
    const { topBar, input, currentInput, submit, error, onIntervalChange } = openCustomIntervalDialog(
      'topbar-custom-timeframe-cancel',
      ['1', '60'],
    );
    const before = topBar.getElement().textContent;

    Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Cancel')!
      .click();
    await Promise.resolve();
    expect(input.closest<HTMLElement>('[role="dialog"]')!.style.display).toBe('none');

    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')!.click();
    Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.includes('Add custom interval...'))!
      .click();
    const dialog = currentInput().closest<HTMLElement>('[role="dialog"]')!;
    expect(dialog.style.display).toBe('flex');
    await submit('   ');
    expect(dialog.style.display).toBe('flex');
    expect(error()?.textContent).toContain('Enter a whole number');

    expect(onIntervalChange).not.toHaveBeenCalled();
    expect(topBar.getElement().textContent).toBe(before);

    topBar.unmount();
  });

  it('keeps the dialog open with a message for an unreadable custom interval', async () => {
    const { topBar, input, submit, error, onIntervalChange } = openCustomIntervalDialog(
      'topbar-custom-timeframe-invalid',
      ['1', '60'],
    );
    await submit('abc');

    expect(error()?.hidden).toBe(false);
    expect(error()?.textContent).toContain('Enter a whole number');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(error()?.id);
    expect(input.closest<HTMLElement>('[role="dialog"]')!.style.display).toBe('flex');
    expect(onIntervalChange).not.toHaveBeenCalled();

    await submit('0');
    expect(error()?.hidden).toBe(false);
    expect(onIntervalChange).not.toHaveBeenCalled();

    topBar.unmount();
  });

  it.each(['0', '-5', '1.5h', 'abc', '45x'])('says what can be typed when %s cannot be read', async (typed) => {
    const { topBar, input, submit, error, onIntervalChange } = openCustomIntervalDialog(
      `topbar-custom-timeframe-unreadable-${typed}`,
      ['1', '60'],
    );
    await submit(typed);

    expect(error()?.hidden).toBe(false);
    expect(error()?.textContent).toBe(
      'Enter a whole number above 0 with an optional unit: s, m, h, D, W or M. For example 45m, 2h or 3D.',
    );
    expect(input.closest<HTMLElement>('[role="dialog"]')!.style.display).toBe('flex');
    expect(onIntervalChange).not.toHaveBeenCalled();

    topBar.unmount();
  });

  it('names every unit the market can build when it refuses an interval', async () => {
    const { topBar, submit, error, onIntervalChange } = openCustomIntervalDialog('topbar-custom-timeframe-allowed', [
      '1',
      '3',
      '5',
      '60',
      '1D',
      '3D',
      '1W',
      '1M',
    ]);
    await submit('5s');

    expect(error()?.textContent).toBe(
      '5 seconds is not supported for this market. Allowed: multiples of 1 minute, 1 day, 1 week or 1 month, up to 24 hours, 365 days, 52 weeks or 12 months.',
    );
    expect(onIntervalChange).not.toHaveBeenCalled();

    topBar.unmount();
  });

  it.each([
    ['1D', 'D', ['1', '60', 'D']],
    ['1W', 'W', ['D', 'W', 'M']],
    ['1M', 'M', ['D', 'W', 'M']],
    ['1s', 'S', ['S']],
    ['1', '01', ['01']],
    ['1D', '1D', ['1', '1D']],
    ['3D', '3D', ['1', 'D']],
  ])('takes %s as the %s the market lists or builds', async (typed, interval, feed) => {
    const { topBar, submit, error, onIntervalChange } = openCustomIntervalDialog(
      `topbar-custom-timeframe-spelling-${typed}-${feed.join('-')}`,
      feed,
    );
    await submit(typed);

    expect(error()?.textContent ?? '').toBe('');
    expect(onIntervalChange).toHaveBeenLastCalledWith(interval);

    topBar.unmount();
  });

  it.each([
    ['90s', ['1', '60'], '90s is not supported for this market. Allowed: multiples of 1 minute, up to 24 hours.'],
    ['400D', ['1', '60'], '400D is not supported for this market. Allowed: multiples of 1 minute, up to 24 hours.'],
    // The menu has no entry for an interval past the limits, so a listed one could not be picked again.
    [
      '48h',
      ['1', '60', '2880'],
      '48h is not supported for this market. Allowed: multiples of 1 minute, up to 24 hours.',
    ],
    ['60s', ['30S'], '60s is not supported for this market. Allowed: multiples of 30 seconds, up to 59 seconds.'],
    [
      '25h',
      ['3', '5', '1D'],
      '25h is not supported for this market. Allowed: multiples of 3 minutes, 5 minutes or 1 day, up to 24 hours or 365 days.',
    ],
  ])('says what this market allows when %s is too long', async (typed, feed, message) => {
    const { topBar, submit, error, onIntervalChange } = openCustomIntervalDialog(
      `topbar-custom-timeframe-too-long-${typed}`,
      feed,
    );
    await submit(typed);

    expect(error()?.textContent).toBe(message);
    expect(onIntervalChange).not.toHaveBeenCalled();

    topBar.unmount();
  });

  it.each([
    ['1', '1m'],
    ['45', '45m'],
    ['480', '8h'],
    ['3D', '3D'],
    ['1M', '1M'],
    ['10S', '10s'],
    ['D', '1D'],
    ['S', '1s'],
  ])('fills the dialog with %s as the menu writes it, ready to type over', async (interval, shown) => {
    getChartStore(`topbar-custom-timeframe-prefill-${interval}`).settings.setKey(
      'interval',
      interval as ResolutionString,
    );
    const { topBar, input, submit, onIntervalChange } = openCustomIntervalDialog(
      `topbar-custom-timeframe-prefill-${interval}`,
      interval === 'D' || interval === 'S' ? [interval] : ['1S', '1', '1D', '1W', '1M'],
    );

    expect(input.value).toBe(shown);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, shown.length]);
    await submit(input.value);
    expect(onIntervalChange).toHaveBeenLastCalledWith(interval);

    topBar.unmount();
  });

  it('rejects custom intervals unsupported by the active datafeed', async () => {
    const alert = vi.spyOn(window, 'alert');
    const { topBar, input, submit, error, onIntervalChange } = openCustomIntervalDialog(
      'topbar-custom-timeframe-unsupported',
      ['1', '60'],
    );
    await submit('1D');

    expect(error()?.textContent).toBe(
      '1 day is not supported for this market. Allowed: multiples of 1 minute, up to 24 hours.',
    );
    expect(input.closest<HTMLElement>('[role="dialog"]')!.style.display).toBe('flex');
    expect(onIntervalChange).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();

    await submit('1');
    expect(onIntervalChange).toHaveBeenLastCalledWith('1');

    topBar.unmount();
  });

  // TEAL-850: every interval the venue lacked was refused, so nothing could be added.
  it('accepts a custom interval the chart can build from a native one', async () => {
    const { topBar, submit, error, onIntervalChange } = openCustomIntervalDialog('topbar-custom-timeframe-derived', [
      '1',
      '60',
    ]);
    await submit('4h');

    expect(error()?.textContent ?? '').toBe('');
    expect(onIntervalChange).toHaveBeenLastCalledWith('240');

    topBar.unmount();
  });

  // Review of #1661 (F6): an added 45 switched the chart, but no menu offered it again.
  it('keeps an added custom interval selectable after a remount', async () => {
    const first = openCustomIntervalDialog('topbar-custom-timeframe-kept', ['1', '60']);
    await first.submit('45');
    expect(first.onIntervalChange).toHaveBeenLastCalledWith('45');
    first.topBar.unmount();

    const onIntervalChange = vi.fn();
    const topBar = new ChartTopBar({ chartKey: 'topbar-custom-timeframe-kept', symbol: 'BTCUSDT', onIntervalChange });
    topBar.mount(document.body);
    topBar.setSupportedResolutions(['1', '60']);
    expect(topBar.getElement().textContent).toContain('45m');
    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((el) =>
      el.textContent?.startsWith('45 minutes'),
    );
    expect(item).toBeDefined();
    expect(document.querySelector('button[aria-label="Remove 45 minutes favorite"]')).not.toBeNull();
    topBar.unmount();
  });

  // F8: 1000000000D was accepted and asked the venue for 301 billion daily bars.
  it('refuses custom intervals beyond a day of minutes, a year of days, or 12 months', async () => {
    const { topBar, submit, error, onIntervalChange } = openCustomIntervalDialog('topbar-custom-timeframe-bounded', [
      '1',
      '1D',
    ]);
    await submit('1000000000D');
    expect(error()?.textContent).toBe(
      '1000000000D is not supported for this market. Allowed: multiples of 1 minute or 1 day, up to 24 hours or 365 days.',
    );
    expect(onIntervalChange).not.toHaveBeenCalled();
    topBar.unmount();
  });

  it('gives every limit when the datafeed lists no resolutions', async () => {
    const { topBar, submit, error, onIntervalChange } = openCustomIntervalDialog('topbar-custom-timeframe-no-list', []);
    await submit('60s');
    expect(error()?.textContent).toBe('Enter at most 59 seconds, 24 hours, 365 days, 52 weeks or 12 months.');
    await submit('45');
    expect(onIntervalChange).toHaveBeenLastCalledWith('45');
    topBar.unmount();
  });

  // TEAL-854: each star adds or removes a top-bar button before the chevron, and the
  // re-render re-anchored the open menu to the chevron's new place.
  it('keeps the open interval menu still while timeframes are starred', () => {
    const topBar = new ChartTopBar({ chartKey: 'topbar-interval-menu-anchor', symbol: 'BTCUSDT' });
    topBar.mount(document.body);
    // Laid out like the real bar: the chevron sits after every button before it.
    const buttonsBefore = (el: HTMLElement) =>
      [...topBar.getElement().querySelectorAll('button')].indexOf(el as HTMLButtonElement);
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const left = this.getAttribute('aria-label') === 'Select interval' ? 30 * buttonsBefore(this) : 0;
      return new DOMRect(left, 40, 24, 24);
    });
    const menuLeft = () => document.querySelector<HTMLElement>('[role="menu"]')?.style.left;

    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    const opened = menuLeft();
    document.querySelector<HTMLButtonElement>('button[aria-label="Add 6 hours favorite"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Add 12 hours favorite"]')?.click();
    expect(menuLeft()).toBe(opened);

    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    expect(menuLeft()).not.toBe(opened);

    rect.mockRestore();
    topBar.unmount();
  });

  it('persists interval favorites in chart UI preferences', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-timeframe-favorites',
      symbol: 'BTCUSDT',
    });
    topBar.mount(document.body);

    expect(topBar.getElement().textContent).toContain('2h');

    document.querySelector<HTMLButtonElement>('button[aria-label="Select interval"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Remove 2 hours favorite"]')?.click();

    expect(topBar.getElement().textContent).not.toContain('2h');

    topBar.unmount();

    const reopenedTopBar = new ChartTopBar({
      chartKey: 'topbar-timeframe-favorites',
      symbol: 'BTCUSDT',
    });
    reopenedTopBar.mount(document.body);

    expect(reopenedTopBar.getElement().textContent).not.toContain('2h');

    reopenedTopBar.unmount();
  });

  describe('a drawing rail on a low chart', () => {
    /** Nothing is laid out here, so the rail's body has this height and what scrolls has that of its rows. */
    const mountRail = (size: number | (() => number), state: Partial<UserDrawingState> = {}) => {
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
        if (this.style.overflowY === 'auto') return parseFloat(this.style.height);
        return typeof size === 'number' ? size : size();
      });
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.querySelectorAll('button[aria-pressed]').length * 30;
      });
      const topBar = new ChartTopBar({
        chartKey: `rail-${typeof size === 'number' ? size : 'any'}`,
        symbol: 'BTCUSDT',
        userDrawingState: { ...baseDrawingState, ...state },
      });
      topBar.mount(document.body);
      const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
      const read = () => {
        const list = document.querySelector<HTMLElement>('[aria-label="Drawing tool category list"]')!;
        const scroller = list.parentElement!;
        return {
          list,
          scroller,
          up: button('Show the drawing tools above'),
          down: button('Show more drawing tools below'),
          lowerScrolls: scroller.contains(button('Zoom in')),
          tool: button('Brushes drawing tools').style.height,
        };
      };
      onTestFinished(() => {
        topBar.unmount();
        vi.restoreAllMocks();
      });
      return { topBar, button, read };
    };

    it.each([
      [900, '34px', '2px'],
      [690, '34px', '1px'],
      [616, '31px', '0px'],
      [592, '30px', '0px'],
      // No room for the dividers any more, but for every tool.
      [583, '30px', '0px'],
      [570, '30px', '0px'],
    ])('moves the tools closer together before it hides any: %i px', (height, tool, gap) => {
      const rail = mountRail(height).read();
      expect([rail.tool, rail.list.style.gap, rail.up.style.display, rail.down.style.display]).toEqual([
        tool,
        gap,
        'none',
        'none',
      ]);
    });

    it.each([697, 684])('shows every tool on a touch screen of %i px, without the dividers', (height) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') }));
      onTestFinished(() => void vi.unstubAllGlobals());
      const rail = mountRail(height).read();
      expect([rail.scroller.style.overflowY, rail.up.style.display, rail.list.style.gap]).toEqual(['visible', 'none', '2px']);
      // With `hidden` the browser would let it scroll all the same.
      expect(rail.scroller.style.overflowX).toBe('clip');
    });

    it('goes on by whole tools with the arrow on a touch screen, where they are further apart', () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') }));
      onTestFinished(() => void vi.unstubAllGlobals());
      const { down, scroller } = mountRail(500).read();
      const scrollBy = vi.fn();
      scroller.scrollBy = scrollBy as never;
      down.click();
      expect([scroller.style.height, scroller.style.overflowX]).toEqual([`${12 * 36}px`, 'hidden']);
      expect(scrollBy.mock.lastCall![0].top).toBe(11 * 36);
    });

    it.each([
      ['mouse', 30],
      ['touch', 36],
    ])('has room for everything it shows at every height from 200 to 1200 px: %s', (pointer, tightest) => {
      let height = 1_200;
      let resize = () => {};
      vi.stubGlobal('matchMedia', () => ({ matches: pointer === 'touch' }));
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            resize = callback;
          }
          observe() {}
          disconnect() {}
        },
      );
      onTestFinished(() => void vi.unstubAllGlobals());
      const { button, read } = mountRail(() => height);
      const { down, list, scroller, up } = read();
      const lowerTool = button('Zoom in');
      const toggles = lowerTool.parentElement!;
      const divider = [...toggles.children].find((child) => child.tagName !== 'BUTTON') as HTMLElement;
      const dividers = [...toggles.children].filter((child) => child.tagName !== 'BUTTON').length;
      const px = (value: string) => parseFloat(value) || 0;
      const column = (group: HTMLElement) => {
        const count = group.children.length;
        const { gap, marginTop, paddingBottom } = group.style;
        const [above, , below] = divider.style.margin.split(' ');
        const lines = group === toggles ? dividers : 0;
        const tools = (count - lines) * px(lowerTool.style.height);
        const spaces = px(marginTop) + px(paddingBottom) + px(gap) * (count - 1);
        return tools + spaces + lines * (1 + px(above!) + px(below ?? above!));
      };

      for (; height >= 200; height--) {
        resize();
        const isScrolling = scroller.style.overflowY === 'auto';
        const isLowerInside = scroller.contains(toggles);
        const content = column(list) + (isLowerInside ? column(toggles) : 0);
        const shown = isScrolling ? px(scroller.style.height) : content;
        const arrows = isScrolling ? px(up.style.height) + px(down.style.height) : 0;
        expect(shown + arrows + (isLowerInside ? 0 : column(toggles)), `${height} px`).toBeLessThanOrEqual(height);
        expect([up.style.display, down.style.display], `${height} px`).toEqual(
          isScrolling ? ['flex', 'flex'] : ['none', 'none'],
        );
        // The start, the end and so every stop between them show whole tools.
        if (isScrolling) expect([shown % tightest, content % tightest, content > shown], `${height} px`).toEqual([0, 0, true]);
      }
    });

    it('takes a pinned menu along with its tool, and closes any other', () => {
      const { button, read } = mountRail(500);
      const tool = button('Brushes drawing tools');
      const menu = document.getElementById(tool.getAttribute('aria-controls')!)!;
      let top = 200;
      vi.spyOn(tool, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect);
      const scrollTo = (next: number) => {
        top = next;
        read().scroller.dispatchEvent(new Event('scroll'));
      };
      tool.click();
      menu.querySelector<HTMLButtonElement>('button[aria-label="Pin drawing tools"]')!.click();
      scrollTo(140);
      expect([menu.style.display, menu.style.top]).toEqual(['block', '140px']);
      menu.querySelector<HTMLButtonElement>('button[aria-label="Unpin drawing tools"]')!.click();
      scrollTo(80);
      expect(menu.style.display).toBe('none');
    });

    it.each([
      [500, '210px', false],
      [420, '150px', false],
      // The brushes would be out of sight beside the lower group, so all scrolls.
      [366, '330px', true],
      [216, '180px', true],
    ])('scrolls by whole tools when that is not enough: %i px', (height, shown, lowerScrolls) => {
      const rail = mountRail(height).read();
      expect([rail.scroller.style.height, rail.scroller.style.overflowY, rail.lowerScrolls]).toEqual([
        shown,
        'auto',
        lowerScrolls,
      ]);
      expect([rail.up.style.visibility, rail.down.style.visibility]).toEqual(['hidden', 'visible']);
    });

    it('says at which end there is more, scrolls with the arrow, and hands the focus on at the end', () => {
      const { button, read } = mountRail(500);
      const { down, scroller, up } = read();
      const scrollBy = vi.fn(({ top }: { top: number }) => {
        scroller.scrollTop = Math.min(330 - 210, scroller.scrollTop + top);
        scroller.dispatchEvent(new Event('scroll'));
      });
      scroller.scrollBy = scrollBy as never;
      down.focus();
      scroller.scrollTop = 30;
      scroller.dispatchEvent(new Event('scroll'));
      expect([up.style.visibility, down.style.visibility]).toEqual(['visible', 'visible']);
      down.click();
      expect(scrollBy.mock.lastCall![0].top).toBe(180);
      expect([up.style.visibility, down.style.visibility]).toEqual(['visible', 'hidden']);
      expect(document.activeElement).toBe(button('Icons drawing tools'));
    });

    it('stays scrolled when a tool is used, and keeps the last tool of a group', () => {
      const { topBar, button, read } = mountRail(500);
      const before = read().scroller;
      before.scrollTop = 60;
      before.dispatchEvent(new Event('scroll'));
      topBar.setUserDrawingState({ ...baseDrawingState, activeTool: 'highlighter' });
      const highlighter = button('Brushes drawing tools').innerHTML;
      topBar.setUserDrawingState({ ...baseDrawingState, activeTool: 'select' });
      expect(read().scroller).not.toBe(before);
      expect(read().scroller.scrollTop).toBe(60);
      expect(button('Brushes drawing tools').innerHTML).toBe(highlighter);
    });
  });

  it('renders drawing tools from shared descriptors and dispatches tool changes', () => {
    const onTool = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-tools',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, activeTool: 'rectangle' },
      onUserDrawingToolSelect: onTool,
    });
    topBar.mount(document.body);

    const rectangle = document.querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]');
    const trendLine = document.querySelector<HTMLButtonElement>('button[aria-label="Trend line"]');

    const linesCategory = document.querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]');
    const linesMenu = document.querySelector<HTMLButtonElement>('button[aria-label="Lines menu"]');
    const shapesCategory = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Geometric Shapes drawing tools"]',
    );
    const categoryRail = document.querySelector<HTMLElement>('[aria-label="Drawing tool categories"]');
    const categoryList = document.querySelector<HTMLElement>('[aria-label="Drawing tool category list"]');

    expect(linesCategory).not.toBeNull();
    expect(shapesCategory).not.toBeNull();
    expect(categoryRail).not.toBeNull();
    expect(categoryList).not.toBeNull();
    expect(topBar.getElement().contains(categoryRail)).toBe(false);
    expect(topBar.getElement().style.overflowX).toBe('auto');
    expect(topBar.getElement().style.overflowY).toBe('hidden');
    expect(categoryRail?.style.overflow).toBe('visible');
    const railBody = categoryList?.parentElement?.parentElement;
    expect(railBody?.parentElement).toBe(categoryRail);
    expect(railBody?.style.overflow).toBe('hidden');
    expect(railBody?.style.minHeight).toBe('0px');
    expect(railBody?.contains(document.querySelector('button[aria-label="Measure date and price range"]'))).toBe(true);
    expect(categoryList?.contains(document.querySelector('button[aria-label="Measure date and price range"]'))).toBe(
      false,
    );
    expect(shapesCategory?.getAttribute('aria-pressed')).toBe('true');
    expect(linesCategory?.getAttribute('aria-pressed')).toBe('false');
    expect(linesCategory?.getAttribute('aria-haspopup')).toBe('menu');
    expect(linesCategory?.getAttribute('aria-controls')).toBe('tealchart-drawing-tools-lines');
    expect(document.getElementById('tealchart-drawing-tools-lines')?.getAttribute('role')).toBe('menu');
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('false');
    linesCategory?.click();
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');
    expect(onTool).not.toHaveBeenCalled();
    linesCategory?.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');
    expect(document.body.textContent).toContain('Lines');
    expect(document.body.textContent).toContain('Channels');
    expect(document.body.textContent).toContain('Gann and Fibonacci');
    expect(rectangle?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Pin drawing tools"]')).not.toBeNull();
    // Flyout rows surface the keyboard hint so the hotkeys are discoverable.
    expect(trendLine?.getAttribute('title')).toBe('Trend line (Alt+T)');
    expect(rectangle?.getAttribute('title')).toBe('Rectangle');
    trendLine?.click();
    expect(onTool).toHaveBeenCalledWith('trendLine');
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('false');

    linesMenu?.click();
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('false');

    linesMenu?.click();
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('false');
    expect(pressEscape().defaultPrevented).toBe(false);

    topBar.setUserDrawingState({ ...baseDrawingState, activeTool: 'trendLine' });
    expect(
      document.querySelector<HTMLButtonElement>('button[aria-label="Trend line"]')?.getAttribute('aria-pressed'),
    ).toBe('true');

    const currentShapesCategory = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Geometric Shapes drawing tools"]',
    );
    document.querySelector<HTMLButtonElement>('button[aria-label="Geometric Shapes menu"]')?.click();
    expect(currentShapesCategory?.getAttribute('aria-expanded')).toBe('true');
    document.querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')?.click();
    expect(onTool).toHaveBeenCalledWith('rectangle');
    topBar.setUserDrawingState({ ...baseDrawingState, activeTool: 'rectangle' });
    expect(
      document.querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')?.getAttribute('aria-pressed'),
    ).toBe('true');

    topBar.unmount();
  });

  it('toggles tool favorites from the flyout star buttons without selecting the tool', () => {
    const onTool = vi.fn();
    const onToggleFavorite = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-favorites',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, favoriteTools: ['trendLine'] },
      onUserDrawingToolSelect: onTool,
      onUserDrawingToggleFavoriteTool: onToggleFavorite,
    });
    topBar.mount(document.body);

    document.querySelector<HTMLButtonElement>('button[aria-label="Lines menu"]')?.click();

    const removeTrend = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Trend line from favorites"]',
    );
    expect(removeTrend).not.toBeNull();
    expect(removeTrend?.getAttribute('aria-pressed')).toBe('true');

    const addHorizontal = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Add Horizontal line to favorites"]',
    );
    expect(addHorizontal).not.toBeNull();
    expect(addHorizontal?.getAttribute('aria-pressed')).toBe('false');

    addHorizontal?.click();
    expect(onToggleFavorite).toHaveBeenCalledWith('horizontalLine');
    removeTrend?.click();
    expect(onToggleFavorite).toHaveBeenCalledWith('trendLine');
    expect(onTool).not.toHaveBeenCalled();

    topBar.unmount();
  });

  it('dispatches audited placement tools from the rendered drawing sidebar', () => {
    const onTool = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-placement-audit-tools',
      symbol: 'BTCUSDT',
      userDrawingState: baseDrawingState,
      onUserDrawingToolSelect: onTool,
    });
    topBar.mount(document.body);

    for (const { tool, label, categoryLabel } of auditedPlacementToolbarTools) {
      const category = document.querySelector<HTMLButtonElement>(`button[aria-label="${categoryLabel} drawing tools"]`);
      expect(category, categoryLabel).not.toBeNull();
      document.querySelector<HTMLButtonElement>(`button[aria-label="${categoryLabel} menu"]`)?.click();

      const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      expect(button, label).not.toBeNull();
      button?.click();
      expect(onTool).toHaveBeenLastCalledWith(tool);
      expect(category?.getAttribute('aria-expanded')).toBe('false');
    }

    expect(onTool).toHaveBeenCalledTimes(auditedPlacementToolbarTools.length);
    topBar.unmount();
  });

  it('keeps a drawing tool flyout open when pinned', () => {
    const onTool = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-tools-pinned',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, activeTool: 'rectangle' },
      onUserDrawingToolSelect: onTool,
    });
    topBar.mount(document.body);

    const linesCategory = document.querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]');
    document.querySelector<HTMLButtonElement>('button[aria-label="Lines menu"]')?.click();
    const pinButton = document
      .getElementById('tealchart-drawing-tools-lines')
      ?.querySelector<HTMLButtonElement>('button[aria-label="Pin drawing tools"]');
    expect(pinButton).not.toBeNull();
    pinButton?.click();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Unpin drawing tools"]')).not.toBeNull();

    document.querySelector<HTMLButtonElement>('button[aria-label="Trend line"]')?.click();
    expect(onTool).toHaveBeenCalledWith('trendLine');
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');

    expect(pressEscape().defaultPrevented).toBe(true);
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('false');

    topBar.unmount();
  });

  it('gives Escape to a dialog over a pinned drawing tool flyout', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-tools-pinned-dialog',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, activeTool: 'trendLine' },
    });
    topBar.mount(document.body);
    document.querySelector<HTMLButtonElement>('button[aria-label="Lines menu"]')?.click();
    document
      .getElementById('tealchart-drawing-tools-lines')
      ?.querySelector<HTMLButtonElement>('button[aria-label="Pin drawing tools"]')
      ?.click();
    const dialog = new Modal({ title: 'Settings' });
    dialog.mount(document.body);
    dialog.open();

    pressEscape();
    expect(dialog.isOpen()).toBe(false);

    dialog.unmount();
    topBar.unmount();
  });

  it('clears a pinned drawing tool flyout when switching categories', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-tools-pinned-switch',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, activeTool: 'trendLine' },
    });
    topBar.mount(document.body);

    const linesCategory = document.querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]');
    linesCategory?.click();
    document
      .getElementById('tealchart-drawing-tools-lines')
      ?.querySelector<HTMLButtonElement>('button[aria-label="Pin drawing tools"]')
      ?.click();
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('true');

    document.querySelector<HTMLButtonElement>('button[aria-label="Geometric Shapes drawing tools"]')?.click();
    expect(linesCategory?.getAttribute('aria-expanded')).toBe('false');

    topBar.setUserDrawingState({ ...baseDrawingState, activeTool: 'rectangle' });
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');

    topBar.unmount();
  });

  it('mounts drawing tools in a dedicated overlay parent when provided', () => {
    const overlayParent = document.createElement('div');
    const chromeParent = document.createElement('div');
    document.body.append(chromeParent, overlayParent);

    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-overlay-parent',
      symbol: 'BTCUSDT',
      userDrawingState: baseDrawingState,
      drawingOverlayParent: overlayParent,
    });
    topBar.mount(chromeParent);

    const categoryRail = document.querySelector<HTMLElement>('[aria-label="Drawing tool categories"]');
    expect(categoryRail).not.toBeNull();
    expect(overlayParent.contains(categoryRail)).toBe(true);
    expect(topBar.getElement().contains(categoryRail)).toBe(false);

    topBar.unmount();
  });

  it('collapses the left drawing rail and persists the preference by chart key', () => {
    const chartKey = 'topbar-drawing-rail-collapse';
    const topBar = new ChartTopBar({
      chartKey,
      symbol: 'BTCUSDT',
      userDrawingState: baseDrawingState,
    });
    topBar.mount(document.body);

    const expandedRail = document.querySelector<HTMLElement>('[aria-label="Drawing tool categories"]');
    expect(expandedRail?.getAttribute('aria-expanded')).toBe('true');
    expect(expandedRail?.style.transition).toContain('transform');
    expect(expandedRail?.style.width).toBe('50px');
    expect(topBar.getElement().style.marginLeft).toBe('50px');
    expect(document.querySelector<HTMLElement>('[aria-label="Drawing tool category list"]')).not.toBeNull();
    const collapseButton = document.querySelector<HTMLButtonElement>('button[aria-label="Collapse drawing toolbar"]');
    expect(collapseButton?.style.position).toBe('absolute');
    expect(collapseButton?.style.bottom).toBe('10px');
    expect(collapseButton?.style.right).toBe('-14px');
    expect(collapseButton?.style.width).toBe('14px');
    expect(collapseButton?.style.height).toBe('38px');

    collapseButton?.click();

    const collapsedRail = document.querySelector<HTMLElement>('[aria-label="Drawing tool categories"]');
    expect(collapsedRail?.getAttribute('aria-expanded')).toBe('false');
    expect(collapsedRail?.style.transition).toContain('transform');
    expect(collapsedRail?.style.width).toBe('50px');
    expect(topBar.getElement().style.marginLeft).toBe('0px');
    expect(document.querySelector<HTMLElement>('[aria-label="Drawing tool category list"]')).toBeNull();
    const expandButton = document.querySelector<HTMLButtonElement>('button[aria-label="Expand drawing toolbar"]');
    expect(expandButton).not.toBeNull();
    expect(expandButton?.style.position).toBe('absolute');
    expect(expandButton?.style.bottom).toBe('10px');
    expect(expandButton?.style.right).toBe('-14px');

    topBar.unmount();
    if (typeof window.localStorage.clear === 'function') {
      clearChartStoreCache();
    }
    document.body.innerHTML = '';

    const restoredTopBar = new ChartTopBar({
      chartKey,
      symbol: 'BTCUSDT',
      userDrawingState: baseDrawingState,
    });
    restoredTopBar.mount(document.body);

    expect(
      document.querySelector<HTMLElement>('[aria-label="Drawing tool categories"]')?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(document.querySelector<HTMLElement>('[aria-label="Drawing tool categories"]')?.style.transform).toBe(
      'translateX(-50px)',
    );
    expect(restoredTopBar.getElement().style.marginLeft).toBe('0px');
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Expand drawing toolbar"]')).not.toBeNull();

    restoredTopBar.unmount();
  });

  it('toggles magnet and keep-drawing modes from the rail bottom toggles', () => {
    const onMagnet = vi.fn();
    const onStay = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-rail-toggles',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, magnetMode: 'off', stayInDrawingMode: false },
      onUserDrawingMagnetModeChange: onMagnet,
      onUserDrawingStayInDrawingModeChange: onStay,
    });
    topBar.mount(document.body);

    const magnet = document.querySelector<HTMLButtonElement>('button[aria-label="Magnet snap off"]');
    const stay = document.querySelector<HTMLButtonElement>('button[aria-label="Keep drawing mode off"]');
    expect(magnet).not.toBeNull();
    expect(stay).not.toBeNull();
    expect(magnet?.getAttribute('aria-pressed')).toBe('false');

    magnet?.click();
    expect(onMagnet).toHaveBeenCalledWith('strong');
    stay?.click();
    expect(onStay).toHaveBeenCalledWith(true);

    topBar.setUserDrawingState({ ...baseDrawingState, magnetMode: 'strong', stayInDrawingMode: true });
    const magnetOn = document.querySelector<HTMLButtonElement>('button[aria-label="Magnet snap on"]');
    expect(magnetOn?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Keep drawing mode on"]')).not.toBeNull();
    magnetOn?.click();
    expect(onMagnet).toHaveBeenCalledWith('off');

    topBar.unmount();
  });

  it('drives lock/hide/clear-all from the rail with inverse labels and a clear confirm', () => {
    const onVisibility = vi.fn();
    const onLocked = vi.fn();
    const onClear = vi.fn();
    const allHiddenLocked = {
      ...baseDrawingState,
      drawings: [
        {
          id: 'a',
          kind: 'horizontalLine' as const,
          paneId: 'main',
          visible: false,
          locked: true,
          createdAt: 1,
          updatedAt: 1,
          style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' as const },
          price: 10,
        },
      ],
    };
    const topBar = new ChartTopBar({
      chartKey: 'topbar-rail-actions',
      symbol: 'BTCUSDT',
      userDrawingState: allHiddenLocked,
      onUserDrawingVisibilityChange: onVisibility,
      onUserDrawingLockedChange: onLocked,
      onUserDrawingClearAll: onClear,
    });
    topBar.mount(document.body);

    // Everything hidden + locked: the single toggles flip to their inverse labels.
    const unlock = document.querySelector<HTMLButtonElement>('button[aria-label="Unlock all drawings"]');
    const show = document.querySelector<HTMLButtonElement>('button[aria-label="Show all drawings"]');
    expect(unlock?.getAttribute('aria-pressed')).toBe('true');
    expect(show?.getAttribute('aria-pressed')).toBe('true');
    unlock?.click();
    expect(onLocked).toHaveBeenCalledWith(false, { drawingIds: ['a'], includeLocked: true });
    show?.click();
    expect(onVisibility).toHaveBeenCalledWith(true, { drawingIds: ['a'], includeLocked: true });

    // Cancelling the confirm must not clear.
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    document.querySelector<HTMLButtonElement>('button[aria-label="Clear all drawings"]')?.click();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(onClear).not.toHaveBeenCalled();
    confirmSpy.mockRestore();

    topBar.unmount();
  });

  it('renders a draggable floating favorites bar that selects tools and reports moves', () => {
    const overlayParent = document.createElement('div');
    document.body.append(overlayParent);
    const onTool = vi.fn();
    const onMove = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-favorites-bar',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, favoriteTools: ['trendLine', 'horizontalLine'] },
      drawingOverlayParent: overlayParent,
      onUserDrawingToolSelect: onTool,
      onUserDrawingFavoriteToolbarMove: onMove,
    });
    topBar.mount(document.body);

    const bar = overlayParent.querySelector<HTMLElement>('[aria-label="Favorite drawing tools"]');
    expect(bar).not.toBeNull();
    // TEAL-851: the overlay root is pointer-events: none, so the bar has to opt back in,
    // and chart input has to leave presses on it alone. jsdom does no hit testing.
    overlayParent.style.pointerEvents = 'none';
    expect(getComputedStyle(bar!).pointerEvents).toBe('auto');
    expect(isChartChromeTarget(bar!.querySelector('button'))).toBe(true);
    const handle = bar?.querySelector<HTMLElement>('[aria-label="Drag favorites toolbar"]');
    expect(handle).not.toBeNull();
    const tools = Array.from(bar?.querySelectorAll('button[aria-label]') ?? []).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(tools).toEqual(['Trend line', 'Horizontal line']);

    bar?.querySelector<HTMLButtonElement>('button[aria-label="Trend line"]')?.click();
    expect(onTool).toHaveBeenCalledWith('trendLine');

    handle?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 160, clientY: 140 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 160, clientY: 140 }));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.calls[0]?.[0]).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });

    topBar.setUserDrawingState({ ...baseDrawingState, favoriteTools: [] });
    expect(overlayParent.querySelector('[aria-label="Favorite drawing tools"]')).toBeNull();

    topBar.unmount();
  });

  it('does not press the favourite tool on the floating bar while the ruler is on (TEAL-855)', () => {
    const overlayParent = document.createElement('div');
    document.body.append(overlayParent);
    const state = { ...baseDrawingState, activeTool: 'trendLine' as const, favoriteTools: ['trendLine' as const] };
    const topBar = new ChartTopBar({
      chartKey: 'topbar-favorites-bar-measuring',
      symbol: 'BTCUSDT',
      userDrawingState: state,
      drawingOverlayParent: overlayParent,
    });
    topBar.mount(document.body);
    const favourite = () =>
      overlayParent.querySelector<HTMLButtonElement>(
        '[aria-label="Favorite drawing tools"] button[aria-label="Trend line"]',
      );
    expect(favourite()?.getAttribute('aria-pressed')).toBe('true');

    topBar.setUserDrawingState({ ...state, measureMode: 'on' });
    expect(favourite()?.getAttribute('aria-pressed')).toBe('false');

    topBar.unmount();
  });

  it('shows the active tool icon on its category button', () => {
    const topBar = new ChartTopBar({
      chartKey: 'topbar-active-category-icon',
      symbol: 'BTCUSDT',
      userDrawingState: { ...baseDrawingState, activeTool: 'horizontalLine' },
    });
    topBar.mount(document.body);

    const expectedIcon = (tool: UserDrawingTool): string => {
      const iconName = resolveDrawingToolIconName(tool);
      return renderDrawingIcon(iconName ?? '', { size: 20 })?.outerHTML ?? '';
    };

    const linesCategory = document.querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]');
    expect(linesCategory?.querySelector('svg')?.outerHTML).toBe(expectedIcon('horizontalLine'));

    topBar.setUserDrawingState({ ...baseDrawingState, activeTool: 'rectangle' });
    expect(
      document.querySelector<HTMLButtonElement>('button[aria-label="Lines drawing tools"]')?.querySelector('svg')
        ?.outerHTML,
    ).toBe(expectedIcon('horizontalLine'));
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Geometric Shapes drawing tools"]')
        ?.querySelector('svg')?.outerHTML,
    ).toBe(expectedIcon('rectangle'));

    topBar.unmount();
  });

  it('enables selected drawing actions from drawing state', () => {
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();
    const onCancel = vi.fn();
    const onClear = vi.fn();
    const onMeasureModeChange = vi.fn();
    const onZoomIn = vi.fn();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onZOrder = vi.fn();
    const onCopy = vi.fn();
    const onProperties = vi.fn();
    const onObjectTree = vi.fn();
    const onTextEdit = vi.fn();
    const onVisibility = vi.fn();
    const onLocked = vi.fn();
    const onDuplicateEditDrag = vi.fn();
    const onSaveDefault = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-actions',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        activeTool: 'trendLine',
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'back',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
            price: 8,
          },
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
          {
            id: 'front',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
            price: 12,
          },
        ],
      },
      userDrawingCommandAvailability: { canUndo: true, canRedo: true },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingDuplicateSelected: onDuplicate,
      onUserDrawingDuplicateEditDragChange: onDuplicateEditDrag,
      onUserDrawingSaveSelectedStyleAsDefault: onSaveDefault,
      onUserDrawingCopySelected: onCopy,
      onUserDrawingDeleteSelected: onDelete,
      onUserDrawingCancelDraft: onCancel,
      onUserDrawingClearAll: onClear,
      onUserDrawingMeasureModeChange: onMeasureModeChange,
      onUserDrawingZoomIn: onZoomIn,
      onUserDrawingUndo: onUndo,
      onUserDrawingRedo: onRedo,
      onUserDrawingZOrderChange: onZOrder,
      onUserDrawingPropertiesOpen: onProperties,
      onUserDrawingObjectTreeOpen: onObjectTree,
      onUserDrawingTextEditOpen: onTextEdit,
      onUserDrawingVisibilityChange: onVisibility,
      onUserDrawingLockedChange: onLocked,
    });
    const chartSurface = document.createElement('div');
    const chartGestureTarget = document.createElement('button');
    chartGestureTarget.setAttribute('aria-label', 'Chart gesture target');
    chartSurface.appendChild(chartGestureTarget);
    document.body.appendChild(chartSurface);
    topBar.mount(chartSurface);

    const selectedActionSurface = document.querySelector<HTMLElement>('[aria-label="Selected drawing actions"]');
    expect(selectedActionSurface).not.toBeNull();
    expect(selectedActionSurface?.style.pointerEvents).toBe('auto');

    const onSurfaceMouseDownFallthrough = vi.fn();
    const onSurfaceMouseUpFallthrough = vi.fn();
    const onSurfaceClickFallthrough = vi.fn();
    document.body.addEventListener('mousedown', onSurfaceMouseDownFallthrough);
    document.body.addEventListener('mouseup', onSurfaceMouseUpFallthrough);
    document.body.addEventListener('click', onSurfaceClickFallthrough);
    selectedActionSurface?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    selectedActionSurface?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    selectedActionSurface?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onSurfaceMouseDownFallthrough).not.toHaveBeenCalled();
    expect(onSurfaceMouseUpFallthrough).not.toHaveBeenCalled();
    expect(onSurfaceClickFallthrough).not.toHaveBeenCalled();
    document.body.removeEventListener('mousedown', onSurfaceMouseDownFallthrough);
    document.body.removeEventListener('mouseup', onSurfaceMouseUpFallthrough);
    document.body.removeEventListener('click', onSurfaceClickFallthrough);

    const onChartAreaClick = vi.fn();
    chartSurface.addEventListener('click', onChartAreaClick);
    chartGestureTarget.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onChartAreaClick).toHaveBeenCalledTimes(1);
    chartSurface.removeEventListener('click', onChartAreaClick);

    document.querySelector<HTMLButtonElement>('button[aria-label="Open selected drawing properties"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Open drawing object tree"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Copy selected drawing"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Duplicate selected drawing"]')?.click();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Duplicate while dragging selected drawing"]')
      ?.click();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Set as default style for this drawing type"]')
      ?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Delete selected drawing"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Bring selected drawing forward"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Send selected drawing backward"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Bring selected drawing to front"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Send selected drawing to back"]')?.click();

    expect(onProperties).toHaveBeenCalledTimes(1);
    expect(onObjectTree).toHaveBeenCalledTimes(1);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(onDuplicateEditDrag).toHaveBeenCalledWith(true);
    expect(onSaveDefault).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onZOrder).toHaveBeenCalledWith('bringForward');
    expect(onZOrder).toHaveBeenCalledWith('sendBackward');
    expect(onZOrder).toHaveBeenCalledWith('bringToFront');
    expect(onZOrder).toHaveBeenCalledWith('sendToBack');

    topBar.setUserDrawingState({
      ...baseDrawingState,
      activeTool: 'trendLine',
      selection: { drawingId: 'h' },
      draft: {
        tool: 'trendLine',
        paneId: 'main',
        anchors: [{ time: 1, price: 10 }],
        style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
        startedAt: 1,
      },
      drawings: [
        {
          id: 'h',
          kind: 'horizontalLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
          price: 10,
        },
        {
          id: 'hidden-locked',
          kind: 'horizontalLine',
          paneId: 'main',
          visible: false,
          locked: true,
          createdAt: 2,
          updatedAt: 2,
          style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
          price: 12,
        },
      ],
    });
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Duplicate selected drawing"]')).toBeNull();
    document.querySelector<HTMLButtonElement>('button[aria-label="Undo drawing command"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Redo drawing command"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Cancel draft drawing"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Measure date and price range"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')?.click();
    // Mixed state (one visible+unlocked, one hidden+locked): the rail shows the
    // single "lock all" / "hide all" toggles, not their inverse labels.
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    document.querySelector<HTMLButtonElement>('button[aria-label="Clear all drawings"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Hide all drawings"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Lock all drawings"]')?.click();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Show all drawings"]')).toBeNull();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Unlock all drawings"]')).toBeNull();
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onMeasureModeChange).toHaveBeenCalledWith(true);
    expect(onZoomIn).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onVisibility).toHaveBeenCalledWith(false, { drawingIds: ['h', 'hidden-locked'], includeLocked: true });
    expect(onLocked).toHaveBeenCalledWith(true, { drawingIds: ['h', 'hidden-locked'] });
    confirmSpy.mockRestore();

    topBar.setUserDrawingState({
      ...baseDrawingState,
      measureMode: 'on',
      selection: { drawingId: 'label' },
      drawings: [
        {
          id: 'label',
          kind: 'textLabel',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
          point: { time: 1, price: 10 },
          text: 'Note',
          textAlign: 'center',
        },
      ],
    });
    document.querySelector<HTMLButtonElement>('button[aria-label="Measure date and price range"]')?.click();
    expect(onMeasureModeChange).toHaveBeenCalledWith(false);
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Measure date and price range"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    document.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing text"]')?.click();
    expect(onTextEdit).toHaveBeenCalledWith('label');

    topBar.setUserDrawingState(baseDrawingState);

    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Duplicate selected drawing"]')).toBeNull();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Delete selected drawing"]')).toBeNull();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Cancel draft drawing"]')?.disabled).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')?.disabled).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Clear all drawings"]')?.disabled).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Hide all drawings"]')?.disabled).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Lock all drawings"]')?.disabled).toBe(true);

    topBar.unmount();
    chartSurface.remove();
  });

  it('rerenders drawing toolbar undo and redo availability changes', () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-undo-redo-availability',
      symbol: 'BTCUSDT',
      userDrawingState: baseDrawingState,
      userDrawingCommandAvailability: { canUndo: false, canRedo: false },
      onUserDrawingUndo: onUndo,
      onUserDrawingRedo: onRedo,
    });
    topBar.mount(document.body);

    const getUndo = () => document.querySelector<HTMLButtonElement>('button[aria-label="Undo drawing command"]');
    const getRedo = () => document.querySelector<HTMLButtonElement>('button[aria-label="Redo drawing command"]');

    expect(getUndo()?.disabled).toBe(true);
    expect(getRedo()?.disabled).toBe(true);

    topBar.setUserDrawingCommandAvailability({ canUndo: true, canRedo: false });
    getUndo()?.click();
    getRedo()?.click();
    expect(getUndo()?.disabled).toBe(false);
    expect(getRedo()?.disabled).toBe(true);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).not.toHaveBeenCalled();

    topBar.setUserDrawingCommandAvailability({ canUndo: false, canRedo: true });
    getUndo()?.click();
    getRedo()?.click();
    expect(getUndo()?.disabled).toBe(true);
    expect(getRedo()?.disabled).toBe(false);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);

    topBar.unmount();
  });

  it('exposes local text edit only for selected text drawings while keeping properties reachable', () => {
    const onProperties = vi.fn();
    const onTextEdit = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-selected-text-action-parity',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingPropertiesOpen: onProperties,
      onUserDrawingTextEditOpen: onTextEdit,
    });
    topBar.mount(document.body);

    document.querySelector<HTMLButtonElement>('button[aria-label="Open selected drawing properties"]')?.click();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing text"]')?.disabled).toBe(true);
    expect(onProperties).toHaveBeenCalledTimes(1);

    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'label' },
      drawings: [
        {
          id: 'label',
          kind: 'textLabel',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
          point: { time: 1, price: 10 },
          text: 'Note',
          textAlign: 'center',
        },
      ],
    });

    document.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing text"]')?.click();
    expect(onTextEdit).toHaveBeenCalledWith('label');
    document.querySelector<HTMLButtonElement>('button[aria-label="Open selected drawing properties"]')?.click();
    expect(onProperties).toHaveBeenCalledTimes(2);

    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'locked-label' },
      drawings: [
        {
          id: 'locked-label',
          kind: 'textLabel',
          paneId: 'main',
          visible: true,
          locked: true,
          createdAt: 1,
          updatedAt: 1,
          style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
          point: { time: 1, price: 10 },
          text: 'Locked',
          textAlign: 'center',
        },
      ],
    });

    document.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing text"]')?.click();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing text"]')?.disabled).toBe(true);
    expect(onTextEdit).toHaveBeenCalledTimes(1);
    document.querySelector<HTMLButtonElement>('button[aria-label="Open selected drawing properties"]')?.click();
    expect(onProperties).toHaveBeenCalledTimes(3);

    topBar.unmount();
  });

  it('dispatches selected drawing style controls', () => {
    const onStyle = vi.fn();
    const onVisibility = vi.fn();
    const onLocked = vi.fn();
    const onTextAlign = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-style',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingStyleChange: onStyle,
      onUserDrawingTextAlignChange: onTextAlign,
      onUserDrawingVisibilityChange: onVisibility,
      onUserDrawingLockedChange: onLocked,
    });
    topBar.mount(document.body);

    openSelectedDrawingStylePopover();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing line color to #22c55e"]')
      ?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="75 percent opacity"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Hide selected drawing border"]')?.click();
    expect(document.querySelector<HTMLElement>('[aria-label="Selected drawing style controls"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('button[aria-label="Duplicate selected drawing"]')?.click();
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Style selected drawing"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(document.querySelector<HTMLElement>('[aria-label="Selected drawing style controls"]')).toBeNull();
    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'h2' },
      drawings: [
        {
          id: 'h2',
          kind: 'horizontalLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 2,
          updatedAt: 2,
          style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
          price: 11,
        },
      ],
    });
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Style selected drawing"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(document.querySelector<HTMLElement>('[aria-label="Selected drawing style controls"]')).toBeNull();
    openSelectedDrawingStylePopover();
    document.querySelector<HTMLButtonElement>('button[aria-label="Hide selected drawing"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Lock selected drawing"]')?.click();

    expect(onStyle).toHaveBeenCalledWith({ lineColor: '#22c55e' });
    expect(onStyle).toHaveBeenCalledWith({ opacity: 0.75 });
    expect(onStyle).toHaveBeenCalledWith({ lineVisible: false });
    expect(onVisibility).toHaveBeenCalledWith(false);
    expect(onLocked).toHaveBeenCalledWith(true, undefined);

    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'marker' },
      drawings: [
        {
          id: 'marker',
          kind: 'highlighter',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 3,
          updatedAt: 3,
          style: { lineColor: '#f5c542', lineWidth: 8, lineStyle: 'solid', opacity: 0.35 },
          points: [
            { time: 1, price: 10 },
            { time: 2, price: 12 },
            { time: 3, price: 11 },
          ],
        },
      ],
    });
    openSelectedDrawingStylePopover();
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Medium highlighter stroke width"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="35 percent highlighter opacity"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');

    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'rect' },
      drawings: [
        {
          id: 'rect',
          kind: 'rectangle',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
            fillColor: 'rgba(245, 197, 66, 0.12)',
          },
          points: [
            { time: 1, price: 10 },
            { time: 2, price: 12 },
          ],
        },
      ],
    });
    openSelectedDrawingStylePopover();
    document
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Cycle selected drawing fill color to rgba(34, 197, 94, 0.12)"]',
      )
      ?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Hide selected drawing fill"]')?.click();

    expect(onStyle).toHaveBeenCalledWith({ fillColor: 'rgba(34, 197, 94, 0.12)' });
    expect(onStyle).toHaveBeenCalledWith({ fillVisible: false });

    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'label' },
      drawings: [
        {
          id: 'label',
          kind: 'textLabel',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
            textColor: '#f5c542',
            fontSize: 14,
            fontFamily: 'sans-serif',
            fontWeight: 'normal',
            fontStyle: 'normal',
          },
          point: { time: 1, price: 10 },
          text: 'Note',
          textAlign: 'center',
        },
      ],
    });
    openSelectedDrawingStylePopover();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing text color to #22c55e"]')
      ?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="12 pixel font size"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="16 pixel font size"]')?.click();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing font family to serif"]')
      ?.click();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing font weight to bold"]')
      ?.click();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing font style to italic"]')
      ?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Underline selected drawing text"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Strike selected drawing text"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Wrap selected drawing text"]')?.click();
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing text alignment to right"]')
      ?.click();

    expect(onStyle).toHaveBeenCalledWith({ textColor: '#22c55e' });
    expect(onStyle).toHaveBeenCalledWith({ fontSize: 12 });
    expect(onStyle).toHaveBeenCalledWith({ fontSize: 16 });
    expect(onStyle).toHaveBeenCalledWith({ fontFamily: 'serif' });
    expect(onStyle).toHaveBeenCalledWith({ fontWeight: 'bold' });
    expect(onStyle).toHaveBeenCalledWith({ fontStyle: 'italic' });
    expect(onStyle).toHaveBeenCalledWith({ textUnderline: true });
    expect(onStyle).toHaveBeenCalledWith({ textLineThrough: true });
    expect(onStyle).toHaveBeenCalledWith({ textWrap: true, textMaxWidth: 180 });
    expect(onTextAlign).toHaveBeenCalledWith('right');

    topBar.setUserDrawingState({
      ...baseDrawingState,
      selection: { drawingId: 'wrapped-label' },
      drawings: [
        {
          id: 'wrapped-label',
          kind: 'textLabel',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
            textWrap: true,
            textMaxWidth: 180,
          },
          point: { time: 1, price: 10 },
          text: 'Note',
          textAlign: 'center',
        },
      ],
    });
    openSelectedDrawingStylePopover();
    document.querySelector<HTMLButtonElement>('button[aria-label="120 pixel text box width"]')?.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="240 pixel text box width"]')?.click();

    expect(onStyle).toHaveBeenCalledWith({ textMaxWidth: 120 });
    expect(onStyle).toHaveBeenCalledWith({ textMaxWidth: 240 });

    topBar.unmount();
  });

  it('dismisses selected style popovers from outside chart gestures without swallowing them', () => {
    const chartSurface = document.createElement('div');
    const chartGestureTarget = document.createElement('button');
    chartGestureTarget.setAttribute('aria-label', 'Chart gesture target');
    chartSurface.appendChild(chartGestureTarget);
    document.body.appendChild(chartSurface);
    const onChartMouseDown = vi.fn();
    chartSurface.addEventListener('mousedown', onChartMouseDown);
    const topBar = new ChartTopBar({
      chartKey: 'topbar-selected-style-outside-dismiss',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
    });
    topBar.mount(chartSurface);

    expect(pressEscape().defaultPrevented).toBe(false);
    openSelectedDrawingStylePopover();
    expect(pressEscape().defaultPrevented).toBe(true);
    expect(document.querySelector<HTMLElement>('[aria-label="Selected drawing style controls"]')).toBeNull();

    openSelectedDrawingStylePopover();
    chartGestureTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(onChartMouseDown).toHaveBeenCalledTimes(1);
    expect(
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Style selected drawing"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(document.querySelector<HTMLElement>('[aria-label="Selected drawing style controls"]')).toBeNull();

    topBar.unmount();
    chartSurface.remove();
  });

  it('clamps selected style popovers inside the overlay height', () => {
    const overlay = document.createElement('div');
    overlay.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 360,
        bottom: 240,
        width: 360,
        height: 240,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(overlay);
    const bottomAnchor = {
      ...selectionActionAnchor,
      anchor: { x: 160, y: 230 },
    };
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-style-bottom-clamp',
      symbol: 'BTCUSDT',
      drawingOverlayParent: overlay,
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: bottomAnchor,
    });
    topBar.mount(document.body);

    openSelectedDrawingStylePopover();
    const selectedActionSurface = document.querySelector<HTMLElement>('[aria-label="Selected drawing actions"]');
    expect(Number.parseFloat(selectedActionSurface?.style.top ?? 'NaN')).toBeLessThanOrEqual(124);

    topBar.unmount();
  });

  it('keeps selected actions clear of the top bar, left drawing rail, and symbol legend when space allows', () => {
    const overlay = document.createElement('div');
    overlay.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 720,
        bottom: 360,
        width: 720,
        height: 360,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(overlay);
    const topLeftAnchor = {
      ...selectionActionAnchor,
      anchor: { x: 12, y: 24 },
      bounds: { x: 0, y: 24, width: 24, height: 24 },
    };
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-selected-left-rail-clamp',
      symbol: 'BTCUSDT',
      drawingOverlayParent: overlay,
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: topLeftAnchor,
    });
    topBar.mount(document.body);

    const selectedActionSurface = document.querySelector<HTMLElement>('[aria-label="Selected drawing actions"]');
    expect(Number.parseFloat(selectedActionSurface?.style.left ?? 'NaN')).toBe(66);
    // Anchor sits under the top-left legend (y 40..84), so the surface drops below it.
    expect(Number.parseFloat(selectedActionSurface?.style.top ?? 'NaN')).toBe(90);

    topBar.unmount();
  });

  it('keeps selected actions inside constrained overlay widths when full rail avoidance cannot fit', () => {
    const overlay = document.createElement('div');
    overlay.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 340,
        bottom: 240,
        width: 340,
        height: 240,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(overlay);
    const topLeftAnchor = {
      ...selectionActionAnchor,
      anchor: { x: 12, y: 24 },
      bounds: { x: 0, y: 24, width: 24, height: 24 },
    };
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-selected-constrained-left-clamp',
      symbol: 'BTCUSDT',
      drawingOverlayParent: overlay,
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: topLeftAnchor,
    });
    topBar.mount(document.body);

    try {
      const selectedActionSurface = document.querySelector<HTMLElement>('[aria-label="Selected drawing actions"]');
      expect(Number.parseFloat(selectedActionSurface?.style.left ?? 'NaN')).toBe(28);
      // Anchor sits under the top-left legend (y 40..84), so the surface drops below it.
      expect(Number.parseFloat(selectedActionSurface?.style.top ?? 'NaN')).toBe(90);
    } finally {
      topBar.unmount();
    }
  });

  it('dispatches hidden selected drawing show control', () => {
    const onVisibility = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-hidden-drawing-style',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: false,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingVisibilityChange: onVisibility,
    });
    topBar.mount(document.body);

    const hide = document.querySelector<HTMLButtonElement>('button[aria-label="Hide selected drawing"]');
    const show = document.querySelector<HTMLButtonElement>('button[aria-label="Show selected drawing"]');
    expect(hide?.disabled).toBe(true);
    expect(show?.disabled).toBe(false);
    hide?.click();
    show?.click();

    expect(onVisibility).toHaveBeenCalledTimes(1);
    expect(onVisibility).toHaveBeenCalledWith(true);

    topBar.unmount();
  });

  it('dispatches selected trend-line extension controls only for trend lines', () => {
    const onExtend = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-trend-extend',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'trend' },
        drawings: [
          {
            id: 'trend',
            kind: 'trendLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            points: [
              { time: 1, price: 10 },
              { time: 2, price: 12 },
            ],
            extend: 'none',
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingTrendLineExtendChange: onExtend,
    });
    topBar.mount(document.body);

    openSelectedDrawingStylePopover();
    const extendCallsBefore = onExtend.mock.calls.length;
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Cycle selected trend line extension to left"]')
      ?.click();
    expect(onExtend).toHaveBeenCalledTimes(extendCallsBefore + 1);
    expect(onExtend).toHaveBeenLastCalledWith('left');

    topBar.unmount();
  });

  it('dispatches selected icon library controls without text controls', () => {
    const onIconName = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-icon-style',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'icon' },
        drawings: [
          {
            id: 'icon',
            kind: 'icon',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
              fillColor: 'rgba(245, 197, 66, 0.12)',
            },
            point: { time: 1, price: 10 },
            iconName: 'star',
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingIconNameChange: onIconName,
    });
    topBar.mount(document.body);

    openSelectedDrawingStylePopover();
    const iconCallsBefore = onIconName.mock.calls.length;
    document.querySelector<HTMLButtonElement>('button[aria-label="Cycle selected drawing icon to circle"]')?.click();

    expect(onIconName).toHaveBeenCalledTimes(iconCallsBefore + 1);
    expect(onIconName).toHaveBeenLastCalledWith('circle');

    topBar.unmount();
  });

  it('disables locked selected drawing style controls and one-way actions', () => {
    const onStyle = vi.fn();
    const onLocked = vi.fn();
    const onDeleteSelected = vi.fn();
    const topBar = new ChartTopBar({
      chartKey: 'topbar-drawing-locked-style',
      symbol: 'BTCUSDT',
      userDrawingState: {
        ...baseDrawingState,
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: true,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
        ],
      },
      userDrawingSelectionActionAnchor: selectionActionAnchor,
      onUserDrawingStyleChange: onStyle,
      onUserDrawingLockedChange: onLocked,
      onUserDrawingDeleteSelected: onDeleteSelected,
    });
    topBar.mount(document.body);

    const deleteSelected = document.querySelector<HTMLButtonElement>('button[aria-label="Delete selected drawing"]');
    expect(deleteSelected?.disabled).toBe(true);
    deleteSelected?.click();
    const lock = document.querySelector<HTMLButtonElement>('button[aria-label="Lock selected drawing"]');
    expect(lock?.disabled).toBe(true);
    lock?.click();
    const unlock = document.querySelector<HTMLButtonElement>('button[aria-label="Unlock selected drawing"]');
    expect(unlock?.disabled).toBe(false);
    unlock?.click();

    expect(onStyle).not.toHaveBeenCalled();
    expect(onDeleteSelected).not.toHaveBeenCalled();
    expect(onLocked).toHaveBeenCalledWith(false, { includeLocked: true });

    topBar.unmount();
  });
});
