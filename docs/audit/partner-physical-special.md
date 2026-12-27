# Physical and special partners in a team of three (2026-12-24)

A player wrote on Discord on 2026-12-24 that the partner AI "doesn't know
when to attack exactly and is fine getting sniped from afar". The owner's
answer the same day was to study it first: play matched physical and special
partners in teams of three, count what each one does, then propose at most
three changes with numbers. He approved the first two the same day, and they
are built: §6 says how, and what they measure in the game. §1 to §5 are the
study as he read it, so "today" there is the game before both.

Measured on `1b8ff0338`, after the move ranges of #7785. Paths are under
`src/app/` unless they say otherwise.

## 1. The answer

1. **Physical or special makes no difference by itself.** Two moves that
   differ only in category play the same fight, hit for hit. What differs is
   reach, and only some special moves have it: at level 20, 39% of the species
   with better Sp. Atk know a line move by default, and 18% of those with
   better Attack.
2. **Today that reach is worth almost nothing.** A partner with a ten-tile
   line deals 19.5% of the team's damage, and one that must stand next to its
   foe deals 19.1%. An even share would be 33%.
3. **Two things waste it.** With a foe in sight, the line partner spends 29%
   of its turns with only a teammate in the way, and 13% with a foe in reach
   that "Let's go together" tells it to leave alone. In a corridor neither
   kind of partner ever attacks.
4. **Being shot from afar is real but small.** 8% of the HP the team loses
   comes from more than a tile away. It is 25% when the leader stands still
   in a room, which is where a player would notice it.

The proposals are in §5: let Gap Prober cover line moves, and let a partner
shoot while the leader stands still. A third, walking up to a foe that shoots,
is measured there and not recommended.

## 2. How it was measured

`pnpm sim:team-of-three` (`src/testing/partner-sim/team-of-three.ts`) is the
partner fight sim with a second partner. It runs the shipped `EnemyAI`,
`CombatResolver` and `StatusEngine`, and the foes choose moves with the wild
draw they use on a real floor.

- **The team** is three level 20 Mew, whose base stats are all 100. The leader
  is a script with a physical move. Each partner has one move, and all three
  moves are Psychic, 80 power, 100 accuracy:

  | Partner | Move | Attacks with | Reach |
  |---|---|---|---|
  | physical | Psyblade | Attack | the tile in front |
  | special, front | Expanding Force | Sp. Atk | the tile in front |
  | special, line | Hyperspace Hole | Sp. Atk | ten tiles |

- **The foes** are level 26 Spinda (Defense and Sp. Def both 60), so one takes
  about three or four hits. A melee foe has Vise Grip, a sniper has Shock
  Wave (a ten-tile line).
- **Seven places**: a corridor with melee foes, a corridor with snipers, a
  corridor mouth, and an open room four ways (melee foes; snipers with a
  leader who fights, who stands, or who walks across).
- **100 seeds** for each place and team. In the rooms and at the corridor
  mouth the seed also places the foes, in the same spots for every team and
  rule, so each rule is compared with today seed by seed. "±" is one standard
  error of that difference.

"HP lost" is in bodies: 1.00 is one team member's whole HP bar.

### What it leaves out

Read the numbers as a comparison between rules, not as a forecast for a real
floor. There are no levels gained, items, speed differences or weather. Moves
cost no PP, so a rule that shoots more looks a little better than it is. The
leader is a simple script; a real player steps aside, swaps places and uses
items. Only one matchup was played.

## 3. What happens today

Under the default order, "Let's go together". Both partners are the same kind.

| Partner | Share of team damage | Attacked | Blocked by a teammate | Told to leave it alone | Walked | Stood | No foe to fight | HP lost at range before its first hit |
|---|---|---|---|---|---|---|---|---|
| physical | 19.1% | 19.4% | 18.7% | 2.0% | 15.9% | 1.9% | 42.0% | 0.7% |
| special, front | 19.1% | 19.4% | 18.7% | 2.0% | 15.9% | 1.9% | 42.0% | 0.7% |
| special, line | 19.5% | 20.3% | 29.1% | 13.3% | 5.3% | 0.4% | 31.7% | 0.7% |

The six middle columns are shares of the partner's turns with a foe in sight.
"No foe to fight" means that no foe stood beside it or the leader, and that
its move reached none. With one partner of each kind the numbers are the same
within a point.

