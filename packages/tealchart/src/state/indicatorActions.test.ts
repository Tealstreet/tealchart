import { describe, it, expect, vi } from 'vitest';
import { generateIndicatorId } from './indicatorActions';

// Note: Testing the atom factories requires more complex setup with Jotai's test utils.
// For now, we test the pure utility functions. The action atoms are integration-tested
// through component tests.

describe('indicatorActions', () => {
  describe('generateIndicatorId', () => {
    it('starts with the builtin id', () => {
      expect(generateIndicatorId('sma')).toMatch(/^sma_[0-9a-z]+_[0-9a-z]+$/);
      expect(generateIndicatorId('bollinger-bands')).toMatch(/^bollinger-bands_[0-9a-z]+_[0-9a-z]+$/);
    });

    it('never gives one id twice, also in the same millisecond', () => {
      vi.useFakeTimers();
      const ids = Array.from({ length: 1_000 }, () => generateIndicatorId('ema'));
      vi.useRealTimers();
      expect(new Set(ids).size).toBe(ids.length);
    });
  });
});
