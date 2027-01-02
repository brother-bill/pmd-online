# 03 — Boss Floors, Recruitment, Party & Leveling

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

**Status (2026-11-03): current.** Boss floors, recruitment, the party model and
leveling match the code. Corrected on 2026-11-03: the boss floor follows the
dungeon's authored floor count, Tiny Woods' opener is Bidoof ×2, and the list
of Act 1 guardians with their own first scenes. Which guardians a player meets
in the main story is now [doc 68](68-four-act-spine.md)'s question (four-act
spine, draft), not the dex order.

Corrected on 2026-12-03 (odds audit, #5448): the roster is capped, the
leader's faint ends the run, the XP engine's path, relearning and evolution
have shipped, and the done-list's Bidoof count.
`features/dungeon/lib/progression/odds-claims.spec.ts` holds every number
in §2, §3 and §5 to the code.

## §1 Boss floors

After the last regular floor's stairs (the count is authored per dungeon,
`floorsForDungeon` in `dungeon-registry.ts`; Tiny Woods has three), the player
enters a **fixed arena floor** (not PIGO-generated): a single large room built from the dungeon's tileset, player
spawns at the south entrance, boss at the north with a short scripted
interaction (2–4 dialogue boxes through the existing dialog service), then
combat starts on the same turn engine.

- **Dungeon 1 (Tiny Woods):** brief Bidoof interaction, then **2 Bidoof**
  spawn (the registry's swarm count, `dungeon-registry.ts`; this said four
  until 2026-11-03). Teaches multi-enemy positioning with harmless
  stats. Mt. Steel later mirrors this with Meltan ×4.
- **Legendary bosses:** single entity, `bossLevel = DL + 5`, with
  `bossHpMultiplier` (3×) and `bossDamageScalar` from `balance.config.ts`
  (doc 01). Bosses are immune to instant-fail effects (sleep capped at 1
  turn, no petrify, reduced status durations — a `isBoss` flag checked in
  the status system, doc 07).
- **Gimmick bosses** (Cosmog, Phione, Meltan, and similar stat-weak
  mythicals): scripted variation instead of a stat wall — swarms (×4),
  flee-and-chase (boss teleports across arena at HP thresholds), or
  add-waves. Defined per-entry via an optional `bossScript` field in the
  registry.
- **Cosmog and Cosmoem fight with fixed attacks** (owner 2026-12-24).
  Neither learns an attack the game plays: Cosmog has Splash (not built) and
  Teleport, Cosmoem has Teleport and Cosmic Power, and the boss AI casts none
  of them, so they only swung the Tackle fallback at a target beside them. As
  bosses (Sky Peak 7th Pass, Spacial Cliffs, and a trial of the Pit, on
  whichever floor the order of the day puts it, doc 106) they fight with `COSMOG_LINE_BOSS_KIT`: Psychic, Moonblast, Shadow
  Ball and Night Daze, all on Lunala's level-up list (`BossDef.attackKit`,
  read through `bossAttackKit`). Only Shadow Ball reaches across a room:
  Moonblast is the tile in front since 2026-12-24 (doc 83, the owner's 40
  ranges). Their levels and stats are unchanged, and
  one that joins the team keeps its own moves. `boss-level-kit.spec.ts` holds
  every story boss and Pit trial to an attack its AI uses.
