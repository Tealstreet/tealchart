import type {
  IOrderLineAdapter,
  IPositionLineAdapter,
  TealstreetOrderLineExtensions,
  TealstreetPositionLineExtensions,
} from './types';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_TRADE_LINE_COLOR,
  DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
  DEFAULT_TRADE_LINE_HAIRLINE_COLOR,
  DEFAULT_TRADE_LINE_LABEL_COLOR,
  DEFAULT_TRADE_LINE_LABEL_FONT,
  DEFAULT_TRADE_LINE_SEGMENT_BORDER_COLOR,
  DEFAULT_TRADE_LINE_SELL_COLOR,
} from './constants';
import { clearChartStoreCache } from './state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from './TealchartApi';

afterEach(() => {
  clearChartStoreCache();
});

const srcRoot = resolve(__dirname);
const packageRoot = resolve(srcRoot, '..');
function readSource(relativePath: string): string {
  return readFileSync(resolve(srcRoot, relativePath), 'utf8');
}

function readPackageFile(relativePath: string): string {
  return readFileSync(resolve(packageRoot, relativePath), 'utf8');
}

function extractExportedInterface(source: string, interfaceName: string): string {
  const interfaceStart = source.indexOf(`export interface ${interfaceName}`);
  expect(interfaceStart, interfaceName).toBeGreaterThanOrEqual(0);
  const bodyStart = source.indexOf('{', interfaceStart);
  expect(bodyStart, interfaceName).toBeGreaterThanOrEqual(0);

  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(interfaceStart, index + 1);
      }
    }
  }

  throw new Error(`Could not find end of ${interfaceName}`);
}

