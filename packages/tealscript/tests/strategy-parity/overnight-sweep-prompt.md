# PineForge Corpus Sweep — Overnight Autonomous Prompt

Use this as a Claude Code prompt for an overnight autonomous run.

---

## Prompt

You are running an overnight autonomous batch job. Do not stop to ask questions. If you hit a blocker, log it in the report and continue with the next item. Your goal is to sweep the PineForge corpus against the TealScript engine and produce a comprehensive parity report.

### Context

You are in the TealScript package at `/Users/samuelsteady/cs/tealchart/packages/tealscript`. This is a PineScript v6 interpreter (parser + AST-based runtime). There is existing strategy parity infrastructure at `tests/strategy-parity/` with:
- `corpus-runner.ts` — loads corpus entries, runs strategies, compares trades
- `trade-comparison.ts` — CSV parsing, trade alignment, parity grading
- `generate-bars.ts` — deterministic bar generator (not needed for this — we use real OHLCV)
- `run-single.ts` — manual single-entry runner

### Phase 0: Setup (~5 min)

1. Clone `pineforge-4pass/pineforge-corpus` into `tests/strategy-parity/corpus/pineforge-corpus/`:
   ```bash
   git clone https://github.com/pineforge-4pass/pineforge-corpus.git tests/strategy-parity/corpus/pineforge-corpus
   ```
   Add `pineforge-corpus/` to `tests/strategy-parity/corpus/.gitignore` if not already there.

2. Verify shared OHLCV data exists at `tests/strategy-parity/corpus/pineforge-corpus/data/ohlcv_ETH-USDT-USDT_15m_warmup6m.csv`. If not, fall back to `ohlcv_ETH-USDT-USDT_15m.csv`. Count the bars.

3. Write a reusable OHLCV CSV→Bar[] loader function (or add to existing infrastructure). The CSV format is: `timestamp,open,high,low,close,volume` (or similar — check the header). Convert timestamps to milliseconds. Cache the parsed bars in memory since all probes share the same data.

### Phase 1: Parse-Only Scan (~10 min)

Iterate all 246 entries in `pineforge-corpus/validation/*/strategy.pine`. For each:
1. Read `strategy.pine`
2. Call `parse()` from `../../src/parser`
3. Record: `{ id, parseSuccess: boolean, parseError?: string, parseTimeMs }`

Save results to `tests/strategy-parity/sweep-results/phase1-parse.json`.

Log running totals: `Parsed: X/246 success, Y/246 fail, Z/246 remaining`.

This phase gives immediate value even if later phases are slow. Continue to Phase 2 regardless.

### Phase 2: Execute Parsed Strategies (~hours)

For each strategy that parsed successfully in Phase 1:
1. Load the shared OHLCV bars (cached from Phase 0)
2. Check `inputs.json` in the probe directory — if `ohlcv_csv` is specified and differs from default, log "custom OHLCV needed" and skip
3. Call `executeScript(ast, bars)` with a timeout of 5 minutes per strategy
4. Record: `{ id, execSuccess: boolean, execError?: string, execTimeMs, closedTradeCount, openTradeCount, netProfit }`

If a strategy takes >5 minutes, kill it and record `execError: "timeout"`.

Save results to `tests/strategy-parity/sweep-results/phase2-exec.json`. Update incrementally after each strategy completes.

Log: `Executed: X success, Y fail, Z timeout, W skipped (custom OHLCV) of N parseable`.

### Phase 3: Trade Comparison

For each strategy that executed successfully in Phase 2:
1. Read `tv_trades.csv` from the probe directory
2. Parse with `parseTvTradesCsv()` from `trade-comparison.ts`
3. Normalize both trade sets
4. Use `computeParity()` with `trimOverlap: true` (TV exports may have warmup offset)
5. Record full parity result: grade, matched count, unmatched counts, p90 deltas

Save results to `tests/strategy-parity/sweep-results/phase3-parity.json`.

### Phase 4: Report Generation

Write `tests/strategy-parity/sweep-results/report.md` with:

1. **Summary table:**
   - Total probes: 246
   - Parsed successfully: N (X%)
   - Executed successfully: N (X%)
   - Parity grades: N excellent, N strong, N moderate, N weak, N minimal

2. **Parse failure analysis:**
   - Group errors by type (unknown function, unsupported syntax, etc.)
   - Rank by frequency: "ta.xxx not found: 45 strategies, request.security: 32 strategies, ..."
   - This is the **feature gap priority list**

3. **Execution failure analysis:**
   - Group by error type (runtime error, timeout, etc.)
   - List specific strategies that timed out

4. **Parity results:**
   - Table of all compared strategies with grade, trade counts, p90 deltas
   - Highlight any non-excellent results with details

5. **Category breakdown:**
   - Success rate by probe category (ta, composite, order, bracket, mtf, etc.)
   - Identifies which domains we're strong/weak in

### Important Rules

- **Never stop to ask questions.** Make reasonable decisions and document them.
- **Never modify engine source code.** This is a read-only audit.
- **Don't commit anything.** Leave all output as untracked files.
- **Handle errors gracefully.** try/catch everything, log errors, continue.
- **Timeout enforcement.** Use `setTimeout` or `AbortController` to enforce the 5-minute per-strategy limit.
- **Incremental saves.** Write results after each strategy completes, not just at the end. If the process crashes, we keep partial results.
- **Memory management.** The OHLCV data is ~53K bars. Parse it once, reuse. Don't hold all strategy ASTs in memory simultaneously.
- **Progress logging.** Print progress every 10 strategies so we can monitor.
- **If the corpus clone fails** (private repo, network issue), this is a hard blocker. Report it and stop.
- **If OHLCV data is missing**, this is a hard blocker. Report it and stop.
- **Start with the `ta-*` category** (61 probes) — these are most likely to parse since they use basic TA builtins we probably support. Then `order-*` (40), then `composite-*` (52), then the rest.

### Output Directory

Create `tests/strategy-parity/sweep-results/` for all output. Add it to `.gitignore`.

Files:
- `phase1-parse.json` — parse results for all 246
- `phase2-exec.json` — execution results for parsed strategies  
- `phase3-parity.json` — parity results for executed strategies
- `report.md` — human-readable summary
- `feature-gaps.json` — ranked list of missing features blocking parse/execution
