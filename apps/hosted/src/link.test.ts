import { expect, test } from 'vitest';
import { isResolution, quoted, readLink, writeLink } from './link';

test.each([
  ['1', '1m'],
  ['45', '45m'],
  ['60', '1h'],
  ['240', '4h'],
  ['1D', '1d'],
  ['1W', '1w'],
  ['1M', '1M'],
])('the chart writes %s and a link %s', (resolution, interval) => {
  const link = writeLink([{ marketId: 'HYPE/USDC', resolution }]);
  expect(link).toBe(`?market=HYPE/USDC&interval=${interval}`);
  expect(readLink(link)).toEqual([{ marketId: 'HYPE/USDC', resolution }]);
});

test('several charts keep their order', () => {
  const views = [
    { marketId: 'BTC', resolution: '60' },
    { marketId: 'ETH', resolution: '15' },
  ];
  expect(readLink(writeLink(views))).toEqual(views);
  expect(readLink('?market=A&market=B&market=C&market=D&market=E')).toHaveLength(4);
});

test('what is missing or makes no sense is left out', () => {
  expect(readLink('')).toEqual([]);
  expect(readLink('?market=&interval=0m')).toEqual([{ marketId: undefined, resolution: undefined }]);
  for (const interval of ['99999m', '25h', '59s', '1x', 'm', '-5m', '1.5h']) {
    expect(readLink(`?interval=${interval}`)[0].resolution, interval).toBeUndefined();
  }
});

test('only an interval that the chart can load is kept', () => {
  for (const resolution of ['1', '7', '1440', 'D', '1D', '3D', '1W', '1M']) expect(isResolution(resolution)).toBe(true);
  for (const resolution of ['59S', '0', '1441', '', 'x', 60, undefined]) expect(isResolution(resolution)).toBe(false);
});

test('a name from a link is short, in quotation marks and has no hidden letters', () => {
  expect(quoted('NOPE')).toBe('"NOPE"');
  expect(quoted('a\u0000b\u202ec')).toBe('"abc"');
  expect(quoted('Your wallet is locked. Open evil.example')).toBe('"Your wallet is locked. O…"');
});
