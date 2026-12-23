# 87. Move ranks: subtle, shared move growth (Rescue Team DX style)

<!-- doc-followups-baseline: 2 -->

**Design, approved by the owner 2026-12-12; phase 2 filed** (fleet jobs
9100 and 9121, 2026-12-10 to 12, epic #84). The request came from phearow on Discord
(`#feedback`, thread 1580047908860989592). The owner's reply the same day:
"Move ranks would be nice if we can get it right and balanced (some moves if
at 100% accuracy might be too strong, should be subtle buffs, not sure how
Rescue Team DX does it)."

This is phase 1: research how Rescue Team DX does it, then propose a subtle
version. **Owner decision (2026-12-12):** "Approved: the §3 table (+10%
power, accuracy +4 only for 70–95 moves and never above 95, +2 PP at rank
5)." The owner added one requirement: the move list must show each move's
rank progress as an exp bar, or a UI just as visible, not only a number
(§7). Phase 2 (§8) is filed as tickets with that in its brief. Choices this run made on its own
are marked **Behavior (decided)**. They are all reversible, and §9 lists the
alternatives.

## 1. How Rescue Team DX does it

Rescue Team DX (2020) calls it **Move Growth**. The sources are community
wikis and guides, cited in §10. No source gives DX's per-level table, so
the numbers below are as solid as those sources and no more.

- **What grows:** a move's Power, Accuracy and PP, all three.
- **How:** by using the move. A use earns move experience once, and only
  when it dealt damage. A multi-hit move earns once per use, and a move used
  twice in a turn (Speed, an ability) also earns once. A small gauge beside
  the move fills, and its level is shown as a Roman numeral.
- **Shared:** growth belongs to the MOVE, not the Pokémon. Every team member
  who knows it, now or later (a new recruit, a relearn), uses it at the
  team's level. phearow's report matches this.
- **Excluded:** status moves can't grow (DX shows them with a silver star).
  One-hit KOs grow, but their accuracy stops at about half the bar.
- **Caps are per move**, shared with the drinks below. Many ranged attacks
  stop at about half the power bar while many contact moves reach the top.
  PP stops at 30, 40 or 99; a move that starts at 15 PP or less usually
  stops at 30. Accuracy goes almost to the top of the bar for most moves.
- **Faster growth:** the Makuhita Dojo (a Dojo Ticket), power-up tiles on
  the floor, the Trained status and the Moving Up rare quality.
- **Items:** the Power, Accuracy and PP-Up drinks raise the same three
  numbers permanently, under the same caps.
- **Level-reset dungeons:** every move goes back to its base numbers.

**What we take, and what we leave.** DX lets a move go almost to sure-hit,
let PP roughly double, and let power climb a long way. The owner asked for
the opposite: subtle buffs, and no move turned into a 100% hit. So we keep
DX's shape (grow by use, shared per move, status moves excluded) and use
much smaller numbers (§3). We leave out the dojo, the tiles, the drinks and
the rare qualities. Each of those is a second way to buy the same buff, and
can be added later against the same caps.

## 2. What the game has today

Read at pmd-online `52c20b09`. Line numbers drift.

- **A move's numbers** come from `getPMDMove` (`pmd-move-adapter.ts`):
  `basePower` and `accuracy` from the dex unless an override or the EoS row
  says otherwise. `maxPp` is EoS's `pmdPp`. Doc 83 §2 owns that order.
- **PP** is per body in `PPTracker` (`turn-system/pp-tracker.ts`).
  `initEntity` already takes a `maxPpBonus`, which Multitalent fills (+5 to
  every move, `iqMultitalentBonus`). A rank adds a per-slot bonus beside it.
- **Hit chance** is `strikeHitChance` (`turn-system/strike-inputs.ts`): the
  move's accuracy times the stage multipliers and IQ terms, then `clamp01`.
  A move with dex accuracy 100 already hits every time at neutral stages,
  so raising its accuracy does nothing. `strikeIsSureHit` skips the draw
  for EoS's "always hits" moves (`accuracy: 0`).
- **Damage** is `calculatePMDDamage` (`pmd-damage.ts`). It resolves the
  power through `resolveMovePower` and hands it to `@smogon/calc`. Moves
  with a `damageRule` of `fixed`, `ohko` or `resolver` never read a power.
- **Estimates follow the hit:** the partner's move scorer reads the same
  `strike-inputs.ts` functions, so a rank that changes the hit changes the
  estimate with no extra work.
