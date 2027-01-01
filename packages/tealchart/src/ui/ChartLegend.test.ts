// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { resolveLeftToolRailMetrics, WEB_CHART_CHROME_METRICS } from '../layout/chartGeometry';
import { clearChartStoreCache } from '../state/chartState';
import { ChartLegend } from './ChartLegend';
import { IndicatorPaneLegend } from './IndicatorPaneLegend';

describe('ChartLegend layout', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    clearChartStoreCache();
  });

  it.each([320, 375])('wraps long symbol and exchange captions inside a %ipx chart', (width) => {
    const host = document.createElement('div');
    host.style.position = 'relative';
    host.style.width = `${width}px`;
    document.body.appendChild(host);
    const symbol = 'LONG-SYMBOL-'.repeat(12);
    const exchangeName = 'Long exchange display name '.repeat(8);
    const legend = new ChartLegend({ symbol, exchangeName, interval: '60', avoidLeftTools: true });
    legend.mount(host);
    legend.setBars({ time: 1, open: 12345, high: 12350, low: 12340, close: 12346, volume: 1 }, null);
    const root = legend.getElement();
    const main = root.firstElementChild as HTMLElement;
    const caption = main.firstElementChild as HTMLElement;
    // Style contracts: jsdom does not measure real browser line boxes.
    expect(caption.style.flexWrap).toBe('wrap');
    expect(caption.style.maxWidth).toBe('100%');
    expect(Number.parseFloat(caption.style.minWidth)).toBe(0);
    expect(caption.style.whiteSpace).toBe('normal');
    expect(caption.style.overflowWrap).toBe('anywhere');
    expect(root.style.right).toBe('66px');
    expect(main.style.maxWidth).toBe('100%');
    expect(main.style.flexWrap).toBe('wrap');
    expect((main.lastElementChild as HTMLElement).style.flexWrap).toBe('wrap');
    expect(caption.textContent).toBe(`${symbol}·1h·${exchangeName}`);
    expect(root.style.pointerEvents).toBe('none');
    legend.unmount();
  });

  it('keeps the ordinary wide caption content-sized and in its original order', () => {
    const host = document.createElement('div');
    host.style.width = '1024px';
    document.body.appendChild(host);
    const legend = new ChartLegend({ symbol: 'BTCUSDT', exchangeName: 'Bybit', interval: '60' });
    legend.mount(host);
    const main = legend.getElement().firstElementChild as HTMLElement;
    expect(main.style.width).toBe('fit-content');
    expect(main.style.display).toBe('flex');
    expect(main.firstElementChild?.textContent).toBe('BTCUSDT·1h·Bybit');
    expect(legend.getElement().style.fontSize).toBe('12px');
    legend.unmount();
  });

  // TEAL-847: every leading number was read as minutes, so 1s and 1M both said "1m".
  it.each([
    ['1S', '1s'],
    ['30S', '30s'],
    ['1M', '1M'],
    ['3D', '3D'],
    ['1W', '1W'],
    ['45', '45m'],
    ['60', '1h'],
    ['240', '4h'],
  ])('labels interval %s as %s', (interval, label) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const legend = new ChartLegend({ symbol: 'BTCUSDT', interval });
    legend.mount(host);
    expect(legend.getElement().firstElementChild?.firstElementChild?.textContent).toBe(`BTCUSDT·${label}`);
    legend.unmount();
  });

  it.each([320, 375, 1024])('lets OHLC pairs wrap within a %ipx chart without changing their values', (width) => {
    const host = document.createElement('div');
    host.style.position = 'relative';
    host.style.width = `${width}px`;
    document.body.appendChild(host);
    const legend = new ChartLegend({ symbol: 'BTCUSDT', interval: '60', avoidLeftTools: true });
    legend.mount(host);
    legend.setBars(
      { time: 1, open: 12345.67, high: 123456.78, low: 12000.12, close: 12345.89, volume: 1 },
      { time: 0, open: 12000, high: 12500, low: 11900, close: 12000, volume: 1 },
    );

    const root = legend.getElement();
    const mainRow = root.firstElementChild as HTMLElement;
    const ohlc = mainRow.lastElementChild as HTMLElement;
    // jsdom has no layout engine: pin the bounded wrapping contract, not fake pixel measurements.
    expect(root.style.right).toBe('66px');
    expect(width - Number.parseFloat(root.style.left) - Number.parseFloat(root.style.right)).toBeGreaterThan(0);
    expect(mainRow.style.maxWidth).toBe('100%');
    expect(mainRow.style.flexWrap).toBe('wrap');
    expect(ohlc.style.maxWidth).toBe('100%');
    expect(ohlc.style.flexWrap).toBe('wrap');
    expect(Array.from(ohlc.children).slice(0, 4).map((item) => item.textContent)).toEqual([
      'O12,345.7', 'H123,456.8', 'L12,000.1', 'C12,345.9',
    ]);
    expect(mainRow.style.width).toBe('fit-content');
    expect(root.style.pointerEvents).toBe('none');
    legend.unmount();
  });

  it('moves right when left drawing tools are present', () => {
    const legend = new ChartLegend({
      symbol: 'BTCUSDT',
      interval: '60',
    });
    legend.mount(document.body);

    expect(legend.getElement().style.top).toBe('40px');
    expect(legend.getElement().style.left).toBe('12px');

    legend.setAvoidLeftTools(true);
    expect(legend.getElement().style.top).toBe('40px');
    expect(legend.getElement().style.left).toBe('70px');

    legend.setAvoidLeftTools(false);
    expect(legend.getElement().style.left).toBe('12px');

    legend.unmount();
  });

  it('only lets visible top-left legend content receive pointer events', () => {
    const legend = new ChartLegend({
      symbol: 'BTCUSDT',
      interval: '60',
    });
    legend.mount(document.body);
    legend.setIndicators(
      [{ id: 'study_1', inputs: { length: 20 }, isVisible: true, name: 'SMA' }],
      { study_1: { overlay: true } },
    );

    const root = legend.getElement();
    const mainRow = root.firstElementChild as HTMLElement;
    const indicatorList = Array.from(root.children).find((child) => child.textContent?.includes('SMA')) as HTMLElement;
    const indicatorRow = indicatorList.firstElementChild as HTMLElement;
    const toggle = Array.from(root.children).find((child) => child.textContent?.includes('1 indicator')) as HTMLElement;

    expect(root.style.pointerEvents).toBe('none');
    expect(mainRow.style.pointerEvents).toBe('none');
    expect(mainRow.style.width).toBe('fit-content');
    expect(indicatorList.style.pointerEvents).toBe('none');
    expect(indicatorRow.style.pointerEvents).toBe('auto');
    expect(indicatorRow.style.width).toBe('fit-content');
    expect(toggle.style.pointerEvents).toBe('auto');
    expect(toggle.style.width).toBe('fit-content');

    legend.unmount();
  });

  it('uses resolved chrome metrics when the left drawing rail is collapsed', () => {
    const legend = new ChartLegend({
      symbol: 'BTCUSDT',
      interval: '60',
      avoidLeftTools: true,
      chromeMetrics: resolveLeftToolRailMetrics(WEB_CHART_CHROME_METRICS, true),
    });
    legend.mount(document.body);

    expect(legend.getElement().style.left).toBe('12px');

    legend.setChromeMetrics(resolveLeftToolRailMetrics(WEB_CHART_CHROME_METRICS, false));
    expect(legend.getElement().style.left).toBe('70px');

    legend.unmount();
  });

  it('uses resolved chrome metrics for collapsed indicator pane legends', () => {
    const legend = new IndicatorPaneLegend({
      paneId: 'pane_1',
      top: 120,
      avoidLeftTools: true,
      chromeMetrics: resolveLeftToolRailMetrics(WEB_CHART_CHROME_METRICS, true),
    });
    legend.mount(document.body);

    expect(legend.getElement().style.left).toBe('12px');

    legend.setChromeMetrics(resolveLeftToolRailMetrics(WEB_CHART_CHROME_METRICS, false));
    expect(legend.getElement().style.left).toBe('70px');

    legend.unmount();
  });

  it('only lets visible indicator pane legend content receive pointer events', () => {
    const legend = new IndicatorPaneLegend({
      paneId: 'pane_1',
      top: 120,
    });
    legend.mount(document.body);
    legend.setIndicators(
      [{ id: 'study_2', inputs: { fast: 12, slow: 26, signal: 9 }, isVisible: true, name: 'MACD' }],
      { study_2: { overlay: false } },
    );

    const root = legend.getElement();
    const row = root.firstElementChild as HTMLElement;

    expect(root.style.pointerEvents).toBe('none');
    expect(row.style.pointerEvents).toBe('auto');
    expect(row.style.width).toBe('fit-content');

    legend.unmount();
  });

  // TEAL-752: legend controls are DOM chrome above the plot, so their own cursor shows over it.
  it('shows the pointer over every legend control, main and pane', () => {
    const main = new ChartLegend({ symbol: 'BTCUSDT', interval: '60' });
    main.mount(document.body);
    main.setIndicators(
      [{ id: 'study_1', inputs: { length: 20 }, isVisible: true, name: 'SMA' }],
      { study_1: { overlay: true } },
    );
    const pane = new IndicatorPaneLegend({ paneId: 'pane_1', top: 120 });
    pane.mount(document.body);
    pane.setIndicators(
      [{ id: 'study_2', inputs: { fast: 12, slow: 26, signal: 9 }, isVisible: true, name: 'MACD' }],
      { study_2: { overlay: false } },
    );

    const toggle = Array.from(main.getElement().children).find((child) =>
      child.textContent?.includes('1 indicator'),
    ) as HTMLElement;
    const mainButtons = [...main.getElement().querySelectorAll('button')];
    const paneButtons = [...pane.getElement().querySelectorAll('button')];
    expect(mainButtons.length).toBeGreaterThan(0);
    expect(paneButtons.length).toBeGreaterThan(0);
    for (const control of [toggle, ...mainButtons, ...paneButtons]) expect(control.style.cursor).toBe('pointer');

    main.unmount();
    pane.unmount();
  });

  it('moves indicator pane legends right when left drawing tools are present', () => {
    const legend = new IndicatorPaneLegend({
      paneId: 'pane_1',
      top: 120,
    });
    legend.mount(document.body);

    expect(legend.getElement().style.top).toBe('124px');
    expect(legend.getElement().style.left).toBe('12px');

    legend.setAvoidLeftTools(true);
    expect(legend.getElement().style.top).toBe('124px');
    expect(legend.getElement().style.left).toBe('70px');

    legend.setAvoidLeftTools(false);
    expect(legend.getElement().style.left).toBe('12px');

    legend.unmount();
  });

  it('formats OHLC labels without changing visible price precision', () => {
    const legend = new ChartLegend({
      symbol: 'BTCUSDT',
      interval: '60',
    });
    legend.mount(document.body);

    legend.setBars(
      { time: 1, open: 12345.67, high: 123.456, low: 0.1234567, close: 1.234, volume: 1 },
      { time: 0, open: 12000, high: 12500, low: 11900, close: 1.2, volume: 1 },
    );

    expect(legend.getElement().textContent).toContain('O12,345.7');
    expect(legend.getElement().textContent).toContain('H123.46');
    expect(legend.getElement().textContent).toContain('L0.123457');
    expect(legend.getElement().textContent).toContain('C1.23');

    legend.unmount();
  });

  // GLYDE-462: at phone width the legend ran under the price-axis labels.
  it('keeps clear of a price axis that widens', () => {
    const host = document.createElement('div');
    host.style.position = 'relative';
    host.style.width = '390px';
    document.body.appendChild(host);
    const legend = new ChartLegend({ symbol: 'BTC-USDC', interval: '15' });
    legend.mount(host);
    legend.setPriceAxisWidth(80);
    expect(legend.getElement().style.right).toBe('88px');
    legend.setPriceAxisWidth(Number.NaN);
    expect(legend.getElement().style.right).toBe('88px');
    legend.unmount();
  });
});

