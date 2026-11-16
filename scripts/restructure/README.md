# Feature layout restructure

`src/app` was split by file type (`core/scenes`, `core/services`,
`shared/lib`, `shared/components`, `shared/config`), so one feature sat in
five to seven sibling trees. It is being regrouped so a feature is one
folder.

## Target

```
src/app/features/<feature>/
    config/     tables and tuning that only this feature reads
    lib/        pure logic, no Angular, no Phaser scene (lint: lib rules apply)
    scenes/     Phaser scenes and what they draw (lint: scene rules apply)
    services/   Angular services and stores
    ui/         overlays and other components
    ui/dialog/  dialogs (the dialog audits sweep this folder)
    view-3d/    the three.js view, where the feature has one
```

Only the folders a feature needs exist. Code that several features use stays
in `core/` and `shared/` until the last phase, which sorts what is left into
a platform layer and adds the lint rule that fixes the import direction
(features may import the platform, never the reverse, never each other's
internals).

## How a move is made

`moves.json` is the whole restructure as data: `[from, to]` pairs, a folder
or one file. `move.mjs` applies it: `git mv`, then every relative import,
`templateUrl`, SCSS `@use` and literal `src/app/...` path that named a moved
file (its header has the details). Nothing is moved by hand.

```bash
node scripts/restructure/move.mjs --check   # the plan
node scripts/restructure/move.mjs           # apply
```

`main` takes many merges a day, so this branch is not rebased through them.
To catch up: reset to `origin/main`, restore `scripts/restructure/` (and its
section in `scripts/README.md`), run the tool again. `patches.json` carries
the few edits no scanner can make: the lint globs for the new folders, and
specs that build or match a path themselves. A rule whose source is gone
is skipped, so a slice that has already merged is a no-op.

## A spec that sweeps a folder

Some specs audit every file in a folder (`readdirSync` over
`shared/components/dialog`, say), so a file that leaves the folder leaves
the audit in silence, and where the spec loops inside one test the test
count does not change either. Two rules follow:

- A dialog moves to its feature's `ui/dialog/`. The dialog audits and the
  dialog sweeps in `ui-scale.config.spec.ts` list their folders through
  `src/testing/dialog-dirs.ts`, which covers the shared folder and every
  `features/*/ui/dialog`.
- A spec that lists named folders (`story-backdrops.spec.ts` lists the
  scene folders that stage a beat) gets a `patches.json` entry for the new
  folder. The tool removes the emptied folder, so a stale name fails with
  "no such file" instead of reading nothing.
- A moved spec that finds `src/app` from its own location
  (`join(import.meta.dirname, '../../..')`) now points somewhere else, and a
  sweep from there reads a smaller tree without failing. Search the moved
  files for `import.meta.dirname` and patch the depth.
- Two slices that touch the same line share one `patches.json` entry: edit
  the earlier entry's `replace` to the final text. A second entry that
  patches the first one's output leaves the first with neither its `find`
  nor its `replace` in the file, and the run stops.
- Before a slice merges, compare the unit suite's test total with the
  total before the move. A lower total is an audit that lost a file; fix
  the sweep, never the count.

## Paths written as text

A script or test that builds a path itself (`join(SRC, 'app', 'shared',
'config', 'x.ts')`, a `new URL('../src/app/...')`, a name handed to a local
`read()` helper) is invisible to the import scanner. After a move, run

    node scripts/restructure/check-paths.mjs
    pnpm run validate:content

and add a `patches.json` entry for each stale path. `validate:content` is
not part of `pnpm run test`, so a stale path in a validator script passes
every other check.

One patch goes the other way: `generate-evolution-edges.ts` writes its
header comment into `libs/pmd-contracts`, and that file is committed in the
superproject. The patch keeps the header's old wording so the `--check`
still matches; reword it the next time the contracts file is regenerated.

## Slices

One feature per slice, smallest first, each verified on its own (lint,
typecheck, the full unit suite) and mergeable on its own.

| # | Feature | State |
|---|---|---|
| 1 | fishing | moved |
| 2 | rhythm club | moved |
| 3 | colosseum | moved |
| 4 | restaurant and kitchen | moved |
| 5 | wiki, dev tools | moved |
| 6 | home, plot and camps | moved |
| 7 | town and economy | moved |
| 8 | story, tutorial and intro | moved |
| 9 | multiplayer and party | moved |
| 10 | dungeon | moved |
| 11 | platform layer and the import-direction lint rule | |
