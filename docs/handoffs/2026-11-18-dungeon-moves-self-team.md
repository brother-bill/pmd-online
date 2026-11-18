# Dungeon moves 1/2: the self and team status moves (2026-11-18)

**Counts:** 139 → 99 withheld. Status moves that work: 129 → 169 of 268.
The wiki reads both numbers from `isMoveImplemented`, so the moves section and
the gaps ledger moved on their own.

## The withheld list, grouped (the ticket's first step)

Printed from `pmdGenerations` × `isMoveImplemented` before any change, by
Showdown target: normal 51, self 44, all 18, allySide 10, foeSide 4,
allyTeam 2, adjacentFoe 2, adjacentAlly 2, allAdjacentFoes 2, allies 2,
adjacentAllyOrSelf 1, any 1. This ticket took self, allyTeam, allySide,
adjacentAlly, allies, adjacentAllyOrSelf and any, plus Lock-On and Mind Reader:
the dex calls those two `normal`, but Explorers casts them on the user. The
foe-facing `normal`, `all` and `foeSide` rows are the second half's.

EoS values come from Bulbapedia's "Pokémon Mystery Dungeon series" sections.
Its HTML pages answer 403, so they were read through its MediaWiki API.

## What landed, by shared mechanic

| Mechanic | Moves | Where |
|---|---|---|
| New self/team states (7 `StatusType` rows, all `beneficial`) | Endure → Enduring (4-5 turns, a lethal hit leaves 1 HP); Focus Energy, Laser Focus → Focus Energy (3-6, every landed move crits); Aqua Ring (9-16, 8 HP every 4 turns); Wish (11-12, natural recovery 3.3% max HP a turn); Lock-On, Mind Reader → Sure Shot (11-12, no accuracy roll); Lucky Chant (8-15, no crits land); Follow Me, Rage Powder → Decoy (21-50, enemies in sight go for it first) | `status-engine.ts` rows + `REGEN_TABLE`, `combat-resolver.ts` crit/accuracy/Sturdy sites, `EnemyAI.findTarget`, `TurnEngine.applyNaturalRegen` |
| Hidden stat boosts (`MOVE_BOOSTS`) | Stockpile (+1 Def/SpD per stock), Tailwind, Helping Hand, Take Heart, Gear Up and Magnetic Flux (Plus/Minus only) | `applySelfAndTeamEffect` |
| Named stage moves | Acupressure (one open stat +2, a `pick`), Power Trick (Atk/Def stages swap), Belly Drum (Atk to 20, Belly to 1; a body with no Belly pays half its HP) | same |
| Team cures (`TEAM_CURE_MOVES`, `StatusEngine.cureAfflictions`) | Refresh, Heal Bell, Aromatherapy, Take Heart, Jungle Healing, Lunar Blessing | afflictions only; boons stay |
| Heals (`MOVE_HEALS`) | Moonlight, Morning Sun, Synthesis (EoS fixed HP by weather, `BALANCE.weatherHealHp`), Swallow (20/40/80 by stocks), Heal Pulse (25%), Floral Healing, Jungle Healing, Lunar Blessing, Shore Up | Moonlight/Morning Sun reach the floor-wide team (`RangeResolver`, `floor` + `party`) |
| Reused machinery | Obstruct, Silk Trap, Burning Bulwark, Max Guard → Protect; Aurora Veil → Reflect + Light Screen in Hail/Snow; Shed Tail → Substitute's decoy for half HP; Grudge → the Grudge Trap's flag; Teleport → `warpEntity`; Healing Wish (teammates full + cured, user to 1 HP) | |
| Withheld, with a reason (`WITHHELD_MOVE_REASONS`) | side guards, move-callers, reflectors, type changes, Baton Pass, Ally Switch, After You, Revival Blessing, Lunar Dance, Stuff Cheeks, Recycle, Tidy Up, Dragon Cheer, Splash, Happy Hour, Celebrate, plus Destiny Bond and Imprison (foe-facing in EoS) | `move-support.spec.ts` fails on any self/team move withheld without one |

