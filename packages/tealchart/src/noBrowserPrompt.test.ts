import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Electron throws "prompt() is not supported." and WebViews may not implement
// it either; text input goes through ui/TextInputDialog instead. Parsed rather
// than pattern-matched so comments, strings and regexes cannot hide or fake a call.
const srcRoot = resolve(__dirname);
const PROMPT_OWNERS = new Set(['window', 'globalThis', 'self']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function isPromptCallee(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === 'prompt';
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'prompt' &&
    ts.isIdentifier(callee.expression) &&
    PROMPT_OWNERS.has(callee.expression.text)
  );
}

function callsPrompt(fileName: string, source: string): boolean {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const visit = (node: ts.Node): boolean =>
    (ts.isCallExpression(node) && isPromptCallee(node.expression)) || Boolean(ts.forEachChild(node, visit));
  return visit(file);
}

describe('browser prompt()', () => {
  it('is never called by chart source', () => {
    const offenders = sourceFiles(srcRoot).filter((file) => callsPrompt(file, readFileSync(file, 'utf8')));
    expect(offenders.map((file) => relative(srcRoot, file))).toEqual([]);
  });

  it('recognises the call shapes it guards against', () => {
    for (const call of [
      "prompt('Name')",
      "window.prompt?.('x', y)",
      'globalThis.prompt (a)',
      "const url = 'a//b'; prompt('hidden after a string');",
      'const re = /\\/\\//; window.prompt("after a regex");',
    ]) {
      expect(callsPrompt('case.ts', call), call).toBe(true);
    }
    for (const notCall of ['this.prompt(x)', '// prompt("x")', "const s = 'prompt(x)';", '/* window.prompt() */']) {
      expect(callsPrompt('case.ts', notCall), notCall).toBe(false);
    }
  });
});
