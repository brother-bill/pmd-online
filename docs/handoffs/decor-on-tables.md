# Decorating: small decor on tables, counters and shelves (#4859)

**Ship at least one release after the layout guard (#4873) is live before
this one.** A build without the guard opens a perched piece with its row's
layer forced back to `object` and its reconcile then sends it to storage. A
build with the guard keeps a row stamped `rules: 2` exactly as stored. The
guard shipped in `5a6f662e5` with `LAYOUT_RULES_VERSION = 1`, so any build
from it on is safe.

## What changed

- **`FurnitureDef.perch?: true`** (`shared/config/furniture-registry.ts`). A
  perch row is an `object` row that may also stand on a host's top. The row's
  own layer stays `object`; only a placement says where one stands. It is set
  from one list, `PERCH_ROWS` (exported as `PERCH_ROW_IDS` for the spec),
  applied in `prop()`, never typed on a row.
- **The rules** (`shared/lib/home-layout/placement.ts`):
  - `LAYOUT_RULES_VERSION` is 2. `PERCH_RULES = 2` is what a perched
    placement is stamped with. It is fixed at the version that brought
    perching in, so a later raise does not freeze perched pieces on a build
    that already understands them.
  - `layerAllowed(def, layer)`: a row's own layer, or `'surface'` for a perch
    row. `isPerched(def, item)` says whether a placement is one.
  - `validatePlacement` reads the placement's layer, never `def.layer`. A
    perch row as `'surface'` is judged under the surface rules (one host box
    holding the whole box, a free slot, no other piece on that part of the
    top). Any other row on a layer not its own is `unknown-piece`, as before.
  - A perch row aimed at a FULL top is placed as `object`, and the table is
    then in the way. That refusal says `surface-full` instead of `occupied`,
    the reason the player can act on.
  - `blockedCells` skips a perched placement: it rides on its host.
  - `perchedPlacement(room, candidate, movingId)` is the editor's one reading
    of "aimed at a top": `'surface'` with `rules: PERCH_RULES` when a host's
    box holds the candidate's and has a slot free, else `'object'` with no
    `rules`. Any other row comes back unchanged.
- **Free snap** (`snap.ts`): a perch row over a host snaps as a surface piece
  (pulled inside the host's edges), and the snapped pose is judged where
  `perchedPlacement` puts it.
- **The visitor sanitizer** (`home-snapshot.ts`, `sanitizePlaced`): keeps
  `'surface'` for a perch row only, stamped `rules: PERCH_RULES`. Every other
  claimed layer is still the registry's, and a sent `rules` is never kept.
- **The editor** (`HomeEditorStore`):
  - Load (`roomFrom`) keeps a perch row's stored `'surface'` with its stamp.
    Whether a host is really under it is the reconcile's question.
  - The new piece and the moved piece (`candidate`, `movedCandidate`) go
    through `perchedPlacement`, so the live verdict, the commit and the plot
    commit agree. A perched piece set down on the floor loses its stamp.
  - `heldOnTop` says whether the piece in hand would go on a top, and
    `validityKey` then reads `story.home.editor.fits-on-top`: "Fits here, on
    top." English only, then `pnpm run i18n:state`.
  - Lifting or turning a table with a doll on it is refused as for any
    surface piece (`carriesLoad` already read the placement's layer).
- **3D ghost** (`home-3d-editor-surface.ts`): the piece in hand goes through
  `perchedPlacement`, so a doll aimed at a table stands on its top.
- **Shadow** (`castsShadow(def, item?)`): no ground shadow under a perched
  piece, in 2D (`placed-props.ts`) or 3D (`home-3d-layout.ts`).
- **Yard depth** (`yard-set.ts`, `yardPieceDepth`): a piece on a top sorts on
  its host's bottom row, a hair in front of the host and behind a walker
  level with both, as the interior already sorted it.
- **Hosts**: `extra_bookcase_tall` and `chart_bookcase_corner` hold 1, and
  `gummi_jar_shelf` holds 2: a shelf counts its top only, one slot a cell.
  Every other standing table, desk, counter, bookcase and shelf already had a
  top, which the registry spec now holds.

## The perch rows (owner question Q5)

The rule: by default, 1×1 decor or small object rows with a model that are
not seating, garden pieces or stations. Read that way, 38 rows:

- Dolls and plush: the eight `doll_*`, `toys_plush`.
- Trophies: the five `trophy_*`.
- Globes, toys and ornaments: `explorer_globe`, `extra_globe_blue`,
  `toys_blocks`, `toys_train`, `festival_daruma`, `bath_rubber_duck`.
- Table lamps: `lamp`, `glass_lamp`, `beach_shell_lamp`,
  `cottage_acorn_lamp`, `pokeball_lamp`, `tech_lava_lamp`,
  `spooky_ghost_lamp`, `spooky_candelabra`.
- Vases and small pots: `clay_vase`, `extra_succulent`, `cafe_herb_pot`.
- Small things: `winter_cocoa`, `winter_present`, `woven_basket`,
  `cottage_honey_pot`, `berry_basket_blue`, `berry_basket_red`,
  `spooky_pumpkin`.

`furniture-registry.spec.ts` holds each to the rule: object layer, 1×1,
`decor` or `small`, a room model, not seating, no verb, no station or game
table, not walkable, not yard-only, not a garden bed, and not a host itself.

## Behavior (decided)

- **Left out of the perch list**, each a judgment call on the rule:
  - Rows with a walk-up verb (`explorer_scrolls` reads, `chimecho_bell_stand`
    rings). A verb on a top would answer from the table's cell.
  - `medium` rows the rule does not name: `spooky_crystal_ball`,
    `music_gramophone`, `music_violin`, `explorer_compass`, `tech_tv`,
    `tech_pc`. Adding any is one line in `PERCH_ROWS` if the owner wants them.
  - Floor and yard pieces that are small but not table decor: lanterns on
    posts, flowerpots, planters, hedges, potted ferns, yard statues,
    signs, `tech_speaker` (a floor speaker), `cafe_juice_press` (tall).
- **The Juice Bar gets no top.** Its art already fills the counter with a
  bowl and a tap. A top would also make it a box candidate in the projection
  audit, which then needs a judged cut on the contact sheet.
- A perch row aimed at a full top is refused as `surface-full`, not placed
  on the floor under the table.
- A perched piece put back on the floor is written without `rules`, so an
  older build reads it as it always did.
- Perching works in the yard and on a friend plot for perch rows that may go
  outdoors (a clay vase on a plank table). A doll is indoors-only on a top as
  on the floor.

## Not done

- **The wire drops the stamp.** `HomePlacementSchema` (pmd-contracts) strips
  `rules`, so a visitor's snapshot and a friend plot's saved layout carry a
  perched piece's `layer: 'surface'` but not its `rules: 2`. This build
  restamps it on read. A build from before perching reads it as an object on
  the table's cell, drawn overlapping the table. Nothing is evicted, because
  a visit is read-only and plots never reconcile. Adding `rules` to the
  contract is a pmd-contracts change outside this repository; proposed as a
  follow-up ticket.
- No es or ja line for "Fits here, on top." yet; the translation state
  records it as missing.
- No e2e spec: every new behavior is the rules, the store and pure readers,
  covered by unit specs.

## Specs

- `placement.spec.ts`, "small decor on a top": a doll on a table and on the
  floor, the surface rules on a perched piece, only a perch row onto a top,
  no wall for a walker, `perchedPlacement`'s choice and stamp, the version.
- `furniture-registry.spec.ts`, "small decor on a top": the list, the Q5 rule
  per row, the named kinds, and a top on every table, desk, counter,
  bookcase and shelf.
- `home-snapshot.spec.ts`: the sanitizer keeps a top for a perch row only.
- `layout-reconcile.spec.ts`: a perched doll survives the reconcile
  untouched; an old save with a doll on the floor is the same array; a
  perched doll with no host is evicted.
- `home-editor.store.spec.ts`, "small decor on a top": a doll placed on a
  table (surface, stamped, "Fits here, on top.") and on the floor (object, no
  stamp); a full top says `surface-full`; an old save with a doll on the
  floor loads with no write; a perched doll survives load and reconcile with
  no write and draws on the top in 3D; the loaded table refuses a lift, and
  the doll moved to the floor loses its stamp.
- `snap.spec.ts`, `home-3d-editor-surface.spec.ts`, `furniture-draw.spec.ts`,
  `yard-set.spec.ts`: the snap, the ghost, the shadow and the yard depth.
- Changed: `placement-continuous.equivalence.spec.ts` builds its seeded
  layouts from every row but the perch rows. Its frozen oracle predates
  perching, as it does the back room's door. Three store and component specs
  that used a lamp on a table as the "occupied" case use a chest now.
- With `perchedPlacement`, `layerAllowed`, the load and the sanitizer forced
  back to today's behavior, 13 of the new specs fail; the controls (an old
  save, a floor doll) pass.

## Verification

From `apps/pmd-online/`, all on 2026-11-25:

- `pnpm run test:dir src/app/shared` and `pnpm run test:dir src/app/features/home`: green after the changes above (the first runs found the equivalence fuzz and three lamp-on-table specs, fixed as described).
- `pnpm run i18n:state -- --check`: clean. `pnpm run validate:story-keys`: exit 0.
- `pnpm exec eslint . --no-cache`: 0 errors (142 warnings, none in files touched here).
- `pnpm run typecheck`: exit 0.
- `pnpm run test`: exit 0, one worker (the box's memory). Its reporter printed no failure.
- `pnpm run lint:spelling`: exit 0, run after this note was written.