- **Deoxys fights with its two strong attacks** (owner 2026-12-24: "Let it
  use its two strong attacks"). At Meteor Cave all three formes fight with
  `DEOXYS_BOSS_KIT`: Knock Off (65) and Psyshock (80). Since 2026-12-25 Knock
  Off also knocks the target's held item loose (doc 83 §3.19). A boss at that depth
  may pick nothing above 60, so it only swung the Tackle fallback. A boss
  whose row names an `attackKit` is exempt from the cap
  (`DungeonEntity.ignoresPowerCap`, set by the boss floor); the cap stands
  for every other boss. Its Pit trial keeps the guardian kit (Hyper Beam,
  Extreme Speed), and one that joins the team keeps its own moves.
  - **Only its Attack Forme is eased** (owner 2026-12-24):
    `BALANCE.attackKitDamageScale` puts ×0.69 on its hits
    (`DungeonEntity.bossDamageScale`), at Meteor Cave only. The table is the
    average share of a usual team member's max HP one landed hit takes: the
    19 quiz starters, evolved as far as level allows, at the dungeon's
    recommended level, over the attacks the AI picks and every damage roll,
    no critical hits. `boss-level-kit.spec.ts` holds the Attack Forme to 55%.

    | Boss | Average hit | Share of max HP |
    |---|---|---|
    | Rayquaza (Lv 26 against 21) | 22 | 39% |
    | Jirachi (27 against 22) | 18 | 31% |
    | Deoxys, Defense Forme (28 against 23) | 22 | 36% |
    | Deoxys, Attack Forme | 34 (49 before) | 55% (80% before) |
    | Deoxys, Speed Forme | 28 | 45% |
    | Uxie (29 against 24) | 14 | 21% |
    | Mesprit (30 against 25) | 19 | 29% |
    | Azelf (31 against 26) | 40 | 58% |
- **Which scene plays** (owner brief 2026-10-13) is a keyed table,
  `BOSS_ENCOUNTERS` in `features/dungeon/config/boss-encounters.config.ts`:
  dungeon id → `{ first, revisit }`, each an encounter script (an `intro`
  and an `outro`, both functions of the cutscene context — stage, script,
  party). A bespoke scene is a row there; `dungeon.scene.ts` never names a
  dungeon. The shared guardian template (`boss-cutscene.ts`, "You have come
  here to destroy me!" … "PREPARE TO PERISH", then the 1,000 Poké chest) is
  every guardian's `revisit`, and the `first` of any dungeon without its own
  scene. **Bidoof (Tiny Woods) keeps the template on its first battle** —
  that is the joke — with the `bidoof-savings` ripple choice in its outro,
  asked on that battle only. Articuno (a guided pass with no fight),
  Moltres (the quarrel vote, through `firstWithStory`), Mewtwo, Mew (quiz or
  fight) and Lugia have bespoke firsts (doc 15 A1-10, A1-6a, A1-7, A1-7b,
  A1-9). Mt. Thunder, Lightning Field, Deep Dark Crater and Northwind Field
  are listed with the template as their first until their own scenes land,
  and every dungeon past Surrounded Sea has no row and plays the template
  (corrected 2026-11-03).
  - *First or revisit* is decided once, at run start: a dungeon already
    cleared (`ProgressService.isCleared`) or whose first encounter is on
    record (story flag `bossFirstMet.<id>`) is a revisit. The flag is
    written when a first encounter's guardian falls, and back-filled at run
    start for a clear that predates it. A lost first battle is not a clear,
    so the retry plays the first scene again.
  - **Raids and the pit always play the template.** A raid wears its source
    dungeon's id, but it is not that dungeon's story guardian.
- **Victory:** clear cutscene → rewards (money, rank points per doc 04, first-
  clear item) → next dungeon unlocked → return to hub. **Defeat:** standard
  dungeon-fail rules (§4 collapse).
- **The scene's camera** (owner playtest 2026-10-07: "the boss is off
  screen"). While the intro or outro plays, `BossSceneCamera` frames the
  boss, its stand-ins and the party in the strip the HUD's corners and the
  story box leave clear. It zooms out on whole and half steps only as far
  as it has to, and never below `BALANCE.bossSceneCamera`'s legibility
  floor (2x, and never under 20 CSS px a tile). When even the floor cannot
  hold the cast, it pans to whoever is speaking. It eases in as the scene
  opens. When the scene ends it eases back to the leader and the dungeon's
  zoom, and only then does input open. Under Reduce motion it cuts instead
  of easing. It is per-client, and nothing about it goes on the wire.
  Under the final white the party settles into its combat slots (co-op
  warps the hero up to two tiles), and the camera frames the hero's slot
  first: the whole cast, else the boss and the hero, else the hero alone.
  It then holds that frame against the warp's own camera move until it
  eases home.
- **On a phone** (`UI_PHONE_LAYOUT_QUERY`: a screen 500 px or less on
  either side, 2026-10-13) the story box is compact. It is one line, with
  a 40px face docked on its left and the name over the text, and it is
  never more than 35% of the screen's height; a longer line scrolls. The
  dungeon HUD's corners also fold away for the scene. On a 480x320 phone
  the box and its face covered 54% of the canvas; the compact box covers 31%.
  Every phone now frames Bidoof and a solo hero together.
  `boss-scene-framing.spec.ts` stages every registry floor on six screens
  and pins what each one shows (`src/testing/goldens/boss-scene-framing.golden.json`).

## §2 Boss recruitment (a revisit, or a shiny boss)

- **First clear:** a plain boss faints and the story proceeds, with no
  offer. A boss that rolled **shiny** asks to join (owner, 2026-12-23: the
  next run rolls a new coat, so the player could not go back for it). The
  offer comes where a revisit's does, after the boss's closing scene, with
  the clear, the story beat and the first-clear rewards already given. In a
  party each member is judged on their own first clear.
- **Revisits:** beating the boss again rolls recruitment:

```
bossRecruitChance = 20%                        // base, per user spec
                  + rankRecruitBonus            // 0..+5% by team rank (doc 04)
                  + heldItemBonus               // +10% if leader holds Friend Bow
                  (cap 40%)
```

  No level bonus and no Fast Friend on the boss roll, so the best today is
  20 + 5 + 10 = **35%**; the 40% cap leaves room for a future item.
  The roll is `bossRecruitRoll`, a hash of the shared run seed, so the
  whole party draws the same number.

- **A boss that fights as a group** (`boss.count` above 1: Tiny Woods'
  Bidoof ×2, Mt. Steel's Meltan ×4) never rolls. Only its shiny members ask,
  each always, in its shiny coat, on a first clear or a revisit (owner,
  2026-12-23; until then no group boss ever asked). A plain one never asks.
  - Each member has its own coat, the roll its body is built with.
    `BossFloor.shinySlots` holds the ones that are shiny. A story crew of
    several standing in the arena is not the dungeon's boss and never asks.
  - Two shinies in one group each ask once, one after the other. In a party,
    "already has one" (below) is read before the first of them asks, so the
    first joining does not stop the second.
  - Each is marked as taken on its own (once per run, below).
- A guardian the party passes without a fight never rolls and never asks.
- A boss that rolled shiny (§1, `BALANCE.shinyBossChance`) skips the roll:
  beaten on a first clear or a revisit, it always asks to join, and joins
  shiny (owner, 2026-12-06, #5810: a boss cannot be rescued, so a failed
  roll lost the shiny for good). The coat is a hash of the shared run seed,
  so the whole party is asked. The no-fight rule above, the
  ownership rule below and the roster cap still hold.

- Owning one already (owner, 2026-12-20, #7036). This covers every
  guardian, legendary or not, a group boss's shinies too, and changes no
  reward.
  - **Solo**, a revisit boss asks even if you already have one of its
    species, in either coat.
  - **In a party** (an active session with another entrant in the run,
    `entrantPeers`, the list the boss HP scaling reads), a member who
    already has one from a boss is not asked, and the log says why (`dungeon.log.recruit.boss-owned-party`). Members without one are
    asked as before.
  - "Has one" is `SaveService.hasBossRecruit`: any roster or storage entry of
    the species marked `isBossRecruit`, raid and Pit prizes included.
  - The check comes after the shared roll, so the party line only appears
    when the boss would otherwise have asked; the roll itself stays the
    shared `bossRecruitRoll`, and only who is asked differs per client
    (`bossOfferOpen` in `recruitment.ts`). The roster-cap refusal and the
    confirm come after it.
- A recruited boss joins at `bossLevel`, usable like any roster member, and
  is marked `isBossRecruit`. The boss floor still runs on every revisit.
  It joins the team where there is an open place, and is then asked for a
  nickname (§3, "The nickname question").
- **Once per run** (owner, 2026-12-23). The parked run is kept until its
  settlement ends, because it holds the bag, so a reload while the "joined"
  box is up resumes the same boss in the same coat. The parked row therefore
  names the boss as taken (`PmdRunState.bossTakenFloor`) before the roster
  does (`BossFloor.payBossOnce`), and the resumed fight offers nothing. A
  Pit trial's prize follows the same rule, held at the register or not, and
  so does a shiny that joined on a first clear, whose resume is already a
  revisit because the clear is recorded before the offer. A declined offer
  is not a recruit and may come again on the resume. The save keeps the same
  mark apart from the row (`PmdTownRecords.bossesTaken`, `boss-taken.ts`,
  the newest 64), so a guest who gives its parked run up and follows the
  host's resume of that run is not asked twice either. The mark names the
  run by its seed and its coat salt: a seed played again is a fresh run, and
  its boss asks as ever.
  A group boss's shinies are each marked in the save by their spawn slot, so
  a reload after the first of two has joined asks for the second alone. The
  parked row holds one mark a floor and takes it with the last of them.
- **A boss that joined can be registered** (2026-12-25), and so can the shiny
  of every 100th floor of the Pit (doc 103 §4), like a wild recruit: after the
  run, or at Chansey's desk (doc 28 §3.1.17).

### The weekly raid's prize (#7153, doc 100 §4.4)

Everyone who clears the weekly raid takes their own shiny legendary home,
once per week each. There is no roll and no pick between players.

- Each entrant's own game claims for its own player when that game clears the
  raid (`BossFloor.maybeClaimRaidReward`). It reads this save's week only;
  nothing a teammate's game says changes it. api-time files one claim a week
  an account.
- A player who already has this week's is told so
  (`dungeon.log.recruit.raid-already-yours`) and gets nothing more. They can
  still go in to help a friend, and it costs the friend nothing.
- A full roster holds the prize at the Guild Register (doc 28 §4) and the
  week stays open until it is taken home. A held prize counts as this
  week's: clearing the raid again does not add a second.
- A member who stayed in town did not clear the raid and gets nothing.
- Until 2026-12-22 one member of the team was picked. The presence field that
  pick read (`rc`) is still sent, because older clients read it; this build
  does not.

## §3 Wild recruitment (regular floors)

Faithful-ish to the originals, simplified to visible math:

- Trigger: an enemy is defeated by the **player's team leader** (like PMD,
  where the leader must land the KO), player has party room or roster space.
- **Any finishing blow of the leader's counts** (owner 2026-12-19): a move,
  a thrown item, or regular attacks alone. A partner's knockout, a status
  tick and a trap never roll. `RECRUIT_KNOCKOUTS` (`recruitment.ts`) is the
  table, the wiki's Recruiting line is written from it, and
  `recruit-knockouts.spec.ts` plays every row through `TurnEngine`.
  Explorers of Sky has no regular-attack recruit rule either: its
  `RecruitCheck` (pret/pmd-sky, `src/dungeon_recruitment.c`) asks for the
  leader's blow, the foe beside the leader and in sight, and the rate roll
  ([Bulbapedia, "Recruitment"](https://bulbapedia.bulbagarden.net/wiki/Recruitment)
  lists the same). Its regular-attack rule is EXP, kept here as
  `BALANCE.regularOnlyExpScale` (§5). We do not require adjacency or sight.
- Chance:

```
recruitChance = speciesBase                     // EoS table (gen 1-4 but Arceus); BST/evolution band otherwise
                                                //   (≈8.2% basic, negative for evolved forms)
              + leaderLevelBand                 // Lv 30 +5%, 40 +7.5%, 50 +12.5%, 99 +24.5%
              + rankRecruitBonus                // doc 04, 0..+5%
              + heldItemBonus                   // +10% if leader holds Friend Bow
              + fastFriendBonus                 // +5% leader IQ skill (doc 16)
              (clamped to 0..100%)
```

- Everything adds. The best build today is +44.5% on top of the base rate
  (Lv 99, Master rank, Friend Bow, Fast Friend): 52.7% on an 8.2% basic.
- "Can't be boosted" legendaries keep their base rate; no bonus applies.
- A shiny always asks to join (owner, 2026-12-06, #5810): the roll is
  skipped, not the draw, so the gameplay stream after the KO is unchanged.
  The trigger is unchanged too: only the leader's KO asks.
- **The player can switch wild recruits off** (owner, 2026-12-30): New
  recruits, on the Team page of the dungeon menu, on by default and remembered
  on the device (`UiSettingsService.wildRecruits`). Off, a plain wild that
  passed the roll does not ask, and nothing is logged. A shiny still asks, and
  so do bosses, a story's own joins and a rescued client's, which never take this
  roll. The switch is read after the draw (`TurnEngine.plainWildsMayJoin`), so
  the gameplay stream is the same either way. In a party it covers the
  player's own knockouts only, because each client rolls its own. The row is
  hidden where no plain wild can join: the Pit, seeded runs, the dojo and the
  tutorial.
- **In the Pit only a shiny asks** (owner, 2026-12-25). A plain wild there
  neither rolls nor draws (`TurnEngine.onlyShiniesJoin`), and the shiny has to
  be one the floor rolled, so the purple Kecleon never asks. It goes to storage,
  never onto the team of level-5 copies, at the level of the dungeon the floor
  wears in the main quest's order (on every run, doc 106 §6) and never over the level it was met at (`pitShinyJoinLevel`), with that
  level's moves. The Pit's levels climb much faster than the dungeons it
  borrows, so joining as met would be a shortcut. The dojo and seeded runs
  still recruit nobody.
- **A mini boss of the Pit can ask too** (on since 2026-12-27, doc 103 §2.3). One
  guards the stairs of every 10th floor that has no trial. It asks on the roll a
  story boss has on a revisit, always when it is shiny, and goes to storage at the
  level it fought at. A run parked before then, or one with an older game in its
  party, has none (doc 103 §6).
- The held-item bonus is read off the leader **when the roll happens**, so
  giving, taking or swapping the item mid-floor takes effect at once and is
  never counted twice. The roll is the local player's own (doc 10): their
  rank, their leader's item, their leader's IQ.

- On success: PMD-style "Woah! <species> wants to join your team!" message in
  the log, and the join question. After a yes the recruit **joins the team at
  once** when there is an open place, an ally for the rest of the run, and
  goes to storage ("<species> was sent to Kangaskhan Storage.") when there is
  none. Joins at its spawn level. "An open place" is `addToRoster`'s rule: a
  free slot, and a Friend Area it can live in (doc 65). A partner that fainted
  on this run still holds its slot. (For one day, #3810, a second question
  asked whether it came along or went home. The owner replaced it on
  2026-12-29 with the two points below.)
- **The nickname question** (owner, 2026-12-29; `recruit-nickname-ask.ts`).
  Whoever has joined, on the team or in storage, is asked for: "Give it a
  nickname?", yes or no. Yes opens the Team desk's own nickname dialog; no, and
  Cancel there, keep the species name.
  - The Pokémon is on the roster before the question, so a page that closes on
    either dialog loses nothing.
  - Every way in: a wild, a shiny, a boss, a mini boss or a trial's prize of
    the Pit, the weekly raid's prize, and a Pokémon fished up on a floor. One the
    Guild Register holds because the roster is full has not joined yet and is
    not asked for.
  - Both dialogs are behind the held-press guard (`ConfirmGrace`): the Enter or
    A that answered one question never answers the next.
  - Solo, the turn waits for the answer, as it does for the join question. On a
    party floor it does not: the round goes on once the join question is
    answered, and the open dialog is under the same turn clock as any other. A
    trial's prize is asked for once the party's next floor is up.
  - Its body on the floor is called by the name at once. A nickname is not sent
    to other players (doc 19 §6), and in a party a recruit has no body to call.
- **Send home** (owner, 2026-12-29; `send-home.ts`,
  `DungeonScene.sendMemberHome`). The last row of a member's page in the
  dungeon's Team menu, with one confirmation that opens on the answer that
  keeps it. Between two turns, and no turn is spent.
  - It leaves the floor and the team at once, for storage, with its level, EXP,
    moves, PP, links and held item as they stand. The roster keeps no HP, so in
    storage it is rested, as everybody is. Its place is open for the next
    recruit.
  - It cannot come back on that run (`PmdRunState.sentHome`, v28). Put back on
    the team in town, it stays in town when the run is resumed, and the log
    says so. A run whose leader was sent home on it is not resumed, nor
    rejoined through a party, until another leads.
  - Not for the leader, a member that fainted, a story guest, a client or
    another player's Pokémon, nor in the Pit, a seeded run (the Daily, the
    Weekly), a dojo bout or the tutorial.
  - The roster is written first, in one write, and a member the save cannot take
    stays. Then the parked row is written over, bag and hands together, so
    nothing is doubled by a reload. A page that closes between the two resumes
    the older row, whose bag and hands still agree (`parked-hands.ts`).
  - In a party nothing is sent. A party floor is leader-only, and the one case
    of partners beside teammates (a party opened in the middle of a solo floor,
    doc 10) keeps them on their owner's screen alone, so no other game, on
    any build, has a body to take away.
  - **Boss HP** counts the team as the arena is built (3 times, and 1.5 more for
    each member beside the leader). One sent home before that floor is not
    counted, and one sent home in the arena changes nothing: the wall keeps the
    crowd it was built for, also when a leader switch rebuilds the floor
    (`BossFloor.crowdAtBuild`).
- The originals: Red Rescue Team asks only whether to accept the recruit, and
  offers one only while there is room (pret/pmd-red,
  `src/dungeon_mon_recruit.c`). Explorers of Sky takes a recruit onto the team
  when there is room, and asks who leaves only when it does not fit
  (pret/pmd-sky, `src/dungeon_recruitment.c`, `TryRecruit`). Its dungeon Team
  menu has Send Home for a teammate (the European manual, "Description of
  Commands (Dungeons)").
- With a full roster nothing asks to join (doc 93 §5.3): the draw is spent as
  usual and the log says the roster is full. A shiny is no exception (owner,
  2026-12-22): it is not held at the Guild Register.
- Recruited allies use the existing enemy AI (`enemy-ai.ts`) retargeted to
  hostile entities, and take their turns in the turn engine's Ally phase
  (`setPhase('ally')` in `turn-engine.ts`). (Corrected 2026-10-12: there is
  no `AllyEntity` type. An ally is an `EnemyEntity` with `isAlly = true`,
  built by `DungeonScene.spawnAllyEntity`; the flag is `DungeonEntity.isAlly`
  in `entity-types.ts`.)

- **A closed page keeps the question** (2026-12-24, #7776). From the knockout
  until the player answers, a beaten shiny waits on the parked run
  (`PmdRunState.recruitAsks`, `recruit-ask.ts`): its species, level, moves,
  coat draw and tile, written together with the mark that it was knocked
  out. A resume asks again once the floor is up
  (`DungeonScene.askOpenRecruits`), on the tile it fell on when that is this
  floor and free, otherwise beside the leader. The question goes with the run
  when the run is given up.
- **A knockout heard of late still asks** (2026-12-24). In a party a guest's
  own knockout comes back from the floor host. When that report is lost and
  the host's floor snapshot stands in for it, the snapshot names who landed
  the kill (`FloorSimState.enemyDefeatedBy`), and a shiny of our own opens
  the same question (`DungeonScene.catchUpOnKnockout`), also after a reload,
  which gives the player a new peer id (`RememberedParty.peerIds`). A shiny
  this run already has down as knocked out is never asked about again.
- **A yes is written at once.** The Pokémon is on the roster before the
  register hears of it. The yes itself is stored first, a boss's and a Pit
  prize's too, and the next start finishes one the page closed on (doc 28
  §3.1.16).
- **Registering comes after the run.** The list of who joined opens once the
  results are closed, and Chansey's desk keeps whoever was left out (doc 28
  §3.1.17).

## §4 Party model

- **Roster** (the list of recruited Pokémon) lives in RxDB (doc 09). It is
  capped at `BALANCE.rosterCap` (1,000, the Guild Register's own cap, doc 28
  §4): every acquisition asks `SaveService.canAddToRoster` first and refuses
  with a keyed line naming Set free. The pond also refuses a catch once
  storage holds `BALANCE.rosterStorageCap` (500).
- **Active party: the leader + up to 2 more = 3 max in dungeon**
  (`MAX_PARTY_SLOT`, owner 2026-12-19 at the players' request, "why not a
  three poke team offline?"). It was leader + 1 from 2026-07-11, when
  multiplayer stacked each player's party into one run and three-mon teams
  trivialized bosses; party runs have brought only each player's leader
  since (doc 10 §1), so the cap governs a solo team alone. Leader + 3 was
  tried on 2026-12-06 and taken back the same day. A boss's HP wall counts
  every fielded ally on the same path as a party's entrants (`bossCrowd`,
  `bossHpMultiplier`: 3× + 1.5× a member, so 6× against a solo trio, as
  against three players), and the floors themselves do not scale with the
  team, in a party or out of one. Party is edited **only in the hub**
  (doc 08). A member in a slot past the cap is demoted to storage on the
  next party read.
- **The leader's faint ends the run** (revised 2026-07-28, the classic PMD
  rule; `TurnEngine.handlePlayerDown`). A partner fainting is a setback; the
  leader fainting is **team collapse**: run ends, PMD penalty (lose money +
  half items… tunable in `balance.config.ts`), and the player may post an
  SOS, a **rescue job** on the board when signed in or a shareable code
  otherwise, so another player can rescue the collapsed team (doc 05 §4).
  A board post hands out the code too (2026-12-06, #5694 item 5), so the
  player can give it to a friend directly; whichever rescue lands first
  wins, and a friend's all-clear takes the board job down before the run
  thaws (an offered thank-you goes back to storage). In
  a party with teammates still standing the leader goes down as a spectator
  instead, and a teammate can revive them. Reviver Seed check happens before
  any faint (doc 06). Until 2026-07-28 control passed to the next member,
  which is not the PMD rule and reset the floor.

### What a collapse takes

This is the one place that says the whole rule. Every other document and every
text in the game points here, or to the wiki's "Ending a run".

- **Poké:** everything carried (`collapseMoneyLossPct`). The bank is safe.
- **The bag:** half of each item, rounded down to what is kept
  (`collapseItemLossPct`, `applyCollapseItemLoss`). A lone item always goes.
- **Held items** (owner, 2027-01-02: "Held items across the board, should have a
  chance of being lost just like the remaining items in the bag"). Built, and off
  until the owner has read what a player can lose
  (`BALANCE.collapseTakesHeldItems`). On:
  - Each held item of the team that fell is lost with a chance of one in two,
    drawn once for each. Half of it, rounded down, would be wrong: a hand holds
    one item, half of one is none, and every held item would go every time.
  - The team is everyone who set out and did not go home: the leader, the
    partners on their feet and the ones that fainted on the way. In a party each
    player loses from their own team alone, which is the leader.
  - Items that give a form (docs 109, 113, 114) lose their exemption, held and in
    the bag. A lone one in the bag always goes, like any lone item. Its boss can
    then drop it again.
  - **No Pokémon is ever lost.** The form is read off the hand, so an empty hand is
    the ordinary form, in the same write. A fusion tool cannot be held. Lost from the bag, with no other copy, it
    ends the fusions it made: one note comes off one entry, and both Pokémon stand
    there complete (doc 113 §4).
- **Which endings.** A defeat in a dungeon on the quest, in a raid, and in the Pit,
  which has no rule of its own: it cuts the bag and the purse like a dungeon, and only
  has no SOS. Not a clear, a walk-out, a raid the wind ended, the tutorial, the
  dojo, a spar, or a Daily or Weekly run.
- **A story run** cuts the bag and the purse today as any dungeon does. It takes no
  held item, and its bag still spares items that give a form.
- **An SOS** loses nothing while it waits. Given up, withdrawn or expired, it is the
  same collapse, drawn then. While it waits, Chansey and the bag can neither take nor
  swap what the fallen team holds, or giving up would cost nothing.
- **Once.** The draw is a hash of the run's settlement and the holder. It is written
  on the run's row before anything is taken (`save/collapse-hands.ts`), so a reload
  or a rejoin finishes the same draw.

## §5 XP, leveling, moves

- XP on kill is Explorers of Sky's in the opening (owner 2026-12-06; doc 01
  "Explorers of Sky parity" has the measurements) and the main games'
  formula after it (owner 2026-12-26, below). In EoS's a foe is worth its
  `GetExp`, `base + ⌊base × (level − 1) / 10⌋`. Both read `base` as the
  species' EoS base EXP (`EOS_BASE_EXP`, generated by `pnpm run generate:eos-exp` from the
  Mystery Dungeon Franchise Wiki). A species EoS never had takes
  `DERIVED_BASE_EXP`: the median EoS base EXP of the 15 EoS species
  nearest in BST at the same evolution stage. A forme EoS lacks takes its
  species' row.
- **Every team member is paid the whole award**, whoever landed the blow,
  as EoS pays every team slot. Past the opening the award is the member's
  own: it weighs the foe's level against the member's (below). Exp. Elite
  multiplies a member's share by 1.1, and a bright café meal is the player's own: the larger of it and Exp.
  Elite, never both (Exp. Go-Getter is an AI targeting skill, no XP).
  In multiplayer the *fight* is shared too: every human who was in combat
  range of that enemy is paid on their own client (doc 10 §2.2).
- **Regular attacks alone pay half** (owner 2026-12-07,
  `BALANCE.regularOnlyExpScale`, 0.5). A foe whose every point of damage
  came from the regular attack (the leader's, a partner's, an Extra or
  Quick Striker repeat of one) pays half the award, applied once in the
  one payout (`TurnEngine.grantPartyExperience`) with its minimum of 1.
  Anything else that hurt it pays the whole award, alone or mixed with
  regular hits and whoever finished it: a move that landed (a status move
  that took, too), Struggle, a thrown item, a trap, a status tick. A miss,
  a guard or a no-effect hit changes nothing. The ledger
  (`shared/lib/xp-engine/regular-only-exp.ts`) keeps the HP the last
  regular hit left each foe on; a hit that finds the foe lower than that
  allows means something else hurt it, and a kill by anything but a
  regular hit leaves the mark above 0, so damage the ledger is never told
  of still counts. Solo, the engine keeps it; in a party, the floor host
  (doc 10 §2.2). EoS's own rule halves for a foe no move hit; the
  owner's is narrower. A dojo bout still pays nothing.
- **Past the opening, the main games' formula** (owner 2026-12-26,
  `BALANCE.expFormula`, `mainSeriesExp`): 0.13 × base EXP × foe level / 7,
  times ((2 × foe + 10) / (foe + own + 10)) to the power 2.5, with `own` the
  level of the member paid. It is in this game's units already. Dungeons 8 to
  104 pay it, with their jobs and rescues, and so do raids, seeded runs and
  story descents. Doc 01 "One formula from the main games" has the measured
  levels.
- **The opening pays EoS's award in full** (owner 2026-12-09,
  `BALANCE.openingExpPace`, `docs/audit/early-xp.md`): dungeons 1-7 (1-5
  until 2026-12-26), through `dungeonExpLadderScale`, which the run hands the
  engine (`TurnEngine.setExperienceLadderScale`). At the 0.4 share before it,
  a run from Frosty Forest on was worth 0.4-0.8 of a level against EoS's
  1.1-1.7, so a team that fainted on a boss came back barely stronger. The
  tutorial pays 0.4 of EoS's award and the Pit its own (`BALANCE.pitExp`).
- **EoS's award onto our curve.** It is in EoS's units, and EoS's curve is
  not ours (cheaper to Lv 8, about 4.5× steeper from Lv 15). `eosExpToGame`
  moves the receiver as far through its level as the award moves a Pokémon
  through the same level of EoS's median curve (`EOS_EXP_CURVE`), so kills
  per level follow EoS's at every level.
- Growth: one medium-fast (level³) curve for every species, the
  contract's `pmdXpForLevel` shared with brobot and on every save. EoS's
  per-species curves are one shape scaled per species; EoS's pace reaches
  ours through the conversion above, not a second curve.
- **Level-up move learning:** prompt when a learnset move unlocks (keep 4,
  replace flow via dialog service). Out-of-dungeon relearning shipped:
  Electivire on the Guild Grounds.
- **Evolution:** shipped at the Luminous Spring in town, never in a dungeon
  ([doc 12](12-evolution.md)).
- Modules: `shared/lib/xp-engine/xp-engine.ts` (it moved out of
  `features/dungeon/lib/progression/`, where `level-up.ts` and
  `move-learn.ts` still are); pure functions, unit-tested (doc 11).

## Definition of done (M2/M3 parts)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] Boss floor scene path: arena build, dialogue, fight, victory/defeat flow
- [x] Bidoof ×2 opener (the done-list said ×4 until 2026-12-03); `bossScript` hook for gimmick bosses
- [x] Boss recruitment on a revisit (a shiny boss on a first clear too) with rank/item modifiers; uniqueness enforced
- [x] Wild recruitment rolls + join/storage flow + ally AI in Ally phase
- [x] Party of 2 with the collapse flow (the faint cascade was replaced by the leader-faint rule, §4)
- [x] XP/level/move-learn engines with unit tests

## Open items

- none (built: every box in the Definition of done shipped,
  and the 2026-12-03 odds audit, #5448, holds §2, §3 and §5 to the code in
  `odds-claims.spec.ts`)
