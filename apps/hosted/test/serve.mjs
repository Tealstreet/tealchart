/** Serves `dist` as the live app does, with the rules of `_headers`. Needed because `vite preview` ignores them. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function readRules(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ start: line.trim().replace(/\*$/, ''), lines: [] });
    else rules.at(-1).lines.push(line.trim());
  }
  return rules;
}

function headersFor(path, rules) {
  const headers = new Map();
  for (const { start, lines } of rules) {
    if (!path.startsWith(start)) continue;
    for (const line of lines) {
      if (line.startsWith('! ')) {
        headers.delete(line.slice(2).toLowerCase());
        continue;
      }
      const name = line.slice(0, line.indexOf(':')).toLowerCase();
      const value = line.slice(line.indexOf(':') + 1).trim();
      headers.set(name, headers.has(name) ? `${headers.get(name)}, ${value}` : value);
    }
  }
  return headers;
}

/** Returns the address and a function that stops the server. */
export async function serveDist() {
  const rules = readRules(await readFile(join(DIST, '_headers'), 'utf8'));
  const server = createServer(async (request, response) => {
    const path = normalize(new URL(request.url, 'http://localhost').pathname);
    for (const [name, value] of headersFor(path, rules)) response.setHeader(name, value);
    // As the live site: `/chart` is `chart.html`, and an unknown address gets the page for that.
    const file = path === '/' ? 'index.html' : extname(path) ? path : `${path}.html`;
    const body = await readFile(join(DIST, file)).catch(() => undefined);
    if (!body) response.statusCode = 404;
    response.setHeader('content-type', TYPES[extname(body ? file : '404.html')] ?? 'application/octet-stream');
    response.end(body ?? (await readFile(join(DIST, '404.html'))));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, stop: () => server.close() };
}
