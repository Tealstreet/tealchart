import type { ContextMenuItem } from '../types';

import { describe, expect, it, vi } from 'vitest';

import { composeContextMenuItems, withBuiltInContextMenuItems } from './contextMenuItems';

const host = (text: string, position: ContextMenuItem['position'] = 'top'): ContextMenuItem => ({
  position,
  text,
  click: vi.fn(),
});
const builtIn = (text: string) => ({ text, click: vi.fn() });
const texts = (items: ContextMenuItem[] | undefined) => items?.map((item) => item.text);

describe('chart menu rows (TEAL-1332)', () => {
  it('puts built-ins between the top and bottom host rows, each group in registration order', () => {
    const items = composeContextMenuItems(
      [host('Z'), host('Low', 'bottom'), host('A'), host('Lower', 'bottom')],
      [builtIn('Built-in B'), builtIn('Built-in A')],
    );
    expect(texts(items)).toEqual(['Z', 'A', 'Built-in B', 'Built-in A', 'Low', 'Lower']);
  });

  it('treats a host row without a position as a top row', () => {
    const untyped = { text: 'Untyped', click: vi.fn() } as unknown as ContextMenuItem;
    expect(texts(composeContextMenuItems([untyped], [builtIn('Built-in')]))).toEqual(['Untyped', 'Built-in']);
  });

  it('asks host and providers on every open and leaves out a null row', () => {
    const hostCallback = vi.fn(() => [host('Host')]);
    const provider = vi.fn().mockReturnValueOnce(null).mockReturnValue(builtIn('Built-in'));
    const menu = withBuiltInContextMenuItems(hostCallback, [provider]);
    expect(texts(menu?.(20, 10))).toEqual(['Host']);
    expect(texts(menu?.(21, 11))).toEqual(['Host', 'Built-in']);
    expect(hostCallback).toHaveBeenLastCalledWith(21, 11);
    expect(provider).toHaveBeenLastCalledWith(21, 11);
  });

  it('makes no menu without a host menu', () => {
    expect(withBuiltInContextMenuItems(null, [() => builtIn('Built-in')])).toBeUndefined();
  });
});
