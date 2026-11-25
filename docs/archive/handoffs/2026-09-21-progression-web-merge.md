# 2026-09-21 — PR #213 (the progression web) merged with `main`

`fleet/job-884` conflicted with its base after #211, #212 and #219 landed.
This is what the merge commit (`dbafd71`) did, for whoever reviews #213.

**It could not be pushed.** The fleet token is read-only on
`brother-bill/pmd-online` and on `brother-bill/singularity` — `git push`
returns 403 and so does the Git Data API's ref update ("Resource not
accessible by personal access token"), so the merge is committed on the
branch in the worktree and is waiting on a credential that can publish it.
#212 hit the same wall the same day.

## What conflicted, and what was kept

`dungeon-select-dialog.component.ts`, once, and both sides rewrote it for
unrelated reasons. Everything else auto-merged; nothing from `main` was
dropped (`git diff --diff-filter=D origin/main` is empty).

**#211 deleted the last `text-overflow` in the app** and gave every
single-line label `appAutoScrollLine` instead — an ellipsis is a promise the
UI cannot keep. This branch had meanwhile added three new kinds of line to
that same dialog, none of which #211 could have known about:

| New line | What it holds |
|---|---|
| region header blurb | the traveler rumor a shut region shows |
| region / route header meta | the reason its travel gate gives |
| `.lock-reason` on a dungeon row | the reason that dungeon is shut |

All three pan now. Taking either side whole would have left half the rows
ellipsing — and that last row is the strongest case #211 makes: "Clear Deep
Dark Crater first" cut to "Clear Deep Dark…" is an ellipsis eating the one
thing a stuck player opened the row to read.

## Two things the merge exposed rather than caused

**The wiki still said unlocking was a single chain.** That sentence is the
one the ticket quotes as the gap, and it was false the moment the web
landed. Both places it appears are rewritten, and the "Around the game"
gap-list now carries what is *actually* still missing: difficulty and floor
counts are still computed from the dungeon number, the Act 2/3 anchors are
declared and inert, and revisits pay nothing because tokens are M-E.

`wiki.content.ts` also gains a `REGION_TABLE` generated from
`regions.config.ts` the same way the town table is generated from
`town-features.ts` — region names, sizes, how you reach each, and the routes
inside it, read from the data rather than retyped. `gateText` learned
`region`, `token` and `key` so the generated column reads as English rather
than printing a gate kind.

**A worker-shared singleton, exactly the class `CLAUDE.md` warns about.**
`gate.ts`'s warn-once ledger is module state in a shared chunk, and under
`isolate: false` one worker has one of it. `offline-gates.spec.ts` proves
`{kind:'server'}` evaluates false; `gate.spec.ts` proves an unknown kind
warns exactly once. Whichever ran second lost.

It went red *here* because the merge ADDED spec files and reshuffled the
sharding — the documented failure mode, not a coincidence. Reproduced on
demand with the committed probe:

```bash
PROBE_ORDER=reverse ng test --watch=false --runner-config vitest-order-probe.config.ts
```

The ledger cannot be scoped to an object (one console, one "say it once"),
so it takes the other route `CLAUDE.md` offers: `resetGateWarnings()` is
called from `src/testing/worker-state.setup.ts`, and the dirty/read pair is
added to `worker-state-is-per-test.spec.ts` so the reset has its own guard.

## Generated files

`libs/pmd-shared/pmd-contracts/dist` was rebuilt from source, not merged — it is
generated and gitignored, and this worktree had never built it. The optional
`unlockedIds` / `arrivedRegionIds` on `PmdProgressSchema` were already in
`singularity@61234412b`; `main` carries no competing edit to them.

## Checks, all re-run after resolving

| Check | Result |
|---|---|
| `ng build` | clean |
| `eslint .` | clean |
| `tsc --noEmit -p tsconfig.app.json` | clean |
| `pnpm run test` | 4693 passed, 328 files |
| order probe, `reverse` and `seed:7` | 4693 passed |
| `validate:content`, `validate:story-keys` | pass |

Playwright skipped per fleet policy.
