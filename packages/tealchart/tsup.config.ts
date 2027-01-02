import type { Options } from 'tsup';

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
    entry: { index: 'src/standalone/index.ts' },
    esbuildPlugins: [dropUnusedTealscript],
    metafile: true,
    dts: { entry: { index: 'src/standalone/index.ts', tealscript: '../tealscript/src/index.ts' } },
  },
  {
    ...shared,
    entry: { 'tealscript-worker': '../tealscript/src/worker/worker.ts' },
    splitting: false,
    minify: true,
  },
]);
