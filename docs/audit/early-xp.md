# Early-game XP audit (2026-12-09)

Players on the PMD Online wiki say the beginning is a grind: faint, repeat,
and it is hard to level in Tiny Woods without dying over and over. The owner
replied on 2026-12-09 that Bidoof was nerfed and the early game eased, and
that "xp will be looked at". This is the look: what a kill and a floor pay in
the first five dungeons, measured against Explorers of Sky (EoS), how many
levels a new team gains per run, and where runs end. It is a report. No code
or balance value changed with it. The options for the owner are at the end.

Measured on `main` at f3776df24. Everything after "Today" below comes from
the shipped functions or the shipped sim, not from hand arithmetic.

## Sources and method

- **Our side.** `xpYield`, `xpForLevel` and `eosKillExp`
  (`shared/lib/xp-engine/xp-engine.ts`), each floor's spawn table
  (`dungeon-spawn-tables.generated.ts`, weighted the way the spawner draws),
  floor and boss levels from `dungeonEnemyLevel` / `dungeonBossLevel`.
  Per-run numbers come from the opening sim (`src/testing/opening-sim`,
  doc 01 "Explorers of Sky parity"). Every quiz starter was run with every
  fifth partner, 3 seeds each: 333 solo runs per row and 228 party-of-two
  runs. It meets 2 foes per regular floor, the number it was calibrated with
  on 2026-12-02, unless a row says 4. A row that starts from a fixed level
  ("from Lv 8") carries the tutorial's bag, Reviver Seed included.
  The sim's leader levels were read with a throwaway probe that exposed the
  end-of-run XP, so they are fractional (7.76 is three quarters of the way
  through Lv 7). The probe was not committed.
- **EoS's side.** Per-species levels and EXP for Beach Cave, Drenched Bluff,
  Mt. Bristle, Waterfall Cave and Apple Woods come from the Mystery Dungeon
  Franchise Wiki's Explorers of Sky dungeon pages (the same wiki
  `generate-eos-exp.ts` reads). Where a page lists a level but no EXP, the
  EXP is EoS's `GetExp` over `EOS_BASE_EXP`, which reproduces Beach Cave's
  listed EXP exactly. Kills per level use `EOS_EXP_CURVE`. EoS's spawn
  weights are not published, so its species count equally.
