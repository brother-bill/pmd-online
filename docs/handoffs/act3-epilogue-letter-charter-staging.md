# Act 3 epilogue: the letter and the charter, staged

`act3.epilogue.charizard-letter` and `act3.epilogue.charter` were
`dialogue-only` in the square (audit rows 15 and 16). Both are staged now, in
`src/app/features/town/scenes/hub-world/act3-north-cutscenes.ts`
(`playCharizardLetter`, `playCharter`). Their signatures did not change.

Base: `90482048b`.

## What plays

- **The letter.** The walker hides. The hero and the Partner are spawned
  side by side in front of the job board (`CHARIZARD_LETTER_STAGING`, from the
  board's point), turned to it, and the camera pans to the board. Before the
  P.S. the Partner turns back to the hero, with a "…". Nobody walks, so the
  only animation is Idle (`charizardLetterAnimations`).
- **The charter.** The walker hides and the pair walks from the walker's
  spot to the street in front of Persian's counter (`CHARTER_STAGING`, from
  the bank's NPC), and the camera pans there. Persian stays as the station's
  own NPC. A "!" goes over her as the fee is named. On a payment,
  `DUN_Money` plays and a "♪" goes over her. When the team cannot pay, a "…"
  goes over the Partner on the "doesn't have 1,000 Poké" line. Idle and Walk
  are declared (`overdueCharterAnimations`).
- Both load their animations themselves (`stage.ensureLoaded`) before the
  first spawn. Both remove their pair, show the walker again and restore the
  camera in `finally`.
- Reduced motion: the camera cuts instead of panning. The charter's pair is
  set down at the counter, with no walk.

## Behavior (decided)

- **The board needs `stationAt`.** The board has no keeper, so `npcAt('board')`
  is null. `Act2SquareContext` gained an optional
  `stationAt?(stationKey)`. `hub-world.scene.ts` got one line, in
  `playAct2Square`'s context, passing `DistrictScene.stationAt`, so the brief's
  "no hub change" is one line short. No signature changed, and
  `hub-story-moments.spec.ts` is untouched. `squareContext`
  (`src/testing/square-stage-cases.ts`) answers it too. A context without it,
  or a map with no board or no bank, plays the lines over the square with
  nobody staged, as before.
- **No narrator line was dropped.** Each one says something the staging does
  not show (the claw-writing, the OVERDUE stamp, the 1,000 Poké shortfall).
  No en.json row changed.
- A charge that fails after "Pay it" is a leave, as before, with no sound and
  no "♪" (and no "…": that glyph is for the team that cannot afford the fee).
- The "!" and "♪" go up on their line's `onShow`, not awaited, so the box is
  not held for them. The letter's "…" is awaited before the P.S. ("before the
  last line").

## Tests

`act3-epilogue-cutscene.spec.ts` (23 tests): both casts on both squares from
every arrival (`squareSceneFaults`), the charter with motion on so its walk is
audited, plus spawns, pans and cuts, the glyphs and sound by answer, the
returned answer, reduced motion, the no-board path and the cleanup when the
box fails. The `// stage-audit:` marker is in `act3-north-cutscenes.ts`.

Not touched, per the brief: `story-script-catalog.ts` and the audit.
