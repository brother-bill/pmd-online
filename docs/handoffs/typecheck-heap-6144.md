# The typecheck script's heap, 4096 → 6144

The issue: `pnpm run typecheck` exported `--max-old-space-size=4096` before
its five tsc runs. The spec program now needs ~4.15 GB of heap (measured on
024040832), and singularity bump run 45068204399 died at ~4075 MB, so a bare
`pnpm run typecheck` ran out of memory on a cold cache.

## What changed

- `package.json`: `typecheck` exports `--max-old-space-size=6144`, the same
  allowance as `lint`, `test` and `test:goldens:update`, and as singularity's
  verify.yml, pr-checks.yml and the bump gate.
- `CLAUDE.md`'s note on the heap says 6 GiB and why (the old ~2.8 GiB peak
  and today's ~4.15 GB), and `AGENTS.md` was regenerated from it with the
  superproject's `node scripts/generate-agents-md.mjs --submodules-only`
  (the only hunk is that note).

## Behavior (decided)

- 6144, not a figure just above 4.15 GB: one number across the app's heavy
  scripts and the superproject's gates, with headroom for the spec program's
  growth. `build` and `e2e:build` keep 4096; neither was reported failing.

## Proof

- Cold cache (`rm -rf node_modules/.cache/tsc-*.tsbuildinfo`):
  `pnpm run typecheck` exit 0 in 3m55s on the fleet box.
- `pnpm run lint` passes.
