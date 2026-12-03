import type { ReactNode } from 'react';

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { useLayoutEffect, useMemo, useRef } from 'react';

/**
 * Drives react-native-skia's own scene-graph reconciler (`sksg`) in node so a
 * test can see what a `<Canvas>` commit costs on device. The recorder stands in
 * for the native JSI one: it reads every shared value bound to a prop, exactly
 * as `cpp/api/recorder/Convertor.h` does, and each read is counted. On device
 * each of those reads is a synchronous `executeOnUIRuntimeSync` (TEAL-279).
 */

const require = createRequire(import.meta.url);
const skiaRoot = dirname(require.resolve('@shopify/react-native-skia/package.json'));
const skiaModule = (path: string) => join(skiaRoot, 'lib/module', path);

type SkiaNode = { type: string; props: Record<string, unknown>; children: SkiaNode[] };
type Reconciler = {
  createContainer: (...args: unknown[]) => unknown;
  updateContainer: (element: ReactNode, root: unknown, parent: null, callback: () => void) => void;
};

export interface SkiaRedrawStats {
  /** Full re-records of the canvas scene graph. */
  redraws: number;
  /** Shared-value reads made while recording: synchronous UI-runtime calls on device. */
  sharedValueReads: number;
  /** Draw/save commands the recorder received. */
  commands: number;
}

export interface SkiaRedrawHarness {
  stats: SkiaRedrawStats;
  reset(): void;
  /** A stand-in for `<Canvas>`: renders its children into the sksg root on every new children element. */
  Canvas: (props: { children: ReactNode }) => null;
  unmount(): Promise<void>;
}

function isSharedValue(value: unknown): value is { value: unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { _isReanimatedSharedValue?: unknown })._isReanimatedSharedValue === true
  );
}

export async function createSkiaRedrawHarness(): Promise<SkiaRedrawHarness> {
  const { default: ReactReconciler } = (await import(
    /* @vite-ignore */ join(dirname(require.resolve('react-reconciler/package.json')), 'index.js')
  )) as {
    default: (config: unknown) => Reconciler;
  };
  const { sksgHostConfig } = (await import(/* @vite-ignore */ skiaModule('sksg/HostConfig.js'))) as {
    sksgHostConfig: Record<string, unknown>;
  };
  const { visit } = (await import(/* @vite-ignore */ skiaModule('sksg/Recorder/Visitor.js'))) as {
    visit: (recorder: unknown, root: SkiaNode[]) => void;
  };

  const stats: SkiaRedrawStats = { redraws: 0, sharedValueReads: 0, commands: 0 };
  const readProps = (props: unknown) => {
    if (!props || typeof props !== 'object') return;
    for (const value of Object.values(props)) {
      if (isSharedValue(value)) {
        stats.sharedValueReads += 1;
        void value.value;
      } else if (
        value &&
        typeof value === 'object' &&
        '__sv' in value &&
        isSharedValue((value as { __sv: unknown }).__sv)
      ) {
        stats.sharedValueReads += 1;
        void (value as { __sv: { value: unknown } }).__sv.value;
      }
    }
  };
  const recorder = new Proxy(
    {},
    {
      get: () => (props: unknown) => {
        stats.commands += 1;
        readProps(props);
      },
    },
  );
  const container = {
    root: [] as SkiaNode[],
    unmounted: false,
    mount() {
      this.unmounted = false;
    },
    unmount() {
      this.unmounted = true;
    },
    redraw() {
      if (this.unmounted) return;
      stats.redraws += 1;
      visit(recorder, this.root);
    },
  };
  const reconciler = ReactReconciler(sksgHostConfig);
  const root = reconciler.createContainer(container, 0, null, false, null, '', console.error, null);
  // SkiaSGRoot.render: update the container, then redraw once more on top of
  // the commit's own resetAfterCommit redraw.
  const renderRoot = (element: ReactNode) =>
    new Promise<void>((resolve) => {
      container.mount();
      reconciler.updateContainer(element, root, null, () => {
        container.redraw();
        resolve();
      });
    });

  function Canvas({ children }: { children: ReactNode }) {
    useLayoutEffect(() => {
      void renderRoot(children);
    }, [children]);
    return null;
  }

  return {
    stats,
    reset() {
      stats.redraws = 0;
      stats.sharedValueReads = 0;
      stats.commands = 0;
    },
    Canvas,
    unmount: () =>
      new Promise<void>((resolve) => {
        container.unmount();
        reconciler.updateContainer(null, root, null, () => resolve());
      }),
  };
}

/** sksg host elements for the Skia components the chart uses. */
export function createSkiaHostComponents(createElement: (type: string, props: object) => ReactNode) {
  const host = (type: string) =>
    function SkiaHostComponent(props: object) {
      return createElement(type, props);
    };
  return {
    Circle: host('skCircle'),
    DashPathEffect: host('skDashPathEffect'),
    Glyphs: host('skGlyphs'),
    Group: host('skGroup'),
    Line: host('skLine'),
    Path: host('skPath'),
    Picture: host('skPicture'),
    Rect: host('skRect'),
    RoundedRect: host('skRRect'),
    Text: host('skText'),
  };
}

/**
 * Reanimated stand-ins shaped like the real shared values: tagged, identity-stable
 * across renders, and lazily recomputed. Reads from the recorder go through `.value`.
 */
export function createCountingReanimated() {
  function makeShared<T>(read: () => T, write?: (value: T) => void) {
    return Object.defineProperty({ _isReanimatedSharedValue: true }, 'value', {
      enumerable: true,
      get: read,
      set: write,
    }) as { value: T; _isReanimatedSharedValue: true };
  }
  function useDerivedValue<T>(factory: () => T) {
    const latest = useRef(factory);
    latest.current = factory;
    return useMemo(() => makeShared(() => latest.current()), []);
  }
  function useSharedValue<T>(initial: T) {
    return useMemo(() => {
      let current = initial;
      return makeShared(
        () => current,
        (value: T) => {
          current = value;
        },
      );
    }, []);
  }
  return { makeShared, useDerivedValue, useSharedValue };
}
