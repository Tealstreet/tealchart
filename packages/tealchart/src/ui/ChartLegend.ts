import type { ChartFailureNoticeTranslations, ChartLoadFailureReason } from '../i18n/types';
import type { ChartChromeMetrics } from '../layout/chartGeometry';
import type { HitPiece } from '../interaction/PriceLineManager';
import type { IndicatorOutputReadout } from '../rendering/indicatorOutputReadouts';
import type { IndicatorInstance, PlotStyleOverride } from '../state/chartState';
import type { Bar, ResolutionString } from '../types';
import type { ComponentOptions } from './Component';

import { getTranslation } from '../i18n/defaults';
import { getSharedNoticeLabel } from '../indicators/sharedNotice';
import { LEGEND_BACKGROUND_OPACITY } from '../constants';
import { subtractHitPiece } from '../interaction/PriceLineManager';
import {
  computeTopLeftLegendRect,
  LEFT_TOOL_RAIL_ANIMATION_DURATION_MS,
  LEFT_TOOL_RAIL_ANIMATION_EASING,
  rect,
  WEB_CHART_CHROME_METRICS,
} from '../layout/chartGeometry';
import { formatPriceWithPrecision, getResolutionLabel } from '../state/chartState';
import { DEFAULT_MARGINS } from '../types';
import { formatPriceByMagnitude } from '../utils/priceFormatters';
import { safeToFixed } from '../utils/safeNumber';
import { Component } from './Component';
import { button, div, icons, span } from './dom';
import { createIndicatorStatusValues, updateIndicatorStatusValues } from './IndicatorOutputReadouts';

/**
 * ChartLegend - Vanilla DOM legend overlay
 *
 * Shows symbol info, OHLC values, and active indicators list.
 * Positioned in the top-left corner below the top bar.
 */

// ============================================================================
// Types
// ============================================================================

export interface ActiveIndicator {
  id: string;
  name: string;
  isVisible: boolean;
  inputs: Record<string, unknown>;
  styleOverrides?: PlotStyleOverride[];
  sharedNotice?: IndicatorInstance['sharedNotice'];
}

export interface IndicatorPaneInfo {
  overlay: boolean;
  yAxisRange?: { min: number; max: number };
  explicitPlotZOrder?: boolean;
  format?: string;
  name?: string;
  precision?: number;
  scale?: string;
  inputs?: Record<string, unknown>;
}

export interface ChartLegendOptions extends ComponentOptions {
  symbol: string;
  interval: ResolutionString;
  pricePrecision?: number;
  exchangeName?: string;
  avoidLeftTools?: boolean;
  chromeMetrics?: ChartChromeMetrics;
  translations?: ChartFailureNoticeTranslations;
  onRetry?: () => void;
  onToggleIndicator?: (indicatorId: string) => void;
  onSettingsIndicator?: (indicatorId: string) => void;
  onRemoveIndicator?: (indicatorId: string) => void;
  /** Whether volume bars are currently shown */
  showVolume?: boolean;
  /** Callback when volume visibility is toggled */
  onToggleVolume?: () => void;
  /** Without symbol, prices, volume and indicators. A failed load and its Retry still show. */
  onlyNotices?: boolean;
}

interface ChartLegendState {
  latestBar: Bar | null;
  previousBar: Bar | null;
  activeIndicators: ActiveIndicator[];
  indicatorPaneInfo: Record<string, IndicatorPaneInfo>;
  isExpanded: boolean;
  hoveredIndicatorId: string | null;
}

// Cached OHLC element references for fast updates (avoid DOM rebuild)
interface OHLCElements {
  open: HTMLElement | null;
  high: HTMLElement | null;
  low: HTMLElement | null;
  close: HTMLElement | null;
  change: HTMLElement | null;
  openText: Text | null;
  highText: Text | null;
  lowText: Text | null;
  closeText: Text | null;
  changeText: Text | null;
}

// Cached indicator list elements for efficient updates
interface IndicatorListElements {
  container: HTMLElement | null;
  toggle: HTMLElement | null;
  chevron: HTMLElement | null;
  toggleLabel: HTMLElement | null;
}

// ============================================================================
// Styles
// ============================================================================