it('shows and says whether its data is live, once the host has told it', () => {
  const legend = new ChartLegend({ symbol: 'BTCUSDT', interval: '60' });
  legend.mount(document.body);
  const dot = () => legend.getElement().firstElementChild!.firstElementChild!.lastElementChild as HTMLElement;
  // A host that never says so keeps the plain green dot, which claims nothing to a screen reader.
  expect(dot().style.backgroundColor).toBe('var(--tc-buy-color, #0ECB81)');
  expect(dot().hasAttribute('aria-label')).toBe(false);

  legend.setDataLive(false);
  // A hollow ring, so it does not rest on colour alone.
  expect(dot().style.backgroundColor).toBe('transparent');
  expect(dot().style.border).toBe('1px solid var(--tc-text2, #787b86)');
  expect(dot().getAttribute('role')).toBe('img');
  expect(dot().getAttribute('aria-label')).toBe('Data is not live');
  // A redraw keeps it.
  legend.setInterval('15' as never);
  expect(dot().style.backgroundColor).toBe('transparent');
  expect(dot().getAttribute('aria-label')).toBe('Data is not live');

  legend.setDataLive(true);
  expect(dot().style.backgroundColor).toBe('var(--tc-buy-color, #0ECB81)');
  expect(dot().style.border).toBe('');
  expect(dot().getAttribute('aria-label')).toBe('Data is live');
  legend.unmount();
});