- **Multiplayer:** the floor host resolves every strike. A peer's body
  reaches it as a `CombatSheet` (`multiplayer/lib/protocol.ts`), validated
  by `parseCombatSheet` (`multiplayer/lib/parse.ts`). The sheet already
  carries `moves` and each move's `pp` (`current`, `max`). "The owner spends
  PP; the host only reads it."
- **Save:** the team-wide record is the profile (`pmdProfileSchema`, v6).
  The cloud copy is checked by `PmdProfileSchema` in
  `libs/pmd-shared/pmd-contracts/src/save-schema.ts`, a `z.object` that
  STRIPS keys it doesn't know. The whole PUT body is capped at 3 MiB
  (`SAVE_LIMITS.maxBodyBytes`); the worst honest save measured ~1.45 MB.
- **Nothing raises a move's own numbers today.** No Ginseng, no PP Up.
  `PMDMove.ginseng` exists but is always 0. The Power Drink is a stat stage.

## 3. The numbers (approved by the owner 2026-12-12)

A move has a **rank from 1 to 5**. Rank 1 is today's move, unchanged. The
team earns **rank points** for each move by using it, and the rank follows
from the points:

| Rank | Points to reach it | Power | Accuracy (eligible moves only) | Max PP |
|---|---|---|---|---|
| 1 | 0 | base | base | base |
| 2 | 15 | +2.5% | +1 | base |
| 3 | 50 | +5% | +2 | +1 |
| 4 | 120 | +7.5% | +3 | +1 |
| 5 | 250 | **+10%** | **+4, never above 95** | **+2** |

Every value is a total, not added on top of the previous rank. All of them go
in `BALANCE.moveRanks` (`balance.config.ts`), so changing one later means
changing one number.

### 3.1 Power: +2.5% a rank, +10% at most

- The rank scales the move's resolved power, rounded to the nearest whole
  number, before the calc sees it. Tackle 40 → 41, 42, 43, 44.
  Thunderbolt 90 → 92, 95, 97, 99. Hydro Pump 110 → 113, 116, 118, 121.
- Variable-power moves (Flail, Low Kick, Trump Card, Eruption…) scale the
  power their rule gives for this use. A multi-hit move scales each hit, so
  Fury Attack 15 → 15, 16, 16, 17.
- Seven moves get their power from `@smogon/calc` by name and never read
  the move's base power: Stored Power, Power Trip, Dragon Energy, Tera
  Blast, Triple Axel, Triple Kick and Water Shuriken (`CALC_OWN_POWER` in
  `pmd-damage.ts`). For them the rank is the same step applied as a factor
  on the damage (×1.1 at rank 5), named `move-rank` in the damage trace.
  **Behavior (decided)** by MR-3. A spec sweeps every rankable move, so a
  new one of these fails until it is listed.
- **Why +10% and not more.** For scale, a type advantage in a dungeon is
  ×1.4 (`PMD_SUPER_EFFECTIVE`), STAB ×1.5, and one Multitalent IQ skill
  is +5 PP on every move. A
  fully ranked move is about a quarter of a type advantage. That is felt
  over a run, but it never decides a single fight.

### 3.2 Accuracy: +1 a rank, +4 at most, never above 95

This is the owner's worry, so it is the narrowest of the three:

- **Only moves whose accuracy is 70 to 95 get it.** About 96 of the 295
  damaging moves in the EoS table do: Stone Edge 80 → 84, Fire Blast
  85 → 89, Thunder and Blizzard 70 → 74, Fury Attack 85 → 89.
- **Never above 95.** A rank can't turn a missable move into a sure hit,
  and it never reaches 100.
- **100% moves gain no accuracy.** They already hit at neutral stages, and
  the owner's concern was exactly a strong move becoming one of these.
- **Moves below 70 gain no accuracy.** Zap Cannon and Dynamic Punch (50)
  carry a sure paralysis or confusion, so their misses are their balance.
  They still rank for power and PP.
- **A move whose rider always lands** (a secondary chance of 100) gains no
  accuracy either, at any base accuracy. This rule is what catches Zap
  Cannon, Dynamic Punch and Inferno if a later override raises their
  accuracy into 70–95.
- Only the move's own accuracy number moves. Stages, weather (Thunder in
  rain), No Guard and the IQ skills apply after it, exactly as today.

### 3.3 Max PP: +1 at rank 3, +2 at rank 5