function resolveLegendOrigin(
  avoidLeftTools: boolean,
  chromeMetrics: ChartChromeMetrics = WEB_CHART_CHROME_METRICS,
): { left: string; top: string } {
  const origin = computeTopLeftLegendRect(
    chromeMetrics,
    rect(0, 0, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    0,
    { avoidLeftTools },
  );
  return {
    top: `${origin?.y ?? 40}px`,
    left: `${origin?.x ?? 12}px`,
  };
}

/** Far past any chart, so a clip hides nothing but the labels' places. */
const LEGEND_CLIP_EXTENT = 10000;

/** The same area in boxes that don't overlap: an even-odd clip would show the legend again where two meet. */
function withoutOverlaps(pieces: readonly HitPiece[]): HitPiece[] {
  const apart: HitPiece[] = [];
  for (const piece of pieces) {
    apart.push(...apart.reduce((rest, taken) => rest.flatMap((part) => subtractHitPiece(part, taken)), [piece]));
  }
  return apart;
}

const defaultLegendOrigin = resolveLegendOrigin(false);

/** The legend stops this far short of the price axis so its text never runs under axis labels. */
const LEGEND_PRICE_AXIS_GAP = 8;
const legendRightInset = (priceAxisWidth: number) => `${priceAxisWidth + LEGEND_PRICE_AXIS_GAP}px`;

/** Keeps the text readable over candles. */
const textGround: Partial<CSSStyleDeclaration> = {
  // Around the text, not in its way: the margins take back what the padding adds.
  padding: '2px 4px',
  margin: '-2px -4px',
  borderRadius: '3px',
  background: `color-mix(in srgb, var(--tc-canvas-bg, #131722) ${LEGEND_BACKGROUND_OPACITY * 100}%, transparent)`,
};

const styles = {
  container: {
    position: 'absolute',
    top: defaultLegendOrigin.top,
    left: defaultLegendOrigin.left,
    right: legendRightInset(DEFAULT_MARGINS.right),
    zIndex: '4',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: '12px',
    userSelect: 'none',
    // The legend sits to the right of the left tool rail, so collapsing the
    // rail moves it. Matching the rail's own timing makes the two read as one
    // motion instead of the legend jumping after the rail has gone.
    transition: `left ${LEFT_TOOL_RAIL_ANIMATION_DURATION_MS}ms ${LEFT_TOOL_RAIL_ANIMATION_EASING}`,
    pointerEvents: 'none',
  } as Partial<CSSStyleDeclaration>,

  mainRow: {
    display: 'flex',
    flexWrap: 'wrap',
    maxWidth: '100%',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '2px',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    width: 'fit-content',
  } as Partial<CSSStyleDeclaration>,

  symbolInfo: {
    ...textGround,
    display: 'flex',
    flexWrap: 'wrap',
    minWidth: '0',
    maxWidth: '100%',
    alignItems: 'center',
    gap: '4px',
    color: 'var(--tc-text, #d1d4dc)',
    fontWeight: '500',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  } as Partial<CSSStyleDeclaration>,

  dot: {
    width: '6px',
    height: '6px',
    boxSizing: 'border-box',
    borderRadius: '50%',
    marginLeft: '4px',
  } as Partial<CSSStyleDeclaration>,

  ohlcGroup: {
    ...textGround,
    display: 'flex',
    // Wrap intact label/value pairs instead of squeezing prices or widening the chart.
    flexWrap: 'wrap',
    maxWidth: '100%',
    alignItems: 'center',
    gap: '6px',
  } as Partial<CSSStyleDeclaration>,

  ohlcItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
  } as Partial<CSSStyleDeclaration>,

  ohlcLabel: {
    color: 'var(--tc-text3, #5d606b)',
    fontSize: '11px',
  } as Partial<CSSStyleDeclaration>,

  ohlcValue: {
    color: 'var(--tc-text, #d1d4dc)',
    fontFamily: 'monospace',
    fontSize: '11px',
  } as Partial<CSSStyleDeclaration>,

  indicatorToggle: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '2px 0',
    cursor: 'pointer',
    color: 'var(--tc-text2, #787b86)',
    fontSize: '11px',
    pointerEvents: 'auto',
    width: 'fit-content',
  } as Partial<CSSStyleDeclaration>,

  indicatorRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '3px 0',
    fontSize: '11px',
    color: 'var(--tc-text, #d1d4dc)',
    pointerEvents: 'auto',
    width: 'fit-content',
  } as Partial<CSSStyleDeclaration>,

  indicatorName: {
    fontWeight: '500',
  } as Partial<CSSStyleDeclaration>,

  indicatorInputs: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    marginLeft: '6px',
    color: 'var(--tc-text2, #787b86)',
    fontSize: '11px',
  } as Partial<CSSStyleDeclaration>,

  indicatorActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    opacity: '0',
    transition: 'opacity 0.15s',
  } as Partial<CSSStyleDeclaration>,

  iconButton: {
    background: 'none',
    border: 'none',
    padding: '2px',
    cursor: 'pointer',
    color: 'var(--tc-text2, #787b86)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '2px',
    pointerEvents: 'auto',
  } as Partial<CSSStyleDeclaration>,
};

