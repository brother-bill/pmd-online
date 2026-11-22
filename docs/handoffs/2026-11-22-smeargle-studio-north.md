# pmd-online: Smeargle's Look Studio moves to the Guild Grounds' stall row (2026-11-22)

Builds option (b) of `docs/handoffs/2026-11-22-smeargle-building.md`,
Smeargle's half only. Owner, 2026-11-22: "Their booth looks like ampharos …
potentially even change the building or move it to the north room as another
booth." The house behind his square counter was drawn for Ampharos's guild.

## What the player sees

- On the Guild Grounds, the empty swap stall on the stall row (between
  Electivire's relearner and Voltorb's dome) has Smeargle behind the counter.
  The walk-up prompt reads "Smeargle's Look Studio". `[E]` from the road is
  one greeting with his face, then the player's own card, open in Edit look.
- His idle lines play over his head on the Grounds, and talk about the
  Grounds now (the stall row at dusk, "these grounds", Xatu's house painted
  from memory). He stays quiet while a player card is open.
- Sableye, whose stall it was, stands on the road beside the row at
  (536,576), facing it, and says what he always said ("I used to run a swap
  stall …").
- In the square, Smeargle and his studio prompt are gone. The counter in
  front of the Ampharos house (`counter-lampkeepers`) is empty: the next
  ticket puts Ampharos behind it, so nothing was added there.
- The handbook's "Dungeons & town" page, under The town, says where the
  studio is and what it does.

## What changed

| File | Change |
|---|---|
| `guild-grounds-stations.ts` | `NorthStationKey` gains `studio`; the row on the `swap` marker (472,536), Smeargle `0235`, `cast: 'studio'`, behind the counter like Electivire (`keeperDy: -9`, front x 448..495, y 528..547), not `swappable`; `STUDIO_GREETINGS` |
| `guild-grounds.scene.ts` | `openStation('studio')` → `visitLookStudio`; the prompt label passes Smeargle's localized name; `chatterBusy` also while a player card is open |
| `district.scene.ts` | `visitLookStudio(stationKey, greetings)`: the one copy of the studio visit (greeting with the keeper's face, cycled per visit; story box shut; own card in Edit look; refused over a dialog, a cutscene, captured input, or a visit that ended) |
| `hub-world.scene.ts` | The studio route, `visitStudio` and `squareChatterHost` go; the square mounts `stationChatterHost` again |
| `square-pois.ts` | Smeargle's row, `SQUARE_STUDIO_KEY`, and the townsfolk `prompt` / `cast` fields (only he used them) go |
| `square-v5-layout.ts`, `square-layout.ts` | `SQUARE_V5_TOWNSFOLK_SPOTS`, `v5TownsfolkSpots` and `contractTownsfolk`'s `extra` go; v5's townsfolk are v4's again |
| `hub-chatter.ts` | Comments: `studio` is the Grounds' counter |
| `public/maps/north.json` | Sableye (`Swap_Owner`, id 3): (472,528) facing down → (536,576), `dir` 2 (left) |
| `townsfolk.config.ts` | Sableye's comment |
| `public/i18n/{en,es,ja}.json` | `story.square.studio.prompt` → `story.district.north.station.studio`; `story.square.townsfolk.smeargle.*` → `story.district.north.studio.greeting.*` (text unchanged); `story.chatter.smeargle-{brushstrokes,xatu,dusk}.1` rewritten for the Grounds in all three |
| `i18n/translation-state.json` | `pnpm run i18n:state`, then `--mark` es and ja for the three rewritten chatter lines |
| `wiki.content.ts` | One bullet under The town |
| `docs/design/60-character-bible.md` | Smeargle's and Ampharos's rows |
| Specs | New `guild-grounds-studio.spec.ts` (replaces `square-studio.spec.ts` and `hub-studio.spec.ts`, both deleted); `district-station-reach.spec.ts` (`studio` is across a counter), `district-lane-reach.spec.ts` (`studio: ['N']`), `townsfolk.config.spec.ts` (a counter whose keeper is another species is not the PMDO owner's to send to; pinned to `Swap_Owner → studio`) |
| `e2e/tests/smeargle-studio.spec.ts` | Warps to the Grounds (`enterNorth`), stands on the road at (472,556), same journey |

## Behavior (decided)

- **Sableye at (536,576), not the note's first guess (528,568).** (528,568)
  is 16 px (Chebyshev) from the clay jar's spot (513,552), under the 24 px
  `ambientNpcSpacingPx` that `district-pois-content.spec.ts` holds. (536,576)
  is 24 px from the jar, 125 px from the stall-row spot (inside its 128 px
  reference), standable, talkable, and takes no counter's ground
  (`townsfolk-reach.spec.ts` green). Both spots keep naming him.
- **Facing left**, toward the stall he used to run.
- **The greeting is a station handler, not a townsfolk talk.** The square
  version was a townsfolk row that played a talk and then opened the card.
  On the Grounds he is a counter keeper, so the station opens the visit, and
  the visit lives in `DistrictScene` (one copy, available to any map).
  Greetings cycle per visit, as the townsfolk talk did.
- **Keys renamed to neutral Grounds keys** rather than keeping `square.*`
  keys on a north station. The three greeting texts and the prompt are
  unchanged in every language.
- **Chatter rewritten, not dropped.** Three of his four idle lines named the
  square. They now name the Grounds, and es and ja were rewritten and marked
  current. Xatu stays his grudge (doc 60), painted from memory.
- **No square townsfolk mentions Smeargle** (searched all three packs), so no
  pointer line was added there. The wiki bullet is the pointer.
- **The townsfolk `prompt` / `cast` machinery was removed with him**, since
  he was its only user and `squareChatterHost` existed only for him. The
  next square townsfolk that needs it can bring it back.

## Verification

- `pnpm run test:dir src/app/features/town src/app/features/wiki src/app/shared/config/town src/app/i18n-keys.spec.ts`:
  191 files, 3,266 tests green.
- `pnpm run test` (the full unit suite, one worker on this 8 GiB box):
  1,594 files, 27,498 tests passed, 17 skipped.
- `pnpm run typecheck`, `pnpm run lint` (exit 0; the only warnings were
  already on main), `pnpm run validate:story-keys`, `pnpm run lint:spelling`:
  green.
- `pnpm run i18n:state -- --check`: clean.
- Not run: Playwright, including the touched `smeargle-studio.spec.ts`
  (fleet jobs cannot run it: `config/fleet-e2e-guard.mjs`). It is not
  `@smoke`, so the deploy tier is unchanged.

## Merges with main (conflict repair, 2026-11-22)

- origin/main was merged in five times (#1717; #1726; #1727, #1728 and
  #1729; #1731; #1732), never rebased. The only textual conflict was the three language
  packs: main added `story.square.gate` next to the `story.square.studio`
  block this branch moved to `story.district.north`. Both kept: `gate` stays,
  the studio prompt lives only under `district.north`.
  `i18n/translation-state.json` was regenerated (`pnpm run i18n:state`, then
  `--check` clean), not hand-merged.
- origin/main did not typecheck after #1717 and #1727 both landed: the
  planting time-lapse read `WATERING.glintParticle`, which #1727 replaced
  with `sparkleParticle`. The time-lapse's own spec calls its glint "the
  plot's watered sheet", so it now cuts `WATERING.sparkleParticle` and its
  spec expects `Screen_Sparkle_RSE` (4 frames). Main then fixed the same
  break itself (#1732), and the fourth merge took main's two files as they
  are, so this branch no longer changes the time-lapse.
- After the merges: typecheck and lint green. The full unit suite: 1,599
  files passed, 2 failed (Trade Post, #1726's
  `market-counter.component.spec.ts` and the tab golden). Both depend on
  ngx-ui's `[libEmptyStateArt]` slot (singularity #1759), which this
  superproject checkout's `libs/ngx-ui` predates. With that one component
  taken from singularity's origin/main, all 174 Trade Post tests pass. This
  branch changes nothing there; CI on a current superproject should be green.
- After the last merge (#1731, #1732): typecheck, lint and the translation
  check green. The full suite before #1732 had one more failure,
  `zone-night.spec.ts` "keeps lava lit at night" (#1729). It passes alone
  and in its own folder, and fails in a larger batch. A detached checkout of
  origin/main fails it in the same batch (`test:dir` over the planting
  time-lapse, `town/scenes`, `shared/config/town`, `wiki` and
  `i18n-keys.spec.ts`: 1 failed, 2,042 passed), so it is main's order
  dependence, not this branch's. The same batch on this branch: 1 failed,
  2,043 passed.