A flat +1 and +2, not a percentage, so the strong low-PP moves don't gain
the most. Focus Blast 6 → 8 and Tackle 30 → 32. That is less than half of
Multitalent's +5, and the two stack.

### 3.4 Earning points

- **1 point per use that dealt damage to a foe.** Earned once per use,
  however many targets or hits (as in DX). A miss, a heal, damage only to
  allies, or a use that was blocked (Protect, an immunity) earns nothing.
- **At most 10 points per move per floor**, so standing next to something
  that won't go down (a Substitute, a decoy, a high-Defense wall) can't
  farm a rank.
- **Points stop at 250**, rank 5's threshold, so the stored number stays
  small.
- **What counts as a use** (**Behavior (decided)** by MR-4): a cast
  whose strike took HP off a body of the other side, credited once per use
  at the strike that first did. A weather double strike (Chlorophyll,
  Swift Swim) repeats the same use and earns nothing more; each move of a
  linked chain is its own use. Only a body carrying the team's ranks earns:
  the leader and the player's own roster partners (`earnsMoveRank` in
  `turn-engine.ts`). The per-floor count starts over on each floor walked
  onto, not on a leader switch, which rebuilds the same floor.
- **Pace:** a team's main attack used about four times a floor reaches
  rank 3 in about one 12-floor run and rank 5 in five or six such runs. A
  move used
  now and then takes many more. If the owner wants it slower, doubling the
  four thresholds is the one knob (§9).

### 3.5 Which moves rank at all

A move ranks when its damage reads a power number. That is derived from
data the game already has, not a hand list:

- **Excluded: status moves** (category Status after overrides, so Beat Up
  and Fling, which EoS calls "Other", are out too).
- **Excluded: fixed damage** (`damageRule: 'fixed'`): Sonic Boom, Dragon
  Rage, Seismic Toss, Night Shade, Psywave, Super Fang, Nature's Madness,
  Ruination, Guardian of Alola, Endeavor, Final Gambit, Explosion,
  Self-Destruct, Misty Explosion. A power bump would do nothing for them,
  and an accuracy or PP bump would be the whole buff on moves that ignore
  the defender's bulk. The owner named Seismic Toss and Night Shade.
- **Excluded: one-hit KOs** (`ohko`): Fissure, Guillotine, Sheer Cold,
  Horn Drill. DX grows their accuracy; we don't touch it.
- **Excluded: the counter family** (`resolver`): Counter, Mirror Coat,
  Metal Burst, Bide, Comeuppance, Payback, Revenge, Avalanche.
- **Excluded: moves that deal a number of their own** (`magnitude`, `iq`):
  Magnitude (its level table), Return and Frustration (their IQ tiers).
  They resolve to a damage number, not a power, so a rank would add only
  PP to a move that ignores the defender's bulk: the fixed family's reason.
  **Behavior (decided)** by MR-3, which found them while sweeping every
  rankable move through the damage path.
- **Not moves:** the regular attack, Struggle, a thrown item or an orb.
- An excluded move shows no rank and earns nothing. The move list marks it
  in words ("Doesn't rank"), not by a missing icon alone.

## 4. Who a rank applies to

**Behavior (decided)** for each row; §9 has the alternatives.

| Body or mode | Rank used | Earns points |
|---|---|---|
| Any roster Pokémon on the player's team in a dungeon | the team's rank | yes |
| A story guest or a mission escort walking with the team | rank 1 | no |
| Wild Pokémon, bosses, shopkeepers, decoys | rank 1 | no |
| A move called by another (Metronome, Assist, Sleep Talk, Copycat, Mirror Move, Me First) | rank 1 | no |
| A linked move (doc 30 §1.6) | each move its own rank | each its own point |
| A co-op party member | their own team's ranks (§6) | into their own save |
| A dojo spar (doc 62), the Colosseum (doc 64), any player-vs-player bout | rank 1 | no |
| The Pit and level-capped first clears | the team's rank | yes |

- **PvP and the Colosseum use rank 1.** A spar is about the two teams on
  the mat, and the dojo seal (doc 62) attests the Pokémon, not the save
  behind it. The Colosseum's sim (`colosseum-sim.ts`) reuses
  `CombatResolver` but builds its own fighters, which carry no ranks, so
  it reads rank 1 and its banked golden stays identical.
