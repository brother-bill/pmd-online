# The Guild Register as a box of icons — 2026-10-12

PR body for `fleet/job-2736`. Design record: doc 29 §6f.

## What changed

Pokémon storage is the Register at Chansey's desk
(`team-management-dialog`), not `storage-dialog`. Each Pokémon used to be a
two-column grid row (a Set-free checkbox, then a wide button). It now reads
like mainline box storage:

- **A party strip over a box.** The strip holds the leader, then each party
  slot. The box holds everyone resting (`partySlot === -1`). Both use one
  cell face, `PokemonIconComponent` (`shared/components/pokemon-icon/`): the
  portrait (`loadSpeciesPortraitUrl` + `PortraitLoaderService`) with an
  `Lv` badge. Shiny, held item, stuck held item, guild seal, party slot,
  selected and anchor each get a glyph or a word, never colour alone. The
  face is `aria-hidden`; each cell's `aria-label` says the same facts in
  words, e.g. "Pikachu, level 12, shiny, registered, holding Oran Berry".
- **Frame is `size="full"`**, as for every icon grid (doc 29 §6c). Cells are
  48px.
- **Details only for the cursor's Pokémon.** The detail pane shows name, Lv,
  slot, types, ability, held item, the seal with its origin and date, and the
  stat line. It sits beside the box on wide screens and below it on a
  portrait phone (`PmdPointerMediaService.portraitDetail`). The §6d hover
  card reads the same cursor. Until the player points at someone, the pane
  shows the leader.
- **Pressing a cell opens the existing `pmd-row-menu`** (Info / Lead / Join or
  Rest / Give or Take / Feed), anchored to the cell. Focus returns to the
  cell when the menu closes. Info still opens the `buildDetails` sub-panel,
  and Back focuses the cell it was opened from, on the same page.
- **Paging stays in the database.** `PmdIconGridDirective` has a new
  external-page mode, `[appPmdIconGridPages]`:
  - it emits the measured fit (columns × rows) as `(windowFit)` to
    `RosterQueryStore.setPageSize`. It only emits measured values, never the
    fallback, so re-creating the box (on a tab switch or a sub-panel return)
    does not reset the page;
  - it hands `pageBy`, and arrows that run off the edge of the page, to the
    consumer.

  The grid is the pane's page owner (ticket 4's rule), so LT/RT and
  PgUp/PgDn page the box with no focus step. The rail chevrons go through the
  same path. `RosterQueryStore` gains base filters (`shelf: 'storage'`).
  "Clear filters" returns to them, and the filter count does not count them.
- **Set free** stays multi-select with a confirm (doc 28 §6), now through a
  **Select** mode (an `aria-pressed` toggle in the footer):
  - a press marks a cell instead of opening its menu, and the cell becomes an
    `aria-pressed` toggle with a ✓, a dashed frame, and "selected to set
    free" in its name;
  - marks survive page turns, and leaving Select mode clears them;
  - the hero and the partner cannot be marked. Their cells are
    `aria-disabled`, show ⚓, say why in their label, and a press says it
    again in the notice line;
  - the footer button reads "Set free (n)".
- **`PmdGridWindowDirective` is retired.** It lost its only consumer. Its
  spec's icon-grid half moved to `pmd-icon-grid.spec.ts`, along with new
  external-mode specs. `focusCellInRow` went with it.
- **Unchanged:** filters, sort, the Team/Register tabs, the rail (in the
  footer), every action, and every save call (`moveToParty` /
  `moveToStorage` / `setLeader` / `removeFromRoster`).
- **No schema change.** Named boxes would need a new field and a migration.
  This PR adds neither.

## Accessibility (WCAG 2.2 AA)

- 2D arrows and the d-pad move the cursor. `DialogService` forwards the
  d-pad to `[role=grid]`.
- A/Enter opens the menu; B/Escape closes it.
- Each grid is one tab stop. The strip's clamped arrows go to
  `DialogService.walkFocus`: Down reaches the box, so a pad has no trap.
- Positions are absolute: `aria-rowindex` and `aria-rowcount` count the whole
  box, and `aria-colindex` is set.

## Behaviour (decided)

- **The strip is a plain one-row `ngGrid`, not a second icon grid.** An icon
  grid registers as a page owner, and `PageOwnerService` falls back to the
  first owner in the document. That would be the strip, so LT/RT would stop
  paging the box.
- **The strip shows the save's party slots.** `MAX_PARTY_SLOT` is 1, so today
  the strip is the leader and P1. The brief says "leader, P1, P2"; P2 will
  appear on its own if that cap rises.
- **One highlighted cell**, the cursor the pane describes, across the strip
  and the box.
- **The hover card closes when its Pokémon is paged away**, instead of falling
  back to the leader. A resting mouse during a page turn left a card
  floating where the cell had been. This was found in the built app.
- Removed i18n keys with no remaining users: `story.register.list_label`,
  `row.actions_aria`, `row.holding`, `free.selected`, `free.select_aria`,
  `free.button`. New keys are `story.register.{party,box,cell,detail}.*` and
  `free.{select,select_hint,select_on,select_off,button_count}`, in
  en/es/ja.

## Follow-ups (not in this PR)

- Three hand-rolled Pokémon faces should adopt `PokemonIconComponent`:
  - `home-residents-dialog` (`.icon` + `.level`, ~:888);
  - `travelling-pokemon-pane`;
  - `partner-select-dialog`.
- `scripts/probe-register-keys.cjs` still walks the row markup. It needs
  porting to the box; its header says so. Every assertion it made has a home
  in the unit spec.

## Verification

From `apps/pmd-online/`:

- `pnpm run lint` passes, and `eslint . --no-cache` is clean. It ran with the
  6 GB heap the lint script sets; with Node's default 2 GB heap it runs out of
  memory.
- `pnpm run typecheck` passes.
- `pnpm run validate:story-keys`: 4154 keys, 0 warnings.
- Full `pnpm run test`: 813 files, 12,073 tests green before the last two
  small fixes. The final full run is reported in the job's closing message.
- Built-app probe (e2e build, 41-Pokémon roster):
  - 1920×1080: 7×2 window, Page 1/3, pane beside the box, 0 cells clipped;
  - 390×844: 5×6 window, Page 1/2, pane below the box, 0 cells clipped;
  - PgDn with focus on the tab pages the box at both sizes.

## Questions for the owner

1. **Party strip + box grid (built, default), or one grid** holding the party
   as its first cells?
2. **Release through a Select mode (built, default), or a per-cell menu item**
   that adds the Pokémon to the release selection?
