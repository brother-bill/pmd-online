# pmd-online follows libs/pmd-shared (job 6987)

Singularity PR #1793 (branch `fleet/job-6945`) moves `libs/pmd-contracts` and
`libs/pmd-capture` under `libs/pmd-shared/`. This change points pmd-online at
the new paths. **Merge it right after #1793 and before the next pointer bump.**
Against singularity `main` (the old layout) its tsconfig `paths` resolve to
nothing, so typecheck fails until #1793 is in.

## What changed

`libs/pmd-contracts` → `libs/pmd-shared/pmd-contracts` and `libs/pmd-capture`
→ `libs/pmd-shared/pmd-capture`, as a plain text replacement in 82 files:

- Resolution: `tsconfig.json`, `e2e/tsconfig.json`, `scripts/tsconfig.json`,
  `scripts/ts-extension-resolver.mjs`.
- Capture scripts that `require` the built automation:
  `scripts/capture-*.cjs`, `scripts/stills-flat-models-3d.mjs`.
- `scripts/library-resolution.test.mjs`: its fixture paths, plus the escaped
  regex `libs\/pmd-capture` on line 175.
- Comments in `src/` and `e2e/helpers/boot.ts`, `STATUS.md`, and the path
  mentions in `docs/` (design, handoffs, audits, archive, art).

Relative paths keep their depth (`../../../libs/…` is still right, since
`libs/` has not moved).

## Behavior (decided)

- **The verified patch was not on this machine.** The brief pointed at
  `/workspace/.fleet-cache/tmp-6952/pmd-online-pmd-shared.patch` on brobot-mc1,
  and this box has no such file. I rebuilt the change from a grep of every
  `libs/pmd-contracts` / `libs/pmd-capture` / `libs\/pmd-capture` mention.
- **Docs were rewritten too, archive and audits included.** Every one of those
  mentions is a pointer to where the lib lives, not a statement that it used to
  live there. A dead path helps nobody who follows it.
- **Left as they were:** `scripts/package-dir.ts:5` (the historical "used to
  reach it as" comment, as the brief asked), and `CLAUDE.md` / `AGENTS.md`
  (owner-only).

## Stale lines left for the owner (CLAUDE.md / AGENTS.md)

- `CLAUDE.md:52` and `CLAUDE.md:74`: `libs/pmd-contracts/src`
- `AGENTS.md:100`: `libs/pmd-contracts/src/world.ts`
- `AGENTS.md:552` and `AGENTS.md:574`: `libs/pmd-contracts/src`

Each one becomes `libs/pmd-shared/pmd-contracts/…`.

## Verification

Run with the superproject worktree checked out at `fleet/job-6945`
(f3aa028b8), after `pnpm install --offline --frozen-lockfile` (which relinked
`@singularity/pmd-*` to `libs/pmd-shared/*`) and
`turbo run build --filter=@singularity/pmd-capture --filter=@singularity/pmd-contracts`:

- `pnpm run typecheck`: pass (all five projects; library freshness checks
  pass).
- `pnpm run lint`: pass. `pnpm exec eslint . --no-cache`: 0 errors (142
  warnings, all from before this change).
- `SKIP_CDN=1 pnpm run validate:content`: pass.
- `node --test scripts/library-resolution.test.mjs`: 17/17.
- `pnpm run test:dir scripts`: 107/107.
- `pnpm run test` (full unit suite): 1672 files, 31461 passed, 17 skipped.