// ============================================================================
// ChartLegend Class
// ============================================================================

export class ChartLegend extends Component<ChartLegendState> {
  private options: ChartLegendOptions;
  private dataUnavailable: { row: HTMLDivElement; message: HTMLSpanElement; retry?: HTMLButtonElement } | null = null;

  // Cached OHLC elements for fast bar updates (no DOM rebuild)
  private ohlcElements: OHLCElements = {
    open: null,
    high: null,
    low: null,
    close: null,
    change: null,
    openText: null,
    highText: null,
    lowText: null,
    closeText: null,
    changeText: null,
  };

  // Cached indicator list elements (avoid rebuilding on every setIndicators call)
  private indicatorListElements: IndicatorListElements = {
    container: null,
    toggle: null,
    chevron: null,
    toggleLabel: null,
  };

  // Track last indicator signature to avoid unnecessary rebuilds
  private lastIndicatorSignature: string = '';

  private plotReadouts: readonly IndicatorOutputReadout[] = [];

  // Cached volume row elements for efficient toggle updates
  private volumeRow: HTMLElement | null = null;
  private volumeActions: HTMLElement | null = null;
  private volumeEyeBtn: HTMLElement | null = null;
  private statusDot: HTMLElement | null = null;
  /** Null until the host says: the plain green dot then claims nothing. */
  private dataLive: boolean | null = null;
  private tradeLabels: HitPiece[] = [];

  constructor(options: ChartLegendOptions) {
    super('div', {
      latestBar: null,
      previousBar: null,
      activeIndicators: [],
      indicatorPaneInfo: {},
      isExpanded: true,
      hoveredIndicatorId: null,
    });

    this.options = options;
    Object.assign(this.el.style, styles.container);
    this.applyPosition();
  }

  // ============================================================================
  // Public API
  // ============================================================================

  setSymbol(symbol: string, exchangeName?: string): void {
    if (symbol === this.options.symbol && (exchangeName === undefined || exchangeName === this.options.exchangeName)) {
      return;
    }
    this.options.symbol = symbol;
    if (exchangeName !== undefined) {
      this.options.exchangeName = exchangeName;
    }
    this.render();
  }

  setInterval(interval: ResolutionString): void {
    if (interval === this.options.interval) return;
    this.options.interval = interval;
    this.render();
  }

  setPricePrecision(pricePrecision?: number): void {
    if (pricePrecision === this.options.pricePrecision) return;
    this.options.pricePrecision = pricePrecision;
    if (this.state.latestBar) {
      this.updateOHLCValues(this.state.latestBar, this.state.previousBar);
    }
  }

  setAvoidLeftTools(avoidLeftTools: boolean): void {
    if (avoidLeftTools === Boolean(this.options.avoidLeftTools)) return;
    this.options.avoidLeftTools = avoidLeftTools;
    this.applyPosition();
  }

  setShowVolume(showVolume: boolean): void {
    if (showVolume === (this.options.showVolume !== false)) return;
    this.options.showVolume = showVolume;
    this.updateVolumeRow();
  }

