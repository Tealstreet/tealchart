// @vitest-environment node
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const t = babel.types;

const SOURCE_ROOT = fileURLToPath(new URL('..', import.meta.url));
// The plugin reads the named file for its source map, so fixtures name this one.
const FIXTURE_FILE = fileURLToPath(import.meta.url);
const MAY_HOLD_WORKLETS = /worklet|react-native-gesture-handler|react-native-reanimated|react-native-worklets/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name) ? [full] : [];
  });
}

/** The code the worklets plugin ships to the UI runtime for every worklet in the file. */
function workletCodes(source: string, filename: string): string[] {
  const { ast } = babel.transformSync(source, {
    filename,
    babelrc: false,
    configFile: false,
    plugins: [
      ['@babel/plugin-transform-typescript', { isTSX: filename.endsWith('.tsx'), allowDeclareFields: true }],
      'react-native-worklets/plugin',
    ],
    ast: true,
    code: false,
  });
  const codes: string[] = [];
  babel.traverse(ast, {
    VariableDeclarator({ node }: any) {
      if (!node.id.name?.endsWith('_init_data') || !t.isObjectExpression(node.init)) return;
      for (const property of node.init.properties) {
        if (t.isObjectProperty(property) && t.isIdentifier(property.key, { name: 'code' }))
          codes.push(property.value.value);
      }
    },
  });
  return codes;
}

/**
 * Closure names a worklet's parameter list reads. The plugin unpacks the closure as the
 * body's first statement, after the parameter defaults ran, so on the UI runtime such a
 * name resolves to a missing global and throws: from a gesture callback that aborts the
 * app (mobile Build 52, the first chart tap).
 */
function closureReadsInParameters(code: string): { name: string; reads: string[] } {
  const ast = babel.parseSync(code, { babelrc: false, configFile: false, sourceType: 'script' });
  const reads: string[] = [];
  let name = '(anonymous)';
  babel.traverse(ast, {
    Function(fn: any) {
      name = fn.node.id?.name ?? name;
      const first = fn.node.body.body?.[0];
      // Worklets up to 0.10 unpack the closure as an object, 0.13 as an array.
      const unpack = t.isVariableDeclaration(first)
        ? first.declarations.find((d: any) => t.isMemberExpression(d.init) && t.isThisExpression(d.init.object))
        : undefined;
      const captured = unpack?.id.properties ?? unpack?.id.elements ?? [];
      const closure = new Set<string>(
        captured.map((p: any) => p?.value?.name ?? p?.key?.name ?? p?.name).filter(Boolean),
      );
      for (const param of fn.get('params')) {
        param.traverse({
          Identifier(id: any) {
            if (!id.isReferencedIdentifier() || !closure.has(id.node.name)) return;
            if (fn.scope.getBinding(id.node.name)?.kind === 'param') return;
            reads.push(id.node.name);
          },
        });
      }
      fn.stop();
    },
  });
  return { name, reads };
}

describe('worklet parameter scope', () => {
  it('detects a parameter default that reads the closure', () => {
    const codes = workletCodes(
      "const SLOP = 8; export function hit(y: number, slop = SLOP) { 'worklet'; return y + slop; }",
      FIXTURE_FILE,
    );
    expect(codes).toHaveLength(1);
    expect(closureReadsInParameters(codes[0]).reads).toEqual(['SLOP']);
  });

  it('accepts a default resolved in the body', () => {
    const codes = workletCodes(
      "const SLOP = 8; export function hit(y: number, slop?: number) { 'worklet'; return y + (slop ?? SLOP); }",
      FIXTURE_FILE,
    );
    expect(codes).toHaveLength(1);
    expect(closureReadsInParameters(codes[0]).reads).toEqual([]);
  });

  it('no worklet reads its closure from a parameter default', () => {
    let worklets = 0;
    const offenders: string[] = [];
    for (const file of sourceFiles(SOURCE_ROOT)) {
      const source = fs.readFileSync(file, 'utf8');
      if (!MAY_HOLD_WORKLETS.test(source)) continue;
      for (const code of workletCodes(source, file)) {
        worklets += 1;
        const { name, reads } = closureReadsInParameters(code);
        if (reads.length) offenders.push(`${path.relative(SOURCE_ROOT, file)}: ${name} reads ${reads}`);
      }
    }
    // Guards the guard: a plugin output change that hides every worklet must fail here.
    expect(worklets).toBeGreaterThan(500);
    expect(offenders).toEqual([]);
  }, 300_000);
});