function extractTopLevelFunctionNames(block: string): string[] {
  const names = new Set<string>();
  const methodPattern = /^\s{1,2}([A-Za-z_$][\w$]*)(?:<[^>]+>)?\s*\(/gm;
  for (const match of block.matchAll(methodPattern)) {
    names.add(match[1]);
  }
  return [...names].sort();
}

const TRADINGVIEW_ORDER_LINE_METHODS = [
  'getBodyBackgroundColor',
  'getBodyBorderColor',
  'getBodyFont',
  'getBodyTextColor',
  'getCancelButtonBackgroundColor',
  'getCancelButtonBorderColor',
  'getCancelButtonIconColor',
  'getCancelTooltip',
  'getCancellable',
  'getEditable',
  'getExtendLeft',
  'getLineColor',
  'getLineLength',
  'getLineLengthUnit',
  'getLineStyle',
  'getLineWidth',
  'getModifyTooltip',
  'getPrice',
  'getQuantity',
  'getQuantityBackgroundColor',
  'getQuantityBorderColor',
  'getQuantityFont',
  'getQuantityTextColor',
  'getText',
  'getTooltip',
  'onCancel',
  'onModify',
  'onMove',
  'onMoving',
  'remove',
  'setBodyBackgroundColor',
  'setBodyBorderColor',
  'setBodyFont',
  'setBodyTextColor',
  'setCancelButtonBackgroundColor',
  'setCancelButtonBorderColor',
  'setCancelButtonIconColor',
  'setCancelTooltip',
  'setCancellable',
  'setEditable',
  'setExtendLeft',
  'setLineColor',
  'setLineLength',
  'setLineStyle',
  'setLineWidth',
  'setModifyTooltip',
  'setPrice',
  'setQuantity',
  'setQuantityBackgroundColor',
  'setQuantityBorderColor',
  'setQuantityFont',
  'setQuantityTextColor',
  'setText',
  'setTooltip',
].sort();

const TRADINGVIEW_POSITION_LINE_METHODS = [
  'getBodyBackgroundColor',
  'getBodyBorderColor',
  'getBodyFont',
  'getBodyTextColor',
  'getCloseButtonBackgroundColor',
  'getCloseButtonBorderColor',
  'getCloseButtonIconColor',
  'getCloseTooltip',
  'getExtendLeft',
  'getLineColor',
  'getLineLength',
  'getLineLengthUnit',
  'getLineStyle',
  'getLineWidth',
  'getPrice',
  'getProtectTooltip',
  'getQuantity',
  'getQuantityBackgroundColor',
  'getQuantityBorderColor',
  'getQuantityFont',
  'getQuantityTextColor',
  'getReverseButtonBackgroundColor',
  'getReverseButtonBorderColor',
  'getReverseButtonIconColor',
  'getReverseTooltip',
  'getText',
  'getTooltip',
  'onClose',
  'onModify',
  'onReverse',
  'remove',
  'setBodyBackgroundColor',
  'setBodyBorderColor',
  'setBodyFont',
  'setBodyTextColor',
  'setCloseButtonBackgroundColor',
  'setCloseButtonBorderColor',
  'setCloseButtonIconColor',
  'setCloseTooltip',
  'setExtendLeft',
  'setLineColor',
  'setLineLength',
  'setLineStyle',
  'setLineWidth',
  'setPrice',
  'setProtectTooltip',
  'setQuantity',
  'setQuantityBackgroundColor',
  'setQuantityBorderColor',
  'setQuantityFont',
  'setQuantityTextColor',
  'setReverseButtonBackgroundColor',
  'setReverseButtonBorderColor',
  'setReverseButtonIconColor',
  'setReverseTooltip',
  'setText',
  'setTooltip',
].sort();

const TRADINGVIEW_DATAFEED_CHART_METHODS = [
  'getBars',
  'resolveSymbol',
  'searchSymbols',
  'subscribeBars',
  'unsubscribeBars',
].sort();

const TRADINGVIEW_DATAFEED_QUOTES_METHODS = ['getQuotes', 'subscribeQuotes', 'unsubscribeQuotes'].sort();

// The IChartingLibraryWidget subset Tealstreet hosts actually call. Deliberately
// not the whole interface — every member here must be implementable natively.
const TRADINGVIEW_WIDGET_METHODS = [
  'activeChart',
  'activeChartIndex',
  'applyOverrides',
  'applyStudiesOverrides',
  'chart',
  'chartsCount',
  'headerReady',
  'onChartReady',
  'onContextMenu',
  'remove',
  'saveChartToServer',
  'setCSSCustomProperty',
  'subscribe',
  'unsubscribe',
].sort();

const TRADINGVIEW_WEB_WIDGET_METHODS = ['onShortcut'];

const TEALCHART_ANALYSIS_WIDGET_METHODS = [
  'cancelAnalysisSelection',
  'setAnalysisRequestHandler',
  'startAnalysisSelection',
];

const KNOWN_STUB_WIDGET_METHODS = ['applyStudiesOverrides', 'saveChartToServer', 'setCSSCustomProperty'];

const TRADINGVIEW_BUNDLE_ORDER_EXTENSION_METHODS = [
  'setOrderId',
  'setCancelAsSubmit',
  'setTextShort',
  'setQuantityShort',
  'setBrackets',
  'setPartialEnabled',
  'setPartialPercents',
  'onTPClick',
  'onTPMove',
  'onTPMoveEnd',
  'onSLClick',
  'onSLMove',
  'onSLMoveEnd',
].sort();

// Tealchart-only: the TradingView bundles have no bracket editability switch or off-range edge marker (TEAL-632).
const TEALSTREET_SERIALIZABLE_ORDER_METHODS = [
  ...TRADINGVIEW_BUNDLE_ORDER_EXTENSION_METHODS,
  'setBracketsEditable',
  'setEdgeMarkerText',
];
// Tealchart-only: the order-line context menu (TEAL-41) has no TradingView counterpart.
const TEALCHART_ORDER_CONTEXT_MENU_METHODS = ['setContextMenuItems', 'getContextMenuItems', 'onContextMenuItemClick'];
const TEALSTREET_ORDER_EXTENSION_METHODS = [
  ...TEALSTREET_SERIALIZABLE_ORDER_METHODS,
  'setPnlCalculator',
  ...TEALCHART_ORDER_CONTEXT_MENU_METHODS,
].sort();

const TRADINGVIEW_BUNDLE_POSITION_EXTENSION_METHODS = [
  'setPositionId',
  'setQuantityShort',
  'setPnl',
  'setPnlShort',
  'setProfitState',
  'setPositionData',
  'setBrackets',
  'setPartialEnabled',
  'setPartialPercents',
  'onTPClick',
  'onTPMove',
  'onTPMoveEnd',
  'onSLClick',
  'onSLMove',
  'onSLMoveEnd',
].sort();

// Tealchart-only: the stop chip (TEAL-632) has no TradingView counterpart.
const TEALSTREET_SERIALIZABLE_POSITION_METHODS = [...TRADINGVIEW_BUNDLE_POSITION_EXTENSION_METHODS, 'setStopLossText'];
// Tealchart-only: a TradingView position line has no Scale button to offer.
const TEALCHART_BRACKET_SCALE_METHODS = ['setBracketScale', 'onBracketScale'];
const TEALSTREET_POSITION_EXTENSION_METHODS = [
  ...TEALSTREET_SERIALIZABLE_POSITION_METHODS,
  'setPnlCalculator',
  ...TEALCHART_BRACKET_SCALE_METHODS,
  ...TEALCHART_ORDER_CONTEXT_MENU_METHODS,
].sort();

function hasOrderExtensions(adapter: IOrderLineAdapter): adapter is IOrderLineAdapter & TealstreetOrderLineExtensions {
  const record = adapter as unknown as Record<string, unknown>;
  return TEALSTREET_ORDER_EXTENSION_METHODS.every((method) => typeof record[method] === 'function');
}

function hasPositionExtensions(
  adapter: IPositionLineAdapter,
): adapter is IPositionLineAdapter & TealstreetPositionLineExtensions {
  const record = adapter as unknown as Record<string, unknown>;
  return TEALSTREET_POSITION_EXTENSION_METHODS.every((method) => typeof record[method] === 'function');
}

describe('imperative chart API contract', () => {
  it('keeps Tealchart line and datafeed interfaces aligned to TradingView declarations', () => {
    const tealchartTypes = readSource('types.ts');

    const tealchartOrder = extractExportedInterface(tealchartTypes, 'IOrderLineAdapter');
    const tealchartPosition = extractExportedInterface(tealchartTypes, 'IPositionLineAdapter');
    const tealchartDatafeedChart = extractExportedInterface(tealchartTypes, 'IDatafeedChartApi');
    const tealchartDatafeedQuotes = extractExportedInterface(tealchartTypes, 'IDatafeedQuotesApi');
    const tealchartOrderExtensionMethods = extractTopLevelFunctionNames(
      extractExportedInterface(tealchartTypes, 'TealstreetOrderLineExtensions'),
    );
    const tealchartPositionExtensionMethods = extractTopLevelFunctionNames(
      extractExportedInterface(tealchartTypes, 'TealstreetPositionLineExtensions'),
    );

    expect(extractTopLevelFunctionNames(tealchartOrder)).toEqual(TRADINGVIEW_ORDER_LINE_METHODS);
    expect(extractTopLevelFunctionNames(tealchartPosition)).toEqual(TRADINGVIEW_POSITION_LINE_METHODS);
    expect(extractTopLevelFunctionNames(tealchartDatafeedChart)).toEqual(TRADINGVIEW_DATAFEED_CHART_METHODS);
    expect(extractTopLevelFunctionNames(tealchartDatafeedQuotes)).toEqual(TRADINGVIEW_DATAFEED_QUOTES_METHODS);
    expect(tealchartOrderExtensionMethods).toEqual(TEALSTREET_ORDER_EXTENSION_METHODS);
    // Declared optional, so a host cannot call one on a TradingView line without `?.`.
    expect([...tealchartPositionExtensionMethods, ...TEALCHART_BRACKET_SCALE_METHODS].sort()).toEqual(
      TEALSTREET_POSITION_EXTENSION_METHODS,
    );
    const positionExtensions = extractExportedInterface(tealchartTypes, 'TealstreetPositionLineExtensions');
    for (const method of TEALCHART_BRACKET_SCALE_METHODS) expect(positionExtensions).toContain(`${method}?(`);

    for (const method of TEALSTREET_ORDER_EXTENSION_METHODS) {
      expect(tealchartOrder, method).not.toContain(`${method}(`);
    }
    for (const method of TEALSTREET_POSITION_EXTENSION_METHODS) {
      expect(tealchartPosition, method).not.toContain(`${method}(`);
    }
  });

  it('keeps Tealstreet line extensions on the same imperative adapter objects', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine();
    const position = await api.createPositionLine();

    expect(hasOrderExtensions(order)).toBe(true);
    expect(hasPositionExtensions(position)).toBe(true);

    if (!hasOrderExtensions(order) || !hasPositionExtensions(position)) return;

    expect(order.setText('Buy Limit').setQuantity('0.001').setLineLength(42, 'pixel')).toBe(order);
    expect(order.getText()).toBe('Buy Limit');
    expect(order.getQuantity()).toBe('0.001');
    expect(order.getLineLength()).toBe(42);
    expect(order.getLineLengthUnit()).toBe('pixel');

    expect(
      position
        .setText('Long')
        .setQuantity('0.001')
        .setPnl('$1.23')
        .setProtectTooltip('Protect')
        .setLineLength(64, 'percentage'),
    ).toBe(position);
    expect(position.getText()).toBe('Long');
    expect(position.getQuantity()).toBe('0.001');
    expect(position.getProtectTooltip()).toBe('Protect');
    expect(position.getLineLengthUnit()).toBe('percentage');
  });

  it('keeps order lines long dashed by default while position lines stay solid', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine();
    const position = await api.createPositionLine();

    expect(order.getLineStyle()).toBe(4);
    expect(position.getLineStyle()).toBe(0);
  });

  it('keeps stable OEMS ids on order and position line render data', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine({ orderId: 'order-a' });
    const position = await api.createPositionLine({ positionId: 'position-a' });

    order.setOrderId('order-b');
    position.setPositionId('position-b');

    const { orderLines, positionLines } = getTealchartApiLineRenderSnapshot(api);

    expect(orderLines[0]?.orderId).toBe('order-b');
    expect(positionLines[0]?.positionId).toBe('position-b');
  });

  it('keeps default trading-line labels lower-glare with side-colored accents', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    await api.createOrderLine({ text: 'Buy Limit', quantity: 0.001, cancellable: true });
    const position = await api.createPositionLine({ text: 'Long', quantity: 0.001 });
    position.onReverse(() => undefined).onClose(() => undefined);

    const { orderLines, positionLines } = getTealchartApiLineRenderSnapshot(api);
    const order = orderLines[0]!;
    const positionLine = positionLines[0]!;

    expect(order.lineColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(order.bodyBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(order.bodyTextColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(order.bodyFont).toBe(DEFAULT_TRADE_LINE_LABEL_FONT);
    expect(order.quantityBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(order.quantityTextColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(order.quantityFont).toBe(DEFAULT_TRADE_LINE_LABEL_FONT);
    expect(order.cancelButtonBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(order.cancelButtonIconColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(order.bodyBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(order.quantityBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(order.cancelButtonBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);

    expect(positionLine.lineColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.bodyBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(positionLine.bodyTextColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.bodyFont).toBe(DEFAULT_TRADE_LINE_LABEL_FONT);
    // The size is the label's one filled segment, with ink measured against it.
    expect(positionLine.quantityBackgroundColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.quantityTextColor).toBe(DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR);
    expect(positionLine.quantityFont).toBe(DEFAULT_TRADE_LINE_LABEL_FONT);
    expect(positionLine.reverseButtonBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(positionLine.reverseButtonIconColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.closeButtonBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(positionLine.closeButtonIconColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.bodyBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.quantityBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.reverseButtonBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(positionLine.closeButtonBorderColor).toBe(DEFAULT_TRADE_LINE_COLOR);
    expect(DEFAULT_TRADE_LINE_SEGMENT_BORDER_COLOR).toBe('rgba(255, 255, 255, 0.16)');
    expect(DEFAULT_TRADE_LINE_HAIRLINE_COLOR).toBe('rgba(255, 255, 255, 0.10)');
  });

  it('retargets default trading-line label accents when line color changes', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine({ text: 'Sell Limit', quantity: 0.001, cancellable: true });
    const position = await api.createPositionLine({ text: 'Short', quantity: 0.001 });

    order.setLineColor(DEFAULT_TRADE_LINE_SELL_COLOR);
    position
      .setLineColor(DEFAULT_TRADE_LINE_SELL_COLOR)
      .onReverse(() => undefined)
      .onClose(() => undefined);

    const { orderLines, positionLines } = getTealchartApiLineRenderSnapshot(api);
    const orderLine = orderLines[0]!;
    const positionLine = positionLines[0]!;

    expect(orderLine.bodyBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(orderLine.bodyTextColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);
    expect(orderLine.quantityBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(orderLine.quantityTextColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);
    expect(orderLine.cancelButtonIconColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);

    expect(positionLine.bodyBackgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(positionLine.bodyTextColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);
    expect(positionLine.quantityBackgroundColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);
    expect(positionLine.quantityTextColor).toBe(DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR);
    expect(positionLine.closeButtonIconColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);
    expect(positionLine.reverseButtonIconColor).toBe(DEFAULT_TRADE_LINE_SELL_COLOR);
  });

  it('keeps bridgeable adapter methods on the imperative line objects', async () => {
    const tradingViewOrderMethods = TRADINGVIEW_ORDER_LINE_METHODS.filter(
      (method) => method.startsWith('on') || method.startsWith('set'),
    );
    const tradingViewPositionMethods = TRADINGVIEW_POSITION_LINE_METHODS.filter(
      (method) => method.startsWith('on') || method.startsWith('set'),
    );
    const expectedOrderMethods = [
      ...new Set([...tradingViewOrderMethods, ...TRADINGVIEW_BUNDLE_ORDER_EXTENSION_METHODS]),
    ].sort();
    const expectedPositionMethods = [
      ...new Set([...tradingViewPositionMethods, ...TRADINGVIEW_BUNDLE_POSITION_EXTENSION_METHODS]),
    ].sort();

    expect(expectedOrderMethods).toContain('onMove');
    expect(expectedOrderMethods).toContain('setLineStyle');
    expect(expectedOrderMethods).toContain('setBrackets');
    expect(expectedPositionMethods).toContain('onReverse');
    expect(expectedPositionMethods).toContain('setProtectTooltip');
    expect(expectedPositionMethods).toContain('setBrackets');

    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine();
    const position = await api.createPositionLine();
    const orderRecord = order as unknown as Record<string, unknown>;
    const positionRecord = position as unknown as Record<string, unknown>;

    for (const method of expectedOrderMethods) {
      expect(typeof orderRecord[method], method).toBe('function');
    }

    for (const method of expectedPositionMethods) {
      expect(typeof positionRecord[method], method).toBe('function');
    }
  });

  it('keeps web action buttons vector-rendered from render data icon', () => {
    const source = readSource('interaction/PriceLineManager.ts');

    expect(source).toContain('button.icon,');
    expect(source).toContain('createCloseIcon(currentX, lineY, buttonWidth, button.iconColor)');
    expect(source).toContain('createReverseIcon(currentX, lineY, buttonWidth, button.iconColor)');
    expect(source).not.toContain("text: button.icon || '×'");
  });

  it('keeps SkiaTealchart line state off public props', () => {
    const source = readSource('SkiaTealchart.tsx');
    const propsBlock = source.match(/export interface SkiaTealchartProps \{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(propsBlock).not.toContain('orderLines?:');
    expect(propsBlock).not.toContain('positionLines?:');
    expect(propsBlock).not.toContain('onOrderMove?:');
    expect(propsBlock).not.toContain('onOrderCancel?:');
    expect(propsBlock).not.toContain('onPositionClose?:');
    expect(propsBlock).not.toContain('onPositionReverse?:');
  });

  it('exposes TradingView-style chart access from the Skia handle', () => {
    const source = readSource('SkiaTealchart.tsx');
    const handleBlock = source.match(/export interface SkiaTealchartHandle[^{]*\{[\s\S]*?\n\}/)?.[0] ?? '';

    expect(handleBlock).toContain('chart(index?: number): TealchartApi;');
    expect(handleBlock).toContain('activeChart(): TealchartApi;');
    expect(handleBlock).not.toContain('addTealscriptIndicator');
    expect(handleBlock).not.toContain('removeTealscriptIndicator');

    // The native handle must carry the same widget contract as the web widget,
    // or a shared host lifecycle cannot drive both.
    expect(handleBlock).toContain('extends ITealchartWidget');
  });

  it('hides the native legend and its tap targets together', () => {
    const source = readSource('SkiaTealchart.tsx');

    // The web host hides TradingView's legend with the `legend_widget` feature;
    // native takes a prop. Unmounting the overlay alone would leave its last
    // reported action targets swallowing taps where the legend used to be.
    expect(source).toContain('{frame && !hideLegend && (\n        <NativeChartLegendOverlay');
    expect(source).toContain('if (hideLegend) setNativeLegendActionTargets([]);');
  });

  it('answers chart(i).symbol() with the controlled prop in the same commit', () => {
    const source = readSource('mobile/useNativeTealchartCoreRuntime.ts');

    // TradingView is imperative: a host sets a symbol and reads it straight
    // back, and hosts wire their trading layer on that. The native chart takes
    // the symbol as a prop instead, so the prop has to reach the api in the
    // commit it arrives — keyed on the PROP, in a layout effect. Routing it
    // through core state puts the api two commits behind, and a host rebuilding
    // per-market state in that window binds to the market just left.
    const layoutEffect =
      source.match(/useLayoutEffect\(\(\) => \{[\s\S]*?propSymbol[\s\S]*?\}, \[chartApi, propSymbol\]\);/)?.[0] ?? '';

    expect(layoutEffect).toContain('chartApi.setSymbol(propSymbol)');
  });

  it('keeps the shared widget contract aligned to TradingView and Tealchart analysis extensions', () => {
    const contract = readSource('widgetContract.ts');

    expect(extractTopLevelFunctionNames(extractExportedInterface(contract, 'ITealchartWidget'))).toEqual(
      [...TRADINGVIEW_WIDGET_METHODS, ...TEALCHART_ANALYSIS_WIDGET_METHODS].sort(),
    );
    expect(extractTopLevelFunctionNames(extractExportedInterface(contract, 'ITealchartWebWidget'))).toEqual(
      TRADINGVIEW_WEB_WIDGET_METHODS,
    );

    // DOM types must not reach the shared half — React Native has to satisfy it.
    expect(extractExportedInterface(contract, 'ITealchartWidget')).not.toContain('KeyboardEvent');

    expect(readSource('TealchartWidget.ts')).toContain('export class TealchartWidget implements ITealchartWebWidget {');
  });

  it('flags widget contract members that are accepted and dropped', () => {
    const contractBlock = extractExportedInterface(readSource('widgetContract.ts'), 'ITealchartWidget');

    // These compile but do nothing. The @stub tag must sit in the JSDoc directly
    // above its own member, or a consumer reading the contract mistakes shape
    // for behavior. A file-scoped `toContain('@stub')` would pass vacuously.
    for (const method of KNOWN_STUB_WIDGET_METHODS) {
      const declaration = contractBlock.indexOf(`${method}(`);
      expect(declaration, method).toBeGreaterThan(0);

      const preceding = contractBlock.slice(0, declaration);
      const commentStart = preceding.lastIndexOf('/**');
      const commentEnd = preceding.lastIndexOf('*/');
      expect(commentStart, method).toBeGreaterThan(-1);
      expect(commentEnd, method).toBeGreaterThan(commentStart);
      expect(preceding.slice(commentStart, commentEnd), method).toContain('@stub');

      // Nothing may sit between that JSDoc and the member it documents.
      expect(preceding.slice(commentEnd + 2).trim(), method).toBe('');
    }
  });

  it('does not export stale native-only indicator handle types', () => {
    const nativeEntry = readSource('index.native.ts');

    expect(nativeEntry).not.toContain('SkiaTealscriptIndicatorOptions');
  });

  it('keeps renderer snapshots out of the public package surface', () => {
    const indexSource = readSource('index.ts');
    const apiSource = readSource('TealchartApi.ts');
    const packageJson = JSON.parse(readPackageFile('package.json')) as { exports?: Record<string, string> };
    const buildConfig = JSON.parse(readPackageFile('tsconfig.build.json')) as {
      compilerOptions?: { stripInternal?: boolean };
    };

    expect(indexSource).not.toContain('OrderLineRenderData');
    expect(indexSource).not.toContain('PositionLineRenderData');
    expect(indexSource).not.toContain('ExecutionLineRenderData');
    expect(indexSource).not.toContain('getTealchartApiLineRenderSnapshot');
    expect(indexSource).not.toContain('TealchartRenderer');
    expect(indexSource).not.toContain('StudyCreateCallback');
    expect(packageJson.exports).not.toHaveProperty('./src/*');
    expect(packageJson.exports).toHaveProperty('./src/jailbreak/*');
    expect(packageJson.exports).toHaveProperty('./src/types');
    expect(apiSource).not.toMatch(/\n  getOrderLinesRenderData\(/);
    expect(apiSource).not.toMatch(/\n  getPositionLinesRenderData\(/);
    expect(apiSource).not.toMatch(/\n  getExecutionLinesRenderData\(/);
    expect(apiSource).toMatch(/@internal Friend API for renderers[\s\S]*?getTealchartApiLineRenderSnapshot/);
    expect(buildConfig.compilerOptions?.stripInternal).toBe(true);
  });

  // Both platforms restore the viewport from a view scale measured in bars, so
  // both can come back showing a range their loaded page does not cover. Web is
  // covered end to end in TealchartWidget.test.ts; this pins the native half,
  // which lives inside an effect no unit test can drive.
  // The "+" can open host content instead of a list, and the native half lives
  // inside a callback no unit test can drive. Web is covered in ChartCore.test.
  it('lets the host render the native + menu itself', () => {
    const source = readSource('SkiaTealchart.tsx');

    expect(source).toContain('const hostMenu = resolveNativeContextMenuRenderResult(');
    expect(source).toContain('renderContextMenu?.({');
    expect(source).toContain('content: hostMenu.content,');
    expect(source).toContain('items: [],');
    expect(source).toContain('Boolean(activeContextMenu) || Boolean(renderContextMenu)');
  });

  it('asks for the history a restored native viewport shows', () => {
    const runtimeSource = readSource('mobile/interaction/useNativeViewportRuntime.ts');

    expect(runtimeSource).toContain('resolveViewportHistoryBackfillHint({');
    expect(runtimeSource).toContain('viewport: pendingDataLoadViewport,');
    expect(runtimeSource).toContain("if (hint) onRequestMoreBars?.('left', hint);");
  });

  it('renders native trading lines from adapter snapshots', () => {
    const runtimeSource = readSource('mobile/interaction/useNativeOemsLineRuntime.ts');
    const layerSource = readSource('mobile/render/NativeChartTradeLinesLayer.tsx');
    const sceneSource = readSource('mobile/render/nativeTradeLineScene.ts');
    const chartSource = readSource('SkiaTealchart.tsx');

    expect(runtimeSource).toContain('const rawLineSnapshot = getTealchartApiLineRenderSnapshot(chartApi);');
    expect(runtimeSource).toContain('confirmNativeOrderLineSnapshots(oemsActions, rawLineSnapshot.orderLines);');
    expect(runtimeSource).toContain('confirmNativePositionLineSnapshots(oemsActions, rawLineSnapshot.positionLines);');
    // Projected, not mapped: the hold has to be able to add back a line whose
    // row has left the feed mid-amend, which a per-line map cannot do. What the
    // guard is really pinning is that native lines come from the adapter
    // snapshot and pass through the OEMS layer on the way out.
    expect(runtimeSource).toContain(
      // No hold to project through: a line is identified by its adapter, so a
      // venue re-key never orphans its action and nothing needs resurrecting.
      'rawLineSnapshot.orderLines.map((line) => applyNativeOrderActionState(line, oemsActions)),',
    );
    expect(runtimeSource).toContain(
      'rawLineSnapshot.positionLines.map((line) => applyNativePositionActionState(line, oemsActions)),',
    );
    // The OEMS pass reads live manager state that carries no revision, so it has
    // to run every render. Memoising the build strands a pending order at the
    // price it had before the action started.
    expect(runtimeSource).not.toMatch(/useMemo(<[^>]*>)?\([\s\S]{0,240}applyNativeOrderActionState/);
    expect(runtimeSource).toContain('applyNativeOrderActionState,');
    expect(runtimeSource).toContain('applyNativePositionActionState,');
    // The canvas draws the snapshot through one shared-value scene (TEAL-279):
    // each geometry is matched to its adapter line by OEMS object id.
    expect(chartSource).toContain('buildNativeTradeLineScene({');
    expect(chartSource).toContain(
      'buildTradeLineScene(tradeLineGeometries, lineSnapshot.orderLines, lineSnapshot.positionLines)',
    );
    expect(sceneSource).toContain('const orders = firstById(orderLines, getOrderObjectId);');
    expect(sceneSource).toContain('const positions = firstById(positionLines, getPositionObjectId);');
    expect(sceneSource).toContain(
      "geometry.objectType === 'order' ? orders.get(geometry.objectId) : positions.get(geometry.objectId)",
    );
    expect(layerSource).not.toMatch(/priceLines,\s+orderLines,\s+positionLines,/);
    expect(layerSource).not.toContain('onPriceChange={onOrderMove}');
    expect(layerSource).not.toContain('onCancel={onOrderCancel}');
    expect(layerSource).not.toContain('onClose={onPositionClose}');
    expect(layerSource).not.toContain('onReverse={onPositionReverse}');
  });

  it('re-snapshots native trading lines when render-visible adapters change', () => {
    const apiSource = readSource('TealchartApi.ts');
    const renderVisibleMethods = [
      'setTextShort',
      'setQuantityShort',
      'setCancelAsSubmit',
      'setPartialEnabled',
      'setBracketsEditable',
      'setPartialPercents',
      'setCancelTooltip',
      'setModifyTooltip',
      'setCloseTooltip',
      'setPnlShort',
      'setPositionData',
      'setEdgeMarkerText',
      'setStopLossText',
      'onMove',
      'onTPClick',
      'onSLClick',
      'onTPMove',
      'onSLMove',
      'onTPMoveEnd',
      'onSLMoveEnd',
      'setBracketScale',
      'onBracketScale',
      // Native arms the long-press only on rows whose line has a menu.
      'setContextMenuItems',
      'onContextMenuItemClick',
    ];

    for (const method of renderVisibleMethods) {
      const blocks = apiSource.match(new RegExp(`${method}\\([\\s\\S]*?\\n      \\},`, 'g')) ?? [];
      expect(blocks.length, method).toBeGreaterThan(0);
      for (const block of blocks) {
        expect(block, method).toContain('notifyChange();');
      }
    }
  });

  it('keeps native createStudy metadata on the imperative path', () => {
    const apiSource = readSource('TealchartApi.ts');
    const nativeCoreSource = readSource('mobile/useNativeTealchartCoreRuntime.ts');
    const widgetSource = readSource('TealchartWidget.ts');

    expect(apiSource).toContain('export interface StudyCreateRequest');
    expect(apiSource).toContain('displayName,');
    expect(apiSource).toContain('forceOverlay: forceOverlay ?? false,');
    expect(apiSource).toContain('overrides: overrides ?? {},');
    expect(widgetSource).toContain('setOnStudyCreate(async (request)');
    expect(widgetSource).toContain('name: request.displayName,');
    expect(widgetSource).toContain('overlay: request.forceOverlay,');
    expect(widgetSource).toContain('indicatorId: request.studyId,');
    expect(nativeCoreSource).toContain('name: request.options?.displayName ?? (indicator ? getIndicatorInstanceName(indicator.id) : request.displayName),');
    expect(nativeCoreSource).toContain('overlay: request.forceOverlay || (indicator?.overlay ?? false),');
  });
});