- **Corridors.** Both partners deal 0% in both corridors. The leader is in
  front, melee cannot get past him, and a line stops at the first body.
- **Never landing a hit.** 37% of partners end the fight without one. That is
  every partner in the corridors, a quarter at the corridor mouth, and about
  one in eight in an open room where the leader fights.
- **Snipers.** The team loses 1.04 bodies a fight, 0.08 of it at range and
  0.04 of that before anyone on the team has landed a hit. With the leader
  standing in a room it loses 0.93, with 0.23 at range and 0.11 before the
  first hit.

So the player is right that partners stand and take it. The cause is the
order: under "Let's go together" a partner fights only a foe beside itself or
the leader (owner, 2026-12-04, #5608).

"Go after foes" already changes that. With both partners on that order their
combined share of the damage goes up by 12 points. Two line partners cost the
team 0.22 bodies less, and two physical ones cost it the same as before.

## 4. The rules tried

The change against today, averaged over the seven places. Damage share is
both partners' together, in points. Less HP lost is better.

| Rule | Two line partners: share | HP lost | Two physical: share | HP lost | One of each: share | HP lost |
|---|---|---|---|---|---|---|
| Gap Prober on line moves | +17.7 ± 0.7 | −0.32 ± 0.01 | 0 | 0 | +9.2 ± 0.4 | −0.14 ± 0.01 |
| Shoot while the leader stands | +4.9 ± 0.4 | −0.11 ± 0.01 | 0 | 0 | +2.7 ± 0.2 | −0.07 ± 0.01 |
| Both of these | +23.6 ± 0.6 | −0.44 ± 0.01 | 0 | 0 | +12.4 ± 0.4 | −0.23 ± 0.01 |
| Shoot back only at a foe that shot first | +1.0 ± 0.2 | −0.03 ± 0.01 | 0 | 0 | +0.7 ± 0.1 | −0.02 ± 0.00 |
| Close in on a foe that shot first | +3.4 ± 0.4 | −0.04 ± 0.01 | +4.1 ± 0.5 | +0.01 ± 0.01 | +3.9 ± 0.3 | −0.01 ± 0.00 |
| Partners trade places | 0 | 0 | 0 | 0 | 0 | 0 |
| Lines reach 4 tiles, for everyone | +0.2 ± 0.1 | −0.01 ± 0.00 | +0.1 ± 0.1 | −0.01 ± 0.00 | +0.1 ± 0.1 | −0.01 ± 0.00 |

## 5. Proposals

### 5.1 Gap Prober also covers line moves (recommended)

A line move used by a Pokémon with Gap Prober passes its teammates and hits
the foe behind them. This was the largest gain. In the corridors two line
partners go from 0% to 40% of the damage, and the team loses about a third
less HP.

**Checked against Explorers of Sky.** The strike does this there:

- `ov29_023230FC` (`asm/overlay_29_02322DDC.s` [D]) flies a move's projectile.
  At a tile with a Pokémon on it, it asks for IQ skill `0x2E`, which is
  `IQ_GAP_PROBER` (`include/enums.h`), or for Slip Scarf's effect. With either,
  a teammate's tile is passed.
- `GetMoveRangeDistance` (`asm/overlay_29_0232145C.s`) sends three kinds of
  move there: the ten-tile lines, and the one-tile and two-tile moves that cut
  corners. A plain two-tile dash is not one of them.

**The AI half is not from Explorers of Sky.** Its partners do not aim through
a teammate. `IsTargetInRange` (`src/dungeon_ai_attack.c`) stops at the first
Pokémon in the way when the user has Course Checker, and never asks about Gap
Prober. Every IQ group has Course Checker from the start. Our partners aim with the
same reach the strike has, so they would use the skill without being told to.
The gain above needs that, so it is part of the question.

**Who gets it.** Gap Prober needs 170 IQ and group B, D, F or J, which is
about half of all species (511 of 1,025). The numbers above are for partners
that have it. The leader would have it too.

**What it takes.** Slip Scarf already does this for the ten-tile lines
(`allyPassThrough` in `range-resolver.ts`), so it is one more condition there.
The skill's description, "Items it throws fly past teammates to reach the foe
behind them.", would need a new wording from the owner.

### 5.2 A partner shoots while the leader stands still (recommended)

Under "Let's go together", on a round the leader did not step, a partner with
no foe to fight beside it or the leader uses a move that already reaches a foe
from its own tile. It takes no step for it.

With the leader standing in a room, two line partners deal 21 points more and
the team loses 0.49 of a body less, out of 0.90. This is the player's case.
Shooting back only at a foe that shot first gets about a third of that HP
(0.16).

**It loosens a decision.** On 2026-12-04 the owner had these partners leave
far foes alone, because one stayed behind to fight while the leader walked
off. This rule never applies on a round the leader walks. The partner will
spend more PP and will start fights with foes that had not come closer yet.

### 5.3 A partner closes in on a foe that shoots (not recommended as the default)

This is the only rule of the three that helps physical partners. A partner
that sees a foe that has hit the team from range walks up to it, while it is
less than four tiles from the leader.

With the leader standing in a room, two physical partners deal 24 points more
and the fight ends 1.3 rounds sooner. The team does not lose less HP for it
(+0.06 ± 0.04), and more of them faint (+0.07 ± 0.03 a fight). "Go after
foes" gives the player the same behavior and more damage today.

### Not proposed

- **Trading places.** The rule was: trade when a fellow partner is in the way
  and both would then have something to hit. It never applied in 2,800 fights,
  because the one who moves back is then the one who is blocked. With Gap
  Prober it applied 3 times. In a corridor the leader is the one in the way,
  and he already trades places by walking.
- **Line range 4** (the_pelipper_from_pmd's suggestion). It cuts damage at
  range from 0.08 to 0.07 bodies and leaves the total within 0.01. It would
  also shorten every line move the player has.

## 6. As built (2026-12-24)

The owner approved §5.1 and §5.2 and left §5.3 out.

- **Gap Prober on line moves.** `RangeResolver` lets the line of a Pokémon
  with the skill pass its teammates, on the condition Slip Scarf already had,
  so a confused shot passes them too. The leader, partners and other players'
  Pokémon all get it, and partners aim by it.
- **The shot while the leader stands.** `EnemyAI.standingShot`, on "Let's go
  together" only. Whether he walked comes from `TurnEngine.leaderWalked`,
  which also answers on a co-op floor, where the partners' turn comes on the
  shared round after his step.

**Behavior (decided)**, where the approved text did not say:

- A wild Pokémon asleep since the floor began is not shot at. The team may
  walk past it, and a shot would wake it. One put to sleep by a move is.
- A foe beside the partner or the leader still comes first, even when a
  teammate is in the way of it. The trial in §4 shot at another foe then,
  which is why it reads slightly higher than the game does.
- Status moves that reach join the choice, as for any shot at range.
- A mission escort shoots like a partner. In co-op, one that follows a
  teammate does not, because that player's steps are not reported to it.

**Measured** against the game before both, on the same seeds. Damage share is
both partners' together, in points.

| | Two line partners: share | HP lost | One of each: share | HP lost |
|---|---|---|---|---|
| Partners without Gap Prober | +4.4 ± 0.4 | −0.08 ± 0.01 | +2.5 ± 0.2 | −0.05 ± 0.00 |
| Partners with it | +22.1 ± 0.6 | −0.41 ± 0.01 | +11.7 ± 0.4 | −0.20 ± 0.01 |
| Leader stands in a room, without it | +21.7 ± 1.2 | −0.47 ± 0.03 | +12.2 ± 0.9 | −0.31 ± 0.03 |

Two physical partners play exactly as before. Neither rule moves a combat
golden or the Colosseum bank.

`pnpm sim:team-of-three` now plays the game with the second rule, so its
`shipped` is no longer §3's table, and `shoot-standing` is gone from its list.

## Sources

- [D] pret/pmd-sky decompilation, commit
  `0952645cc9ef21b19945f9c1fd36499704dabd81`:
  - [`asm/overlay_29_02322DDC.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_02322DDC.s):
    `ov29_023230FC` (the skill at L686).
  - [`asm/overlay_29_0232145C.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_0232145C.s):
    `GetMoveRangeDistance` (L1088) and its call (L1246), the projectile's call
    (L1678).
  - [`src/dungeon_ai_attack.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/dungeon_ai_attack.c):
    `IsTargetInRange` (L1016).
- The tables: `pnpm sim:team-of-three`, then again with `TEAM_SIM_RULE` set to
  each of the others in `RULES`. Reports land in
  `node_modules/.cache/partner-sim/`, with every place in its own row.

## Open items

- none (§5.1 and §5.2 are built, §6)
- none (§5.3, closing in on a foe that shoots, was left out by the owner on
  2026-12-24)