describe('leaves order and position labels in front of it (GLYDE-1289)', () => {
  const clipFor = (labels: Parameters<ChartLegend['setTradeLabels']>[0], avoidLeftTools = false) => {
    const legend = new ChartLegend({ symbol: 'BTC-USDC', interval: '15', avoidLeftTools });
    legend.setTradeLabels(labels);
    const { clipPath, left, top } = legend.getElement().style;
    return { clip: clipPath, left: Number.parseFloat(left), top: Number.parseFloat(top), legend };
  };
  /** The cut-out boxes, back in chart coordinates. */
  const holes = ({ clip, left, top }: ReturnType<typeof clipFor>) =>
    [...clip.replaceAll(' ', ',').matchAll(/M,?(-?[\d.]+),(-?[\d.]+),?H,?(-?[\d.]+),?V,?(-?[\d.]+),?H,?-?[\d.]+,?Z/g)]
      .slice(1)
      .map(([, x0, y0, x1, y1]) => [Number(x0) + left, Number(y0) + top, Number(x1) + left, Number(y1) + top]);

  it('cuts each label out where it is drawn, whatever the legend sits beside', () => {
    const label = { x0: 20, y0: 50, x1: 180, y1: 70 };
    const far = { x0: 20, y0: 200, x1: 180, y1: 220 };
    expect(holes(clipFor([label, far]))).toEqual([[20, 50, 180, 70], [20, 200, 180, 220]]);
    expect(holes(clipFor([label], true))).toEqual([[20, 50, 180, 70]]);
  });

  it('cuts overlapping labels out once each, and nothing beside the narrower one', () => {
    const wide = { x0: 20, y0: 64, x1: 320, y1: 84 };
    const cut = holes(
      clipFor([{ x0: 20, y0: 50, x1: 180, y1: 70 }, wide, { x0: 40, y0: 66, x1: 90, y1: 80 }]),
    );
    const cutAt = (x: number, y: number) =>
      cut.filter(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1).length;
    // Once: an even-odd clip shows the legend again where two boxes meet.
    for (const [x, y] of [[100, 55], [100, 67], [60, 75], [300, 67], [300, 80]]) expect(cutAt(x, y)).toBe(1);
    expect(cutAt(300, 55)).toBe(0);
  });

  it('is whole again once no label is left', () => {
    const { legend } = clipFor([{ x0: 20, y0: 50, x1: 180, y1: 70 }]);
    legend.setTradeLabels([]);
    expect(legend.getElement().style.clipPath).toBe('');
  });

  it('follows the legend when the tool rail moves it', () => {
    const cut = clipFor([{ x0: 20, y0: 50, x1: 180, y1: 70 }]);
    cut.legend.setAvoidLeftTools(true);
    const { clipPath, left, top } = cut.legend.getElement().style;
    expect(Number.parseFloat(left)).not.toBe(cut.left);
    expect(holes({ ...cut, clip: clipPath, left: Number.parseFloat(left), top: Number.parseFloat(top) })).toEqual([
      [20, 50, 180, 70],
    ]);
  });
});
