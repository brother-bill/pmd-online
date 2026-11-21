# The story guests' joins are staged (Chime at Northern Range and Sky Tower, Jirachi at Wish Cave)

These are rows 13, 14 and 17 of the cutscene staging audit's ranked list
(`docs/audit/2026-11-20-cutscene-staging.md`). The three guest joins used to
be plain boxes 700ms after the guest spawned. Now they stage between their
lines. Jirachi's first heal, once only HP and a log line, now wakes it with a
sparkle before its line. The audit lists all three rows as `light`, and its
counts, ranked rows, dungeon rows and the "Jirachi as a guest" near miss all
say so.

## What changed

- **`scenes/story-guests.ts`**:
  - `joinLines` is a list of `StoryGuestBeat`s: lines
    (`StoryGuestLine`) with `StoryGuestDirection`s between them. A direction
    is a `KeeperStagingDirection` that is not a `{ walk }` (the type rules
    walks out), or `{ sparkle }`. `guest` is an actor id beside `hero` and
    `partner`.
  - `support.firstLine` is now `support.firstHeal`, the first heal's
    moment as beats.
  - New helpers: `isStoryGuestLine`, `storyGuestBeats`,
    `storyGuestAnimations` and `storyGuestLoadAnimations`.
  - The file imports `floor-staging.ts` for types only, so the catalog and
    the specs that read it pull in no Phaser.
- **`scenes/story-guest-staging.ts` (new)**: `playStoryGuestBeats` plays a
  scene the way `floor-encounter.ts`'s `play` plays a block. Consecutive
  lines share one box. A direction closes the batch, plays through ticket 2's
  executor (`playStagingDirection`), and the next line opens a new box. Input
  is held across a staged scene, and a pan hands the camera back
  (`endStaging`, which follows the leader) at the scene's end. A scene with
  no direction is still one box. `storyGuestStagingHost` resolves `guest`
  through `actor(id)` and sets `mayWalk` to always false.
- **`floor-staging.ts`**: `KeeperFaceTarget` gained `'guest'`, so the
  Partner and the hero can turn to the guest. `isFaceLead` is the one check
  for "a body, not a direction" (the executor and the catalog both use it).
  On the boss floor `guest` resolves to no body and is skipped, like any
  absent one.
- **`dungeon.scene.ts`**:
  - The guest loads with `storyGuestLoadAnimations(guest, moves)`: its
    combatant set plus every one-shot its scenes play (Jirachi: Sleep,
    Idle, Wake). A carried guest loads them too, which matters because the
    first heal plays on floor 2 or later.
  - `sayStoryGuestLines` runs `playStoryGuestBeats` over
    `storyGuestStage(guest)`. That is `floorEncounterStage()` plus the
    guest's live body (`liveEntityBody` over its `EnemyEntity`, found by id)
    and a `CutsceneDirector.sparkle`.
  - The scene stops once its floor is gone: the scene inactive, another
    leader object, or another floor number.
- **`floorEncounterPartner()` skips story guests.** Before this, a run whose
  Partner had fainted would have staged `partner` directions on the guest,
  since the guest is the next local ally. That applies to floor encounters
  too.
- **The story browser** (`story-script-catalog.ts`): `guestLines` renders
  each direction as a stage direction. `stagingWords` is the namer-based
  half of `keeperStaging`, shared with `keeperBlock`, and a sparkle reads
  "Gold sparkles burst off Jirachi." Jirachi's walk now shows its first-heal
  moment, directions included.
- **Specs**: `story-guests.spec.ts` (new, 14 tests) covers the data (every
  named body exists, there are no walks, every animation is declared in the
  load set, the line keys and order are unchanged, each scene's exact order)
  and the runner (batching, the hero answering, sleep, wake and sparkle,
  Reduce motion cutting, no walks, an absent Partner or no stage, a floor
  that ends mid-scene, and an unstaged scene still being one box).
  `story-staging.spec.ts` filters `CHIME_GUEST.joinLines` to lines.

## Behavior (decided)

- **Chime (Northern Range)**: pan to Chime, "♪" over it, line 1. The
  Partner turns to Chime with "!", then lines 2 and 3 share a box. Chime
  turns to the hero, then lines 4 and 5 share a box. "Its last line" is
  Chime's own last line (4); line 5 is the Partner's.
- **Chime (Sky Tower)**: the same opening. Chime turns to the hero before
  its last line (3), and the hero turns to Chime before answering (4). Each
  of the four lines gets its own box, because a direction falls between
  every pair.
- **Jirachi**: pan to Jirachi, then Sleep (Idle fallback) before line 1
  ("Fwaah… you came") and again after line 4 ("Zzz…"). A one-shot cannot
  hold a pose through the boxes, so "sleeps through its joining" is read as
  asleep as it arrives and asleep again as it ends. The Partner turns to it
  before line 2. The brief named no Partner glyph for Jirachi, so it gets
  none.
- **First heal**: Wake (no fallback, so a sheet without Wake stays at rest),
  then the sparkle, then the line. No pan: Jirachi spawns beside the leader,
  so it is already in frame. Later heals are still only HP and a log line.
- **The sparkle is a guest-scene direction, not a new executor verb.** It
  follows the floor encounters' `{ sfx }`, which is likewise played next to
  the executor rather than by it. Keeper scenes cannot use it.
- **Reduce motion**: the pan is the executor's cut (`stopFollow` and
  `centerOn`). The sparkle and the glyphs still play, as emotes do under
  Reduce motion everywhere else.
- **Line text is unchanged**, and so are the emotions.

## Verification

From `apps/pmd-online/`: `pnpm run typecheck` passed. `pnpm run lint` passed
(no hits on the touched files). `pnpm run test:dir` passed for
`src/app/features/dungeon/scenes` (66 files, 708 tests),
`src/app/features/dev-tools/lib/story-script` and
`src/app/features/story/scenes`. `keeper-scenes.act2.spec.ts`'s
`storyGuestFor` cases are unchanged and green. `pnpm run test` passed
(1564 files, 28576 tests, 17 skipped), and `pnpm run lint:spelling` passed
on this note. No e2e: a fleet job cannot run Playwright, and no browser
check was made.
