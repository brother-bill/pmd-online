# Special move effects and EoS parity (fleet job 2296)

PR description for the branch `fleet/job-2296`.

## What changed

Every move `pmd-move-overrides.ts` marked `damageRule: 'resolver'` used to do
a flat 3–5 (`BALANCE.unresolvedMoveDamage`) with a console warning. Each one
now does its Explorers of Sky effect (`docs/faq/movelist.txt` is the
specification), and the interim placeholder is gone: a `'resolver'` move that
reaches the damage formula is now a bug the power layer throws on, exactly
like a missing rule.

| Move(s) | Rule | Effect now |
|---|---|---|
| Sonic Boom, Dragon Rage | `fixed` | Exactly 20 and 30 (EoS). Dragon Rage was mainline's 40. |
| Seismic Toss, Night Shade | `fixed` | The user's level. |
| Psywave | `fixed` | Level x (50–150)%, one seeded draw per use (gen 4). |
| Super Fang, Nature's Madness, Ruination | `fixed` | Half the target's **real** current HP. |
| Guardian of Alola | `fixed` | Three quarters of the target's real HP. |
| Endeavor | `fixed` | Target HP minus user HP; fails when that is 0. |
| Final Gambit | `fixed` | The user's **real** HP, and the user faints when it lands. |
| Fissure, Guillotine, Horn Drill, Sheer Cold | `ohko` | The target's whole HP. Now offered by learnsets (`isMoveImplemented`). |
| Present | `present` | One gift per use: 40 / 80 / 120 power, or heals the target 25% of max HP. |
| Hidden Power | `hidden-power` | Type and power from the dungeon id (gen 4's 16 types, 30–70). |
| Natural Gift | `natural-gift` | Type and power of the held Berry (gen 4 table); a plain Normal 60 without one. |
| Counter, Mirror Coat, Metal Burst | `resolver` | Reactive **statuses** on the user (new `counter` / `mirrorCoat` / `metalBurst` StatusTypes). |
| Bide | `resolver` | A one-turn charge that stores the damage taken, then pays it back doubled. |
| Comeuppance | `resolver` | Mainline payback kept (no EoS counterpart): 1.5x the last hit, at the foe in front. |
| Beat Up | `resolver` | Summons the user's team on the floor to the tiles around it. No damage. |
| Fling | `resolver` | Throws the foe in front at the nearest other foe; both take 10. |

### Retained fixed-damage calculator rules (the review)

Before this, `sonicboom`, `finalgambit`, `seismictoss`, `dragonrage` and
`nightshade` were `'mainline'`: @smogon/calc computed them, then the PMD layer
ran its type ratio, the non-team divisor, the ±12.5% variance and the raw-stat
ratio over the result. So Sonic Boom was not 20, Dragon Rage was 40 not 30,
and Final Gambit spent the HP of a Pokémon the calc rebuilt from species and
level rather than the HP the entity really had (and the user never fainted).
All five are now `fixed`: no variance, crit, STAB, stat, burn, enemy-tuning or
screen term, and a mainline 0x match-up (Seismic Toss into a Ghost, Fissure
into a Flying-type) is still no effect. The real HP comes in through two new
`PMDDamageContext` fields, `attackerHp` / `defenderHp`, which the power layer
refuses to guess.

The four `'mainline'` rules left — Electro Ball, Heavy Slam, Heat Crash, Hard
Press — are not fixed damage and have no EoS counterpart. Hard Press already
reads the real HP *fraction*.

## Behavior (decided)

- **Counter / Mirror Coat / Metal Burst are statuses** for
  `BALANCE.counterTurns` (6, all three; EoS says only "a certain number of
  turns"). Counter returns 100% of a physical **move** (not the regular
  attack), wherever the attacker stands. Mirror Coat returns 100% of a special
  move from an **adjacent** foe ("an enemy in direct contact"). Metal Burst
  returns 50% of any adjacent hit, regular attack included. One state answers
  one hit; a hit that knocks the holder out is not returned; friendly fire is
  not answered. The mainline "2x the stored hit" Counter is gone.
- **Bide waits one turn**, not EoS's "several": it rides the engine's
  two-turn charge so the release replicates like Solar Beam's. The store lives
  in `lastDamageTaken.bide`, and crosses the wire only on the release strike's
  combat sheet (an older host's validator refuses an unknown key).
- **Comeuppance** reads the larger of the physical/special memories as "the
  last hit" — the only two the sheet carries.
- **Present heals 25%** (mainline); its odds are mainline's 40/30/10/20. It
  heals foes too.
- **Natural Gift does not use up the Berry**, and works with no Berry (Normal,
  60) — EoS's text says the type changes "based on the Berry the user is
  holding, if any", and names no consumption.
- **Hidden Power** hashes the dungeon id, so every visit and every peer agree
  with no draw. `TurnEngine.setDungeonId` is set from `run.dungeon()?.id`.
- **Fling**: nearest other foe of the user within 10 tiles, ties by id; the
  thrown one lands on the free tile beside it nearest the user. Fails with no
  second foe, and never throws a boss, a calm shopkeeper, a decoy, a Protected
  body or an anchored one (Ingrain, Suction Cups). 10 damage each is a pick
  (`BALANCE.flingDamage`).
- **Beat Up**: the leader and the party for a team member, the other wild
  Pokémon for a wild one; never a remote player's body, a decoy or a calm
  shopkeeper. Moves go through a new `placeEntity` (warp's anchors and
  announcements, shared with `warpEntity`).
- **Enemy AI**: casts Counter / Mirror Coat / Metal Burst as self-cast states
  (scored against a foe of the matching category), never casts Beat Up or
  Fling (nothing models where the bodies end up), and treats a one-hit KO as
  above every finite BP cap, so wild Pokémon only reach for one past DL 50.
- Extra Striker and the weather double-strike no longer repeat a reactive
  state's cast or Bide's wait (`strikesOnCast`).

## Remaining moves

What this PR does **not** make EoS-exact, move by move:

- **Beat Up on a shared party floor**: a party member's strike is resolved by
  the floor host, which holds none of that player's roster allies, so it
  summons nobody and fails. Solo play is unaffected. Fixing it means a
  self-effect on `PeerSelfEffect` that the owner applies to its own allies.
- **Bide**: one turn of waiting instead of "several".
- **Counter / Mirror Coat / Metal Burst**: the 6-turn duration and the
  adjacency reading of "direct contact" are picks, not EoS numbers.
- **Fling**: the 10-damage collision and the "nearest foe within 10 tiles"
  aim are picks; EoS's table lists no power.
- **Present**: the 25% heal and the 40/80/120 odds are mainline's.
- **Psywave**: gen 4's 50–150% of level; EoS's exact spread is not documented.
- **Payback**: EoS's Payback "gives the user a Counter status"; here it is still
  the mainline damaging move. It was never marked `'resolver'`.
- **Comeuppance, Final Gambit, Nature's Madness, Ruination, Guardian of
  Alola**: no EoS counterpart; mainline rules on the real bodies.
- **Electro Ball, Heavy Slam, Heat Crash, Hard Press**: no EoS counterpart;
  still `'mainline'` through the calculator.
- A reflected hit on the host (an enemy hitting a party member who wears
  Counter) changes the enemy's HP on the host like Rough Skin recoil does; it
  is not carried on that hit's `hpAfter`.

## Verification

- `pnpm run typecheck` — clean (after `pnpm run build` in
  `libs/pmd-shared/pmd-contracts/`, whose `dist` was stale in this worktree).
- `pnpm exec eslint . --no-cache` — clean (exported types in `shared/**`
  changed). `pnpm run lint` — clean.
- `pnpm run test` — 780 files, all passing, combat-replay golden unchanged.
  New: `special-move-effects.spec.ts` (every effect above), a Present
  host-strike/wire test in `variable-power-moves.spec.ts`, and the
  fixed/OHKO/variable audit in `pmd-move-power.spec.ts`.
- `pnpm run validate:story-keys` — 4088 keys, 0 warnings.
- e2e: `dungeon-run.spec.ts` and `turn-pacing-probe.spec.ts` pass (after
  `pnpm run build` in `libs/pmd-shared/pmd-capture/`). The rest of the e2e suite was not
  run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
