# The three mochi-bound, staged (act3.corsola-bound, act3.wingull-bound, act3.pachirisu-bound)

`CORSOLA_BOUND`, `WINGULL_BOUND` and `PACHIRISU_BOUND`
(`features/dungeon/scenes/keeper-scenes.act3.ts`) were `dialogue-only`, and
their comment promised "a faint chain, a fight, a heal, home". They now carry
staging directions, which `floor-encounter.ts` plays through the shared
executor (`floor-staging.ts`, #1660).

## What is staged

- **Intro, over the live mini-boss.** Nobody walks there. The hero and the
  Partner face it, the narrator's line plays, a '…' pops over it, it speaks,
  the floor gives a light `shake`, and a '!' over the Partner opens the
  fight. The Wingull glides past asleep, so its intro adds
  `{ anim: 'keeper', name: 'Sleep', fallback: 'Idle' }` after the narrator's
  line.
- **Outro, on the freed one's display stand-in** (it spawns because the
  outro now names `keeper`). The leads face it, the chain snaps (narrator),
  it comes to with a one-shot and a glyph, turns to the hero, speaks, the
  narrator sends it home, and it walks `MOCHI_HOMEWARD` (3 tiles south of
  its last tile). Then it is taken down, which is what "is gone" means.
  The one-shots: Corsola `Nod` (fallback `Idle`) with '?', Wingull and
  Pachirisu `Hop` (fallback `Nod`) with '!'.
- Two helpers build the blocks: `mochiBoundIntro` and `mochiFreedOutro`.
  Each takes its lines as literal keys, so no template-literal key needs an
  `i18n-keys.spec.ts` family.
- The section comment now says what is staged, and that the chain is only
  the narrator's words (no chain art).

## Behavior (decided)

- **No line was dropped.** The ticket allowed dropping `freed.2` ("home").
  It is kept: it also carries the Partner's Oran Berry, the heal, which the
  staging does not show. The walk home plays after it, so the narrator says
  it and then the stand-in does it. Every key and its order are unchanged,
  and no text was written.
- The leads also turn to the stand-in at the outro's start, as Act 3's key
  Keepers do, since the fight leaves them anywhere.
- The walk home is one fixed offset, `{ x: 0, y: 3 }`. A floor's geometry is
  not known to the spec, and the stand-in is display only, so a wall in
  the way is tweened through, not blocked. Under Reduce motion it snaps.
- `JIRACHI_DREAMING` is untouched.
- The audit (`docs/audit/2026-11-20-cutscene-staging.md`) marks the three
  rows `staged`, and the Keeper row of today's count moves from 5
  `dialogue-only` and 5 `staged` to 2 and 8.

## Tests

- `keeper-scenes.act3.spec.ts`, a new describe for the three. It checks
  that the five keys are unchanged and in order, that the intro has no
  `walk` (and opens with the leads' turn, a '…', a light shake, and ends
  on the Partner's '!'), and that the Wingull has its Sleep pose. The outro
  must play anim, then glyph, then the turn to the hero, then the line, and
  must have exactly one `walk`, as its last beat, at least two tiles off.
  Every `{ anim }` name and fallback must be in `keeperSceneAnimations`'
  stage set for the species.
- `floor-encounter.spec.ts`: "stage nothing yet" now covers only the star,
  the mouth and the Lost and Found, and a new case checks that a floor keeps
  every mochi-bound direction. The "no directions is one box" case runs on
  Corsola's words only (via `withScene`), since the shipped scene now
  stages. A new case plays Corsola's shipped scene on the fake floor: no
  walk in the intro, and the stand-in wakes, faces the hero, walks after
  `freed.2` and is taken down after the walk.

## Verification

From `apps/pmd-online/`: `pnpm run lint` (exit 0),
`pnpm run typecheck` (exit 0),
`pnpm run test:dir src/app/features/dungeon/scenes` (64 files, 682 tests),
`pnpm run test:dir src/app/features/dev-tools/lib/story-script` (13 tests),
`pnpm run validate:story-keys` (exit 0), `pnpm run test` (1560 files,
28,470 passed, 17 skipped), and `pnpm run lint:spelling` after this note.

The worktree first needed `pnpm run generate:contracts` and
`pnpm exec turbo run build --filter=@singularity/pmd-capture` from the
superproject root. Both outputs are gitignored.
