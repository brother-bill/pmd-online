# First-clear level cap

Owner, 2026-09-28: the first time through a dungeon, the party is capped to
its recommended level; after the first clear the cap lifts. Design note:
doc 02 §3.1.

## Behaviour (decided)

- **Who is capped.** In an expedition into a dungeon this save has not cleared,
  every party Pokémon above `recommendedLevel(index)` enters at that level.
  Pokémon at or below it are untouched. Once the dungeon is cleared, the cap
  is gone for good.
- **Where the number comes from.** `recommendedLevel()` in `dungeon-registry.ts`
  only, floored at `BALANCE.starterLevel` (question 1, answered). The gate's
  "Recommended" fact, the cap, and the gate's cap preview all read it.
- **How stats are built.** `firstClearEntrant` builds on the dojo's
  `levelSyncRow`: a copy at the cap that keeps its own four moves.
  `createRosterStats` rebuilds its stats for the cap, so they equal a Pokémon
  natively at that level with the same vitamins and IQ. A spec pins that.
- **XP while capped.** It accrues to the real Pokémon, as the brief
  recommended. The capped body carries the real total XP and a
  `stats.levelCap` mark.
  - The yield is scaled by the level it fights at.
  - The body does not level mid-run. The log says when the real level rises
    (`dungeon.log.exp.level-up-banked`).
  - No moves are learned mid-run for levels gained while capped. The move
    relearner in town has them.
  - `persistLeader` writes `bankedLevel(stats)` back, never the cap.
- **Level seeds.** Joy and Golden Seeds raise the real level. A Doom Seed
  lowers it, and one that brings the real level down to the cap ends the cap.
- **Latched at entry.** The cap is read once, from this client's clear record,
  and not re-read later. That matters because the clear is recorded while the
  capped run is still closing.
- **Multiplayer: per player, as recommended.** Each client caps its own team
  from its own clear record, so a veteran helping a newcomer plays uncapped
  while the newcomer is capped. The host's mirror of a teammate is rebuilt
  from the owner's presence beat (level, HP, atk/def/spa/spd), so the
  host-authoritative combat sees the capped body with no protocol change.
- **Exempt modes.** The Pit, raids and dojo bouts keep their own entry rules
  (`DungeonRunService.capRunKind()`). A Pit segment never pulls in its
  dungeon's cap. Rescue runs count as expeditions and follow the rule.
- **UI.**
  - **Gate:** the info pane's Rules show "First clear: party capped to Lv N",
    then "Entering at Lv N: Charmander (Lv 30), …" (or "Nobody in your party
    is above it."), then the terms. Each capped member's row reads
    "Lv 30 → Lv 20 (capped)". Online, only your own leader's row is capped.
  - **In the run:** the HUD status panel shows the capped level plus a
    "Capped" text tag for the leader and each capped ally.
  - All strings are keyed in en/es/ja.
- **Out of scope.** The end-of-run results summary shows the level the party
  fought at, with no tag.

## Questions for the owner

1. **Tiny Woods caps the starters.** Tiny Woods is recommended for Lv 3, and
   the starter and partner join at Lv 5. Under the rule as written, a new
   save's very first dungeon is played at Lv 3 against a Lv 8 boss. The same
   happens one level lower in dungeon 2 (recommended Lv 4). This ships the rule
   literally. The alternative is to never cap below the starter level
   (`max(recommended, 5)`), which changes only dungeons 1 and 2.

   **Answered (owner, 2026-09-28): never below the starting level.** The cap
   is `max(recommendedLevel, BALANCE.starterLevel)` — "fair but
   challenging". `BALANCE.starterLevel` (5) is new and is also what
   `SaveService.completeQuiz` / `recruitPartner` stamp the starter and
   partner with, so the two cannot drift. Tiny Woods and dungeon 2 now cap at
   Lv 5; every dungeon recommended at Lv 5 or above is unchanged. Doc 02 §3.1
   updated.

## Verification

- `pnpm exec eslint .` clean.
- `tsc -p tsconfig.app.json` and `tsc -p tsconfig.spec.json` clean.
- `validate:story-keys` passes (3262 keys, 0 warnings).
- `pnpm run test`: 7777 pass, 2 fail. Both failures are in
  `core/services/database/clear-failed-migrations.spec.ts` and are not from
  this change. RxDB's dev-mode plugin, installed by another spec in the same
  worker (`isolate: false`), rejects that spec's validator-less memory storage
  (DVM1). The spec passes alone, and it arrived with #445 on `main`.
- `combat-replay.golden.spec.ts` stays green.
- New specs:
  - `progression/first-clear-cap.spec.ts`: the stat recompute, the
    cleared/uncleared switch, existing caps, persistence, and the gate preview.
  - `turn-system/first-clear-cap-run.spec.ts`: XP banking, seeds, and the
    multiplayer mirror.
  - Additional cases in the gate and HUD status-panel specs.
