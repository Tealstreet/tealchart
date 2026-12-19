# AST Interpreter Performance — Starter Context Primer

> Read this FIRST, every iteration. Paths are repo-relative to
> `/Users/samuelsteady/cs/tealchart` unless noted. When something here is stale,
> trust the code and fix this primer in the same iteration.

---

## 0. Your job in one sentence
Find and fix performance bottlenecks in the TealScript AST interpreter, one
optimization per iteration, verified by benchmark and parity tests.

## 1. What this repo is
- **`tealchart`** is a Tealstreet mirror of an upstream monorepo.
- Canonical guidance: root `AGENTS.md` + `CLAUDE.md`, and `packages/tealscript/CLAUDE.md`.
- **Hard rules:** never commit directly to `master`; work on the designated perf branch;
  DCO sign-off on commits (`-s`); do NOT touch the upstream monorepo.

## 2. Performance status
The O(n²) scaling has been **eliminated** (PRs #1008, #1009). Current performance:

| Bars | Time | Bars/sec |
|------|------|----------|
| 2K | 41ms | 48,991 |
| 5K | 92ms | 54,231 |
| 10K | 187ms | 53,417 |

Scaling is flat. Remaining cost breakdown at 10K: AST execution (53%), strategy machinery (43%), scope/commit (4%). Further gains require Phase 3 optimizations (pre-resolution, pre-binding, JIT).

## 3. Runtime architecture (where time is spent)

All under `packages/tealscript/src/runtime/`:

### engine.ts (~12,600 lines) — The interpreter
- `TealscriptEngine.execute()` (line ~638): Main entry. Iterates bars in a while loop.
- Per-bar work: `scope.advanceBar()`, `forEachFunctionRuntimeScope()`, strategy order
  fills, `executeHistoricalStatements(ast)`, scope commit.
- `executeStatement()` / expression evaluation: the AST tree-walk. Dispatches on
  node type via switch/if chains.
- Built-in function calls resolved by string name dispatch in `registerBuiltins()`.

### series.ts (272 lines) — Series<T> value storage
- `values: (T | undefined)[]` — unbounded array, grows by 1 per bar per series.
- `get(offset)`: `values[currentIndex - offset]`. O(1).
- `advance()`: `values.push(undefined)`. O(1) amortized.
- `snapshot()`: **copies the entire `values` array**. O(n) where n = bar count.
- `toArray()`: **copies the entire `values` array**. O(n).

### scope.ts (521 lines) — Variable/scope management
- `Scope.advanceBar()`: iterates all variables, advances their series. O(vars).
- `Scope.commit(isLastBar)`: commits all series. Only snapshots on last bar.
- `Scope.snapshot()`: deep-clones all variables + their series. O(vars × bars).
- `Scope.get(name)`: Map lookup + parent chain walk. O(scope depth).
- `forEachFunctionRuntimeScope()`: iterates ALL registered function scopes per bar.

### strategy.ts (1,370 lines) — Strategy order fills
- `fillPendingStrategyOrdersForCurrentBar()`: processes pending orders against OHLC ticks.
- May scan open trades/positions per bar.

## 4. O(n²) sources (FIXED)

All quadratic sources have been eliminated:

1. **captureOrderFillRecalculationState() — FIXED PR #1008.** Was deep-cloning all
   scopes/series every bar even when calcOnOrderFills was disabled (the default).
   Fix: early-return when calcOnOrderFills is false.

2. **recordStrategyEquityPoint() — FIXED PR #1008.** Was doing findIndex + slice +
   map + Math.max(...spread) over the growing equity curve every bar.
   Fix: maintain running peak/trough on the ledger (O(1) per call).

3. **Order array scanning — FIXED PR #1009.** Fill functions iterated ALL orders
   (including filled/cancelled) every bar looking for pending ones.
   Fix: track _pendingOrderCount, early-return when 0.

## 5. Benchmark script

```bash
# Quick iteration (2K bars, ~0.5s):
npx tsx tests/strategy-parity/benchmark.ts pf-ema-cross-flip 2000 1 3

# Medium (10K bars, ~13s):
npx tsx tests/strategy-parity/benchmark.ts pf-ema-cross-flip 10000 0 1

# Full (36K bars, ~5 min):
npx tsx tests/strategy-parity/benchmark.ts pf-ema-cross-flip 0 0 1

# Args: <entry-id> [max-bars] [warmup-runs] [timed-runs]
# 0 for max-bars = use all bars
```

The benchmark outputs a JSON line at the end with `barsPerSec` — this is the metric.

**Self-parity entries** (200 bars each) are fast but too small to show scaling issues.
Use `pf-ema-cross-flip` with varying bar counts to confirm O(n) vs O(n²) behavior.

## 6. Correctness verification

After EVERY optimization, run:
```bash
# Fast: self-parity corpus (12 entries, ~2s each)
yarn workspace @tealstreet/tealscript vitest run tests/strategy-parity/strategy-parity.test.ts

# Full: all tealscript tests
yarn workspace @tealstreet/tealscript test-unit
```

The self-parity tests assert `grade === 'excellent'` and zero unmatched trades.
If any test fails, the optimization broke correctness — revert it.

## 7. What NOT to do

- Do NOT change the public API or output format.
- Do NOT break series semantics (history access, var/varip persistence, rollback).
- Do NOT remove features to gain speed.
- Do NOT add runtime flags or conditional code paths. Direct cutover only.
- Do NOT spend time on parse performance — parsing is fast; execution is the bottleneck.
- Do NOT micro-optimize before fixing the O(n²). The quadratic dominates everything.

## 8. Optimization methodology

1. **Profile** — Run benchmark at multiple bar counts (2K, 5K, 10K). If bars/sec is
   roughly constant, the O(n²) is fixed. If it still degrades, keep looking.
2. **Identify** — Read the engine code at the suspected hot path. Add targeted
   `console.time()`/`console.timeEnd()` if needed to confirm (remove before committing).
3. **Fix** — Implement the optimization. Prefer:
   - Eliminating unnecessary copies (Series.snapshot, array spreads)
   - Lazy computation (defer until needed, not per-bar)
   - Pre-resolution (resolve names/slots once, not per-bar per-access)
   - Circular buffers or capped history instead of unbounded arrays
4. **Verify** — Run parity tests. All must pass.
5. **Benchmark** — Run at 2K, 5K, 10K. Report bars/sec at each.
6. **Commit** — One commit per optimization with the bars/sec numbers in the message.
