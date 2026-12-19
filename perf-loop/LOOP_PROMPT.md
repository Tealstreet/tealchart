Optimize the TealScript AST interpreter toward linear O(n) scaling and maximum bars/sec throughput.

## Orientation
Read perf-loop/PRIMER.md first (runtime architecture, O(n²) problem, benchmark setup).
Then read AGENTS.md, root CLAUDE.md, and packages/tealscript/CLAUDE.md before editing
package code. Skim the tail of perf-loop/STATUS.md to see what already shipped.

## Strategic Priority
The interpreter has confirmed O(n²) scaling — bars/sec degrades from 4,087 at 2K bars
to 267 at 20K bars. The benchmark is:

```bash
npx tsx tests/strategy-parity/benchmark.ts pf-ema-cross-flip <bars> <warmup> <iterations>
```

Phase 1 is **eliminating the quadratic**. The most likely sources are per-bar scope/series
snapshot copies in the strategy order fill recalculation path, or growing array copies
in plot output assembly. Profile by adding targeted timing, identify the hot path, fix it.

Phase 2 (once scaling is linear) is **constant-factor optimization**: pre-resolve variable
lookups, pre-bind built-in dispatch, reduce per-bar allocation, optimize Series.get() hot
path, lazy computation.

Do NOT micro-optimize before the O(n²) is fixed — the quadratic dominates everything.

## Implementation Method
Use /plan-execute for each optimization:
- Work in phased epics. Each phase: profile, plan, implement, verify, benchmark, commit.
- Start from latest master via `just start feat/<name>` for each optimization.
- Verify correctness after each change:
  ```bash
  yarn workspace @tealstreet/tealscript vitest run tests/strategy-parity/strategy-parity.test.ts
  yarn workspace @tealstreet/tealscript vitest run src/runtime/engine.test.ts
  yarn workspace @tealstreet/tealscript vitest run src/runtime/strategy.test.ts
  ```
- Benchmark at 2K, 5K, 10K bars before and after. Report bars/sec improvement.
- Run `just check` before PR.
- Keep PRs narrow and reviewable — one optimization per PR.

## Review & Merge
Use /review-coderabbit for every PR:
- Open PR with `just pr`.
- Run CodeRabbit + independent sub-agent review loop until clean.
- Fix valid feedback, reply to every thread, push, repeat.
- Admin-merge once green: `gh pr merge N --squash --admin --delete-branch`
- Sync local master: `git fetch origin master:master && git checkout master`

## Tracking
- Append to perf-loop/STATUS.md after each merge:
  `YYYY-MM-DD HH:MM | PR #N <title> | 2K: Xbps 5K: Xbps 10K: Xbps | notes`
- Update perf-loop/PRIMER.md when findings change the architectural understanding.

## Correctness Rules
- NEVER break tests. If tests fail, fix or revert the optimization.
- NEVER skip tests or modify test expectations.
- NEVER change public APIs or output formats.
- NEVER remove features to gain speed.
- NEVER add logging frameworks, debug flags, or conditional code paths.

## Sub-agent Config
- Use Sonnet 4.6 for sub-agents (review, profiling research).
- Feed perf-loop/PRIMER.md to sub-agents for orientation.

## Continuation
Continue optimizing until bars/sec is flat across 2K/5K/10K (O(n²) eliminated) AND
above 5,000 bars/sec at 10K bars, or no further gains are achievable, or the user says stop.
