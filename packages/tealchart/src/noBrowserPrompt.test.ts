import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// Electron throws "prompt() is not supported." and WebViews may not implement
// it either; text input goes through ui/TextInputDialog instead.
const srcRoot = resolve(__dirname);
const PROMPT_CALL = /(?:^|[^\w$.])(?:window\s*\.\s*|globalThis\s*\.\s*)?prompt\s*(?:\?\.\s*)?\(/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('browser prompt()', () => {
  it('is never called by chart source', () => {
    const offenders = sourceFiles(srcRoot).filter((file) =>
      PROMPT_CALL.test(withoutComments(readFileSync(file, 'utf8'))),
    );
    expect(offenders.map((file) => relative(srcRoot, file))).toEqual([]);
  });

  it('recognises the call shapes it guards against', () => {
    for (const call of ["prompt('Name')", "window.prompt?.('x', y)", 'globalThis.prompt (a)']) {
      expect(PROMPT_CALL.test(call)).toBe(true);
    }
    expect(PROMPT_CALL.test('this.prompt(x)')).toBe(false);
  });
});
