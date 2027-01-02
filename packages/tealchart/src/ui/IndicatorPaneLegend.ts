/**
 * IndicatorPaneLegend - DOM overlay for indicator pane legends
 *
 * Shows indicator name, inputs, and action buttons (eye, settings, trash)
 * for non-overlay indicators in their dedicated panes.
 */

import type { ActiveIndicator, IndicatorPaneInfo } from './ChartLegend';
import type { IndicatorOutputReadout } from '../rendering/indicatorOutputReadouts';

import type { ChartFailureNoticeTranslations } from '../i18n/types';
import type { ChartChromeMetrics } from '../layout/chartGeometry';

import { getSharedNoticeLabel } from '../indicators/sharedNotice';
import { computeTopLeftLegendRect, rect, WEB_CHART_CHROME_METRICS } from '../layout/chartGeometry';
import { Component } from './Component';
import { button, div, icons, span } from './dom';
import { createIndicatorStatusValues, updateIndicatorStatusValues } from './IndicatorOutputReadouts';

// ============================================================================
// Types
// ============================================================================

export interface IndicatorPaneLegendOptions {
  /** Pane ID */
  paneId: string;
  /** Top position of the pane */
  top: number;
  /** Whether the pane legend should avoid the left drawing tools rail */
  avoidLeftTools?: boolean;
  /** Resolved chrome metrics, including any collapsed rail width. */
  chromeMetrics?: ChartChromeMetrics;
  translations?: ChartFailureNoticeTranslations;
  /** Callback when visibility toggle is clicked */
  onToggleIndicator?: (indicatorId: string) => void;
  /** Callback when settings button is clicked */
  onSettingsIndicator?: (indicatorId: string) => void;
  /** Callback when remove button is clicked */
  onRemoveIndicator?: (indicatorId: string) => void;
}

interface IndicatorPaneLegendState {
  indicators: ActiveIndicator[];
  indicatorPaneInfo: Record<string, IndicatorPaneInfo>;
  hoveredIndicatorId: string | null;
}

// ============================================================================
// Styles
// ============================================================================

const styles = {
  container: {
    position: 'absolute',
    zIndex: '4',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: '11px',
    userSelect: 'none',
    pointerEvents: 'none',
  } as Partial<CSSStyleDeclaration>,

  indicatorRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '2px 0',
    color: 'var(--tc-text, #d1d4dc)',
    pointerEvents: 'auto',
    width: 'fit-content',
  } as Partial<CSSStyleDeclaration>,

  indicatorName: {
    fontWeight: '500',
  } as Partial<CSSStyleDeclaration>,

  indicatorInputs: {
    color: 'var(--tc-text2, #787b86)',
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

function resolvePaneLegendLeft(
  avoidLeftTools: boolean,
  chromeMetrics: ChartChromeMetrics = WEB_CHART_CHROME_METRICS,
): string {
  const origin = computeTopLeftLegendRect(
    chromeMetrics,
    rect(0, 0, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    0,
    { avoidLeftTools },
  );
  return `${origin?.x ?? 12}px`;
}

// ============================================================================
// IndicatorPaneLegend Class
// ============================================================================

export class IndicatorPaneLegend extends Component<IndicatorPaneLegendState> {
  private options: IndicatorPaneLegendOptions;

  // Cache row elements for efficient hover updates (avoid full re-render)
  private rowElements: Map<string, { row: HTMLElement; actions: HTMLElement }> = new Map();

  // Track last indicator signature to avoid unnecessary rebuilds
  private lastIndicatorSignature: string = '';

  private plotReadouts: readonly IndicatorOutputReadout[] = [];

  constructor(options: IndicatorPaneLegendOptions) {
    super('div', {
      indicators: [],
      indicatorPaneInfo: {},
      hoveredIndicatorId: null,
    });

    this.options = options;
    Object.assign(this.el.style, styles.container);
    this.el.setAttribute('data-tealchart-indicator-pane-legend', options.paneId);
    this.el.style.top = `${options.top + 4}px`;
    this.applyLeftPosition();
  }

  // ============================================================================
  // Public API
  // ============================================================================

  setPosition(top: number): void {
    this.options.top = top;
    this.el.style.top = `${top + 4}px`;
  }

  setAvoidLeftTools(avoidLeftTools: boolean): void {
    if (avoidLeftTools === Boolean(this.options.avoidLeftTools)) return;
    this.options.avoidLeftTools = avoidLeftTools;
    this.applyLeftPosition();
  }

  setChromeMetrics(chromeMetrics: ChartChromeMetrics): void {
    if (chromeMetrics === this.options.chromeMetrics) return;
    this.options.chromeMetrics = chromeMetrics;
    this.applyLeftPosition();
  }

  setPlotReadouts(readouts: readonly IndicatorOutputReadout[]): void {
    this.plotReadouts = readouts;
    for (const container of this.el.querySelectorAll<HTMLElement>('[data-indicator-values]')) {
      updateIndicatorStatusValues(container, container.getAttribute('data-indicator-values')!, readouts);
    }
  }

  setIndicators(indicators: ActiveIndicator[], paneInfo: Record<string, IndicatorPaneInfo>): void {
    // Compute signature to detect actual changes (avoid unnecessary re-renders)
    const signature = indicators.map((i) => `${i.id}:${i.name}:${i.isVisible}:${JSON.stringify(i.inputs)}`).join('|');

    this.state.indicators = indicators;
    this.state.indicatorPaneInfo = paneInfo;

    // Only update if indicators actually changed
    if (signature !== this.lastIndicatorSignature) {
      this.lastIndicatorSignature = signature;
      this.render();
    }
  }

  // ============================================================================
  // Rendering
  // ============================================================================

  protected render(): void {
    this.el.innerHTML = '';
    this.rowElements.clear();

    for (const indicator of this.state.indicators) {
      this.el.appendChild(this.createIndicatorRow(indicator));
    }
  }

  private applyLeftPosition(): void {
    this.el.style.left = resolvePaneLegendLeft(Boolean(this.options.avoidLeftTools), this.options.chromeMetrics);
  }

  private createIndicatorRow(indicator: ActiveIndicator): HTMLElement {
    const info = this.state.indicatorPaneInfo[indicator.id];

    const row = div({
      style: {
        ...styles.indicatorRow,
        opacity: indicator.isVisible ? '1' : '0.5',
      },
    });

    // Name
    const named = { ...indicator, name: info?.name || indicator.name };
    const { name, notice, hasSettings } = getSharedNoticeLabel(named, this.options.translations);
    row.appendChild(span({ text: name, style: styles.indicatorName }));
    if (notice) row.appendChild(span({ text: notice, style: styles.indicatorInputs }));

    // Input values
    const inputs = Object.values(indicator.inputs);
    if (inputs.length > 0) {
      const inputText = inputs
        .filter((v) => v !== undefined && v !== null)
        .map((v) => {
          if (typeof v === 'number') return v.toString();
          if (typeof v === 'boolean') return v ? 'Yes' : 'No';
          return String(v);
        })
        .join(' · ');

      if (inputText) {
        row.appendChild(
          span({
            text: inputText,
            style: styles.indicatorInputs,
          }),
        );
      }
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

    // Cache elements for hover updates
    this.rowElements.set(indicator.id, { row, actions });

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
}