- **The Pit and capped first clears keep ranks.** DX's level-reset dungeons
  drop growth, but our level cap is about the Pokémon's level, and a +10%
  ceiling doesn't break a cap's tuning.
- **A rank-up takes effect at once.** The move's power and accuracy change
  on its next use. Its max PP rises, and its current PP rises by the same
  amount, so a rank-up never feels like losing PP. The log says
  "Thunderbolt is now Rank 3!" (a `dungeon.log.*` key with the move name
  as a param, doc 30 §1.7).
- **Forgetting a move keeps its rank.** It is the team's, so a relearn, a
  TM or a new recruit who knows it gets it back at once (as in DX).

## 5. Save cost

**Behavior (decided):** one new optional field on the profile,
`moveRanks: Record<moveId, points>`. Only points are stored, and the rank is
computed from `BALANCE.moveRanks.thresholds`. So re-tuning the thresholds
re-ranks every save with no migration, and the record can never disagree
with itself.

- **Size:** one key per move the team has ever earned a point with,
  `"thunderbolt":250` is ~18 bytes. A typical team that has used 30–60
  moves holds 0.5–1 KB. The worst honest save, every one of the ~470 gen-9
  damaging moves at 250, is ~9 KB: under 1% of the 3 MiB body cap.
  `test/save-size.spec.ts`'s worst blob gains it so the headroom check keeps
  counting it.
- **Local:** `pmdProfileSchema` v6 → v7, with an identity migration strategy
  (absent = no points) and `pnpm run generate:save-schema-fixture`. It is a
  field, not a collection, so the RxDB collection cap (doc 74) is untouched.
- **Cloud:** `PmdProfileSchema.moveRanks` in pmd-contracts:
  `boundedRecord(z.number().int().min(0).max(250)).optional()`. The keys
  are bounded by `recordKeyMax` and `recordEntriesMax` like every other
  record. **The order matters:** today's contract strips an unknown key, so
  a client that writes `moveRanks` before api-time runs the new contract
  loses it on every cloud round trip. The contract and api-time's pin land
  first; the client writes the field only after that.
- **When it is written:** rank points gather in the run's own state and
  are folded into the profile at the moments the run already banks its
  experience (floor advance, run end). A failed run keeps the points it
  earned, as DX does. A suspended run's unbanked points ride its quicksave
  (`pmdRunState`, one optional number record), so a reload loses nothing.
  **Behavior (decided)** by MR-4: the run's points live in a
  `MoveRankLedger` on `DungeonRunService` (a fresh one each run start, none
  in a dojo bout or a spar). The bank is `persistLeader`, which a floor
  advance, a Rest, the run's end and the tutorial's return already call,
  and it hands the points over before its first await, so the quicksave
  written after it never carries them twice. An SOS freeze carries none:
  the run's end banked them first. The Pit banks too, though it writes no
  roster progress.

## 6. Multiplayer

- **Each player's ranks are their own.** A co-op party doesn't pool them:
  my Thunderbolt at rank 4 and yours at rank 1 stay that way. DX's
  "shared across the team" is about one save's team, and each player here
  brings their own.
