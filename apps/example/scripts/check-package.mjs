/**
 * Packs the chart, installs the archive in an empty project outside the repository, builds this example there
 * and opens it in Chrome under a strict Content-Security-Policy. Run `yarn build:package` at the root first.
 * Set CHROME_PATH to use a Chrome that puppeteer did not download.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import puppeteer from 'puppeteer';

const example = resolve(import.meta.dirname, '..');
const packageDir = resolve(example, '../../packages/tealchart/dist');
const screenshot = resolve(example, 'dist/check-package.png');
const READY_TIMEOUT_MS = 30_000;
const MIN_CANDLE_PIXELS = 1000;
/** Scripts of a page with one chart, gzip. The worker is a file of its own and not counted. */
const MAX_PAGE_SCRIPT_KB = 300;
const CONTENT_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PAGE_POLICY = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:";
// TealScript compiles indicators to JavaScript, and a worker follows the policy its own file is served with.
const WORKER_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval'";

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const run = (cwd, command, ...args) =>
  execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const check = (condition, message) => {
  if (!condition) throw new Error(message);
  console.log(`ok  ${message}`);
};

function installInEmptyProject(project) {
  const archive = run(packageDir, 'npm', 'pack', '--silent', '--pack-destination', project).trim();
  const { devDependencies } = readJson(join(example, 'package.json'));
  const manifest = {
    private: true,
    type: 'module',
    dependencies: { '@tealstreet/tealchart': `file:./${archive}` },
    devDependencies: { typescript: devDependencies.typescript, vite: devDependencies.vite },
  };
  writeFileSync(join(project, 'package.json'), JSON.stringify(manifest));
  for (const name of ['index.html', 'tsconfig.json', 'src'])
    cpSync(join(example, name), join(project, name), { recursive: true });
  run(project, 'npm', 'install', '--no-audit', '--no-fund');
  check(!existsSync(join(project, 'node_modules/react')), 'installs without React');
}

function build(project) {
  run(project, 'node', 'node_modules/typescript/bin/tsc', '--noEmit', '--skipLibCheck', 'false');
  console.log('ok  the types compile in a strict project');
  run(project, 'node', 'node_modules/vite/bin/vite.js', 'build');
  const assets = join(project, 'dist/assets');
  for (const name of readdirSync(assets)) {
    const content = readFileSync(join(assets, name));
    console.log(
      `    ${name}: ${Math.round(content.length / 1024)} KB, ${Math.round(gzipSync(content).length / 1024)} KB gzip`,
    );
  }
}

async function serve(root) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const path = join(root, pathname === '/' ? 'index.html' : pathname);
    if (!existsSync(path)) return response.writeHead(404).end();
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream',
      'content-security-policy': pathname.includes('tealscript-worker') ? WORKER_POLICY : PAGE_POLICY,
    });
    response.end(readFileSync(path));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return server;
}

/** Runs in the page: how many canvas pixels have the colour of a rising candle. */
function countCandlePixels() {
  let count = 0;
  for (const canvas of document.querySelectorAll('canvas')) {
    if (!canvas.width || !canvas.height) continue;
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 255 && data[i] < 60 && data[i + 1] > 180 && data[i + 2] < 170) count += 1;
    }
  }
  return count;
}

/** Runs in the page: whether the layer for order and position lines shows anything. */
function hasPaintedOrderLine() {
  const canvas = document.querySelector('.konvajs-content canvas');
  if (!canvas?.width) return false;
  return canvas
    .getContext('2d')
    .getImageData(0, 0, canvas.width, canvas.height)
    .data.some((value) => value > 0);
}

async function openInChrome(url, root) {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    const problems = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(String(error)));
    await page.goto(url);
    try {
      await page.waitForSelector('#chart[data-chart="ready"][data-indicator]', { timeout: READY_TIMEOUT_MS });
      // Two frames, so what just arrived is painted.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    } finally {
      mkdirSync(resolve(screenshot, '..'), { recursive: true });
      await page.screenshot({ path: screenshot });
      console.log(`    screenshot: ${screenshot}`);
      if (problems.length) console.error(problems.join('\n'));
    }
    const indicator = JSON.parse(await page.$eval('#chart', (element) => element.dataset.indicator));
    check((await page.evaluate(countCandlePixels)) > MIN_CANDLE_PIXELS, 'draws candles');
    check(indicator.status === 'ok' && indicator.plots > 0, 'the worker calculates an indicator');
    const storageKeys = await page.evaluate(() => Object.keys(localStorage));
    check(
      storageKeys.length > 0 && storageKeys.every((key) => key.startsWith('tealchart:')),
      'keeps its browser storage under its own name',
    );
    const scripts = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map(({ name }) => new URL(name).pathname)
        .filter((path) => path.endsWith('.js') && !path.includes('tealscript-worker')),
    );
    const scriptKb = Math.round(
      scripts.reduce((sum, path) => sum + gzipSync(readFileSync(join(root, path))).length, 0) / 1024,
    );
    check(scriptKb > 0 && scriptKb < MAX_PAGE_SCRIPT_KB, `loads ${scriptKb} KB gzip, under ${MAX_PAGE_SCRIPT_KB}`);

    await page.goto(`${url}&order`);
    await page.waitForFunction(hasPaintedOrderLine, { timeout: READY_TIMEOUT_MS });
    console.log('ok  shows an order line once its part is imported');
    check(problems.length === 0, 'logs no error, with unsafe-eval allowed for the worker file only');
  } finally {
    await browser.close();
  }
}

const project = mkdtempSync(join(tmpdir(), 'tealchart-package-'));
let server;
try {
  installInEmptyProject(project);
  build(project);
  server = await serve(join(project, 'dist'));
  await openInChrome(`http://127.0.0.1:${server.address().port}/?demo`, join(project, 'dist'));
} finally {
  server?.close();
  rmSync(project, { recursive: true, force: true });
}