  /** Keeps the legend clear of the price axis as measured labels widen it (GLYDE-462). */
  setPriceAxisWidth(priceAxisWidth: number): void {
    if (!Number.isFinite(priceAxisWidth) || priceAxisWidth < 0) return;
    this.el.style.right = legendRightInset(priceAxisWidth);
  }

  setChromeMetrics(chromeMetrics: ChartChromeMetrics): void {
    if (chromeMetrics === this.options.chromeMetrics) return;
    this.options.chromeMetrics = chromeMetrics;
    this.applyPosition();
  }

  setDataLive(live: boolean): void {
    this.dataLive = live;
    this.paintStatusDot();
  }

  private paintStatusDot(): void {
    if (!this.statusDot) return;
    const notLive = this.dataLive === false;
    this.statusDot.style.backgroundColor = notLive ? 'transparent' : 'var(--tc-buy-color, #0ECB81)';
    this.statusDot.style.border = notLive ? '1px solid var(--tc-text2, #787b86)' : '';
    if (this.dataLive === null) return;
    const label = getTranslation(this.options.translations, notLive ? 'dataNotLive' : 'dataLive');
    this.statusDot.setAttribute('role', 'img');
    this.statusDot.setAttribute('aria-label', label);
  }

  setDataUnavailable(reason: ChartLoadFailureReason | null, loading: boolean): void {
    if (!reason) {
      this.dataUnavailable?.row.remove();
      this.dataUnavailable = null;
      return;
    }

    const notice = (this.dataUnavailable ??= this.createDataUnavailableRow());
    const { translations } = this.options;
    const text = `${getTranslation(translations, 'chartDataUnavailable')} ${getTranslation(translations, reason)}`;
    if (notice.message.textContent !== text) notice.message.textContent = text;
    if (notice.retry) {
      notice.retry.setAttribute('aria-disabled', String(loading));
      notice.retry.style.opacity = loading ? '0.6' : '1';
      notice.retry.style.cursor = loading ? 'default' : 'pointer';
    }
  }

