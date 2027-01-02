import { expect, test } from 'vitest';
import type { Candle } from './types';
import { joinDays, startOfPeriod } from './calendar';

const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
const day = (date: string, open: number, high: number, low: number, close: number): Candle => ({
  time: at(date),
  open,
  high,
  low,
  close,
  volume: 10,
});

test('a week starts on Monday and a month on its first day', () => {
  expect(startOfPeriod(at('2027-01-02') + 5_000, '1w')).toBe(at('2026-12-28'));
  expect(startOfPeriod(at('2026-12-28'), '1w')).toBe(at('2026-12-28'));
  expect(startOfPeriod(at('2027-01-03'), '1w')).toBe(at('2026-12-28'));
  expect(startOfPeriod(at('2024-02-29'), '1M')).toBe(at('2024-02-01'));
});

test('days become one candle for each period', () => {
  const days = [
    day('2026-12-30', 5, 9, 4, 6),
    day('2026-12-31', 6, 7, 2, 3),
    day('2027-01-01', 3, 8, 3, 7),
    day('2027-01-04', 7, 7, 1, 2),
  ];
  expect(joinDays(days, '1M')).toEqual([
    { time: at('2026-12-01'), open: 5, high: 9, low: 2, close: 3, volume: 20 },
    { time: at('2027-01-01'), open: 3, high: 8, low: 1, close: 2, volume: 20 },
  ]);
  expect(joinDays(days, '1w').map(({ time, close }) => [time, close])).toEqual([
    [at('2026-12-28'), 7],
    [at('2027-01-04'), 2],
  ]);
});
