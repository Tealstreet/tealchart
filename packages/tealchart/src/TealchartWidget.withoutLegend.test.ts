// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { openWebChart, setupWebChartEnvironment, teardownWebChartEnvironment } from './test/openWebChart';

beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

const gear = (container: HTMLElement) => container.querySelector('[aria-label="Chart settings"]');

interface UiProbe {
  legend: { getElement(): HTMLElement };
  indicatorPaneLegends: Map<string, { getElement(): HTMLElement }>;
  setActiveIndicators(indicators: object[], panes: Record<string, { overlay: boolean }>): void;
  setDataUnavailable(reason: string, loading: boolean): void;
}
const uiOf = (widget: object) => (widget as { _ui: UiProbe })._ui;
const legendText = (widget: object) => {
  const { legend, indicatorPaneLegends } = uiOf(widget);
  return [legend, ...indicatorPaneLegends.values()].map((part) => part.getElement().textContent).join('\n');
};

async function open(hide: boolean) {
  const opened = await openWebChart({
    options: { hideLegend: hide, hideSettingsButton: hide },
  });
  const indicator = { inputs: {}, isVisible: true };
  uiOf(opened.widget).setActiveIndicators(
    [
      { ...indicator, id: 'sma', name: 'My average' },
      { ...indicator, id: 'rsi', name: 'My strength' },
    ],
    { sma: { overlay: true }, rsi: { overlay: false } },
  );
  await vi.advanceTimersByTimeAsync(200);
  return opened;
}

it('shows the legend and the gear', async () => {
  const { container, widget } = await open(false);
  for (const text of ['BTCUSDT', 'Vol', 'My average']) expect(legendText(widget)).toContain(text);
  expect(gear(container)).not.toBeNull();
});

it('hides both, and still reports a failed load', async () => {
  const { container, widget } = await open(true);
  expect(legendText(widget)).toBe('');
  expect(gear(container)).toBeNull();

  uiOf(widget).setDataUnavailable('candleHistoryLoadFailed', false);
  expect([...container.querySelectorAll('button')].map(({ textContent }) => textContent)).toContain('Retry');
});
