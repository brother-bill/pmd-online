# Square: the bulletin board's prompt sized to the board, and the Dungeon Gate marked as a way out

Owner playtest 2026-11-22: "the bulletin board hitbox is too close to the
edge of the map. it says press E to interact with the bulletin board when I
walk all the way to the right where the Set Out Exploring section is …
it should have arrows or some indicator like a light."

## Cause

On square v5 the gate opens by touch (`layout.gateTrigger`), so
`HubWorldScene.promptTargets` drops the gate's own prompt. The board's
walk-up point (864,298) had the map's 56 px reach, which went out to x 920
(the gate's posts). Nothing else answered near the east edge, so the board
won there.

## What changed

- **Per-target walk-up reach.** `nearestWithin` (`district-map.ts`) honors
  an item's own `reachPx`, capped at the map radius (`walkUpReach`). A
  station declares one with `DistrictStationDef.promptReachPx`, an exit
  sign with `ExitSign.reachPx`. `DistrictScene` passes it through the
  prompt, the click targets and the click walk's arrival check. A click walk
  to a target with a smaller reach stops `BALANCE.clickWalk.reachMarginPx`
  inside it (`interactStop` in `click-walk.ts`), so a click still opens it.
- **The board's zone is sized to the board.** `BALANCE.squarePromptReachPx`:
  board 24 px round (864,298), which spans x 840..888 against the art's
  x 839..889 (`board.png`, 50×42).
- **The gate is a way out, drawn and named like the roads.**
  `square-gate-sign.ts` turns v5's touch strip (x 920..944, y 276..332) into
  an `ExitSign`. `DistrictScene.moreExitSigns()` is the new hook, so the
  shared `DistrictExitMarkers` draws it with the same gold outline, wash and
  chevrons as the other exits. Its road patch is 28 px
  (`BALANCE.squareGateMarker`), x 892..920, clear of the board's zone. The
  prompt reads "Set Out Exploring →" within 16 px of the strip (from x 904),
  and the screen reader hears "Set Out Exploring is here. Keep walking east
  to choose a place." E, pad X or a click on it opens the gate
  (`HubWorldScene.useWalkUp`), the same as walking in. Between the two zones
  there is 16 px of road (one walker body) with no prompt.
- **At night the mouth is lit.** The gate's two post lamps (`gate-n`,
  `gate-s`) reach 80 px instead of the contract's 54
  (`SQUARE_V5_LAMP_REACH`, the same fix the plaza's north mouth got). The
  strip's middle was outside both pools. Now it reads at least half the day
  art.
- **The other station pairs.** The new `square-prompt-zones.spec.ts` checks
  every walk-up zone on v5 (the live contract fixture): all stations, the
  daily visitor, the three roads and the gate. It found four more overlaps,
  now fixed by smaller reaches: party 40 (it was 96 px from the TM counter),
  guild 38 and visitor 38 (77 px apart). Two pairs are allowed by name,
  because each is one place: the Kecleon brothers' shared frontage, and the
  west road's signpost at the road's own mouth. The spec also checks that the
  shared pairs still overlap.
- Strings: `story.square.gate.place|prompt|announce` in en, es and ja.
  `i18n/translation-state.json` updated.

## Behavior (decided)

- The board and the gate trigger did not move. The board is painted into v5's
  art with its own colliders and lantern, the trigger sits between the gate
  posts at the map's edge, and smaller reaches open 16 px of walking room
  without moving either. So the layout contract (`square-v5.json`) and the
  e2e positions are unchanged. `square-v5.spec.ts`'s first test now also
  places the walker at the board, at x 896 and at x 906, and expects
  `board`, nothing, and `exit:gate`.
- The gate's walk-up zone is 16 px off the strip. The step-in latch opens
  the gate from x 908, so the prompt shows for a few px on the way in. It
  stays up while you stand in the strip after closing the dialog, and E
  reopens it there.
- The night light reuses the gate's own lamps (longer reach). There is no new
  lantern art.
- The shipped square (5327.png, the fallback when v5's art does not arrive)
  keeps the gate as a station with its own prompt and the updraft. Nearest
  wins there, and the zone spec covers v5 only.
- No new art: the marker is `DistrictExitMarkers`' drawn gold guide, which
  every exit uses until `EXIT_MARKER_ART` ships. Nothing for the operator to
  generate.

## Verification

- `pnpm run test` (the full unit suite, AOT): 1596 files, 27459 passed,
  17 skipped. `pnpm run typecheck` and `pnpm run lint` (spelling included)
  passed.
- `click-walk.spec.ts` gained three tests for the reach rule
  (`nearestWithin`, `walkUpReach`, `interactStop`); 22 passed.
- `pnpm run test:dir` on `src/app/core/scenes/district-kit`,
  `src/app/features/town/scenes/district` and
  `src/app/features/town/scenes/hub-world`: 113 files, 1997 tests passed.
  That includes the new zone spec (8) and `square-v5-reach.spec.ts`, which
  now measures each station at its own reach.
- Not run: Playwright. A fleet job cannot run it (`fleet-e2e-guard`). The
  three new steps in `square-v5.spec.ts` run in the nightly suite. The
  operator checks on screen at 2560×1440 and 390×844: the board names
  itself only in front of it, the chevrons at the east gate, "Set Out
  Exploring →" at its mouth, and the lit mouth at night.
