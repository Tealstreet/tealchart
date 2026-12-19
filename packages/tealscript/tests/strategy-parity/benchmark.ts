import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../../src/parser';
import { executeScript } from '../../src/runtime';

const corpusDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'corpus');
const entryId = process.argv[2] || 'pf-ema-cross-flip';
const maxBars = process.argv[3] ? parseInt(process.argv[3], 10) : 0;
const warmup = parseInt(process.argv[4] || '3', 10);
const iterations = parseInt(process.argv[5] || '1', 10);

const dir = path.join(corpusDir, entryId);
const pine = fs.readFileSync(path.join(dir, 'strategy.pine'), 'utf-8');
const allBars = JSON.parse(fs.readFileSync(path.join(dir, 'bars.json'), 'utf-8'));
const bars = maxBars > 0 ? allBars.slice(0, maxBars) : allBars;

console.log(`Benchmark: ${entryId}`);
console.log(`Bars: ${bars.length} (of ${allBars.length} available)`);
console.log(`Warmup runs: ${warmup}, Timed runs: ${iterations}`);
console.log('---');

const ast = parse(pine);

for (let i = 0; i < warmup; i++) {
  executeScript(ast, bars);
}

const times: number[] = [];
let lastResult: ReturnType<typeof executeScript> | undefined;

for (let i = 0; i < iterations; i++) {
  const t0 = performance.now();
  lastResult = executeScript(ast, bars);
  const elapsed = performance.now() - t0;
  times.push(elapsed);
}

const median = times.slice().sort((a, b) => a - b)[Math.floor(times.length / 2)]!;
const mean = times.reduce((a, b) => a + b, 0) / times.length;
const min = Math.min(...times);
const barsPerSec = Math.round(bars.length / (median / 1000));

console.log(`Median: ${median.toFixed(1)}ms`);
console.log(`Mean:   ${mean.toFixed(1)}ms`);
console.log(`Min:    ${min.toFixed(1)}ms`);
console.log(`Bars/s: ${barsPerSec.toLocaleString()}`);

if (lastResult?.strategy) {
  const s = lastResult.strategy;
  console.log(`Trades: ${s.closedTrades.length} closed, ${s.openTrades.length} open`);
  console.log(`Net:    ${s.netProfit.toFixed(2)}`);
}
if (lastResult?.errors?.length) {
  console.log(`Errors: ${lastResult.errors.length}`);
}

const output = {
  entryId,
  barCount: bars.length,
  warmup,
  iterations,
  medianMs: Math.round(median * 10) / 10,
  meanMs: Math.round(mean * 10) / 10,
  minMs: Math.round(min * 10) / 10,
  barsPerSec,
  closedTrades: lastResult?.strategy?.closedTrades.length ?? 0,
  netProfit: lastResult?.strategy ? Math.round(lastResult.strategy.netProfit * 100) / 100 : null,
  timestamp: new Date().toISOString(),
};

console.log('\n' + JSON.stringify(output));
