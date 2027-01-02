/** Builds `dist` as a complete npm package: `yarn build:package`, then pack or link `packages/tealchart/dist`. */
import { spawnSync } from 'node:child_process';
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
/** `konva/lib/Core.js` is part of `konva`. */
const getPackageName = (path: string) => path.split('/', path.startsWith('@') ? 2 : 1).join('/');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

// Here and not in tsup, whose two builds run at the same time.
rmSync(dist, { recursive: true, force: true });
const build = spawnSync('tsup', { cwd: root, stdio: 'inherit' });
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const metafile = resolve(dist, 'metafile-esm.json');
const outputs = Object.values(readJson(metafile).outputs) as { imports: { path: string; external?: boolean }[] }[];
rmSync(metafile);
const imported = new Set(
  outputs.flatMap(({ imports }) =>
    imports.filter((entry) => entry.external).map((entry) => getPackageName(entry.path)),
  ),
);

const source = readJson(resolve(root, 'package.json'));
const dependencies = Object.fromEntries(
  [...imported].sort().map((name) => {
    const range = source.dependencies[name];
    if (!range) throw new Error(`The package imports "${name}", which is not one of its dependencies.`);
    return [name, range];
  }),
);

// tsup keeps every dependency out of the types, so TealScript's are a file beside them.
for (const name of readdirSync(dist).filter((file) => file.endsWith('.d.mts'))) {
  const path = resolve(dist, name);
  const types = readFileSync(path, 'utf8')
    .replaceAll(`'@tealstreet/tealscript'`, `'./tealscript.mjs'`)
    .replaceAll('@tealstreet/tealscript/src/worker/worker.ts', '@tealstreet/tealchart/tealscript-worker');
  if (/(from|import\(?) ?'@tealstreet\//.test(types)) throw new Error(`${name} still points at a workspace package.`);
  writeFileSync(path, types);
}

const manifest = {
  name: source.name,
  version: source.version,
  description: source.description,
  license: source.license,
  repository: { type: 'git', url: 'git+https://github.com/Tealstreet/tealchart.git', directory: 'packages/tealchart' },
  type: 'module',
  exports: {
    '.': { types: './index.d.mts', default: './index.js' },
    './sharing': { types: './sharing.d.mts', default: './sharing.js' },
    './trade-lines': { types: './trade-lines.d.mts', default: './trade-lines.js' },
    './tealscript-worker': './tealscript-worker.js',
    './package.json': './package.json',
  },
  dependencies,
};
writeFileSync(resolve(dist, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
copyFileSync(resolve(root, 'LICENSE'), resolve(dist, 'LICENSE'));
copyFileSync(resolve(root, 'src/standalone/README.md'), resolve(dist, 'README.md'));
