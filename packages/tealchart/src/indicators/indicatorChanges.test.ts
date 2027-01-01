import type { IndicatorInstance } from '../state/chartState';
import type { IndicatorChange } from './indicatorChanges';

import { describe, expect, it, vi } from 'vitest';

import { findIndicatorChanges, IndicatorChangeReporter } from './indicatorChanges';

const ema: IndicatorInstance = {
  id: 'ema_1',
  name: 'EMA',
  builtinId: 'ema',
  inputs: { input_Length: 20 },
  isVisible: true,
  createdAt: 1,
};
const rsi: IndicatorInstance = { ...ema, id: 'rsi_1', name: 'RSI', builtinId: 'rsi', paneId: 'pane:rsi_1' };
const brief = (changes: readonly IndicatorChange[]) => changes.map(({ type, indicator }) => [type, indicator.id]);
const nextTask = () => new Promise((resolve) => setTimeout(resolve));

describe('findIndicatorChanges', () => {
  it('tells every kind of change apart', () => {
    const edits: Array<[string, Partial<IndicatorInstance>]> = [
      ['settings', { inputs: { input_Length: 21 } }],
      ['settings', { styleOverrides: [{ plotId: 'plot_0', color: '#ff0000' }] }],
      ['visibility', { isVisible: false }],
      ['moved', { paneId: 'pane:ema_1' }],
    ];
    for (const [type, edit] of edits) {
      expect(brief(findIndicatorChanges([ema, rsi], [{ ...ema, ...edit }, rsi]))).toEqual([[type, 'ema_1']]);
    }
    expect(brief(findIndicatorChanges([ema], [rsi]))).toEqual([
      ['removed', 'ema_1'],
      ['added', 'rsi_1'],
    ]);
  });

  it('reports nothing for the same indicators in new objects', () => {
    const copy = { ...rsi, inputs: { ...rsi.inputs }, styleOverrides: [], createdAt: 5 };
    expect(findIndicatorChanges([rsi], [copy])).toEqual([]);
  });
});

describe('IndicatorChangeReporter', () => {
  it('reports what one task did as one list, and nothing when it came to nothing', async () => {
    const report = vi.fn();
    const reporter = new IndicatorChangeReporter((changes) => report(brief(changes)));
    let indicators: IndicatorInstance[] = [];
    reporter.setSource(() => indicators);
    const set = (next: IndicatorInstance[]) => {
      indicators = next;
      reporter.handleChange();
    };
    set([ema]);
    set([ema, rsi]);
    await nextTask();
    set([ema]);
    set([ema, rsi]);
    await nextTask();
    expect(report.mock.calls).toEqual([
      [
        [
          ['added', 'ema_1'],
          ['added', 'rsi_1'],
        ],
      ],
    ]);
  });

  it('waits for work of several steps, also when it fails', async () => {
    const report = vi.fn();
    const reporter = new IndicatorChangeReporter((changes) => report(brief(changes)));
    let indicators: IndicatorInstance[] = [ema, rsi];
    reporter.setSource(() => indicators);
    await nextTask();
    report.mockClear();
    const load = reporter.runAsOne(async () => {
      indicators = [];
      reporter.handleChange();
      await nextTask();
      indicators = [rsi];
      reporter.handleChange();
      throw new Error('stopped');
    });
    await expect(load).rejects.toThrow('stopped');
    await nextTask();
    expect(report.mock.calls).toEqual([[[['removed', 'ema_1']]]]);
  });
});