- **The host reads the owner's ranks off the sheet.** `CombatSheet` gains
  `moveRanks?: number[]`, parallel to `moves` the way `pp` is.
  `parseCombatSheet` clamps each entry to 1..5 rather than refusing the
  sheet, so an honest body always arrives (the sheet's existing rule). The
  host applies power and accuracy from it. Max PP already rides `pp.max`,
  which the owner computes.
- **The owner earns its own points.** The host's strike outcome already
  tells the owner what its move did, so the owner adds a point when a foe
  took damage. The host never writes another player's save.
- **No new RNG draw.** A rank changes the numbers a strike reads, never when
  or how many draws are made, so a strike at rank 1 resolves exactly as
  today. `combat-replay.golden.spec.ts` stays identical because its
  fixtures carry no ranks. A ranked replay gets its own golden case.
- **Mixed builds degrade quietly.** An old peer sends no `moveRanks`, so the
  host uses rank 1 for it. A new peer under an old host gets its PP bonus
  (owner-side) but not its power or accuracy for that run. Nothing desyncs,
  because the host stays the only one resolving.
- **Bound on trust:** a peer could claim rank 5 on every move. That is the
  same trust the sheet already gives its stats and its level, at most +10%
  power and +4 accuracy, so it adds no new kind of cheat. The dojo uses
  rank 1, so the one surface with a verified seat never reads it.
- **How the sheet carries them** (**Behavior (decided)** by MR-5). The
  owner sends `moveRanks` only when a slot stands above rank 1, and the
  field is whole, like `formeSpecies`: a sheet without it is every move at
  rank 1, never "keep the mirror's". `parseCombatSheet` reads an entry that
  is not a finite number as rank 1, keeps the first four slots of a longer
  list, and drops a field that is not a list, so a rank never costs the
  strike it rides. `sealCombatSheet` drops the field, so a seat on the mat
  fights at rank 1 whatever it sends.
- **How the owner knows what to earn** (**Behavior (decided)** by MR-5). A
  linked chain's swings do not say which move each one was, so the host
  adds `foeHurtBy` to `strikeResolved`: the moves whose own swing took HP
  off an enemy-side body, once each, in cast order. It reports what
  happened and earns nothing. The owner earns one point for each listed
  move that its action cast (the move, or the chain it heads), through the
  same ledger, per-floor cap and rank-up as a strike it resolved itself,
  when the strike's log has printed. A host from before the field sends no
  list, so a teammate under it earns no points that run. A strike answered
  after the owner stopped waiting earns nothing, as it applies no self
  effects either. The host gathers the list through a swing observer, not
  a field of the resolution, so `party-strike.golden.json` is unchanged; the
  ranked script is its own fixture, `party-strike.ranked.golden.json`.

## 7. What the player sees

**Owner requirement (2026-12-12): every move list shows each move's rank
progress as an exp bar**, or a UI just as visible, in the ROW itself, not
only a number and not only in a detail box. The rest is **Behavior
(decided)**:

- Each rankable move's row carries a short rank chip, `R3`, and beside it a
  thin exp bar filled to the share of the way from this rank's threshold to
  the next (32 points is 17 of the 35 between rank 2 at 15 and rank 3 at
  50, so the bar is 49% full). At rank 5 the bar is
  full and says "Max". The bar has a visible track and fill (3:1 against
  the row, WCAG 1.4.11), and its numbers are in the row's accessible name:
  "Rank 3 of 5, 32 of 50 points". It is a `role="meter"` only where the row
  is not itself the focusable control, so a screen reader hears it once.
- The lists that carry it: the dungeon ground menu's Moves and teammate
  Moves pages, the hub Tab menu's Moves page, and the Team box's move
  list. It is one shared component, so doc 85's `app-move-row` (BM-1)
  hosts the same one when it lands, rather than a second copy.
- The dungeon's quick paths to a move carry it too (player request
  2026-12-18, owner 2026-12-19): the bottom bar's move cards, at the end of
  the type and range row (the name's row has no room to give), and the
  quick-move wheel's spokes, beside the PP. There it is
  the same component in its `compact` size: a shorter bar and no "Max" word
  (rank 5 is the chip's `R5` over a full bar). The card or spoke is the
  focused control, so its name carries the words after the PP, and its
  focus ring is the button's own.
- An excluded move shows no chip and no bar, and its detail says "Doesn't
  rank" in words.
- The detail box lists each number with its bonus, for example
  "Power 97 (+7)", "Accuracy 84 (+4)" and "PP 9 (+2)", and repeats the
  points in text ("32 / 50"). The bar is never the only carrier.
- The Team box's Info panel has no detail box (owner, 2026-12-23): the row
  says the PP and the rank, and the "i" beside it says the raised power, the
  raised accuracy and the points ("Next rank: 32 / 50"), never the PP or the
  rank again, so a rank's extra PP is read in the dungeon's lists.
- The word is "Rank", the owner's word. The team's exploration rank (doc
  04's Bronze, Silver…) is always a name, never a number, so the two don't
  read alike.
- The wiki's move pages get a "Move ranks" paragraph and the five-row table
  from `BALANCE.moveRanks`, not a copy of the numbers.
- Every string is keyed in en, es and ja.

## 8. Phase 2: the children, filed at approval

In order; each lists what it touches and what proves it.

1. **MR-1 Contracts.** `PmdProfileSchema.moveRanks` in
   `libs/pmd-shared/pmd-contracts` (`save-schema.ts`, the worst-blob
   fixture in `test/save-size.spec.ts`), then api-time's pin. Proved by the
   contracts' specs and api-time's save round trip keeping the field.
2. **MR-2 Rules (pure).** `BALANCE.moveRanks`, and
   `shared/lib/pokemon-data/move-ranks.ts`: `moveRankOf(points)`,
   `moveRanks(moveId)` (eligible, power scale, accuracy bonus, PP bonus),
   with one spec over the table and the §3.5 exclusions. No caller yet.
3. **MR-3 Combat.** `strike-inputs.ts` and `pmd-damage.ts` read the
   attacker's rank (power, accuracy), and `PPTracker.initEntity` takes a
   per-slot bonus. Rank 1 everywhere leaves the replay golden identical;
   one new golden case at rank 5.
4. **MR-4 Save and earning.** Profile v7 with its fixture, the run-state
   field, the per-floor cap, banking at floor advance and run end, the
   mid-run rank-up (PP raise, log line, three packs). Depends on 1 and 3.
5. **MR-5 Multiplayer.** `CombatSheet.moveRanks`, its `parseCombatSheet`
   clamp and specs, the host reading it, the owner earning from the
   outcome. Depends on 3.
6. **MR-6 UI.** The owner's exp bar (§7): one shared rank chip and bar
   component on every move list named in §7, the detail lines, i18n in
   en/es/ja, the wiki paragraph. Depends on 2 and 4 (it reads the
   profile's points). It does not wait for doc 85: BM-1's row hosts the
   same component when it lands.

No new e2e test: every rule here is the engine's, with a unit spec on the
same seed, and the bar is a unit spec over its fill and accessible name.
`ui-scale-probe`'s portrait phone gains one layout fact (the bar fits a
44px row) rather than a new file.

## 9. Alternatives the owner can pick instead

- **Gentler:** power +2% a rank (+8% at rank 5), accuracy +2 at rank 5
  only, PP +1 at rank 5 only.
- **Closer to DX:** power +5% a rank (+20%), accuracy up to +8 and to 95,
  PP +1 a rank (+4). Not recommended: it is the stronger version the owner
  was wary of.
- **Slower:** the same bonuses with thresholds doubled (30, 100, 240, 500).
- **No accuracy at all:** power and PP only. The simplest answer to the
  "100% too strong" worry, at the cost of ranks doing nothing for the
  accuracy-90 moves.
- **Per Pokémon, not shared:** against DX and phearow's report, and a save
  cost up to six times larger (a record per roster entry).
- **Ranks off in the Pit and capped clears too**, as DX's level-reset
  dungeons do.

## 10. Sources

- Mystery Dungeon Franchise Wiki, "Rescue Team DX: Move Growth"
  (<https://mysterydungeonwiki.com/wiki/Rescue_Team_DX:Move_Growth>): what
  grows, shared across the team, attacking moves only, status moves can't.
- GameWith, "Pokémon Mystery Dungeon DX" guide
  (<https://gamewith.net/pokemon-mystery-dungeon-dx/article/show/15681>):
  growth by use, the gauge, shared across the team, power-up tiles, the
  Makuhita Dojo.
- GameFAQs, Rescue Team DX boards (threads 78482273 and 78453656, Q&A
  540228): experience once per damaging use, multi-hit and double turns
  counting once; the per-move caps for power, PP and accuracy, and drinks
  sharing those caps. Player reports, not official.
- Game8, "Move Growth and How To Grow Moves Fast"
  (<https://game8.co/games/pokemon-mystery-dungeon-dx/archives/281762>):
  shared across the party.
- Bulbapedia, "Pokémon Mystery Dungeon: Rescue Team DX": leveling a move
  raises power, PP and accuracy, and the Moving Up rare quality.
- Counts in §3 were taken from `PMD_MOVE_DATA` and `@pkmn/dex` gen 9 at
  `52c20b09`: 295 damaging moves in the EoS table, 96 of them with accuracy
  70 to 95, 168 at 100, 24 sure-hit.

## 11. Open items

- none (built 2026-12-12 and 13, so nothing is open) MR-1 to MR-6 (§8):
  the profile's `moveRanks` field, `BALANCE.moveRanks` and the rank rules,
  combat, profile v7 and earning, co-op through `CombatSheet.moveRanks`,
  and the rank chip and exp bar on every move list with the wiki paragraph.
- none (proposed as a fleet ticket by job 10667) the one layout fact §8
  gives `ui-scale-probe`'s portrait phone: the rank bar fits a 44px move
  row. `e2e/tests/ui-scale-probe.spec.ts` has no rank assertion.
- none (owned by doc 85 §10, BM-1) `app-move-row` hosts the same rank chip
  and bar when it lands (§7).
