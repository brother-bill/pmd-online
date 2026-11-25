# Move descriptions and IQ-skill effects in our own words

Epic 74 tree audit, action 13: the game text in `src/` that came from
outside the project. Before this change, `pmd-move-data.generated.ts` held 464
Explorers of Sky move descriptions, transcribed from a hand-pasted web
reference. `pmd-iq-data.generated.ts` held 62 IQ-skill effect strings, worded
as in a community IQ FAQ. Neither text was covered by the GPL grant.

## What changed

- **`pmd-move-descriptions.ts`** (new, hand-written): 464 lines, one per move
  the old import described, written fresh in plain words. Each says what the
  move does in a dungeon: who it reaches, what it deals, and what else it may
  do. Status names and mechanics follow this game's (`Paused`, `Shadow Hold`,
  stages, the Belly). Resolution order: a hand override's `pmdDescription`
  (still only Disable), then this table, then @pkmn's `shortDesc` (MIT).
- **`pmd-iq-effects.ts`** (new, hand-written): 62 effect lines. Each one
  describes the rule `features/dungeon/lib/turn-system/iq-skills.ts` actually
  applies (8% PP Saver, +10 HP Brick Tough, walls you walk THROUGH for
  Absolute Mover, and so on). It does not describe the Explorers rule.
  `IQ_SKILLS` in `pmd-iq.ts` now joins the generated rows with these lines.
  The wiki's adapted and already-covered overrides are unchanged.
- **The generators no longer emit any prose.** `generate-move-data.ts` reads
  only the range tables (PP, sure-hit accuracy) and no longer reads
  `movelist.txt`. `generate-iq-data.ts` stops at the name column. The
  generated files were edited to match what the generators now write (their
  sources are not in the repository, so they could not be re-run here):
  `PMD_MOVE_DATA` lost its `pmdDescription` fields, and the IQ table is now
  `IQ_SKILL_ROWS` / `IqSkillRow` with no `effect`.
- **Notices:** `THIRD_PARTY_NOTICES.md` lost its two "open question" rows. The
  guides row now says no wording is taken, and `NOTICE` no longer lists
  "game text in two generated data files". `docs/faq/README.md` agrees.
- **Specs:** `pmd-move-data.spec.ts` now checks that the generated data
  carries facts only. It also checks that every description belongs to a real
  move, reads as whole sentences, and has none of the old transcription's
  stock phrases ("Inflicts damage", "status condition", "by 2 levels" ...),
  so a pasted line fails. `pmd-iq.spec.ts` checks that each skill has exactly
  one effect line. The move-details expectations were updated to the new
  text.

## Behavior (decided)

- **Own words, not @pkmn `shortDesc`.** The audit offered either, and the
  owner's answer (2026-11-25) was "whatever is most accurate for game
  mechanics". `shortDesc` describes the console games: no ranges in tiles, no
  room-wide hits, no Belly, no Paused. So for the 464 moves it would have
  described rules this game does not play. Moves outside the table still fall
  back to `shortDesc`, as before.
- **Accuracy pass against the engine (after the owner's answer).** Every
  line's reach was compared with the range `getPMDMove` resolves, and its
  side ("every foe", "every other Pokémon") with the target. 23 lines were
  corrected. 17 said "the target" where the engine reaches from range, two
  tiles out, everyone adjacent or the whole room (Psychic, Thunder, Surf, Rock
  Slide …). Five room-wide status moves read as single-target (Leer, Tail
  Whip, Cotton Spore, Poison Gas, Captivate), and Bonemerang now says it
  pierces. `pmd-move-descriptions.spec.ts` keeps these checks. A line that
  promises a reach or a side the engine does not give fails it.
- The special-rule moves (Rest's nap, Perish Song on the whole floor, the
  Counter states, Bide) keep the Explorers mechanics, because the engine was
  built to that spec (`move-support.ts`). Its two comments that quoted the old
  text now point at the new lines instead.
- The 22 moves the engine withholds (`WITHHELD_MOVE_REASONS`: Baton Pass,
  Transform, Spikes, Trick …) keep a line that says what the move does. No
  learnset offers them, and the withheld reason already says why.
- The descriptions keep the mechanics the old text described, including the
  Explorers twists (Payback and Pursuit ready a Counter, Avalanche and Revenge
  are Bide). They do not claim more than the old text did. Where the engine
  leaves those mechanics, the override layer says so, as it already does for
  Disable.
- Status explanations ("A Pokémon with the Sleep status is incapable of
  action") were dropped, because the status panel explains each status. Where
  the status is the whole point of the move (Whiffer, Decoy, Ingrain, Leech
  Seed), the line says what it does in a few words.
- English only, as before. The move and IQ text has never been in the i18n
  packs.

## Verification

- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0. A `--no-cache` eslint over the touched files
  found nothing new.
- After the accuracy pass: `pnpm run test:dir` on `shared/lib/pokemon-data`
  is 214 green, with the new engine-accuracy spec. Typecheck and lint exit 0,
  and the full `pnpm run test` is green: 1,678 of 1,678 files, 31,522 passed
  and 17 skipped.
- First pass: `pnpm run test:dir` on `shared/lib/pokemon-data` (211), `move-details`
  (24), `features/wiki` (208), `features/multiplayer/lib` (1,111) and
  `i18n-keys.spec.ts` (28): all green.
- Full `pnpm run test`: 1,673 of 1,674 files green on the first run. The
  one failure was `notice-credits.spec.ts`, because `credits.generated.ts`
  is built from `THIRD_PARTY_NOTICES.md`. After `pnpm run generate:credits`
  it passes (credits 38/38, wiki 208/208).

## Follow-ups (not done here)

- `pmd-ability-effects.ts` says its descriptions are "transcribed from the
  in-game ability descriptions", and the wiki says abilities "use their
  Mystery Dungeon descriptions". This is the same question for abilities, and
  the audit did not list it. It needs its own ticket.
- The personality quiz's result text (`personality_quiz.nature_descriptions.*`
  in `public/i18n/`) reads like the original game's. It is worth a look in
  the same pass.