- **Limits.** The sim models open-room fights, not corridors, traps, belly or
  a player who runs. Read it as a comparison between curves and teams, not
  as a clear rate. It does not model the half award for a foe felled by
  regular attacks alone (`BALANCE.regularOnlyExpScale`, added 2026-12-07,
  after the sim's last recheck). The "every kill at half" rows below stand in
  for a player who only uses the regular attack.

## Today, in one paragraph

A kill pays EoS's award for its species and level, times 0.4
(`BALANCE.eosExpLadderScale`), converted onto our level³ curve so that it
moves the receiver as far through its level as EoS's award would move it
through EoS's curve. Every standing team member takes the whole award, and a
fainted one takes nothing. A foe felled by regular attacks alone pays half.
Bosses pay too (EoS's paid 0). **XP survives a faint**: the roster is written
on every floor change and at the end of the run whatever the outcome
(`DungeonScene.persistLeader`). A faint costs Poké and items, not levels. The
first-clear level cap starts at recommended Lv 70 and does not touch these
dungeons.

## XP per enemy and per floor

The mean is weighted by spawn weight, with the range across the floor's
species in brackets. "Kills" is the number of kills that takes a receiver
from the start of the named level to the next one. "Per floor" is a floor's
4 starting foes (`BALANCE.maxEnemiesPerFloor`; one more arrives every 55
turns) as a share of that level. Each of our dungeons is set against the
EoS dungeon in the same place in the story.

| dungeon (floors) | foe Lv | a kill pays (Lv 5 / Lv 7 receiver) | kills, Lv 5→6 / 7→8 / 8→9 / 10→11 | per floor, at arrival Lv |
|---|---|---|---|---|
| **Tiny Woods** (3) | 1 / 2 / 2 | 15 (4-30) / 12 (3-22) | 6-7 / 15-16 / 31-34 / 50-54 | 57-67% of Lv 5 |
| EoS Beach Cave (4) | 1-2 | (12 EoS EXP) | 9 / 21 / 44 / 69 | 44% of Lv 5 |
| **Frosty Forest** (4) | 3 / 4 / 4 / 5 | 19-22 (5-39) / 14-16 (4-29) | 5 / 11-13 / 23-27 / 36-43 | 31-36% of Lv 7 |
| EoS Drenched Bluff (6) | 3-5 | (18-21 EoS EXP) | 5-6 / 13-14 / 27-30 / 42-46 | 30% of Lv 7 |
| **Mt. Thunder** (5) | 5 to 9 | 18-23 (4-43) / 13-17 (3-32) | 4-6 / 11-13 / 22-28 / 35-44 | 16% of Lv 8 |
| EoS Mt. Bristle (9) | 5-9 | (38-44 EoS EXP) | 3 / 6-7 / 13-15 / 20-23 | 29% of Lv 8 |
| **Mt. Blaze** (5) | 6 to 10 | 25-32 (6-53) / 18-23 (4-39) | 3-4 / 8-10 / 16-20 / 25-31 | 22% of Lv 9 |
| EoS Waterfall Cave (8) | 9-12 | (56-61 EoS EXP) | 2 / 5 / 9-10 / 14-16 | 40% of Lv 9 |
| **Western Cave** (5) | 7 to 11 | 31-39 (3-74) / 23-29 (2-55) | 3 / 6-8 / 13-16 / 20-25 | 17% of Lv 10 |
| EoS Apple Woods (12) | 10-15 | (66-75 EoS EXP) | 2 / 4 / 8-9 / 12-13 | 32% of Lv 10 |

A foe felled by regular attacks alone pays half of every figure above, so it
takes twice the kills.

What the table says:

1. **The opening dungeon pays more than EoS's.** Tiny Woods' pool is mostly
   species EoS never had, on derived base EXP, and a kill there is worth
   about 40 EoS EXP against Beach Cave's 12, which more than makes up the
   ×0.4. Frosty Forest matches Drenched Bluff kill for
   kill.
2. **From the third dungeon on, a kill is worth about half of EoS's.** EoS's
   foes climb about two levels a dungeon and ours one, and every award is
   ×0.4. By Mt. Thunder a level takes about twice the kills it takes in Mt.
   Bristle, and our floors are fewer (5 against 8 to 12), so a run holds
   fewer kills too.
3. **Kills per level double at Lv 7→8, double again at 8→9, and grow about
   60% at 10→11.** That is EoS's own curve, which `eosExpToGame` carries over
   by design: kills per level follow EoS's at every level. EoS's curve is
   lumpy here (99, 101, 247, 536, 538, 843, then 2,070 EXP for Lv 11→12).
   A Tiny Woods clear leaves the team at Lv 7 to 8, right on the first
   step. Repeated from there, Tiny Woods takes 15-16 kills for a level at
   Lv 7 and 31-34 at Lv 8, against 6-7 on the first run.
4. **A boss pays as much as a floor or more.** The two Bidoof pay a Lv 6
   about 71% of its level each, so they are most of a Tiny Woods run's
   XP. Articuno pays a Lv 7 37% of its level, Zapdos a Lv 8 26%, Moltres a
   Lv 9 31% and Mewtwo a Lv 10 35%. A run that faints on the boss floor
   loses all of that.

## Levels a new team reaches per run

Leader level at the end of one run, every run counted, cleared or not. Each
dungeon is started from about where the one before left the team. Our
dungeons 4 and 5 are started a level higher than that, to give their bosses
a chance.

| dungeon | starts at | solo, tutorial played | solo, tutorial skipped | party of 2 |
|---|---|---|---|---|
| Tiny Woods | new save (Lv 6.4 played, 5.0 skipped) | 7.76 (+1.3) | 7.17 (+2.2) | 7.75 (+1.3) |
| Frosty Forest | Lv 7 | 7.79 (+0.8) | 7.71 (+0.7) | 7.95 (+1.0) |
| Mt. Thunder | Lv 8 | 8.41 (+0.4) | 8.35 (+0.35) | 8.48 (+0.5) |
| Mt. Blaze | Lv 9 | 9.56 (+0.6) | 9.51 (+0.5) | 9.57 (+0.6) |
| Western Cave | Lv 10 | 10.44 (+0.4) | 10.41 (+0.4) | 10.45 (+0.45) |

EoS's team, under the same model (one clear of each, 2 kills on each
regular floor, from Lv 5, regular floors 4 / 6 / 9 / 8 / 12, EoS's bosses
paying 0): Beach Cave 5.0 → 6.0, Drenched Bluff → 7.5 (+1.5), Mt. Bristle →
9.2 (+1.7), Waterfall Cave → 10.6 (+1.4), Apple Woods → 11.6 (+1.1). At 4
kills a floor: 7.0, 8.4, 10.7, 11.8, 13.2.

The tutorial's own XP moves with the scale, so in the what-ifs below a
played tutorial starts Tiny Woods at Lv 5.7 (×0.2) or 7.6 (×1.0) instead
of 6.4.

So the first run of our game levels faster than EoS's first, but from the
second dungeon on a run is worth a half to a quarter of an EoS run in levels.
The sim's what-ifs move it like this:

| what-if (all else shipped) | Tiny Woods | Frosty Forest from 7 | Mt. Thunder from 8 | Mt. Blaze from 9 | Western Cave from 10 |
|---|---|---|---|---|---|
| shipped (×0.4, 2 foes a floor) | 7.76 | 7.79 | 8.41 | 9.56 | 10.44 |
| every kill at the regular-attack half (×0.2) | 6.92 | 7.41 | 8.20 | 9.28 | 10.22 |
| EoS's full pace (×1.0) | 8.96 | 8.64 | 9.04 | 10.26 | 11.03 |
| 4 foes met a floor (×0.4) | 8.07 | 8.24 | 8.62 | 9.86 | 10.74 |

A player who only presses the regular attack gains half as much per run, so
a Frosty Forest attempt is worth 0.4 of a level. Whether players do that is
not measured: nothing counts which attacks a kill took.

Fighting more of a floor is not a free lever either. At 4 foes a floor,
Mt. Thunder's solo runs mostly end on floors 3-5 (82% of tutorial-played
runs, against 20% at 2 foes), and Mt. Blaze's on floors 3-5 too. Hunting XP
on the floors is what fills the "faint" half of faint and repeat.

