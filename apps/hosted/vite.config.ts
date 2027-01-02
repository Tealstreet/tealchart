import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { createSite, PAGE_FILES } from './site/plugin';

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const fromPage = (file: string) => fromHere(`./${file}`);
const packages = fromHere('../../packages');

const shipLicense: Plugin = {
  name: 'ship-license',
  apply: 'build',
  closeBundle: () => copyFileSync(fromHere('../../LICENSE'), fromHere('./dist/LICENSE.txt')),
};

export default defineConfig({
  appType: 'mpa',
  plugins: [createSite(), shipLicense],
  resolve: {
    alias: [
      { find: '@tealstreet/tealchart/src', replacement: `${packages}/tealchart/src` },
      { find: /^@tealstreet\/tealscript$/, replacement: `${packages}/tealscript/src/index.ts` },
      { find: /^@tealstreet\/tealscript\/worker$/, replacement: `${packages}/tealscript/src/worker/worker.ts` },
    ],
    // The packages are used from their source, which would look for these next to itself.
    dedupe: ['konva', 'nanostores'],
  },
  build: {
    target: 'es2023',
    rolldownOptions: {
      input: PAGE_FILES.map(fromPage),
      treeshake: {
        // TealScript compiles a helper with `new Function` as soon as it loads. The page needs only its types.
        moduleSideEffects: (id) => !id.startsWith(`${packages}/`),
      },
    },
  },
  worker: {
    format: 'es',
    // A folder of their own, because public/_headers gives them other rules than the page.
    rolldownOptions: {
      output: { entryFileNames: 'worker/[name]-[hash].js', chunkFileNames: 'worker/[name]-[hash].js' },
    },
  },
});
