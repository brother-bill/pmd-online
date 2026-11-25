# Placement rules on the wire (#4876)

Follow-up to #4859 / PR 1862 (decor on tables). `HomePlacementSchema` in
pmd-contracts stripped a placement's `rules` field, so a visitor's copy of a
home and a friend plot's saved layout lost the stamp that marks a perched
piece. The client put it back on read. Now the contract carries it.

## What changed

- **pmd-contracts** (superproject `libs/pmd-shared/pmd-contracts`):
  - `HomePlacementSchema.rules`: optional, a whole number from 1 to
    `HOME_LAYOUT_RULES_MAX` (255, exported). Every schema built on it gets
    it: the home upload and the visit (`PutHomeRequestSchema`,
    `VisitHomeResponseSchema`, both arms), and the friend plot's placement
    (`FriendPlotSchema`, `PutFriendPlotLayoutRequestSchema`,
    `MyDeedsResponseSchema`).
  - Tests: `home-snapshot-wire.spec.ts` (a perched doll through the upload,
    the stored copy and the visit; the bounds), `friend-plots.spec.ts` (a
    perched vase through a layout save, the plot read and the deeds),
    `save-size.spec.ts` (the stamp at its widest in the worst honest body).
    With the field taken out of the schema, the three new cases fail.
- **api-time needs no code change.** It never copies a placement field by
  hand: `PUT /pmd/homes/mine` and the plot layout PUT validate through the
  contract's DTOs (`createZodDto`) and store the parsed body as jsonb, and
  the visit, the plots read and the deeds hand that jsonb back through the
  contract's response schemas (read in the main checkout's
  `pmd.service.ts` `putMyHome` / `visitHome` and `plots/plots.service.ts`).
  A redeploy on the new contract is what turns it on.
- **pmd-online, the read side** (`shared/lib/home-snapshot/home-snapshot.ts`,
  `sanitizePlaced`): the restamp is kept only for rows stored before this
  change. A perched row (a `perch` row as `'surface'`) keeps its own stamp
  when it is a whole number from `PERCH_RULES` to `HOME_LAYOUT_RULES_MAX`;
  anything else on a perched row (absent, as every row api-time stored
  before #4876 is, or junk) is read as `PERCH_RULES`. A row that is not
  perched still carries no stamp. The editor's own load (`roomFrom`) reads
  the local save, not the wire, and is unchanged.
- **Translations**: `story.home.editor.fits-on-top` in es ("Cabe aquí,
  encima.") and ja ("この上に置けます。"), recorded with
  `pnpm run i18n:state`. `story.home.editor.blocked.surface-full` ("There is
  no room left on top of that.") already had es and ja rows, current
  against today's English, so it needed nothing.

## Behavior (decided)

- **Keep the restamp for old rows rather than remove it.** Friend plots and
  published homes saved after #1862 shipped and before api-time runs this
  contract are stored with `layer: 'surface'` and no `rules`. Removing the
  fallback would draw those pieces on the table's cell as floor pieces. A
  plot's next save writes the stamp back (spec below), so those rows heal as
  their holders decorate.
- **A sent stamp above today's rules is kept on a perched row.** That is
  what the stamp is for: a later build's perched piece reaches a later
  build's editor as it was written, and this build's plot editor refuses to
  lift or turn it (`isNewerLayoutRules`). The layer is still the registry's
  (or `'surface'` for a perch row), so a high stamp buys a sender nothing in
  a visitor's view.
- **No deploy order.** The client already sends the stamp; an api-time on
  the old contract strips it as before, and an older client strips it on
  read. Nothing is refused that was accepted.

## Specs (pmd-online)

- `home-snapshot.spec.ts`: a perched row's stamp read off the wire (today's,
  a later build's, the ceiling), the perch rules for a row with no stamp or
  a stamp a perched piece cannot have, and no stamp on a row that is not
  perched.
- `home.service.spec.ts`, "a doll on a table (#4876)": a perched doll in the
  owner's save goes out in the PUT with its stamp, through
  `PutHomeRequestSchema` (api-time's copy) and `VisitHomeResponseSchema`
  (api-time's answer), and a visitor's `fetchVisitHome` draws it on the top
  with the stamp. A doll stored without the stamp still reads on the top.
- `home-editor.plot-mode.spec.ts`, "a piece on a table's top in my lot":
  the real store and `FriendPlotsService` against the fake api-time, which
  now stores a PUT through `PutFriendPlotLayoutRequestSchema` when
  `asApiTime` is set. A clay vase set on a plank table's top survives the
  PUT, the stored copy and the read back, and a second save; a vase stored
  without the stamp is read on the top and the next save stamps it. It is a
  vase, not a doll, because a doll is indoors-only and a plot is a yard.
- With the contract field removed, the plot-mode pair and the home-service
  round trip fail (3 of the new specs); the legacy cases fail if the
  fallback is removed.

## Not done

- **api-time tests not run here.** This worktree has no api-time checkout
  (the runner's placeholder), and api-time needs no code change, so there is
  no api-time diff. Its integration specs (`pmd-homes.integration.spec.ts`,
  `plots/pmd-plots.integration.spec.ts`) exercise these schemas and should
  be run on the contract bump; a spec there pinning `rules` through a real
  PUT and GET is a worthwhile follow-up.
- No e2e spec: the change is the contract and a pure reader.

## Verification

All on 2026-11-25, on the final tree.

- `libs/pmd-shared/pmd-contracts`: `pnpm run test` exit 0 (389 node tests and the
  generator suites), `pnpm run typecheck` exit 0, `pnpm run lint` exit 0.
- `apps/pmd-online`:
  - `pnpm run typecheck`: exit 0.
  - `pnpm run lint`, with the eslint cache deleted first (the contract's
    exported types changed): exit 0, 0 errors (142 warnings, none in files
    touched here).
  - `pnpm run test`: exit 0, 1671 files, 31,403 passed, 17 skipped, one
    worker (the box's memory).
  - `pnpm run i18n:state -- --check` and `pnpm run validate:story-keys`:
    exit 0.
  - `pnpm run lint:spelling`: exit 0, run after this note was written.
- Not run: api-time's tests (no checkout here, see "Not done"), and no e2e
  spec was added or touched.