## Where teams faint

**Real data: none exists today.** Sentry gets errors only (no gameplay
events, by design for the free tier), the app sends no analytics, and the
run outcome (`LastRunOutcome`) never leaves the device. The one server-side
record of a faint is an SOS: `POST /pmd/rescues` carries the `dungeonId` and
`floor` of every faint the player chose to post. A query over api-time's
rescue jobs (count by dungeon and floor since launch) would give a real
lower bound. That is a production database read, so it is the owner's to
run or approve. It is not part of this audit.

**The sim** (share of all runs that ended on that floor; B = the boss):

| dungeon, start | condition | clear | regular floors | boss |
|---|---|---|---|---|
| Tiny Woods, new save | solo, played / skipped / party | 100% / 98% / 100% | 0% | 0-2% |
| Frosty Forest, Lv 7 | solo, played | 28% | 1% | 71% |
| | solo, skipped | 5% | 6% | 89% |
| | party of 2 | 76% | 0% | 24% |
| Mt. Thunder, Lv 8 | solo, played | 5% | 20% | 76% |
| | solo, skipped | 1% | 50% | 50% |
| | party of 2 | 30% | 4% | 65% |
| Mt. Blaze, Lv 9 | solo, played | 0% | 13% | 87% |
| | solo, skipped | 0% | 47% | 53% |
| | party of 2 | 1% | 2% | 97% |
| Western Cave, Lv 10 | solo, played | 0% | 12% | 88% |
| | solo, skipped | 0% | 34% | 67% |
| | party of 2 | 0% | 3% | 97% |

