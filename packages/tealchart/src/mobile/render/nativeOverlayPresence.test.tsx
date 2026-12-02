import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import React from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { NativeAnchoredFloatingSurface, NativeFloatingOverlay } from './NativeFloatingOverlay';
import { isNativeOverlayOpen, subscribeNativeOverlayPresence } from './nativeOverlayPresence';

afterEach(() => cleanup());

const overlay = (visible: boolean) => (
  <NativeFloatingOverlay visible={visible} onRequestClose={() => undefined}>
    <span>settings</span>
  </NativeFloatingOverlay>
);

const surface = (visible: boolean) => (
  <NativeAnchoredFloatingSurface
    visible={visible}
    onRequestClose={() => undefined}
    backgroundColor="#000"
    borderColor="#111"
    fallbackViewportWidth={390}
    preferredWidth={200}
  >
    <span>menu</span>
  </NativeAnchoredFloatingSurface>
);

// A host drawing its own UI under the chart (in-app notifications) must know when an overlay hides it.
it('reports open while either native overlay is shown, counting more than one', () => {
  const listener = vi.fn();
  const unsubscribe = subscribeNativeOverlayPresence(listener);
  const first = render(overlay(true));
  expect(isNativeOverlayOpen()).toBe(true);
  expect(listener).toHaveBeenLastCalledWith(true);
  const second = render(surface(true));
  first.rerender(overlay(false));
  expect(isNativeOverlayOpen()).toBe(true);
  act(() => second.unmount());
  expect(isNativeOverlayOpen()).toBe(false);
  expect(listener).toHaveBeenLastCalledWith(false);
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
});

it('tells a late subscriber an overlay is already open', () => {
  render(overlay(true));
  const listener = vi.fn();
  subscribeNativeOverlayPresence(listener)();
  expect(listener).toHaveBeenCalledWith(true);
});

// Every React Native Modal in the native chart goes through these two overlays, so the presence
// report sees all of them.
it('opens no React Native Modal outside NativeFloatingOverlay', () => {
  const root = join(__dirname, '..', '..');
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== 'test' && name !== 'node_modules') walk(path);
      } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
        const source = readFileSync(path, 'utf8');
        if (/import\s*\{[^}]*\bModal\b[^}]*\}\s*from\s*'react-native'/.test(source)) offenders.push(relative(root, path));
      }
    }
  };
  walk(root);
  expect(offenders).toEqual(['mobile/render/NativeFloatingOverlay.tsx']);
});
