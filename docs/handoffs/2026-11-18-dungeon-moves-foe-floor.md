# Dungeon moves 2/2: foe, link and floor-wide status moves (2026-11-18)

**Counts:** status moves performed 169 → 211 of 268; withheld 99 → 57.
`move-support.spec.ts` pins both numbers, and the wiki reads them from
`isMoveImplemented`, so the moves section and the gaps ledger moved on their
own. Every withheld status move now has a one-line reason in
`WITHHELD_MOVE_REASONS`, and the spec fails on one without.

EoS values come from Bulbapedia's "Pokémon Mystery Dungeon series" sections
(through the MediaWiki API, as in part 1) and the committed EoS descriptions
in `pmd-move-data.generated.ts`.

## What landed, by shared mechanic

| Mechanic | Moves | Where |
|---|---|---|
| Foe states (4 new `StatusType` rows, all afflictions) | Imprison → Paused (5-12 turns, no action), Heal Block (5-7, no HP restored: moves, drain, natural recovery, Aqua Ring, Ingrain, Leech Seed's payout, Oran-type items, the nap's payout), Gastro Acid (6-8, `ability-engine`'s `mechanicOf` / `activeAbility`, and the damage calc), Destiny Bond (11, `sourceId` = caster; a move's damage to the caster, recoil included, is dealt to the linked body) | `status-engine.ts`, `combat-resolver.ts` `shareDestinyBond` / `refuseHeal` |
| Reused states (`MOVE_INFLICTED_STATUSES`) | Block, Mean Look, Spider Web, Fairy Lock → `immobilized` with no author (`SOURCELESS_INFLICTED`: a Shadow Hold is not a Bind); Quash → Cringe | |
| Stage moves | Psych Up, Power/Guard/Heart Swap, Haze (room + user), Topsy-Turvy, Defog (−1 evasion, strips Mist/Safeguard/Reflect/Light Screen, clears Fog in `checkWeatherMove`), Venom Drench (poisoned only), Flower Shield / Rototiller (`TYPE_GATED_BOOSTS`) | `applyFoeEffect`, `resolveHaze` |
| HP, PP, status trades | Pain Split, Strength Sap, Psycho Shift, Spite (0 PP), Purify | `applyFoeEffect` |
| Moving bodies | Roar, Whirlwind (blown ≤10 tiles, 5 HP on a wall or body), Trick Room (EoS: each other body ±1 travel level, a coin each) | `resolveBlowAway`, `resolveTrickRoom` |
| Floor conditions (new, beside the weather) | Mud Sport, Water Sport, Gravity (rest of floor), Magic Room, Wonder Room (toggle), Electric/Grassy/Misty/Psychic Terrain (one at a time), Ion Deluge | `floor-condition-type.ts`, `floor-conditions.ts`, store `floorConditions`, `checkFloorConditionMove`, calc fields `gravity` / `wonderRoom` / `moveType` in `pmd-damage.ts` |
| Move callers | Metronome, Assist, Copycat, Mimic, Me First (×1.5) | `resolveCalledMove`, `isCallableMove`, `metronomeMoves` |
| Grayed slots | `MoveSlotSnapshot.lockedBy` (taunt, terrified, torment, disable, encore, healBlock) from `TurnEngine.moveLockReason`; move cards, wheel and ground menu gray the slot and say the reason in words and in the accessible name; `moveCastRefusal` returns `locked` | `move-cast.ts` and the three components |

## Every execution path

- Local and floor-host resolution: per-target results carry `boostDeltas`,
  `statusApplied`, `cured`, `healed` and (Pain Split) `damage`, which
  `replicatedHitsFromResults` already sends.
- A teammate's strike on the host (`resolvePartyStrike`): what a move does
  to the caster (Psych Up, the swaps, Pain Split, Strength Sap, Psycho
  Shift's cure, Haze on itself) is in the strike's own HP / stage / status
  diff, so no new wire field. Destiny Bond includes the attacking mirror.
- Floor conditions ride the weather's path: every screen runs
  `checkWeatherMove` for every cast it sees, which now lays the condition.
- Enemy AI: STATUS_MOVE_SCORING rows for the four states, `foeTabledShare`
  for the trades and swaps, and floor conditions already up are skipped.

## Behavior (decided)

- Imprison, Destiny Bond, Mean Look, Trick Room, Spite, Roar and Whirlwind
  use EoS's effect, not the mainline's or Gates to Infinity's.
- Destiny Bond shares only damage a MOVE deals (hit, recoil, flat hit): that
  resolves where the strike resolves, the one board owning the linked foes.
- Mud/Water Sport last 10 turns, not a 10-11 roll (no extra draw on a stream
  every client shares). Terrains, Ion Deluge 10; rooms 20; Gravity the floor.
- Encore grays every slot but the locked one; the engine still rewrites
  rather than refuses, so it stays out of `canEntityUseMove`.
- The leader's cast now also refuses Torment, Disable and Heal Block with a
  line each (`lockRefusalKey`); before, only Taunt and Terrified were refused.
- Metronome and Assist are self-range, so the AI never casts them; Purify
  scores 0 for the AI (it would cure the foe).
- Combat-replay goldens did not move.

## Not done / limits

- **Colosseum bank NOT regenerated: 21 Colosseum unit tests stay red until
  it is.** The new moves now reach Colosseum fighters' movesets, so the sim
  fingerprint moved from `4caea36c` to `d2420d4e` (intended). Both pins are
  updated (`colosseum-bank.spec.ts` SIM_VERSION, the consumables
  determinism hash `3a69e10e`), but `pnpm sim:colosseum bank --shards 3`
  (about 25 minutes, per doc 64) was cut off by this job's time limit.
  Next step: run it, delete `public/colosseum/bank.v4caea36c.json`, commit
  the new `bank.vd2420d4e.json`, and add the doc 64 §11.6 fingerprint line.
  Failing now, all for want of the bank: `colosseum-bank.spec` (4),
  `colosseum-run.service.spec` (10), `colosseum-hud-run.component.spec` (7).
  The rest of the full unit suite passed (26,157 tests).

- Trick Room and Haze use `getAllCombatants` / room range, which leave out a
  teammate's mirror (same as Perish Song). Roar and Spite refuse a mirror.
- The Colosseum pit has no floor conditions (it has no weather moves either).
- es/ja: English only (owner rule). `log-i18n.spec` and `status-name.spec`
  list the new keys in `AWAITING_TRANSLATION`.
- Floor conditions have log lines but no HUD chip.

## Outside the stated touches

`public/i18n/en.json` (dungeon.log.*, dungeon.status.name.*,
story.status.state.*, dungeon.hud.moves.locked*, dungeon.hud.move.locked),
`i18n/translation-state.json` (regenerated), `shared/lib/pokemon-data`
(`pmd-damage.ts`, `pmd-types.ts`, `pmd-move-overrides.ts` ranges for
Imprison, Roar, Whirlwind), `shared/config/balance.config.ts`,
`shared/types/status.ts`, `src/app/i18n-keys.spec.ts`, the wiki's Taunt
sentence, `docs/design/30-pmd-feature-gaps.md`.