How far a team must outlevel each boss (solo played / solo skipped / party):

| boss | team Lv 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|
| Articuno Lv 7, 2.25× (Frosty Forest) | 28/5/76 | | 91/42/99 | | | | |
| Zapdos Lv 10, 2.25× (Mt. Thunder) | | 5/1/30 | 10/2/55 | 40/10/89 | 68/15/97 | | |
| Moltres Lv 11, 4.5× (Mt. Blaze) | | | 0/0/1 | 0/0/5 | 1/0/17 | 9/4/34 | |
| Mewtwo Lv 12, 4.5× (Western Cave) | | | | 0/0/0 | 0/0/1 | 11/8/4 | 14/9/46 |

(Clear rates, %. The HP multiplier is the one a leader with a partner, or
a party of two, meets.)

Tiny Woods is no longer the problem: the sim clears it 98-100% of the time,
as doc 01's recheck found. The repeat starts at Frosty Forest (a solo team
clears 28%), and from Mt. Blaze on no team in the sim clears at the level it
arrives with. Moltres and Mewtwo carry the main quest's full 4.5× wall
against a team at Lv 9-10, while `openingBossHpScale` eases only Frosty
Forest and Mt. Thunder.

Putting the two halves together gives the grind in numbers. A solo team
that reaches Mt. Thunder at about Lv 8 needs about Lv 11 for even odds on
Zapdos. At +0.3-0.4 of a level a run, that is seven or eight runs, nearly
all of them ending on the boss floor. Moltres at Lv 12 still beats 91% of
solo teams.

## Findings

1. **XP is not what kills a team in Tiny Woods.** It clears 98-100% in the
   sim and pays more per kill than Beach Cave. The players' Tiny Woods
   reports describe the build before #2381 (Bidoof Lv 8 → 6, enemy levels on
   EoS's), or they are about the repeat runs after it.
2. **A run's worth in levels falls behind EoS's from the second dungeon on**
   (+0.4-0.8 against EoS's +1.1-1.7), for three reasons that compound: the
   ×0.4 ladder scale, EoS's kills-per-level steps at Lv 7→8 and 8→9, and
   dungeons that are half EoS's length.
3. **The ×0.4 is held by a guard measured against the wrong level for the
   opening.** `progression.spec.ts` keeps a first-clear team within 3 levels
   of the next dungeon's *recommended* level (DL 3, 4, 5, 6, 7). A new save
   starts at Lv 5, already 2 over DL 1, while every boss stands at about
   DL+5. The guard measures the team against the easiest thing in a dungeon,
   not its wall, so any raise of the opening's pace fails it. ×0.6
   everywhere fails it on the opening alone (|lead| 4).
4. **Faints concentrate on the boss floors**, and from Mt. Blaze on the boss
   is out of reach at any level XP can deliver in a few runs. Moltres and
   Mewtwo have no opening ease. That is a wall, not an XP curve.
5. **The regular-attack half can quietly halve everything** for a player who
   leans on the regular attack, and nothing measures how often that happens.
6. **No telemetry says where real players faint.** SOS posts are the only
   server record, and only for players who post one.

## Options for the owner

Each option names what it changes and what the sim says it buys. They
combine.

- **A. Opening EXP pace.** Make `eosExpLadderScale` per dungeon: EoS's full
  pace (1.0) in dungeons 1-5, sliding to 0.4 by dungeon 10, and retarget the
  ±3 guard on the boss level, or leave the first five dungeons out of it.
  In the sim, Tiny Woods leaves the team at Lv 9.0 (from 7.8), a Frosty
  Forest attempt is worth +1.6 levels and its solo clear goes from 28% to
  65%, and Mt. Thunder is worth +1.0. Under the guard's own model (4 kills a
  floor, every dungeon cleared once) a team leaves dungeon 6 at Lv 14, where
  dungeon 7 recommends 9 and its boss is Lv 14, and leaves dungeon 20 at
  Lv 24.7, where dungeon 21 recommends 22 and its boss is Lv 27. Later
  dungeons are not overrun: the team stands at each boss's level, not past
  it. On its own it does not make Moltres or Mewtwo winnable.
