# private-infra.spec.ts: a cheaper scan and an explicit budget

## What changed

`src/private-infra.spec.ts` (from #1799) walks the app tree, about 4,700
text files and 73 MB, and once ran past vitest's 5s default in a loaded
full `pnpm run test`. The test used to split every file into lines (about
1.5 million strings) and run the regex on each line. Now `leaksIn` reads
each file once, runs one `PRIVATE_INFRA.test` over the whole text, and
splits into lines only a file that matched, to name `file:line`. The
test's timeout is now `SCAN_TIMEOUT_MS` (30s).

## Behavior (decided)

- Files are decoded as latin1, not utf8. Every pattern is ASCII, and the
  bytes of a UTF-8 multi-byte character are all 0x80 or above, so the matches
  and line numbers are the same as with utf8 and the UTF-8 decoder is skipped.
  A planted `日本語 ✨ aws s3://bucket` on line 2 of a doc was reported as
  `docs/zz-probe.md:2: s3://`.
- The patterns, the folders and binary extensions skipped, and the
  "more than 1000 files" floor are unchanged.
- There is no second list of literals to prefilter with. `includes` checks
  would save about 50ms but could drift from the regex.
- 30s is the budget: the scan takes ~0.3s alone and ~1.6s in a full run,
  and the old scan ran past 5s once.

## Measurements

Alone (`pnpm run test:dir src/private-infra.spec.ts`): 301ms. Standalone
node with an 880 MB heap already held (a suite worker's size): old 400ms,
new 240ms, so the full run's extra time is CPU contention, not GC.

The scan test's duration in full `pnpm run test` runs (`VITEST_PROFILE`),
on a 16-CPU box with load average around 8 from other jobs:

| run | code | scan test | suite |
|---|---|---|---|
| baseline | old | 1770ms | passed |
| 1 | new | 1558ms | passed |
| 2 | new | 1565ms | passed |
| 3 | new | 1555ms (typecheck running beside it) | passed |
| 4 | new | 1617ms | passed |
| 5 | new | RUN5 | RUN5S |


## Checks

`pnpm run lint`, `pnpm run typecheck` and the five full runs above passed.
