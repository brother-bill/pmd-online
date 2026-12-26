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
in `core/` and `shared/`: together they are the platform.

## Import direction

A feature may import the platform. The platform does not import a feature
(`pmd/no-feature-import`, eslint-rules/no-feature-import.mjs; specs are
exempt). When the rule landed, 87 platform files held 351 such imports;
none is left, and the rule has no suppression.

Between features the direction is `FEATURE_ORDER`
(`pmd/feature-order`, eslint-rules/feature-order.mjs; specs are exempt): a
feature imports the features listed before it. The order was read off the
import counts, each pair placed so the smaller side is the back edge. The
back edges that predate the rule (198 in 70 files at first, 46 in 26 now)
are counted in
`eslint-suppressions.json`, which only shrinks: a new one fails lint and a
removed one must be pruned (`pnpm exec eslint . --prune-suppressions`, with
the lint script's `NODE_OPTIONS`). What is left is two features that
really work both ways: the chat widget is the dungeon's log and the party
session knows runs (multiplayer and dungeon), a plot is a district (home
and town), the gate shows the world map (dungeon and town).

To remove one: move the piece several features share down into `core/` or
`shared/`, or have the feature hand itself to the platform (a registry, an
injection token) instead of being named by it.

A dialog another feature opens has a key (`core/services/dialog/dialog-key.ts`,
the keys in `core/dialogs/`): `STORAGE_DIALOG = dialogKey<StorageDialogData |
undefined>('storage')` carries the data the dialog takes and the result it
closes with. The caller writes `dialogs.openDialog(STORAGE_DIALOG, { data })`
and does not import the component; the compiler checks the data and the
result against the key. The component names its key (`static readonly
dialogKey`), reads its data and ref through it (`injectDialogData`,
`injectDialogRef`), and is registered by a `provideSettingsDialog()` beside
it that `app.config.ts` calls, or, when only a scene opens it, by
`shell/world-dialogs.ts`, which ships with the scenes. A key nobody registered throws by name when
opened. A dialog opened only inside its own feature needs no key.

Above both sits the shell, `src/app/shell/`: the composition root, the few
files that know every feature at once. It hands them to the platform through
a token that `app.config.ts` provides (`provideGameScenes`, the scene
catalog's list; `provideTestApiLoader`, the test API's one `import()`), and
nothing below imports it back (`pmd/no-shell-import`).

No import cycle at run time, anywhere in `src/app`
(`scripts/check-import-cycles.mjs`, run by `pnpm run lint`; `--list` prints
them). The six there were went like this, and a new one goes the same way,
never by a lazy `injector.get()` or an `import()` used to dodge the loop:

- Scenes imported the scenes they lead to. A handoff now names its target
  by key (`BaseScene.transitionTo(Scenes.Plot)`), and `SceneCatalog` holds
  the classes, filled from `shell/game-scenes.ts`.
- The multiplayer log looked floor sync up lazily to watch it. Floor sync
  now reports to the log (`MpEventLogService.noteFloor`): the lower service
  exposes a method, the upper one calls it.
- The developer gate imported the test API it gates. The shell provides the
  loader (`TEST_API_LOADER`).
- Two files that each needed a piece of the other: the piece moved to a file
  of its own (`district-painting-frame.ts`, `kitchen-layout-validator.ts`,
  `story-dev-panel-data.ts`), or to the file whose job it was
  (`readGroundSurfaces` into `district-map.ts`).

The same script counts the files caught in a cycle once type-only imports
count (271 at first, 117 now, nearly all one knot through the dungeon's
types) and lets that number only fall.

## Dependencies are declared

A class says what it depends on with `inject()`, in a field. A lookup
through the injector inside a method (`this.injector.get(X)`) hides the
dependency: the class builds without X, and whether X exists is found out
when the method runs. `pmd/no-injector-get`
(eslint-rules/no-injector-get.mjs) reports it under `core/`, `shared/` and
`features/`.

The lookups there were existed for two reasons, and each has a plainer
answer.

**A light class that must build without a heavy one** (a menu that lists
who is online, a run that reads a meal the café stores, the platform asking
for something a feature owns). Give it a seam:

```ts
export interface PartyRoster { isActive(): boolean; peers(): readonly Peer[] }

export const PARTY_ROSTER = new InjectionToken<PartyRoster>('PARTY_ROSTER', {
    providedIn: 'root',
    factory: () => ({ isActive: () => false, peers: () => [] }),   // safe to use
});

export function providePartyRoster(): Provider {                    // the real one
    return { provide: PARTY_ROSTER, useExisting: PartySessionService };
}
```

The consumer injects the token. `app.config.ts` calls `provideX()`. A spec
gets the default for free, or provides a fake for the token. The seams so
far: `GAME_CLOCK`, `PARTY_ROSTER`, `WORLD_ROOM`, `RHYTHM_ROOMS`,
`RHYTHM_MUTED`, `RUN_MEAL`, `RUN_REST`, `MISSION_PLAN_ANSWERS`, `UI_TEXT`,
`COLLIDER_MARKERS`, `ARRIVAL_MOVES`, `DEV_TOOLS`, `HANDBOOK`. Where no default is safe (a moveset
that would be saved, a world room), the default throws.

A missing `provideX()` would run the game on the default without failing,
so `shell/app-seams.spec.ts` checks that `app.config.ts` calls every
provider function the app defines.

**Two services that need each other.** The one place that knows both hands
one to the other: `providePmdAuth()` builds the session store from the auth
service's endpoints and then passes the store to `PmdAuthService.start()`.
Or the state both read becomes a class with no services in it
(`TutorialSkipState`, written by the service that performs the skip and
read by the menus).

Four lookups remain, each with a disable comment that says which case it
is: a class that exists only after its `import()` resolved (two), a child
injector the file created itself, and a token handed in as a value.

A service whose job needs a timer, a listener or a request arms them in
`start()`, called by its provider at boot, so that injecting it somewhere
does not arm them there too (`ServerClock`). A service that exists only
to watch and react (party rejoin, party invites, trade prompts, spar
entry) is started by the game host, `shell/phaser-game`, the same way.

Not ruled yet: one feature importing another's internals. Town, home and
the dungeon import each other heavily (plots are districts, the square
starts a run), and a rule there needs each feature to say what it exports
first.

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
header comment into `libs/pmd-shared/pmd-contracts`, and that file is committed in the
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
| 11 | import-direction lint rule (`core/` and `shared/` stay as the platform) | done |