- **B. The regular-attack half: off in the opening, or off entirely.** Up to
  twice the XP for a player who uses the regular attack, and nothing for a
  player who uses moves. Cheap, but its effect is unmeasured.
- **C. Ease Mt. Blaze's and Western Cave's bosses the way Frosty Forest and
  Mt. Thunder are eased.** That means `openingBossHpScale` 0.5 and two
  levels off (`openingBossLevelEase` 2), so Moltres stands at Lv 9 and
  Mewtwo at Lv 10, at 2.25× with a partner. It changes no XP. At the
  shipped pace, from the arrival levels above, Mt. Blaze clears 7% solo
  (from 0%) and 57% as a party (from 1%), and Western Cave 3% solo (from
  0%) and 61% as a party (from 0%). Parties get through; a solo team still
  does not.
- **D. A and C together.** The faster pace gets teams to each wall a level
  or two sooner, and C makes the walls of dungeons 4 and 5 beatable at
  those levels. Mt. Blaze from Lv 10: 45% solo, 93% as a party. Western
  Cave from Lv 11: 11% solo, 76% as a party. Mewtwo stays a solo wall even
  then (Lv 10, 2.25×, base stats 680). A further step for it alone
  (another level off, or its HP wall at 1.5×) was left to look at after D
  shipped. Doc 01 measured D as shipped: a solo team clears Western Cave
  from Lv 12 41% of the time if it played the tutorial and 16% if it
  skipped it, and Mewtwo has had no further ease since.
- **E. Change nothing in XP; measure first.** Add an anonymous run-outcome
  counter (dungeon, floor, cleared or fainted, team level) to api-time, and
  query the SOS records now. That gives real faint data, at the cost of a
  wait and a privacy review.

**Recommendation: D**, plus E's SOS query as the check afterwards. The sim
puts the repeat in two places, a run worth too few levels from Frosty Forest
on and boss walls at Mt. Blaze and Western Cave that no level a player can
reach fixes. XP alone (A) leaves the 0% walls, and the walls alone (C) leave
a run worth +0.4 of a level. B is cheap and could go with either, but
nothing tells us yet whether players lean on the regular attack.

If A is chosen, the ±3 guard has to change with it, because it fails today
on any raise of the opening's pace. That is a change to doc 02 §3's rule,
so it is part of the decision and not a detail to settle later.

## Decision (owner 2026-12-09)

The owner chose D: EoS's full EXP pace in dungeons 1-5, sliding to ×0.4 by
dungeon 10, and Moltres and Mewtwo eased the way Articuno was (two levels
off, half the HP wall, their EoS level kit). The ±3 guard became a band:
three under the next recommended level to three over the next boss. Measuring
against the boss alone failed at dungeon 15, in the main quest's own pace,
which this change does not touch. Doc 01 ("The opening's pace and walls")
has what shipped and the opening sim's before/after.

Since 2026-12-26 the full pace runs through dungeon 7, and the main games'
formula takes over at dungeon 8 in place of the slide (doc 01, "One formula
from the main games").
