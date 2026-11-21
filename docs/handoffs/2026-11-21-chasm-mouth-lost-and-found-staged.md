# The Chasm's mouth and the Lost and Found, staged (act4.mouth, act4.lost-and-found)

`DARKRAI_MOUTH` (Silent Chasm B1F, key scene) and `CHIME_LOST_AND_FOUND`
(B20F) were `dialogue-only`: the floor-encounter runner dropped every
direction until #1660 (`floor-staging.ts`). Both are `scene` encounters, so
their speaker stands as a display actor, and these are the first floor
scenes to carry directions.

## What changed

- **`features/dungeon/scenes/keeper-scenes.act4.ts`**, inside the existing
  blocks and variant:
  - The mouth, both sides of `darkrai-verdict`: after the narration that
    sets the mouth, the hero and the Partner `face` Darkrai and it turns to
    the hero (`MOUTH_TURNS`). `concede`: after its first line, a Pose
    (fallback Idle), then the narration, then a '…' over Darkrai before
    "Get out. …Come back out". `condemn`: a light `shake` before its line,
    and a '…' over the Partner after it.
  - The Lost and Found: Chime faces `up` (its back to the team, at the
    shelves) before the first box. After the two narration lines, two '…'
    over Chime (one per count, "One, two.") and a Nod (fallback Idle), then
    its line. The Partner turns to it with a '!' before "Why are you
    helping?", and Chime turns to the Partner right before its last line.
  - The doc comments the audit quotes (`:586`, `:606`) now say what plays,
    and a section comment says what a floor scene's stage is (the keeper,
    the hero, the Partner, no cast) and that the dark, the lamps and the
    shelves stay told.
- **`keeper-scenes.act4.spec.ts` (new)**: the two are `scene` encounters
  with no cast; every direction names a body on stage (keeper, hero,
  partner) and turns only toward one of them; the floor drops none of them
  (`floorEncounterBeats` equals the resolved block, both sides); each
  verdict branch carries its own staging; the order of the Lost and Found's
  turns and counts; the same keys in the same order; every `{ anim }` and
  its fallback declared through `keeperSceneAnimations` on the body that
  plays it; every key (and every Act 4 Keeper scene's key) has an en.json
  row.
- **`floor-encounter.spec.ts`**: the "stage nothing yet" test now lists only
  the four Act 3 floor scenes.
- **`docs/audit/2026-11-20-cutscene-staging.md`**: the two rows are `light`
  (turns, emotes, a pose and a shake, and nobody walks), the count's Keeper
  row and totals moved by two, and the "What it cannot stage" and
  doc-comment sections say they are staged.

## Behavior (decided)

- **No narrator line dropped.** The brief allowed dropping lost-and-found.0
  and .1 and the mouth's narration where a beat shows it. None of them is
  shown: a floor plays no tint, prop or backdrop, so the nightmares, the
  lamps, the shelves and what is on them (the EVENSONG sign, the empty hook
  for THE BELL) exist only in those lines. The line counts stay 4 / 2 and 6.
- "Faces away" is `up`: back to the camera, which reads as away whichever
  side the team came from.
- Chime's count anim is `Nod`, falling back to `Idle` (Chimecho's manifest
  is not known here; Idle rests). Darkrai's is `Pose`, falling back to
  `Idle`, as briefed. "Slow" has no knob on `{ anim }`: it plays at the
  sprite's own pace.
- No walk: the brief asked for none, and every move is in place.
- The story browser shows the directions through `keeperBlock`; nothing
  changed there.

## Verification

From `apps/pmd-online/`: `pnpm run lint` (exit 0, import cycles 111 of a
ceiling of 111), `pnpm run typecheck` (exit 0),
`pnpm run test:dir src/app/features/dungeon/scenes` (65 files, 686 tests),
`pnpm run test:dir src/app/features/dev-tools/lib/story-script` (1 file, 13
tests), `pnpm run validate:story-keys` (7444 keys), `pnpm run test` (1561
files, 28,474 passed, 17 skipped, goldens included). `pnpm run
lint:spelling` ran after this note was written.

## Environment note

The fresh worktree needed `pnpm run generate:contracts` and
`pnpm exec turbo run build --filter=@singularity/pmd-capture` from the
superproject root before `test:dir` would start. Both outputs are gitignored.