  private createDataUnavailableRow() {
    const message = span({ attrs: { role: 'status' } });
    const retry = this.options.onRetry
      ? button({
          text: getTranslation(this.options.translations, 'retry'),
          attrs: { type: 'button' },
          style: {
            ...styles.iconButton,
            color: 'var(--tc-text, #d1d4dc)',
            font: 'inherit',
            textDecoration: 'underline',
          },
          onClick: (event) => {
            event.stopPropagation();
            if (this.dataUnavailable?.retry?.getAttribute('aria-disabled') === 'false') this.options.onRetry?.();
          },
        })
      : undefined;
    const row = div({
      children: [message, retry],
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: '6px',
        color: 'var(--tc-text2, #787b86)',
        padding: '2px 0 0 4px',
      },
    });
    this.el.insertBefore(row, this.el.firstElementChild?.nextSibling ?? null);
    return { row, message, retry };
  }

  setBars(latestBar: Bar | null, previousBar: Bar | null): void {
    this.state.latestBar = latestBar;
    this.state.previousBar = previousBar;

    // Fast path: if OHLC elements exist, just update text content (no DOM rebuild!)
    if (this.ohlcElements.open && latestBar) {
      this.updateOHLCValues(latestBar, previousBar);
    } else {
      // Full rebuild needed (first render or structure change)
      this.render();
    }
  }

  /**
   * Fast OHLC update - just changes text content, no DOM manipulation
   */
  private updateOHLCValues(bar: Bar, prevBar: Bar | null): void {
    const isUp = bar.close >= bar.open;

    if (this.ohlcElements.openText) {
      this.ohlcElements.openText.nodeValue = this.formatPrice(bar.open);
    }
    if (this.ohlcElements.highText) {
      this.ohlcElements.highText.nodeValue = this.formatPrice(bar.high);
    }
    if (this.ohlcElements.lowText) {
      this.ohlcElements.lowText.nodeValue = this.formatPrice(bar.low);
    }
    if (this.ohlcElements.closeText) {
      this.ohlcElements.closeText.nodeValue = this.formatPrice(bar.close);
    }
    if (this.ohlcElements.close) {
      const closeColor = isUp ? 'var(--tc-buy-color, #0ECB81)' : 'var(--tc-sell-color, #F6465D)';
      if (this.ohlcElements.close.style.color !== closeColor) {
        this.ohlcElements.close.style.color = closeColor;
      }
    }
    if (this.ohlcElements.change && this.ohlcElements.changeText && prevBar) {
      const change = bar.close - prevBar.close;
      const changePercent = (change / prevBar.close) * 100;
      const changeUp = change >= 0;
      this.ohlcElements.changeText.nodeValue = this.formatChange(change, changePercent);
      const changeColor = changeUp ? 'var(--tc-buy-color, #0ECB81)' : 'var(--tc-sell-color, #F6465D)';
      if (this.ohlcElements.change.style.color !== changeColor) {
        this.ohlcElements.change.style.color = changeColor;
      }
    }
  }

  setPlotReadouts(readouts: readonly IndicatorOutputReadout[]): void {
    this.plotReadouts = readouts;
    for (const container of this.el.querySelectorAll<HTMLElement>('[data-indicator-values]')) {
      updateIndicatorStatusValues(container, container.getAttribute('data-indicator-values')!, readouts);
    }
  }

  setIndicators(indicators: ActiveIndicator[], paneInfo: Record<string, IndicatorPaneInfo>): void {
    // Compute signature to detect actual changes (avoid unnecessary re-renders)
    const overlayIndicators = indicators.filter((ind) => {
      const info = paneInfo[ind.id];
      return info?.overlay !== false;
    });
    const signature = overlayIndicators
      .map((i) => `${i.id}:${i.name}:${i.isVisible}:${JSON.stringify(i.inputs)}`)
      .join('|');

    this.state.activeIndicators = indicators;
    this.state.indicatorPaneInfo = paneInfo;

    // Only update if indicators actually changed
    if (signature !== this.lastIndicatorSignature) {
      this.lastIndicatorSignature = signature;
      this.updateIndicatorList(overlayIndicators);
    }
  }

  private applyPosition(): void {
    const origin = resolveLegendOrigin(Boolean(this.options.avoidLeftTools), this.options.chromeMetrics);
    this.el.style.top = origin.top;
    this.el.style.left = origin.left;
    this.clipTradeLabels();
  }

  /**
   * Keeps order and position labels in front: the legend is a DOM layer over the canvas
   * they are drawn on, so it leaves out the places they take (GLYDE-1289).
   */
  setTradeLabels(pieces: readonly HitPiece[]): void {
    this.tradeLabels = withoutOverlaps(pieces);
    this.clipTradeLabels();
  }

  private clipTradeLabels(): void {
    const left = Number.parseFloat(this.el.style.left);
    const top = Number.parseFloat(this.el.style.top);
    const box = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
    const holes = this.tradeLabels.map(({ x0, y0, x1, y1 }) => box(x0 - left, y0 - top, x1 - left, y1 - top));
    const everything = box(-LEGEND_CLIP_EXTENT, -LEGEND_CLIP_EXTENT, LEGEND_CLIP_EXTENT, LEGEND_CLIP_EXTENT);
    this.el.style.clipPath = holes.length > 0 ? `path(evenodd, "${everything}${holes.join('')}")` : '';
  }

  /**
   * Update indicator list without full re-render
   */
  private updateIndicatorList(overlayIndicators: ActiveIndicator[]): void {
    if (this.options.onlyNotices) return;
    // Remove old indicator list if it exists
    if (this.indicatorListElements.container) {
      this.indicatorListElements.container.remove();
      this.indicatorListElements.container = null;
    }
    if (this.indicatorListElements.toggle) {
      this.indicatorListElements.toggle.remove();
      this.indicatorListElements.toggle = null;
    }

    // Create new indicator list if there are overlay indicators
    if (overlayIndicators.length > 0) {
      // Indicator list container
      const indicatorList = div({
        style: {
          marginTop: '2px',
          display: this.state.isExpanded ? 'block' : 'none',
          pointerEvents: 'none',
        },
      });

      for (const indicator of overlayIndicators) {
        indicatorList.appendChild(this.createIndicatorRow(indicator));
      }

      this.el.appendChild(indicatorList);
      this.indicatorListElements.container = indicatorList;

      // Collapse toggle
      const toggle = div({
        style: styles.indicatorToggle,
      });

      const chevron = span({
        text: '▼',
        style: {
          fontSize: '10px',
          transform: this.state.isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
          transition: 'transform 0.15s',
          display: 'inline-block',
        },
      });
      toggle.appendChild(chevron);

      const toggleLabel = span({
        text: `${overlayIndicators.length} indicator${overlayIndicators.length !== 1 ? 's' : ''}`,
      });
      toggle.appendChild(toggleLabel);

      // Click handler for toggle
      toggle.addEventListener('click', () => {
        this.state.isExpanded = !this.state.isExpanded;
        indicatorList.style.display = this.state.isExpanded ? 'block' : 'none';
        chevron.style.transform = this.state.isExpanded ? 'rotate(180deg)' : 'rotate(0deg)';
      });

      this.el.appendChild(toggle);
      this.indicatorListElements.toggle = toggle;
      this.indicatorListElements.chevron = chevron;
      this.indicatorListElements.toggleLabel = toggleLabel;
    }
  }

  // ============================================================================
  // Rendering
  // ============================================================================

  protected render(): void {
    // Keep the live status and the focused Retry button attached across updates.
    const notice = this.dataUnavailable?.row ?? null;
    for (const child of Array.from(this.el.children)) if (child !== notice) child.remove();

    // Clear cached OHLC elements (will be rebuilt below)
    this.ohlcElements = {
      open: null,
      high: null,
      low: null,
      close: null,
      change: null,
      openText: null,
      highText: null,
      lowText: null,
      closeText: null,
      changeText: null,
    };

    // Clear cached indicator elements (will be rebuilt via setIndicators)
    this.indicatorListElements = { container: null, toggle: null, chevron: null, toggleLabel: null };
    this.lastIndicatorSignature = '';

    if (this.options.onlyNotices) return;

    // Main row
    const mainRow = div({ style: styles.mainRow });

    // Symbol info
    const symbolSection = div({ style: styles.symbolInfo });
    symbolSection.appendChild(span({ text: this.options.symbol }));
    symbolSection.appendChild(span({ text: '·', style: { color: 'var(--tc-text3, #5d606b)' } }));
    symbolSection.appendChild(span({ text: getResolutionLabel(this.options.interval) }));

    if (this.options.exchangeName) {
      symbolSection.appendChild(span({ text: '·', style: { color: 'var(--tc-text3, #5d606b)' } }));
      symbolSection.appendChild(
        span({
          text: this.options.exchangeName,
          style: { color: 'var(--tc-text2, #787b86)' },
        }),
      );
    }

    // Status dot
    this.statusDot = div({ style: styles.dot });
    this.paintStatusDot();
    symbolSection.appendChild(this.statusDot);
    mainRow.appendChild(symbolSection);

    // OHLC values
    if (this.state.latestBar) {
      const ohlcGroup = div({ style: styles.ohlcGroup });
      const bar = this.state.latestBar;
      const isUp = bar.close >= bar.open;

      // Create OHLC items and cache the value elements for fast updates
      const {
        container: openContainer,
        valueEl: openEl,
        textNode: openText,
      } = this.createOHLCItemWithRef('O', this.formatPrice(bar.open));
      const {
        container: highContainer,
        valueEl: highEl,
        textNode: highText,
      } = this.createOHLCItemWithRef('H', this.formatPrice(bar.high));
      const {
        container: lowContainer,
        valueEl: lowEl,
        textNode: lowText,
      } = this.createOHLCItemWithRef('L', this.formatPrice(bar.low));
      const {
        container: closeContainer,
        valueEl: closeEl,
        textNode: closeText,
      } = this.createOHLCItemWithRef('C', this.formatPrice(bar.close), isUp);

      ohlcGroup.appendChild(openContainer);
      ohlcGroup.appendChild(highContainer);
      ohlcGroup.appendChild(lowContainer);
      ohlcGroup.appendChild(closeContainer);

      // Cache references for fast updates
      this.ohlcElements.open = openEl;
      this.ohlcElements.high = highEl;
      this.ohlcElements.low = lowEl;
      this.ohlcElements.close = closeEl;
      this.ohlcElements.openText = openText;
      this.ohlcElements.highText = highText;
      this.ohlcElements.lowText = lowText;
      this.ohlcElements.closeText = closeText;

      // Price change
      if (this.state.previousBar) {
        const prev = this.state.previousBar;
        const change = bar.close - prev.close;
        const changePercent = (change / prev.close) * 100;
        const changeUp = change >= 0;

        const changeEl = span({
          style: {
            fontFamily: 'monospace',
            fontSize: '11px',
            color: changeUp ? 'var(--tc-buy-color, #0ECB81)' : 'var(--tc-sell-color, #F6465D)',
          },
        });
        const changeText = document.createTextNode(this.formatChange(change, changePercent));
        changeEl.appendChild(changeText);
        ohlcGroup.appendChild(changeEl);
        this.ohlcElements.change = changeEl;
        this.ohlcElements.changeText = changeText;
      }

      mainRow.appendChild(ohlcGroup);
    }

    this.el.insertBefore(mainRow, notice);

    // Volume row (eye toggle only, no settings/trash)
    if (this.options.onToggleVolume) {
      this.el.appendChild(this.createVolumeRow());
    }

    // Note: Indicator list is rendered separately via updateIndicatorList()
    // which is called from setIndicators() when indicators change.
    // This avoids re-rendering the indicator list on every bar update.
  }

  private createVolumeRow(): HTMLElement {
    const isVisible = this.options.showVolume !== false;

    const row = div({
      style: {
        ...styles.indicatorRow,
        opacity: isVisible ? '1' : '0.5',
      },
    });

    row.appendChild(span({ text: 'Vol', style: styles.indicatorName }));

    const actions = div({
      style: {
        ...styles.indicatorActions,
        opacity: '0',
      },
    });

    const eyeBtn = this.createIconButton(
      isVisible ? icons.eye(14) : icons.eyeOff(14),
      isVisible ? 'Hide volume' : 'Show volume',
      () => this.options.onToggleVolume?.(),
    );
    actions.appendChild(eyeBtn);
    row.appendChild(actions);

    row.addEventListener('mouseenter', () => {
      actions.style.opacity = '1';
    });
    row.addEventListener('mouseleave', () => {
      actions.style.opacity = '0';
    });

    this.volumeRow = row;
    this.volumeActions = actions;
    this.volumeEyeBtn = eyeBtn;

    return row;
  }

  private updateVolumeRow(): void {
    if (!this.volumeRow || !this.volumeEyeBtn) return;
    const isVisible = this.options.showVolume !== false;
    this.volumeRow.style.opacity = isVisible ? '1' : '0.5';
    const newBtn = this.createIconButton(
      isVisible ? icons.eye(14) : icons.eyeOff(14),
      isVisible ? 'Hide volume' : 'Show volume',
      () => this.options.onToggleVolume?.(),
    );
    this.volumeEyeBtn.replaceWith(newBtn);
    this.volumeEyeBtn = newBtn;
  }

  private createOHLCItem(label: string, value: string, isUp?: boolean): HTMLElement {
    const item = div({ style: styles.ohlcItem });
    item.appendChild(span({ text: label, style: styles.ohlcLabel }));

    const valueStyle: Partial<CSSStyleDeclaration> = { ...styles.ohlcValue };
    if (isUp !== undefined) {
      valueStyle.color = isUp ? 'var(--tc-buy-color, #0ECB81)' : 'var(--tc-sell-color, #F6465D)';
    }
    item.appendChild(span({ text: value, style: valueStyle }));

    return item;
  }

  /**
   * Create OHLC item and return both container and value element reference
   * Used for caching value elements for fast updates
   */
  private createOHLCItemWithRef(
    label: string,
    value: string,
    isUp?: boolean,
  ): { container: HTMLElement; valueEl: HTMLElement; textNode: Text } {
    const container = div({ style: styles.ohlcItem });
    container.appendChild(span({ text: label, style: styles.ohlcLabel }));

    const valueStyle: Partial<CSSStyleDeclaration> = { ...styles.ohlcValue };
    if (isUp !== undefined) {
      valueStyle.color = isUp ? 'var(--tc-buy-color, #0ECB81)' : 'var(--tc-sell-color, #F6465D)';
    }
    const valueEl = span({ style: valueStyle });
    const textNode = document.createTextNode(value);
    valueEl.appendChild(textNode);
    container.appendChild(valueEl);

    return { container, valueEl, textNode };
  }

  private createIndicatorRow(indicator: ActiveIndicator): HTMLElement {
    const row = div({
      style: {
        ...styles.indicatorRow,
        opacity: indicator.isVisible ? '1' : '0.5',
      },
    });

    // Name
    const { name, notice, hasSettings } = getSharedNoticeLabel(indicator, this.options.translations);
    row.appendChild(span({ text: name, style: styles.indicatorName }));
    if (notice) row.appendChild(span({ text: notice, style: styles.indicatorInputs }));

    // Input values (limit to 4, then ellipsis)
    const inputs = Object.values(indicator.inputs);
    const MAX_INLINE_PARAMS = 4;
    if (inputs.length > 0) {
      const inputsDiv = div({ style: styles.indicatorInputs });
      const displayInputs = inputs.slice(0, MAX_INLINE_PARAMS);
      displayInputs.forEach((value, idx) => {
        if (idx > 0) {
          inputsDiv.appendChild(span({ text: '·', style: { marginRight: '4px' } }));
        }
        inputsDiv.appendChild(span({ text: this.formatInput(value) }));
      });
      if (inputs.length > MAX_INLINE_PARAMS) {
        inputsDiv.appendChild(span({ text: ' ·', style: { marginRight: '4px' } }));
        inputsDiv.appendChild(span({ text: '…', style: { opacity: '0.5' } }));
      }
      row.appendChild(inputsDiv);
    }

    row.appendChild(createIndicatorStatusValues(indicator.id, this.plotReadouts));

    // Action buttons (initially hidden)
    const actions = div({
      style: {
        ...styles.indicatorActions,
        opacity: '0',
      },
    });

    // Eye toggle
    actions.appendChild(
      this.createIconButton(
        indicator.isVisible ? icons.eye(14) : icons.eyeOff(14),
        indicator.isVisible ? 'Hide indicator' : 'Show indicator',
        () => this.options.onToggleIndicator?.(indicator.id),
      ),
    );

    // Settings
    if (hasSettings) {
      actions.appendChild(
        this.createIconButton(icons.gear(14), 'Indicator settings', () =>
          this.options.onSettingsIndicator?.(indicator.id),
        ),
      );
    }

    // Remove
    actions.appendChild(
      this.createIconButton(icons.trash(14), 'Remove indicator', () => this.options.onRemoveIndicator?.(indicator.id)),
    );

    row.appendChild(actions);

    // Add hover handlers that update styles directly (no re-render!)
    row.addEventListener('mouseenter', () => {
      this.state.hoveredIndicatorId = indicator.id;
      actions.style.opacity = '1';
    });

    row.addEventListener('mouseleave', () => {
      this.state.hoveredIndicatorId = null;
      actions.style.opacity = '0';
    });

    return row;
  }

  private createIconButton(icon: SVGElement, title: string, onClick: () => void): HTMLElement {
    const btn = button({
      style: styles.iconButton,
      attrs: { title },
      onClick: (e) => {
        e.stopPropagation();
        onClick();
      },
    });

    // Use direct event listeners instead of props to ensure correct element targeting
    btn.addEventListener('mouseenter', () => {
      btn.style.color = 'var(--tc-text, #d1d4dc)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.color = 'var(--tc-text2, #787b86)';
    });

    btn.appendChild(icon);
    return btn;
  }

  // ============================================================================
  // Formatters
  // ============================================================================

  private formatPrice(price: number): string {
    const precision = this.options.pricePrecision;
    if (precision !== undefined && Number.isFinite(precision) && precision > 0) {
      return formatPriceWithPrecision(price, precision);
    }
    return formatPriceByMagnitude(price);
  }

  /** Signs the absolute move so magnitude formatting never sees a negative price. */
  private formatChange(change: number, changePercent: number): string {
    const sign = change < 0 ? '-' : '+';
    return `${sign}${this.formatPrice(Math.abs(change))} (${safeToFixed(changePercent, 2)}%)`;
  }

  private formatInput(value: unknown): string {
    if (typeof value === 'number') return value.toString();
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return String(value);
  }
}
