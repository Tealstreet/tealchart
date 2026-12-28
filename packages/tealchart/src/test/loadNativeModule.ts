import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import * as React from 'react';

import * as SkiaModule from '@shopify/react-native-skia';

import { transformNativeWorklet } from './transformNativeWorklet';

const require = createRequire(import.meta.url);
interface Worklet {
  (...args: unknown[]): unknown;
  name: string;
  __initData?: { code: string };
  __closure?: Record<string, unknown> | unknown[];
}
function materialize(value: unknown, cache = new Map<unknown, unknown>()): unknown {
  if (cache.has(value)) return cache.get(value);
  // Skia factories/font methods are JSI hosts; shared values retain identity.
  if (
    value === SkiaModule.Skia ||
    (value && typeof value === 'object' && Object.keys(value).length === 1 && 'value' in value)
  )
    return value;
  if (typeof value === 'function') {
    const worklet = value as Worklet;
    if (!worklet.__initData)
      return () => {
        throw new Error(`UI called JS-only function ${worklet.name}`);
      };
    const fn = new Function(`return (${worklet.__initData.code})`)() as (
      this: { __closure: Record<string, unknown> | unknown[] },
      ...args: unknown[]
    ) => unknown;
    // Worklets 0.13 serializes closures as arrays; older plugins use objects.
    const closure: Record<string, unknown> | unknown[] = Array.isArray(worklet.__closure) ? [] : {};
    const callable = (...args: unknown[]) => fn.apply({ __closure: closure }, args);
    cache.set(value, callable);
    for (const [key, item] of Object.entries(worklet.__closure ?? {})) {
      const materialized = materialize(item, cache);
      if (Array.isArray(closure)) closure[Number(key)] = materialized;
      else closure[key] = materialized;
    }
    return callable;
  }
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    cache.set(value, result);
    for (const item of value) result.push(materialize(item, cache));
    return result;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    cache.set(value, result);
    for (const [key, item] of Object.entries(value)) result[key] = materialize(item, cache);
    return result;
  }
  return value;
}
/** Loads a native module through the mobile Babel plugin. Its derived values run as on device: a call from the UI
 * thread to a function without the 'worklet' directive throws. */
export function loadNativeModule(file: string, cache = new Map<string, Record<string, unknown>>()) {
  if (cache.has(file)) return cache.get(file)!;
  const exports: Record<string, unknown> = {};
  cache.set(file, exports);
  const code = transformNativeWorklet(readFileSync(file, 'utf8'), file);
  new Function('require', 'exports', code)((name: string) => {
    if (name === 'react')
      return { ...React, useMemo: (factory: () => unknown) => factory(), memo: (component: unknown) => component };
    if (name === 'react/jsx-runtime') return require(name);
    if (name === 'react-native') return { Platform: { OS: 'ios' } };
    // Imported by the gesture factories, which no drawing calls.
    if (name === 'react-native-gesture-handler' || name === 'react-native-worklets') return {};
    if (name === '@shopify/react-native-skia') return SkiaModule;
    if (name === 'react-native-reanimated')
      return {
        useDerivedValue: (factory: Worklet) => {
          if (!factory.__initData) throw new Error('derived factory must be serialized by mobile Babel');
          const onUI = materialize(factory) as () => unknown;
          return Object.defineProperty({}, 'value', { enumerable: true, get: onUI });
        },
      };
    // Formatting is outside the UI path, and chartState owns live stores. The
    // real offset/time resolver is loaded; this unused formatter import is stubbed.
    if (name.endsWith('/state/chartState')) return { getDecimalPlacesFromPrecision: () => 2 };
    if (name.startsWith('.')) {
      const base = resolve(file, '..', name);
      const path = ['.ts', '.tsx', '.js', '/index.ts'].map((ext) => base + ext).find(existsSync);
      if (!path) throw new Error(`Missing native dependency ${name}`);
      return loadNativeModule(path, cache);
    }
    return require(name);
  }, exports);
  return exports;
}
