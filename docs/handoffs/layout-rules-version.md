# Decorating: layouts survive looser placement rules (#4859, part)

This is the step that has to land before decor on tables, or any later
rotation unlock, can ship. Before it, an older cached build on a second
device undid a looser rule. Opening the editor (`roomFrom`) forced
`layer: def.layer` and dropped every field it did not know (`z` among them),
and `reconcileRooms` sent to storage anything that failed this build's
`validatePlacement`.

## What changed

- **`LAYOUT_RULES_VERSION = 1`** and **`isNewerLayoutRules(item)`** in
  `shared/lib/home-layout/placement.ts`. `PlacedItem` gains two optional
  fields: `rules?: number` (the rules the row was laid out under, absent
  meaning 1) and `z?: number` (the contract's height above the floor, doc 73
  §2.3). Nothing writes `rules` yet.
- **Load** (`HomeEditorStore.roomFrom`): a row with `rules >
  LAYOUT_RULES_VERSION` is kept exactly as stored, as a `structuredClone` of
  the saved record: its stored layer, `z`, every unknown field, in key order.
  Every other row is rebuilt as before and now keeps a finite `z`.
- **Reconcile** (`reconcileRooms`): such a row passes through untouched and in
  its place. It is never evicted or turned, and it is left out of the room
  the other rows are judged against, so it uses neither cells nor a slot.
  A room that changes for some other reason keeps it in save order.
- **Editor**: lift (and so Enter / pad A with empty hands), turn where it
  stands (`rotatePlaced`) and put away (home and plot) refuse such a piece.
  They announce `story.home.editor.newer-rules`: "{{item}} was placed by a
  newer version of the game. Reload to update, then you can move it." The
  line is in en, es and ja, and `pnpm run i18n:state` has been run.
- **`itemAt`** also finds a row whose stored layer this build has no name
  for, as a last resort. Only a newer-rules row can carry one, and the
  editor has to find it to say why it will not move it.

## Behavior (decided)

- A newer-rules row whose `furnitureId` this build does not know is still
  dropped on load, as every unknown piece is today. Keeping it would need
  a renderer and validator for a piece with no definition, and that is a
  separate change.
- A newer-rules row also needs a string `instanceId` to be kept verbatim.
  Without one it goes through today's path, because the editor keys
  everything on that id.
- In the editor (as opposed to the reconcile), a newer-rules row still
  takes up its cells and its slot when the player places something new.
  That stops a piece being set down on top of it.
- Garden verbs (dig, harvest, water) go through `GardenService`, not the
  editor's verbs, and are not gated. A flower row from newer rules could
  still be dug up. No build writes such a row yet.

## Cloud save (checked, no change needed)

`pmdHome` is opaque end to end. Its RxDB schema has `rooms` as free-form
objects with no `additionalProperties: false`. `SaveService.writeHome`
spreads the patch, `getSyncExtra('home')` sends the docs' `toJSON()`, the
blob's `home` is `z.unknown()` (size-capped only), and `importSyncExtra`
inserts the docs as they came. New spec in
`core/services/sync/save-round-trip.spec.ts`: a row carrying `rules`, `z`,
an unknown layer and an unknown key comes through build, wire and import
byte for byte.

Not part of the cloud save, and not changed here: a VISITOR's snapshot goes
through `HomePlacementSchema`, which strips unknown keys (`rules` included,
`z` kept). That matters once something writes `rules`.

## Specs

- `features/home/lib/layout-reconcile.spec.ts`, "rows from newer placement
  rules": passed through untouched, kept in order beside an eviction, never
  turned, not counted against cells or slots, and a stamp of 1, 0, NaN or a
  string is judged like any other row.
- `features/home/services/home-editor.store.spec.ts`, "a layout from newer
  placement rules": survives load and reconcile byte for byte with nothing
  written, is drawn (`home3dPieces`), is refused on lift, turn, put away and
  confirm with nothing moving, is saved back byte for byte when the player
  places something else, is found on an unknown layer, and a row stamped 1
  still gets today's layer.
- With `isNewerLayoutRules` forced to false, 8 of the 10 new reconcile and
  store specs fail. The other two are the "judged like today's" controls.

## Verification

- `pnpm run test:dir src/app/features/home`: 212 files, 6404 passed.
- `pnpm run test:dir src/app/shared/lib/home-layout`: 4 files, 122 passed.
- `pnpm run i18n:state -- --check`: clean. `pnpm run validate:story-keys`:
  exit 0.
- `pnpm exec eslint . --no-cache`: 0 errors (142 warnings, none in files
  touched here).
- `pnpm run typecheck`: **fails, and not because of this branch.** The
  spec and e2e projects stop on
  `../../libs/contracts/src/http/registry.ts(4318,49): TS2590 Expression
  produces a union type that is too complex to represent`. The base commit
  6f97e2d34 fails the same way with this branch's changes removed. The file
  is the superproject's (last changed by #1779 today). The app, editor and
  scripts projects pass.
- `pnpm run test`: **could not run** for the same reason. Its Angular spec
  build stops on that TS2590. Instead `pnpm run test:dir src` ran every
  unit spec under vitest's JIT: 1655 files, 29372 passed, 17 skipped.
  Template AOT errors are the one thing that run cannot see, and no
  template changed here.

## Incident: a shared stash

To typecheck the base tree I ran `git stash` in this worktree. Stashes are
shared by every worktree of the pmd-online repository. Another job's stash
landed on top of mine, and my `git stash pop` brought that job's changes
into this worktree, while mine (`96b54b9c`) had already gone from the
list. I restored mine from its commit and committed it. The other job's
changes (`package.json`, `scripts/tsconfig.json`,
`scripts/measure-house-models.ts`, `scripts/measure-furniture-models*.ts`,
`scripts/lib/glb-bounds.ts`,
`src/app/features/home/config/furniture-model-bounds.generated.ts`) are
kept as commit `5a9e98e1` under the local ref
`refs/rescued/popped-into-job-6850`. Their job may be missing them:
`git checkout refs/rescued/popped-into-job-6850 -- .` brings them back.