## Every execution path

- **Local resolution and the floor host's copy:** the per-target path writes
  `boostDeltas`, `statusApplied`, `healed`, and a new `cured` on `CombatResult`.
  `replicatedHitsFromResults` carries `cured` (the wire field already existed
  for thrown cures). `applyReplicatedHit` applies it on the owner's body.
- **A teammate's strike resolved by the floor host** (`resolvePartyStrike`):
  `PeerSelfEffect` gains `cured`, `belly`, `grudge` and `warp`. The host
  records them, never applying the owner-only parts (it does not move the
  mirror, and it puts the mirror's grudge flag back). `applyOwnStrikeSelf`
  applies them. `CombatSheet.belly` carries the team Belly for Belly Drum's
  check. `parse.ts` validates all of them. Its `boosts` bound went from ±12 to
  ±20, because Belly Drum and Power Trick can move a whole stage table in one hit.
- **Enemy AI:** a scoring row for each new state, and Endure, Focus Energy,
  Aqua Ring, Wish, Sure Shot and Decoy in `SELF_SETUP_MOVES`. That table now
  also feeds the melee picker's `selfState`, so Endure is weighed with a foe
  adjacent. Team cures and heals are scored by who they reach. Healing Wish
  is declined, and Aurora Veil outside Hail/Snow too.

## Behaviour (decided)

- Laser Focus and Rage Powder are the EoS states of Focus Energy and Follow Me
  (Rescue Team DX and Gates to Infinity made them those). Rage Powder keeps
  Follow Me's 21-50 turns, not Gates' 6.
- Endure keeps this engine's self-move rule: a self-cast never rolls
  accuracy. EoS gives Endure 75%.
- Aurora Veil uses the screens' own durations, not Rescue Team DX's 21.
- Wish raises the rate only, so natural recovery's pauses (empty Belly,
  poison, weather) still hold.
- Belly Drum on a body with no Belly (a wild Pokémon, an escort): the
  mainline price of half its max HP.
- Floor-wide `party` range: Milk Drink shares Moonlight's canon range, so it
  now heals the team on the floor too, which is EoS's range for it.
- **Colosseum bank regenerated, intended:** probe 3's Machop carries Focus
  Energy, which used to do nothing. The sim fingerprint therefore moved, and
  the bank was rebuilt with `pnpm sim:colosseum bank --shards 3` (see the commit).
  The combat-replay goldens did not move.

## Outside the stated touches, and why

- `public/i18n/en.json`: English only, under `dungeon.log.*`,
  `dungeon.status.name.*` (the ticket's "status name") and
  `story.status.state.*`. The Status panel's description of each state is
  required by `i18n-keys.spec`'s `STATUS_TYPES` family. `i18n/translation-state.json`
  was regenerated by `pnpm run i18n:state`.
- **No es/ja (owner rule).** `log-i18n.spec`, `status-name.spec` and the wiki's
  "log is translated" spec assert all three packs. Each now carries an
  enumerated `AWAITING_TRANSLATION` list of exactly the new keys, with a test
  that fails once a listed key is translated. The wiki sentence now says the
  newest lines read in English until translated. Drop the lists and the
  caveat when the translation pass lands.
- `src/app/i18n-keys.spec.ts` (the `members<StatusType>()` list, which `tsc`
  requires), `features/multiplayer/lib/{protocol,parse}.ts`,
  `features/colosseum/lib/colosseum-sim.spec.ts` (a movement test's fixture
  lost its Focus Energy), the colosseum bank and its pinned hashes, and
  `docs/design/30-pmd-feature-gaps.md` (one row).

## Not done

- The non-host-combat friendly path (`reportPeerFriendlyFire`) still carries
  only damage and status to a peer, as it did for Agility. A heal or cure from
  that path on a peer's mirror stays local. Host-combat floors carry all of it.
- Moonlight's floor-wide reach uses `getAllCombatants`, which leaves out peer
  mirrors, the same as Perish Song.
