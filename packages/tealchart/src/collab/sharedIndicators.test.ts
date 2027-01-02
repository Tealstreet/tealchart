// @vitest-environment node
import { executeScript, parse } from '@tealstreet/tealscript';
import { describe, expect, it, onTestFinished } from 'vitest';

import { BUILTIN_INDICATORS } from '../indicators/builtinIndicators';
import { toSharedIndicator } from './chartIndicators';
import { cleanIndicatorInputs, cleanIndicatorStyles, getSharedIndicatorFields } from './sharedIndicators';

const bars = Array.from({ length: 80 }, (_, index) => {
  const close = 100 + Math.sin(index / 4) * 10;
  return { time: index * 60_000, open: close - 1, high: close + 2, low: close - 2, close, volume: 10 + index };
});
const scripts = BUILTIN_INDICATORS.filter(({ jailbreak }) => !jailbreak);
const drawn = BUILTIN_INDICATORS.filter(({ jailbreak }) => jailbreak);

describe('the fields of a built-in indicator', () => {
  it.each(scripts.map((indicator) => [indicator.id, indicator] as const))(
    'are the ones %s has when it runs, with its limits and defaults',
    (id, { code, newInputs }) => {
      const { inputs, plots } = executeScript(parse(code), bars);
      const fields = getSharedIndicatorFields(id)!;
      expect([...fields.inputs.keys()]).toEqual(inputs.map((input) => input.id));
      for (const { id: inputId, defval, minval, maxval, options } of inputs) {
        const check = fields.inputs.get(inputId)!;
        expect(check(newInputs?.[inputId] ?? defval), inputId).toBe(true);
        if (minval !== undefined) expect([check(minval), check(minval - 1)], inputId).toEqual([true, false]);
        if (maxval !== undefined) expect([check(maxval), check(maxval + 1)], inputId).toEqual([true, false]);
        for (const option of options ?? []) expect(check(option), String(option)).toBe(true);
        expect([check('free text'), check(1e9), check(null), check(undefined)]).toEqual([false, false, false, false]);
      }
      const styled = plots.filter(({ type, editable }) => type !== 'fill' && editable !== false);
      expect([...fields.plotIds].sort()).toEqual([...new Set(styled.map((plot) => plot.id))].sort());
    },
  );

  it.each(drawn.map((indicator) => [indicator.id, indicator] as const))(
    'of %s take its defaults and no other text, or are not shared',
    (id, { jailbreak }) => {
      const fields = getSharedIndicatorFields(id);
      if (jailbreak!.showsAccount) {
        expect(fields).toBeNull();
        return;
      }
      for (const { id: inputId, defval } of jailbreak!.inputs) {
        expect(fields!.inputs.get(inputId)!(defval), inputId).toBe(true);
        expect(fields!.inputs.get(inputId)!('some text'), inputId).toBe(false);
      }
      const colors = Object.entries(jailbreak!.palette ?? {});
      for (const [key, { defaultColor }] of colors) expect(fields!.inputs.get(`palette_${key}`)!(defaultColor)).toBe(true);
    },
  );

  it('keeps the indicators that show an account out', () => {
    const hidden = BUILTIN_INDICATORS.filter(({ id }) => getSharedIndicatorFields(id) === null);
    expect(hidden.map(({ id }) => id)).toEqual(['pnlCard', 'risk']);
    expect(cleanIndicatorInputs('risk', {})).toBeNull();
    expect(cleanIndicatorStyles('nobody', [])).toBeNull();
  });

  it('keeps one out that does not say whether it shows an account', () => {
    const { id, jailbreak } = drawn.find((indicator) => indicator.jailbreak!.showsAccount === false)!;
    expect(cleanIndicatorInputs(id, {})).not.toBeNull();
    onTestFinished(() => void (jailbreak!.showsAccount = false));
    delete jailbreak!.showsAccount;
    expect([getSharedIndicatorFields(id), cleanIndicatorInputs(id, {})]).toEqual([null, null]);
    const instance = { id: 'x', name: '', builtinId: id, inputs: {}, isVisible: true, createdAt: 1 };
    expect(toSharedIndicator(instance, {}, (paneId) => paneId)).toBeNull();
  });
});
