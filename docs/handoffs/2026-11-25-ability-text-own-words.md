# Ability descriptions in our own words

Follow-up to #4779 (PR 1883), which did this for moves and IQ skills. Before
this change, `pmd-ability-effects.ts` held 98 ability descriptions that its
header called "transcribed from the in-game ability descriptions". Two
comments in `balance.config.ts` cited that text as the spec. The wiki said
abilities "use their Mystery Dungeon descriptions".

## What changed

- **`pmd-ability-effects.ts`**: the `pmdDesc` field is now `description`.
  All 98 lines are rewritten by hand. Each one says what THIS engine does
  with the ability. I wrote each line from the code that applies it
  (`ability-engine.ts` and its callers in `combat-resolver.ts`,
  `turn-engine.ts`, `status-engine.ts`, `trap-effect-handler.ts`,
  `dungeon.scene.ts`, and `pmd-damage.ts` plus @smogon/calc's gen-9
  mechanics for the damage-path ones), not from any game, wiki or FAQ.
  Counts and chances read from `BALANCE` are interpolated (Cute Charm,
  Stench, Natural Cure, Bad Dreams, Pressure, Super Luck, Plus/Minus, Sand
  Stream's turns, Sand Veil/Tangled Feet's stages). The header says how a
  new line is written and what a "stage" means in a line.
- **`pmd-ability-descriptions.spec.ts`** (new):
  - every table entry has a line of whole sentences;
  - no line uses the old text's stock phrases ("wielder", "Effectively
    useless", "every 36 turns", "This Pokémon", "Sp. Atk.", "status
    problems", "suffers" ...);
  - each line names its mechanic's numbers and statuses: the chance, the
    turns, the radius and HP, the stages, the weather, the type, "solo run"
    for a weather setter;
  - a scalar put in words ("half", "counts double") fails when its
    `BALANCE` value changes;
  - only declined abilities say "no effect";
  - Levitate's "1 damage" claim is checked against the damage calculator.
- **Comments that quoted the old text** now point at the new lines. That
  covers the `BALANCE.abilities` block, Stench and Run Away in
  `balance.config.ts`, and the quotes in `ability-engine.ts`,
  `combat-resolver.ts`, `turn-engine.ts`, `trap-effect-handler.ts` and
  `pmd-damage.ts`.
- **Declined reasons**: Anticipation, Forewarn and Frisk no longer quote
  "Effectively useless". Their reason now says what the ability does in the
  main series and why a dungeon has nothing for it to act on.
- **Wiki**: the abilities page now says the lines are this game's own words.
  The Levitate note now says Ground moves deal it 1 damage.
- **Notices**: the guides row in `THIRD_PARTY_NOTICES.md` and
  `docs/faq/README.md` now name the ability descriptions next to the move and
  IQ lines. Credits regenerated (`pnpm run generate:credits`). `NOTICE`
  never mentioned this text, so it is unchanged.

## Behavior (decided)

- **Accuracy over Explorers of Sky, per the owner's call on #4779.** Where
  the engine differs from the old text, the line says what the engine does:
  - Huge Power and Pure Power double Attack for physical hits (not "33% for
    50% more").
  - Hustle has no accuracy cost, and Solar Power costs no HP.
  - Tinted Lens doubles not-very-effective damage.
  - The weather setters work only when a solo floor begins, with no 36-turn
    refresh. On a party floor they do nothing.
  - Lightning Rod and Storm Drain only absorb attacks aimed at the holder.
  - Pickup works only for a teammate who is not the leader.
  - Speed Boost works only on a player's team, and Chlorophyll and Swift
    Swim only for a player's leader.
  - Sticky Hold and Unburden act only on the Trip Trap, never for the leader.
  - Insomnia and Vital Spirit still allow Rest.
  - Sturdy holds against any knockout hit at full HP.
  - Suction Cups also stops the holder's own Teleport.
  - Damp stops the fainting, not the hits.
  - Download compares the target's stats on every attack.
  - Unaware ignores the foe's stages both ways.
- **"Stage" counts as the move lines count it**: one mainline stage, which
  is two steps of the 0–20 scale. So Compound Eyes, Sand Veil and Tangled
  Feet read "one stage", and so do Flash Fire's and the absorbers' boosts.
  "One stage" therefore means the same size in an ability line and in Sand
  Attack's line.
- **A declined ability's line starts "It has no effect in this game."** The
  info boxes and the status panel print the description without the reason,
  so a line that described the effect would promise something that never
  happens. The second sentence says what the ability does elsewhere. The
  wiki still appends the reason.
- English only, as for moves. Ability text has never been in the i18n packs.

## Verification

- `pnpm run typecheck`: clean. All five projects ran, and tsc printed no
  errors.
- `pnpm exec eslint --no-cache` over every changed `.ts` file: exit 0.
  No cache, because exported types in `shared/` changed.
- `pnpm run test:dir src/app/shared/lib/pokemon-data`: 16 files, 220
  tests green. Wiki, credits, status and ability-engine specs: 18 files,
  345 green.
- `pnpm run test` (full): 1,680 of 1,680 files, 31,535 passed and 17
  skipped.
- `pnpm run i18n:state -- --check`: exit 0. `pnpm run lint:spelling`:
  exit 0.
- A negative check: putting an old line back on Static failed the new spec
  on `/wielder/i`.

## Follow-ups (not done here)

- **Levitate is not a Ground immunity in the damage path.** @smogon/calc
  zeroes the hit, and the PMD floor turns it into 1 damage (Earthquake on a
  Levitate Bronzor: 1). The wiki used to say "not immune", which hid this.
  The line and the wiki now say "1 damage", and the spec pins it. If
  Levitate should be immune, the fix is in `pmd-damage.ts`, and the spec
  will name the line to change.
- **The status panel counts stages on the 0–20 scale, while the move and
  ability lines count mainline stages.** So Swords Dance ("two stages")
  shows as +4 in the panel. That is a wording question for both tables.
- Abilities outside the table still fall back to @pkmn's `shortDesc` (MIT),
  as before.
- The personality quiz's result text is still the open item from #4779's
  handoff.
