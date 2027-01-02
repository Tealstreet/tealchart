import type { Options } from 'tsup';

import { resolve } from 'node:path';

import { defineConfig } from 'tsup';

type EsbuildPlugin = NonNullable<Options['esbuildPlugins']>[number];

const TEALSCRIPT = /^@tealstreet\/tealscript/;

/** Marks TealScript free of import side effects, or a single helper brings its parser and runtime along. */
const dropUnusedTealscript: EsbuildPlugin = {
  name: 'drop-unused-tealscript',
  setup(build) {
    const resolving = Symbol('resolving');
    build.onResolve(
      { filter: /^(\.|@tealstreet\/tealscript)/ },
      async ({ path, importer, kind, resolveDir, pluginData }) => {
        if (pluginData === resolving) return undefined;
        if (!TEALSCRIPT.test(path) && !/[\\/]packages[\\/]tealscript[\\/]/.test(importer)) return undefined;
        const resolved = await build.resolve(path, { importer, kind, resolveDir, pluginData: resolving });
        return { ...resolved, sideEffects: false };
      },
    );
  },
};

/** Leaves out what an app has to ask for. The source stays as it is for the apps that use it. */
const leaveOutOptionalParts: EsbuildPlugin = {
  name: 'leave-out-optional-parts',
  setup(build) {
    const users = /[\\/](TealchartWidget|ui[\\/]ChartCore)\.ts$/;
    build.onResolve({ filter: /\/(SharedDrawingSession|tradeLineLayer)$/ }, ({ importer }) =>
      users.test(importer) ? { path: resolve(import.meta.dirname, 'src/standalone/optionalParts.ts') } : undefined,
    );
  },
};

const entry = {
  index: 'src/standalone/index.ts',
  sharing: 'src/standalone/sharing.ts',
  'trade-lines': 'src/standalone/tradeLines.ts',
};

const shared: Options = {
  format: ['esm'],
  platform: 'browser',
  target: 'es2022',
  tsconfig: 'tsconfig.build.json',
  noExternal: [TEALSCRIPT],
  outExtension: () => ({ js: '.js' }),
};

/** `scripts/build-package.ts` runs this and turns `dist` into the package. */
export default defineConfig([
  {
    ...shared,
    entry,
    esbuildPlugins: [leaveOutOptionalParts, dropUnusedTealscript],
    metafile: true,
    dts: { entry: { ...entry, tealscript: '../tealscript/src/index.ts' } },
  },
  {
    ...shared,
    entry: { 'tealscript-worker': '../tealscript/src/worker/worker.ts' },
    splitting: false,
    minify: true,
  },
]);
