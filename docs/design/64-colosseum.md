# 64 — The Colosseum: bet on the bout, back your side, hop in

_Provenance: **written by a planning run as a proposal** from the owner's
brief (2026-10-26). **Design only. No code, art, contract or config has
changed.** Every claim about the code was read at pmd-online `cc427b87`
(superproject `805019b7`). Line numbers drift, so a child lane re-reads its
lines before building on them. The owner's asks are quoted or closely
paraphrased and marked **Owner**. Everything else, including every number,
is this run's recommendation, and the Owner decisions below are the choices
that are genuinely open._

Read with [doc 25](25-dojo-pvp.md) (the dojo, level sync, §5.3 turn limit
and ties), [doc 38](38-spar-betting.md) (the only betting pool that exists
today), [doc 34](34-casino.md) (stake bounds and receipts), [doc 10 §2.1](10-multiplayer.md)
(the authority buckets, which bind every mechanic below),
[doc 55](55-host-authoritative-combat.md) (one client resolves every shared
roll), [doc 26 §10.6](26-minigames.md) (the Stadium, our only public
activity on Zosma), [doc 50](50-zosma-world-server.md) (the world relay),
[doc 62](62-dojo-seat-seal.md) (verified Pokémon) and
[doc 42](42-art-backlog.md) (art sizes and the PixelLab pipeline).

---

## Owner decisions

These are the eight choices that are genuinely open. Each has a
recommendation (**R**) and its alternatives. Everything else in this doc
follows from the recommendations and changes locally if one is overturned.

1. **Run currency.** **R: a separate run currency (Chips).** Entry is free,
   with a 200-Chip starting purse. At the end of a run Chips cash out into
   carried Poké at 2 Chips per Poké, capped at 3,000 Poké per UTC day.
   Anything over the cap becomes Renown (meta progress). *Alternatives:*
   (a) a Poké buy-in, so the bankroll *is* Poké at casino rules (real stakes,
   but a bust costs real money, and EV-positive builds would mint Poké
   uncapped); (b) Chips with no Poké link at all, earning only Renown and
   cosmetics (safest for the economy, but the owner asked for money).
2. **Do upgrades buff a side, or a personal champion?** **R: a Backer's Kit
   (3 slots) that equips onto the side you bet on, after you bet.** The
   bookmaker prices in an "allowance" for an average kit, so a kit that is
   better than average is your edge, and buffing a side is betting on it.
   *Alternatives:* (a) a personal champion, one Pokémon you draft and level
   through the run and enter into bouts (closer to an auto-battler, further
   from betting); (b) bettor-only perks that never touch the fight (zero
   fairness risk, but the owner asked for items on Pokémon or teams).
3. **Player cap per run.** **R: 4 Backers per run** (bankroll, kit,
   hop-in), plus an uncapped Gallery up to the world room's 50.
   *Alternatives:* 8, the party cap (`BALANCE.partyMaxPlayers`), which
   crowds the 3 corner slots per side; or 2, a duel of backers.
4. **Gallery betting with real Poké.** **R: yes.** The Gallery gets one bet
   per bout from carried Poké, priced at the *closing line* (after kits
   lock) with an 8% edge, capped at 1,000 like `sparMaxBet`. Gallery bettors
   get no kit and no hop-in. This doubles as a Poké sink. *Alternatives:*
   Gallery watches only; or Gallery bets Chips from its own free purse.
5. **Hop-in rules in multiplayer.** **R:** you may only hop into the side
   you backed. When a seeded "bell" rings, the offer goes to **both sides at
   once**, one controller per side, with priority to the highest stake. You
   may hop in at most twice per run. Each turn has an 8 s timer and the AI
   acts if it runs out. The Gallery never hops in. *Alternatives:* anyone
   may take any fighter (chaotic and unfair to bettors); or hop-in is solo
   only.
6. **Venue.** **R: Marowak hosts the Colosseum.** His dojo dialog gains a
   **Colosseum** tab. A new walk-in **arena gate** goes on the Guild Grounds
   beside his plaza and leads to a new `ColosseumScene` interior. The square
   gets a signpost and a world-map entry, and its v5 painting is not
   touched. *Alternatives:* (a) a new building painted into square v5 (high
   art risk against the owner's composition bar); (b) a full dojo interior
   that moves mazes and spars indoors too (bigger, and it touches shipped
   flows).
7. **What "20+ Pokémon acquired" counts.** **R: distinct species ever
   owned.** That needs a new lifetime species set, because no Pokédex or
   lifetime count exists today. It is backfilled from the current roster.
   *Alternatives:* current roster size ≥ 20 (exists today via
   `SaveService.getRosterCount()`, but drops when a Pokémon is released); or
   registered (server-minted) Pokémon only.
8. **Who referees public bouts.** **R: a P2P coordinator for every phase in
   this doc** (seeded lockstep with hashed checkpoints and commit–reveal
   seeds), with honest trust limits as in doc 38. *Alternative:* run the
   pure sim inside `apps/pmd-world` for public rooms. That makes Gallery
   Poké bets cheat-resistant, but it reverses doc 50 §6 ("the server
   simulates nothing") and needs a deploy-ordered relay change.

---

## §0 In one screen

- **The pitch.** *"How many Rattata does it take to beat a Charizard?"*
  The Colosseum asks that question nine times a run and lets you bet on
  the answer. Two AI teams fight a sped-up, turn-based PMD battle on our
  own combat code: `CombatResolver`, `calculatePMDDamage`, `EnemyAI`,
  `StatusEngine`, 4 moves each, and the real move particles and battle SFX.
  It is seeded but not predictable. Every roll is live, so upsets happen.
- **The run.** You start with 200 Chips. A card is **8 bouts plus a
  Finale**. Each bout has five steps:
  1. **Reveal and scout** the two sides.
  2. **Bet** at the bookmaker's opening line. There is a rising minimum
     (the ante) and a half-purse table limit.
  3. **Kit**: equip up to 3 upgrades on the side you backed.
  4. **Watch**, and maybe hop in.
  5. **Spoils**: pick 1 of 3 rewards. A shop opens after bouts 3 and 6.

  The Finale is **double or nothing**: stake the whole purse at even money
  on a near-coin-flip bout, or walk out. A purse below the ante ends the
  run.
- **"Harder to tell."** Every bout comes from a bank of matchups whose win
  probability was measured over 1,000 seeded sims. The favourite's band
  narrows from 90–97% in bout 1 to 48–55% in the Finale. In late bouts the
  generator prefers matchups where the "on paper" favourite (counts, levels,
  BST) is *not* the sim favourite. The knob is roster size: given a giant,
  the generator binary-searches how many small fighters make the target
  odds.
- **Odds.** Payout = (1 − edge) / p, where p already assumes the backed
  side carries an average kit for that bout. A better-than-average kit is
  the player's edge, so the roguelite build is how you beat the book.
- **Sim.** A new pure, synchronous `ColosseumSim`
  (`shared/lib/colosseum/`) reuses the resolver, AI, status engine, PP
  tracker and pathfinder. It does *not* reuse the 6.8k-line, leader-centric
  `TurnEngine`. Both sides fight as true equals: no enemy damage tuning, no
  non-team divisor, no BP cap, no fog. Its output is an ordered event log
  that a presenter plays at 2–3×.
- **Multiplayer** is seeded lockstep. A coordinator (`electHost`) commits
  to a secret, and the seed mixes that secret with every accepted bet's
  nonce. It is revealed only after betting closes. Every client runs the
  sim itself, and per-turn hashes catch drift. Only seeds, bets, kits and
  human inputs cross the wire, so the cost is tiny. There are two
  transports, as at the Stadium: the party mesh, and a new public Zosma
  `colosseum` room.
- **Where.** Marowak's Colosseum, through an arena gate on the Guild
  Grounds: a walkable concourse with the bookie, the kit stall and the gate
  to the stands, over a sand pit ringed by stone tiers and a crowd of about
  140 Pokémon that cheers big hits and KOs.
- **MVP** is a solo run in a primitive-built arena (phases 0 and 1, about
  3 weeks of lanes). After that come arena art and life, solo hop-in, party
  multiplayer, public Zosma plus the Gallery, roster mode and Renown, and
  the Daily Card. Each phase ships on its own (§10).

---

## §1 What "How Many Dudes" actually is, and what we take from it

**Research, 2026-10-26.** Sources: the Steam store page (app 3934270), the
developer's postmortem and tips posts on blog.bscotch.net, a
GameDiscoverCo newsletter and a MeinMMO demo write-up. Steam user reviews
could not be read directly (the endpoint returned the storefront), so
review sentiment here is second-hand. Guide-site round numbers are treated
as unverified.

| | Confirmed | Uncertain |
|---|---|---|
| Who | Butterscotch Shenanigans (Crashlands). It started as a GMTK Jam 2025 prototype. The demo came out 2025-12, and 1.0 shipped 2026-07-30 at $14.99. Very Positive (~91% of ~2.2k reviews) | sales (estimates conflict) |
| Core loop | **No betting.** You build an army of "Dudes" and watch it auto-battle escalating waves, starting with 1 Dude vs 10 toddlers and ending with gorillas, goats and a 250-Ram G.O.A.T. boss. You can intervene with consumables (Meteor, Bottled Lightning, Health Potion) | the exact enemy counts per round |
| Roster | You gain one Dude per round automatically. You pick a class after round 1, and "Flyers" unlock more types (42 types in 6 families: tank, damage, healer, buffer). Positioning matters. Dudes are knocked out, not killed, and heal between rounds | how many Dudes you hold by round 100 |
| Upgrades | Relics (hundreds of rule-changers), Trinkets (from act bosses, assigned to a type), Food (stat buffs), a shop with Dice rerolls, and event NPCs (a Business Dude who doubles invested cash up to 3×, loans) | whether the jam's "pick 1 of 2 fights, payout scales with difficulty" survived into 1.0 |
| Run | Long runs in acts with bosses (rounds ~100–105 at Tier 1). Three difficulty tiers. Endless, Daily, Rematch and Ensemble modes | the lose condition and whether there are lives |
| Meta | Collection only (silver and gold stars). Milestones give starting items. The devs *removed* XP unlocks because they rewarded grinding one team | — |
| Why it's fun | An instant meme premise ("could 100 guys beat a gorilla?"), escalating "do I have enough?" spectacle, broken synergies, "I wonder if…" toy play, and good streamer and chat energy. The main complaint is that it's too easy | — |

**So the owner's mode is a remix, not a port.** HMD's question is *"do I
have enough?"* The owner's is *"who wins?"* We keep these from HMD:

1. **The absurd count matchup as the headline.** "12 Rattata vs
   Charizard." Roster size is the main difficulty knob (§2.3).
2. **Escalation that starts obvious.** Bout 1 is a gimme, and the spectacle
   grows every bout.
3. **Build synergy as the skill.** HMD's Relics map to our Kit. The fun is
   finding a combination that breaks the book (§4).
4. **Light intervention.** HMD's consumables map to our hop-in (§3.6).
5. **Collection-only meta, no grind power.** HMD's own lesson. Renown
   unlocks *variety* (more kit in the pool, cosmetics), never raw power
   (§1.5).
6. **A Daily mode**, because we already have seeded day keys (§10, phase 7).

What we add that HMD doesn't have is **betting and odds**, a **shared
multiplayer crowd**, and **your own adventure Pokémon** in the ring.

### §1.1 The run card

| Bout | Name on the card | Favourite band (§2.2) | Ante | Table limit |
|---|---|---|---|---|
| 1 | Opening Bell | 0.90–0.97 | 10 | ½ purse |
| 2 | — | 0.85–0.92 | 20 | ½ purse |
| 3 | — | 0.78–0.86 | 30 | ½ purse |
| 4 | — | 0.70–0.80 | 40 | ½ purse |
| 5 | Main Card | 0.64–0.74 | 60 | ½ purse |
| 6 | — | 0.58–0.68 | 80 | ½ purse |
| 7 | — | 0.54–0.62 | 100 | ½ purse |
| 8 | Co-Main | 0.50–0.58 | 120 | ½ purse |
| F | **The Finale** | 0.48–0.55 | — | **whole purse, even money, optional** |

- **Ante.** You must bet at least the ante each bout. If your purse is
  below the ante when the betting window opens, the run ends ("Marowak
  shows you the gate"). There are no lives. The rising ante is the
  pressure.
- **Table limit.** You may stake at most half your purse before the
  Finale. That one rule keeps early all-ins from deciding a run and makes
  the Finale feel different.
- **Spoils** follow every bout, win or lose: pick 1 of 3 cards. A card is
  a Kit item, a Charm, or a Purse (+25 × bout Chips).
- **The Kecleon kit stall** opens after bouts 3 and 6: 4 items at Chip
  prices, and a reroll costs 20.
- **Run time target:** 12–18 minutes, at about 30–45 s per bout plus about
  30 s of decisions.

### §1.2 The betting flow (one bout)

```
REVEAL ──► BET (open line) ──► KIT ──► [MP: kit lock → CLOSING LINE → GALLERY BETS] ──► LOCK + SEED REVEAL ──► BOUT ──► SETTLE ──► SPOILS / SHOP
```

1. **Reveal.** Marowak's title card ("Nine Rattata vs Charizard!"). Both
   sides walk out of the gates. A scouting panel lists each fighter's
   species, level, types, its 4 moves (hover or focus shows power, type and
   range) and any generator-assigned held item. The book's probability is
   hidden unless you carry the Scouter Lens charm.
2. **Bet.** Pick Red or Blue, then a stake using the casino's stake control
   (`BALANCE.casino.betStep` grain, quick bets, ½, Max), bounded by
   [ante, table limit]. The opening line is shown as payout multiples
   ("Red ×1.25 · Blue ×3.60").
3. **Kit.** Drag up to 3 Kit items onto your side: fighter items onto a
   chosen fighter, corner items onto the side. Charms are passive. In solo
   this step is untimed. In MP it is 20 s, and kits close 5 s before bets
   do (§6.3).
4. **Lock.** Bets and kits are final. In MP the seed is revealed now (§6.4).
5. **Bout** (§3). An optional hop-in bell may ring (§3.6).
6. **Settle.** A winning bet returns stake × multiple. A draw (a double KO,
   or equal HP% at the turn limit, as in doc 25 §5.3) returns the stake.
   The ledger animates Chips into the purse.

### §1.3 Odds and payout

For side X in bout r:

- `p_open(X)` is P(X wins | X carries the **kit allowance** `A(r)`, the
  other side carries nothing). Draws are excluded and refunded. It is
  estimated from N = 1,000 sims when the bank is built (§9.2).
- **Opening multiple** `m_X = clamp(floor_0.05((1 − e_open) / p_open(X)), 1.05, 10)`,
  with `e_open = 0.05`.
- **Closing multiple** (Gallery only, MP only) uses the same formula over
  `p_close(X)`, which is re-estimated on the coordinator with the *actual*
  locked kits (N = 200, §6.3), with `e_close = 0.08`.

Because each side is priced as if *it* were the backed and kitted side,
`p_open(A) + p_open(B) > 1`. That is the book's natural overround, and the
allowance is what keeps "always back and kit the favourite" from being free
money. The edge, the allowance curve and the clamps are all `BALANCE.colosseum`
(§9.1).

### §1.4 Money: Chips, Poké, Renown

| Currency | Scope | Earned by | Spent on |
|---|---|---|---|
| **Chips** | per run (lost at run end, after cash-out) | bets, Spoils Purses, a Fat Purse charm | bets, the kit stall, rerolls |
| **Poké** (carried, `PmdProfile.money`) | main game | **cash-out**: `floor(chips / 2)`, at most `cashOutCapPerDay` (3,000) per UTC day; Gallery bets (MP) | Gallery bets (MP), never a run's entry |
| **Renown** | meta, persists | `floor(chips / 100)` + 1 per bout survived + 5 for a Finale won + Chips above the daily cap at 1/50 | unlocks (§1.5) |

- **Why separate.** It follows the doc 38 rule that banked money never
  funds a wager. A bust costs a player nothing they earned elsewhere, and
  the daily cap bounds how much any EV-positive build can mint. The cap
  sits between a flawless Stadium minute (555 Poké, doc 26 §10.3) and a
  long dungeon day.
- **Receipts.** The run lives in `profile.settings['colosseum.run.v1']`, a
  JSON string as the casino does it (`save-schema.ts` admits only flat
  scalars or strings). It holds the seed, bout index, purse, kit, charms,
  the open bet, and `cashedOut`. Every settle is one
  `SaveService.mutateProfile` transaction followed by
  `SyncService.markDirty()`, so a reload resumes the run *at the start of
  the current bout* with the bet refunded if the bout had not settled.
  Cash-out and the receipt's terminal state commit together, so a run
  can't pay twice.
- **Daily counter:** `profile.settings['colosseum.day.v1']` =
  `{ dayKey, cashedOut }`, using `day-key.ts` from the contracts.

**Double or nothing.** Before the Finale reveal, Marowak asks: *"Walk out
with your purse, or put all of it on one bout?"* Walking out cashes out
now. Accepting stakes the **entire purse** at a flat ×2.00, whatever the
book says. You still pick your side after the reveal, and you may kit it.
With the Finale band at 0.48–0.55 and an allowance-free kit, a good build
is a small favourite. That is intended: the Finale should feel like a coin
flip you have tilted, not a tax. A draw returns the purse. Winning doubles
it, then cashes out (capped). Losing ends with 0 Chips, but Renown is still
earned for the bouts survived.

### §1.5 Meta progression (Renown)

Renown unlocks *breadth*, never stats. This is HMD's lesson, and doc 21's
rule that the dojo never writes progression (doc 25 §2.3):

- **More kit and charms in the Spoils pool**: 12 items at start, all 26 by
  about 300 Renown.
- **Arena cosmetics:** banner colours for your backer box, a crowd-wave
  emote, your team name on the board.
- **Card variants:** "Legends Night" (Finale against a legendary-led team),
  "Swarm Night" (counts only), and later the Daily Card's personal best.
- **A starting perk chooser** (pick 1 of 2 starting charms) at 100 Renown.
  Charms never touch the fight.

Renown is `profile.settings['colosseum.meta.v1']` = `{ renown, unlocks[] }`.
It is local and client-authoritative, like the Daily Dig (doc 34): there
is no server answer, so no gate can depend on it, by the offline rule
(README).

---

## §2 Matchup generation and the difficulty curve

### §2.1 Archetypes

A bout is drawn from an **archetype**, then sized. The name on the title
card comes from the archetype:

| Archetype | Shape | Example | From bout |
|---|---|---|---|
| **Swarm vs Giant** | N × small vs 1 big | 9 Rattata vs Charizard | 1 |
| **Evolution line** | N × base vs 1 final stage | 3 Charmander vs Charizard | 1 |
| **Type clash** | the type advantage sits on the *weaker* side | 2 Lv 18 Squirtle vs Lv 26 Arcanine | 3 |
| **Duo vs Trio** | mixed teams | Machop + Abra vs 3 Geodude | 3 |
| **Status gambit** | sleep/paralysis users vs bruisers | Parasect + Jigglypuff vs Primeape + Hitmonlee | 5 |
| **Mirror** | same species, levels or held items differ | 4 Eevee (Lv 20) vs 3 Eevee (Lv 25) + Power Band | 5 |
| **Legend vs Horde** | 1 legendary vs many | Zapdos vs 14 Geodude | 7, Finale |

Archetypes carry a weight per bout in `COLOSSEUM_ARCHETYPES`
(`shared/config/colosseum.config.ts`, data not tuning, as doc 25 §5.4 puts
dojo shapes in `dojo.config.ts`).

### §2.2 Hitting a probability band

The **bank** is generated offline (§9.2) and is the shipped source of
matchups:

1. For each archetype and bout, propose a candidate: species from that
   archetype's pools, with levels from the bout's level band.
2. **Size it.** For count-shaped archetypes, binary-search the swarm size
   N ∈ [1, 12] until `p_open(favourite)` lands inside the bout's band. That
   is literally "how many Rattata does it take", and it is why the count is
   the headline.
3. Fine-tune with a ±1–3 level nudge on one side, then a generator-assigned
   held item (bout 3+), until the band holds.
4. Measure the final candidate at N = 1,000 for both `p_open(A)` and
   `p_open(B)`. Store the matchup only if the 95% interval sits inside the
   band, which at p ≈ 0.6 is about ±3 percentage points.
5. **Deception score.** Compute the naive "paper favourite"
   (Σ level × BST^0.5 per side). From bout 5, the generator over-samples
   matchups where the paper favourite is not the sim favourite, aiming for
   about 30% by bout 8. This is what makes late bouts *read* as hard rather
   than merely be close.

The bank holds about 400 matchups per bout × 9 bouts, roughly 2 MB of
JSON. It ships as `public/colosseum/bank.v<simVersion>.json`, fetched
once, and the card draws from it with `mixSeed(runSeed, bout)`. Each row
carries `simVersion`, a fingerprint of the combat code (§9.3). A client
whose fingerprint differs from the bank's falls back to estimating on the
fly with N = 96 (about 0.5 s on a phone, §9.4), so a combat patch never
ships stale odds.

### §2.3 Roster-size, level and stat scaling

- **Bodies:** at most 12 per side and 16 in total. At most 4 distinct
  species per side and 6 per bout, because sprite sheets cost requests:
  a full variant is about 177 requests and 318 KB, so the arena loads only
  `COLOSSEUM_FIGHTER_ANIMATIONS`: Idle, Walk, Attack/Shoot/Charge, Hurt and
  Faint.
- **Levels:** about Lv 8–15 in bout 1, rising to 30–45 in the Finale
  (`BALANCE.colosseum.levelBand[r]`). The giant side's level is set first
  and the swarm is sized against it.
- **Stats:** `createEntityStats(species, level)` (IV 15, EV 0) is the same
  body a wild spawn gets. Damage is recomputed from species and level
  inside `calculatePMDDamage`, so every buff goes through
  `combatBonuses`, `statStages` or statuses, never raw stats (§4.3).
- **Moves:** `getDefaultMoveset(species, level)` (EoS learnset, distinct
  since `spawn-moveset-distinct.spec.ts`) goes through `filterImplementedMoves`.
  The bank builder then rejects any fighter with no damaging move (doc 25
  §5.1 counted 86 such pairs). The moveset is frozen *into the bank row*,
  so the async `@pkmn` learnset load never happens at bout time.
- **Types:** the PMD chart (`pmd-type-effectiveness.ts`: ×1.4 / ×0.7 /
  ×0.5). This is why "type clash" is a real archetype: ×1.4 is gentler
  than mainline, so levels and counts can beat types, and players will
  learn that.
- **Generator items:** from bout 3, the generator may give fighters existing
  `held` items such as Power Band or Defense Scarf. These are part of the
  matchup, priced into the bank, and visible on the scouting panel. They
  are not kit.

---

## §3 The battle simulation

### §3.1 Why not `TurnEngine`

`TurnEngine` (`turn-system/turn-engine.ts`, 6.8k lines) is built around
**one leader vs wild enemies**:

- It holds a single Phaser-backed `PlayerEntityAdapter`.
- `getSortedEnemies` sorts by distance to "player".
- `DungeonTurnStore` is an ngrx signal store that injects `DungeonRunService`.
- `EnemyEntity`'s constructor needs a `Scene`.
- The loop awaits animations, `delayMs` and `yieldFrame`.

More importantly, its two sides are not equal:

- `applyEnemyDamageTuning` (`enemyDamageScalar 0.9`, ranged ×0.85) applies
  only to the enemy side.
- `calculatePMDDamage` divides non-team attackers by 340/256
  (`pmd-damage.ts:249`).
- Enemy moves are BP-capped by dungeon level (`isMoveBpAllowedForEnemy`).
- Fog halves only the AI's sight.

A Colosseum bout on that engine would be a rigged fight.

### §3.2 `ColosseumSim`: a slim, pure loop over the shipped parts

```
shared/lib/colosseum/
  colosseum-sim.ts          ColosseumSim: init(matchup, kits, seed) · step(): ColosseumEvent[] · result
  sim-fighter.ts            SimFighter implements DungeonEntity (no sprite); controller: 'ai' | HumanController
  sim-context.ts            a TurnEngineContext literal over the pit grid; captureCombatEvent always set
  colosseum-events.ts       the event union + parseColosseumEvent
  colosseum-book.ts         p estimate, multiples, closing line
  colosseum-bank.ts         bank parse, draw by seed, simVersion check
  kit.ts                    kit/charm catalogue → combatBonuses / stages / hooks
  colosseum-run.ts          the pure run reducer: card, purse, ante, spoils, receipt
```

**What it reuses, unchanged:**

- `CombatResolver.resolve(attacker, action, context)`: static, synchronous,
  documented "for headless combat/replay callers", and already driven
  without an engine by `combat-replay.golden.spec.ts`.
- `EnemyAI.decide(entity, context)`, which is side-relative: targeting
  uses `areHostile`. Red is built as `isAlly: true` and Blue as an enemy,
  with **no** `player` entity. Every `getEntitiesById('player')` lookup in
  the AI returns undefined, and the ally "regroup/follow the leader" rungs
  read as no orders. A spec pins that a lone Red fighter never stalls
  waiting for a leader.
- `StatusEngine(rng)`, `PPTracker`, `DungeonPathfinder`, `travel-speed.ts`,
  `ability-engine.ts` and `iq-skills.ts`.

**One new flag, symmetric combat.** A context field `neutralSides: true`
does three things:

1. It makes `CombatResolver` skip `applyEnemyDamageTuning`.
2. It passes `isTeamMember: true` for *both* sides into `calculatePMDDamage`.
3. It bypasses the enemy BP cap and fog sight.

It is the only edit inside shipped combat files. A **mirror-fairness spec**
holds it: identical teams with sides swapped must win 50% ± 2pp over 4,000
seeded sims. The combat goldens must not move, since the flag is absent on
every existing path.

**The round order** follows the engine's PMD order:

1. Speed sub-rounds (movement only), by `travelSpeed`.
2. Every fighter that acts this turn, in **initiative order**: `travelSpeed`
   descending, then a seeded tie-break that is fixed per bout. This is
   simultaneous-fair in the doc 25 §5.3 sense: there is no coin-flip side
   advantage.
3. The world phase (`StatusEngine.tick`, regen, Medic Bell hooks), then
   the turn counter.

**Sight.** The pit is one room. The sim context reports the whole pit as
in-room, and `BALANCE.colosseum.sight` (16) replaces `roomSight` (8), so
nobody wanders.

**RNG.** The stream is global (`rng.ts`). `ColosseumSim` owns a private
`mulberry32` state. `step()` swaps it in with `setGameplayRng` and
restores the previous stream in a `finally`, which is the `withSeededRng`
idiom extended to a *stateful* stream. `step()` is synchronous, so a live
floor's draws can never interleave. The sub-stream per bout is
`mixSeed(runSeed, bout)`, or the revealed MP seed (§6.4).

**Termination** is reused from doc 25 §5.3:

- `turnLimit` is 40 rounds (`BALANCE.colosseum.turnLimit`).
- At the limit, the side with the higher team HP% wins. Equal HP% or a
  double KO is a draw.
- The harness keeps the draw rate under 3% per bout (§9.2).

**The pit** is 16 × 10 tiles of 24 px (`DungeonConfig.TILE`), open sand.
From bout 5 it may carry 0–2 mirror-symmetric pillars, from
`buildDojoArena`'s pillar logic with water and traps off. The two sides
spawn in ring formation at the west and east gates (`westSpawns` /
`eastSpawns`).

### §3.3 Events: one ordered log

```ts
type ColosseumEvent =
  | { k: 'turn'; n: number; hash: number }                       // checkpoint (§6.4)
  | { k: 'step'; id: string; to: GridPosition; dir: Direction8 }
  | { k: 'strike'; id: string; move: string; dir: Direction8;
      hits: { id: string; dmg: number; crit: boolean; eff: number; miss?: true;
              status?: StatusType[]; stages?: Partial<StatStages> }[] }
  | { k: 'status'; id: string; add?: StatusType[]; cure?: StatusType[]; tickDmg?: number }
  | { k: 'faint'; id: string; by?: string }
  | { k: 'bell'; turn: number }                                   // hop-in offer (§3.6)
  | { k: 'end'; winner: 'red' | 'blue' | null; reason: 'ko' | 'turnLimit' | 'double' };
```

The resolver's own events reach the sim through `captureCombatEvent`, the
seam doc 55 §4.3 added for host-resolved party strikes. The sim folds them
into `strike` hits, and nothing is emitted on the Phaser `EventBus` during
a sim step. This matters because `combat-resolver.ts` imports `EventBus`
and `isDevMode`. Phase 0 makes those two imports lazy or injectable, so
the harness can run in Node without the Phaser mock (§9.2).

### §3.4 Presentation

`ColosseumPresenter` (in `core/scenes/colosseum/`) consumes the log:

- **Fighters** are ordinary PMD sprites (`PokemonSpriteManager` and
  `PMDAnimationDriver`). `step` → `playWalk`, `strike` →
  `resolveAttackAnim`, damage → `Hurt`, `faint` → `Faint`, then a fade.
- **Move VFX** emit `AppEvents.PLAY_PARTICLE` through the existing
  `emitMoveVfx` and `vfxHitsFromResults` mapping (`combat-vfx.ts`;
  `inferParticleKey` in `pmd-move-adapter.ts`, with type fallbacks). That
  is exactly what a dungeon strike draws, since the `strike` event carries
  what `MoveVfxHit` needs.
- **Sound:** `BattleSfxService.playMove` / `playHit(eff)` / `playMiss` /
  `playCritical` play the 759 `DUN_<Move>.ogg` files the dungeon uses.
- **Damage numbers** reuse `showDamageNumber`'s style: `addReadableWorldText`,
  red for the side you backed, white for the other, crit and super-effective
  call-outs. They are lifted from `dungeon.scene.ts:4370` into a shared
  helper, so the dungeon and the arena share one implementation.
- **HP bars.** Today they exist only in the DOM HUD (`party-sidebar`). The
  arena adds an **in-canvas mini bar** (16 × 3 px, 1 px outline, tinted by
  side) above each fighter, which is a new reusable `world-hp-bar.ts`. It
  also adds two **DOM side panels** (Red and Blue rosters with HP, status
  pips and kit icons) that follow the `.hp-bar` / `.hp-fill` styling.
- **Teams** get a coloured ring under each fighter (red and blue, like spar
  teams) and the side's banner colour on the gates.
- **Camera:** fixed and fitted to the pit plus the first crowd tier, at
  the largest integer zoom that fits (`camera-pixel-grid.ts`). It pushes
  in 10% on a crit or a KO, with a short shake (ad hoc today, as in
  `moltres-encounter.ts`). Phase 2 lifts that into a `cameraJolt()`
  helper, and reduced motion turns it off.
- **Log ticker:** the dungeon log's keyed lines (`dungeon.log.*`), one
  line at a time at the bottom.

**Speed.** One sim step is presented in `BALANCE.colosseum.stepMs`:

| Setting | Step | Typical bout |
|---|---|---|
| 1× (accessibility) | 540 ms | 80–110 s |
| **2× (MP default)** | 270 ms | 40–55 s |
| 3× (solo default) | 180 ms | 27–37 s |

Attack anims and particles play at the same multiplier through the
driver's frame rate and the particle loader's timeScale. In solo the
player chooses the speed. In MP the coordinator fixes it, because the bell
and the betting windows are shared.

### §3.5 Not deterministic for players, deterministic for us

Every roll is live: accuracy, crits (`critRate 0.12`), the 16-step damage
roll, secondary effects, AI weighted move picks (`weightedIndex`) and
status procs. What is fixed is the **seed**, so the same bout always
replays the same way. That gives us replays, a "watch again" button, MP
sync and the harness, while players still see the 70% favourite lose
three times in ten. The bank's probabilities are what make that honest.

### §3.6 Hop in

**When.** At bout start the sim draws, from its own seed, whether a
**bell** rings and on which turn:

- `hopInChance[r]` is 0 for bouts 1–2, 0.35 from bout 3 and 1.0 in the
  Finale.
- The bell turn is seeded in [3, 8].
- The Entry Pass charm forces a bell in the next bout.

Because the bell is bucket 1 (seed-derived), every viewer agrees on it.

**What.** At the bell, the presenter pauses for 6 s with a *"HOP IN!"*
prompt. A claimant picks any standing fighter **on the side they backed**.
That fighter's controller switches from `ai` to `HumanController`, the
same swap `leader-switch.ts` does for a party. The dungeon's own input
applies: move, attack, the 4-move menu and wait (keyboard, pad and touch,
with prompts naming the pad button). Each human turn has an 8 s timer
(`hopInTurnMs`). On a timeout the AI acts that turn. A controlled fighter
plays at 1× while it is choosing, and everything else stays at bout speed.

**Rules:**

- Only a backer of that side may claim it. The Gallery never can.
- One controller per side.
- Each player may hop in at most twice per run (`hopInPerRun`).
- If your fighter lands the KO that wins the bout, you get a **Hero bonus**
  of +10% on your payout.
- In solo, the offer is always yours.

**Fairness to other bettors (MP).**

1. The offer goes to **both sides at once**. If the other side has no
   backer, its AI keeps playing, which is the same as being declined.
2. Priority is the highest stake on that side, then the earliest bet.
3. Control is visible to everyone: a crown and the player's name over the
   fighter.
4. Gallery lines are closed before the seed is known (§6.4), and a hop-in
   is skill, not information. It can move a bout by a few points.
   §9.2 measures that ("human-random" and "human-greedy" controller bots)
   and sizes `e_close` to cover it.

---

## §4 Upgrades: the Backer's Kit

### §4.1 Three slots, three kinds

You carry **3 Kit slots** through a run. A slot holds one of:

- a **fighter item**: one fighter of your backed side holds it this bout;
- a **corner item**: affects your whole backed side;
- a **charm**: affects *you* (payouts, information) and never the fight.

Kit items are **not consumed**. They re-equip every bout, onto whichever
side you back. A 4th item means discarding or selling one (50% of its
stall price). Consumables, marked ◆, are used once.

### §4.2 Catalogue (26)

Ratings are the target Δp on the reference set (§9.2): **C** 3–5pp,
**R** 6–9pp, **L** 10–14pp. Items marked *existing* are `item-registry.ts`
held items whose `held` effects already flow through
`applyHeldStatBonuses`, with art (`Band_Tan`, `Scarf_Green`, …) already on
the CDN.

| Kind | Item | Effect | Tier | Source |
|---|---|---|---|---|
| fighter | Power Band | +Atk (`held.atk`) | C | existing |
| fighter | Special Band | +SpAtk | C | existing |
| fighter | Defense Scarf | +Def | C | existing |
| fighter | Zinc Band | +SpDef | C | existing |
| fighter | Pecha Scarf / Insomniscope / Persim Band | status immunity | C | existing |
| fighter | Scope Lens | +0.10 crit rate for the holder | R | new `held.critBonus` |
| fighter | Quick Band | Speed Up (`travelSpeed` +1) for 6 turns | R | new |
| fighter | Shell Bell | heal 1/8 of the damage dealt | R | new |
| fighter | Grit Bandana | survive the first lethal hit at 1 HP | R | new |
| fighter | Type Gem (per type) | +20% damage for its type's moves | R | new |
| corner | War Banner | all fighters +1 Atk and +1 SpAtk stage at bout start | R | new |
| corner | Iron Banner | all +1 Def and +1 SpDef stage | R | new |
| corner | Rally Drum | all Speed Up for 4 turns | R | new |
| corner | **Swarm Standard** | +4% damage per standing ally beyond 3 (max +24%) | R | new, the HMD item |
| corner | **Titan's Girdle** | if the side has ≤ 2 fighters, +25% max HP | R | new, the anti-swarm item |
| corner | Medic Bell | at turn 10, heal all fighters 20% max HP | C | new |
| corner | Type Pennant (per type) | +12% damage for that type, whole side | C | new |
| corner | Last Stand Horn | when one fighter remains, +2 Atk and +2 SpAtk stages | L | new |
| charm | Scouter Lens | shows the book's p and draw rate for both sides | C | new |
| charm | Lucky Ribbon | +15% payout on wins at ×3 or more | R | new |
| charm | Hot Streak | +5% payout per consecutive win (max +25%) | R | new |
| charm | Fat Purse | +10% interest on *un-staked* Chips between bouts (max 50) | C | new |
| charm | Safety Seal ◆ | once per run, a lost bet refunds 50% | R | new |
| charm | Double Down ◆ | one bout's table limit becomes the whole purse | L | new |
| charm | Entry Pass ◆ | forces a hop-in bell next bout | R | new |

Twelve are in the pool from the first run: the four bands and scarves,
Scope Lens, War Banner, Swarm Standard, Titan's Girdle, Medic Bell,
Scouter Lens, Fat Purse and Safety Seal. The rest unlock with Renown
(§1.5).

### §4.3 How a kit enters the fight

- **Stat items** add to `combatBonuses` (`addCombatBonus`). That is the
  only stat channel `calculatePMDDamage` honours, because it rebuilds stats
  from species and level.
- **Stage items** write `statStages` at bout start, on the PMD 0–20 scale
  (10 is neutral).
- **Timed and triggered items** (Medic Bell, Last Stand Horn, Grit
  Bandana, Shell Bell) are `kit.ts` hooks the sim calls at fixed points:
  turn start, world phase, on lethal damage, and after a strike. They are
  ordinary events in the log, so viewers see "Medic Bell rings!".
- **Caps:** per stat, the kit's combined multiplier is capped at ×1.5
  (`kitStatCap`). Stage items clamp to ±2 stages from kit sources. Two
  copies of one item never stack: the second does nothing, and the UI
  greys it out.

### §4.4 Reconciling kit with betting

**The kit goes on the side you bet on, and only after you bet.** You can't
buff a side and then bet against it, and you can't bet both sides. So
buffing a side *is* betting on it.

The book's allowance `A(r)` assumes that side carries about the
harness-median kit for bout r, so an average player meets a fair-minus-5%
line. **A player's edge is how much better than median their build fits
*this* matchup.** For example:

- A Titan's Girdle on the lone Charizard against nine Rattata.
- A Swarm Standard on the Rattata.
- A Water Type Pennant on the two Squirtle.

That is the skill the mode is built around: read the bout, pick the side
your kit breaks.

**Balance approach:**

1. Every item has a measured rating (§9.2). The stall price and Spoils
   weight follow the rating.
2. `A(r)` is re-fit from the "median bot" every time the catalogue
   changes.
3. A spec holds that **no 3-item corner exceeds +30pp** on the reference
   set. It is checked over a sampled 300 of the C(26,3) combinations
   nightly, plus every named synergy pair on every PR.
4. A degenerate item (+15pp anywhere) fails the build, not a playtest.

### §4.5 Kit in multiplayer: the corner

Each side has **3 corner slots in total**. All fighter and corner items
count toward them, and charms never do. Backers on a side commit items
during the kit window, and the corner fills in **stake order** (highest
first, ties by earliest bet). An item that doesn't make the cut returns to
its owner unused. Duplicates are skipped. The live corner is visible to
everyone, including the other side, from the moment an item is committed.
Kits close 5 s before bets, so nobody snipes a corner in the last second
(§6.3).

---

## §5 Roster mode: your own Pokémon in the ring

**Owner:** *"a battle mode that uses or fights the Pokémon you've gathered
on adventures, e.g. a final-battle level that unlocks at 20+ Pokémon
acquired."*

### §5.1 The count

No Pokédex, seen/caught set or lifetime count exists. The only number is
the live roster size (`getRosterCount()`), and it falls when a Pokémon is
released. Decision 7 recommends **distinct species ever owned**:

- `profile.settings['dex.owned.v1']` is a base64 bitset over dex 1–1025,
  172 characters, and fits the scalar-or-string rule.
- It is set on every roster add (`canAddToRoster`'s success path, every
  `origin`) and backfilled once from the current roster's `dexNo`s.
- A new `Gate` kind, `{ kind: 'speciesOwned', n }`, reads a new
  `GateSnapshot.speciesOwned` (`gate.ts`, `gate-snapshot.ts`).
- Doc 21 OFF-1 holds: it is local and works offline.

It is reusable for any later Pokédex screen.

### §5.2 The Grand Exhibition (unlocks at 20 species)

The Finale may be replaced by **your team**:

- Pick 3–6 from your roster. Each is copied through `applyLevelSync` at
  the Finale's level cap: it caps the level and nothing else. Per the
  owner's doc 25 §5.1 rule, *"what the mat measures is the team the player
  built"*, so your moves, held items and IQ come along. The copy is
  discarded afterwards, so nothing is written to progression.
- Marowak's **Champion** side is generated live with N = 200 sims to land
  your team at 0.45–0.55. A legendary-led team only under Legends Night.
- It is double or nothing **on yourself**. You may only back your own
  side, and the hop-in bell always rings: you are their trainer.
- Payout and Renown are as for the Finale, plus 5 Renown and a once-only
  wall plaque on the concourse ("Team ___ fought here").

### §5.3 Guest bouts and rival exhibitions (later)

- **Guest bout** (10+ species): once per card, one side of a regular bout
  is drawn from your roster, level-synced into the bank's band and priced
  on the fly. *"Your Rattata are in the ring!"*
- **Rival exhibition** (MP): two backers' rosters fight while the room
  bets. Real-Poké Gallery bets on roster teams require each team's doc 62
  **seat seal**, so it rides the shipped attestation and is blocked until
  `PMD_REGISTRY_PUBLIC_KEY` is filled in. Without seals, a rival
  exhibition is Chips-only.

---

## §6 Multiplayer

### §6.1 Shape: seeded lockstep with a coordinator

Doc 10 §2.1 decides the buckets:

| State | Bucket | Writer | Sync |
|---|---|---|---|
| the card (matchups, archetypes, bells) | 1 | nobody | `mixSeed(runSeed, bout)` over the bank |
| bets, kits, corner | 3 | each backer → coordinator | intents → ordered `book` snapshots |
| bout seed | 3 | coordinator + every bettor's nonce | commit–reveal (§6.4) |
| the bout itself | 1 *after* the seed + inputs | the sim | every client simulates; per-turn `hash` |
| hop-in human inputs | 3 | the controller → coordinator | ordered `input` events |
| your purse, kit inventory, receipts | 2 | you | your save; others only see the book |

**Why lockstep, not streaming.** Doc 10 rule 3 says numbers cross the wire
once. Here the sim *is* bucket 1 once its inputs are fixed: `mulberry32` is
integer maths, and `@smogon/calc` uses only `+ − × ÷` and `Math.floor`
(pokeRound), which IEEE 754 makes identical in every engine. Phase 0's
fingerprint spec is what proves this, not this paragraph. So every client
derives the same numbers, and the wire carries only seeds, bets, kits and
the rare human input. A 50-viewer room costs bytes, not kilobytes, per
turn.

**The reconciler** is doc 10 rule 6:

- The coordinator stamps each turn's state hash (`floorStateHash` style)
  into a `turn` checkpoint.
- A client whose own hash differs has drifted. A browser engine's
  `Math.pow` is the plausible cause.
- That client stops simulating and asks for the coordinator's event batch
  from that turn (`colSnapReq`), then plays it. Bucket 3 is the fallback,
  and its mp-event-log line names the turn.

The `simVersion` must match to back a bout. A mismatched client joins as
Gallery and plays from batches.

### §6.2 Who is in a run

- **Backers:** up to 4 (`maxBackers`). Each has a purse, a kit and hop-in.
  A late joiner becomes a backer *between bouts* with a fresh 200-Chip
  purse, the same rule as the Stadium ("start from 0", doc 26 §10).
- **Gallery:** everyone else in the room. They watch, emote and
  Quick-Chat, and with decision 4 make one real-Poké bet per bout at the
  closing line.
- **The coordinator** is `electHost()` over the backers (lowest id), the
  same rule as tables and floors. It migrates on disconnect with the
  current book and bout index. Since the bout is seeded, a new coordinator
  resumes without losing it.

### §6.3 The betting windows

| t (s) | Backers | Gallery |
|---|---|---|
| 0 | reveal; coordinator sends `book{bout, commit=H(secret)}` | watch |
| 0–20 | bet (open line) + commit kit; live corner shown | watch |
| 15 | **kit close** | — |
| 20 | **bet close** → coordinator prices the closing line (N = 200 sims with the real corner, ~0.6 s) | — |
| 21–31 | — | bet (closing line) |
| 31 | **lock**; coordinator reveals `secret` → seed | lock |
| 32+ | bout at 2× | bout |

In solo every window is untimed. An MP backer who doesn't bet by the bet
close auto-bets the ante on the side the room backed more, a rule stated
on screen at the reveal. If they can't cover the ante, they drop to
Gallery for the rest of the card.

### §6.4 The seed and anti-cheat basics

- **Commit–reveal.** The coordinator picks a 32-bit `secret` and sends
  `H(secret)` at the reveal. Every accepted bet (backer or Gallery)
  carries a client nonce. After lock the coordinator reveals `secret`, and
  every client checks `H` and computes
  `seed = hash32(secret, sorted nonces, bout)`.
  - The coordinator can't grind the seed, because it committed before
    seeing any nonce.
  - A bettor can't grind it, because the secret is unknown.
  - Nobody can bet after the seed is known, because betting closed first.
- **Aborts.** A coordinator that sees a bad outcome at lock can still drop
  out. An unrevealed or invalid reveal refunds every bet in that bout. The
  peer is marked in the room's issue log and loses coordinator
  eligibility for the session. It can't win anything by aborting.
- **Validation.** Every message passes `parseColosseumMessage` before
  state changes (house rule). Senders are bound by transport id and stakes
  by `[ante, tableLimit]` against the sender's *declared* purse. A pure
  reducer orders the book.
- **Honesty.** Doc 38's "Trust limits" apply word for word. A player can
  edit or roll back their own save, friends can collude, and no peer
  checks another device's balance. Payouts are local, with no escrow. What
  this design *does* prevent is the realistic P2P cheats: seed grinding,
  late bets after the result is computable, forged sides or corner, and
  double pay. That is because receipts settle only against the book's
  accepted wager ids, as `casino.spar.v1` does. Decision 8 is the path
  to more.

### §6.5 Transports

There are two, as with `RHYTHM_TRANSPORT` (doc 26 §10.6):

- **Party:** new Trystero actions `colBook`, `colIntent`, `colEvent`,
  `colSnapReq` and `colSnap`, each name ≤ 12 bytes, behind `admittedOnly`.
- **Zosma:**
  - Add a public room `colosseum` to `WORLD_PUBLIC_ROOMS`
    (`libs/pmd-contracts/src/world.ts`) and a room-scoped msg action
    `colos` to `WORLD_ACTIONS`.
  - Size its budget in `apps/pmd-world/src/limits.ts` for the coordinator,
    like `rhythm: { rate: 6, burst: 20 }`.
  - **Deploy order:** the relay that allows `colos` ships before any
    client that sends it, because an older relay strikes unknown actions
    (20 strikes a minute is `bye{abuse}`).
- Each room is one run. The world room runs **one public card at a time**.
  Its backers are the first 4 to sit in the backers' box, and everyone
  else is Gallery. A party can always run a private card over its own
  mesh.

### §6.6 Disconnects

| Who drops | Effect |
|---|---|
| a Gallery bettor | their bet stands; it settles on their client when they see the result (or on rejoin, from `colSnap`) |
| a backer mid-bout | the bout continues; their controlled fighter (if any) returns to AI next turn; they settle on rejoin |
| the coordinator before lock | `electHost` picks the next backer; the open book is re-sent; unaccepted bets refund locally |
| the coordinator after lock | the bout is already seeded; the new coordinator continues the checkpoints from the last turn; human inputs not yet ordered are dropped (AI acts) |
| everyone | each client finishes the bout locally from the seed and settles; there is nothing to disagree about |

A reload refunds an unsettled bet (as `casino.spar.v1` does) and rejoins
as Gallery until the next bout. `BALANCE.colosseum.boutLifetimeMs`
(5 min) bounds any lost lock.

---

## §7 Where it lives

**Today.** Marowak stands on the plaza medallion of the Guild Grounds at
(404, 380), station `dojo` in `guild-grounds-stations.ts`. The dojo has
**no building and no interior**. Mazes and spars run inside `DungeonScene`
on `buildDojoArena`, and the dojo dialog is the whole front door. The
Stadium set the precedent for a walk-in venue on this map: a station, a
marquee arch drawn over it (`club-marquee.ts`) and an interior scene
(`ClubScene`), with nothing made solid so all eight approach octants still
reach the keeper (doc 32 §7).

**Recommendation (decision 6):**

- **Marowak hosts it.** The dojo dialog gains a **Colosseum** tab (rules,
  your Renown, "Walk to the arena") next to Mazes and Spar. The
  Colosseum's master of ceremonies is Marowak, which fits his want in
  doc 25 §1: names back on a wall, and the arena has a wall of champions.
- **An arena gate** is a new station `colosseum` on the Guild Grounds,
  east of the plaza and re-picked with `station-reach.ts` like the
  Stadium's move. It is a PixelLab stone arch (§8.3) with two braziers,
  and its keeper is **Hitmonchan** as the gate announcer. Walking in loads
  `ColosseumScene`. The arch is a hole, not a collider, as doc 32 §7
  requires.
- **From the square:**
  - a signpost on the north road ("Colosseum ↑"), per doc 32 §4's
    wayfinding;
  - a Colosseum node on the world map (doc 41);
  - a title-card poster on the bulletin board on Colosseum nights (Daily
    Card).

  The v5 painting is not touched, which keeps the owner's square art bar
  out of this project's critical path.
- **The existing dojo is untouched.** Mazes and spars keep their flows.
  Doc 38's spar betting stays as it is. A later phase may fold it into the
  Colosseum's book UI (open question 3).

**`ColosseumScene`** is a `DistrictDescriptor` (doc 26 §10.4 says a second
room should be one), with presence `colosseum`:

- **The concourse** (south band, walkable):
  - the bookie window (a **Meowth** from the casino's family business, so
    the stake control and receipts read as the Play Yard's; open question 1);
  - Kecleon's kit stall;
  - Marowak's podium and the wall of champions;
  - the backers' box stair.
- **The stands:** your avatar sits in the backers' box or the Gallery
  rows, and peers render with `PeerGhostLayer` (the club's rule).
- **The pit:** the camera swings to it on reveal and back to the concourse
  on settle.

---

## §8 Arena art and life

The owner's bar (memory `feedback-pmd-map-art-bar`, doc 42 §13): the
shipped Rescue Team / PMDO style, 1:1, a GBA palette. "AI-looking"
assembly is rejected. Every composed map is audited by script for opaque
pixels on crop edges, door clearance, baseline and grid alignment,
symmetry and stray dark seams, then self-reviewed 3× zoomed **before** the
owner sees it.

### §8.1 Layout (960 × 704 world px, 16 px cells, 60 × 44)

```
 y=0    ┌──────────────────────────────────────────────────────────┐
        │ NORTH STANDS: 4 stone tiers of crowd, flags on the rim   │
 y=176  │  torch     [ ODDS BOARD 128×64 ]     [ GONG ]     torch  │
        │ ┌─WEST──┐ ┌────────────────────────────────┐ ┌──EAST──┐ │
        │ │STANDS │ │ PIT 16×10 tiles @24 = 384×240  │ │ STANDS │ │
        │ │3 tiers│ │ RED gate (W)     BLUE gate (E) │ │3 tiers │ │
        │ └───────┘ └────────────────────────────────┘ └────────┘ │
 y=456  │ low wall + front-row crowd ("above" layer)  braziers ×4  │
 y=520  │ BACKERS' BOX (4)   ·   GALLERY ROWS   ·   MAROWAK'S PODIUM│
 y=600  │ CONCOURSE: bookie window · kit stall · wall of champions │
 y=704  └──────────────── south door → Guild Grounds ─────────────┘
```

- The pit is centred on the map's vertical axis, and the two gates mirror.
  The plaza circle must be centred to the roads: one of the v4 rejection
  notes was an off-centre plaza, so the layout script asserts it.
- The front-row crowd and the low wall draw on the "above" layer, so the
  pit reads as sunken, the same split as the square's above painting.

### §8.2 Animated props and the crowd

| Prop | Count | Frames | fps | Notes |
|---|---|---|---|---|
| brazier (pit corners) | 4 | 6 | 8 | glow via the lamp light layer (`lamp-light-layer.ts`, id contains `lamp`/`lantern` or `light: true`) |
| wall torch | 6 | 4 | 6 | small flame-only loop (doc 42 B4's "only the flame moves") |
| rim flag on pole (red, blue, gold) | 10 | 6 | 6 | per-placement offset frame so neighbours never sway together (square decor rule) |
| hanging banner (team colours) | 6 | 4 | 4 | swells on a KO (plays 2× for 1 s) |
| bunting string across the north rim | 3 | 4 | 4 | — |
| gong | 1 | 3 | — | struck on reveal and on the final KO; screen-shake free |
| odds board | 1 | static + code-drawn digits | — | the live line, the bout title, the turn counter |
| portcullis gates | 2 | 2 states | — | open on walk-out, close on settle |
| confetti / streamers | VFX | 8 | 12 | Finale win, upset win (p < 0.3) |
| KO dust burst | VFX | 6 | 15 | on faint |
| crowd drummer (a species whose sheet has a two-beat anim, picked by `audit-sprite-coverage.ts`) | 2 | sheet | — | beats on reveal; tempo ×1.5 in the Finale |

**The crowd, about 140 bodies.** These are real SpriteCollab Pokémon, not
generated ones: we already use their sheets, and generating lookalikes
breaks style and invites IP questions. The cost of a body is its sheet,
not its draw call (doc 26 §10.4: "fifteen Pokémon for ten sheets"). So:

- **Live front rows** (~48 bodies, 12 species × 4): ordinary sprites
  facing the pit, with `Idle` plus one cheer anim (`Hop`, else `Nod`, else
  `Idle` at 2×, through `ANIMATION_FALLBACKS`). Only those two anims load.
- **Baked back rows** (~90 bodies): drawn once per frame-phase into **4
  RenderTextures** (a 4-frame "crowd band" loop at 4 fps). That is one
  quad per band per frame, whatever the head count.
- **Reactions** are driven by the event log:

  | Trigger | Crowd reaction |
  |---|---|
  | crit, or a hit ≥ 30% max HP | a wave of cheers ripples outward from the pit side nearest the hit, staggered 40 ms per body |
  | KO | that side's fans (north = Red, south = Blue, by seat) jump and the other side "gasps" (a 2-frame shrink) |
  | upset finish | everyone jumps, plus confetti |
  | turn limit | a murmur |

- **Reduced motion** holds the crowd on Idle, stops the waves, and keeps
  the audio.
- **Budget.** The club measured 14 fps fully dressed on SwiftShader against
  25–28 in a district, and most of the gap was fill from painted
  primitives, not bodies. The arena is a tilemap plus atlas, so phase 2's
  acceptance is **≥ 20 fps median on SwiftShader at 1600×900 with 16
  fighters, crowd and props live** (`__pmdTestApi.frameStats()`). It also
  needs `spriteLoadStats()` ≤ 120 sheet requests for a bout.

### §8.3 PixelLab asset list (plan only, nothing generated)

The pipeline is `~/pokemon-assets/pipeline/pixellab/`: `pl.py` → `gen.py`
→ `pick.py` → `publish.py`, then `ingest.sh` → `serve-staging.sh` → test
with `?assets=` → `upload.sh`.

- PixelLab draws its own 1 px outline, so don't add another.
- Every sheet goes through `pixelize.py` with the Object-only palette, at
  ≤ 32 colours, with the doc 42 §2 prompt format.
- Credits go in `docs/asset-attribution.md`.
- Budget: about 180 generations of the 2,000-per-cycle plan, which resets
  2026-11-04.

| # | Asset | Tool | Size / frames | Notes |
|---|---|---|---|---|
| 1 | pit sand ↔ packed dirt | `create_topdown_tileset` | 16 px Wang set | the pit floor; chalk tile grid drawn by code, not baked |
| 2 | sand ↔ stone rim | `create_topdown_tileset` | 16 px Wang | the pit edge |
| 3 | stone tiers, seating steps (N, side, corner) | `create_tiles_pro` | 16 px, 3/4 view, 12–16 tiles | the stands |
| 4 | low pit wall + gate arches (W/E) | `create_map_object` | 96×72 each | mirrored pair from one generation, flipped, so they match |
| 5 | portcullis, open/closed | `create_object_state` on #4 | 2 states | — |
| 6 | brazier | `create_map_object` → `animate_object` | 32×48, 6 f | flame-only motion |
| 7 | wall torch | `create_map_object` → `animate_object` | 16×32, 4 f | — |
| 8 | rim flag on pole ×3 colours | `create_1_direction_object` → `animate_object` | 16×48, 6 f | recolour by palette swap, not 3 generations |
| 9 | hanging banner ×2 colours | `create_1_direction_object` → `animate_object` | 24×48, 4 f | Marowak bone emblem on the cloth |
| 10 | bunting string | `create_map_object` → `animate_object` | 64×16, 4 f | — |
| 11 | gong on frame | `create_map_object` → `animate_object` | 48×48, 3 f | — |
| 12 | odds board frame | `create_map_object` | 128×64 | blank panel; digits are code (`canvas-text`) |
| 13 | bookie window, kit stall, podium | `create_map_object` | 96×64, 96×64, 64×64 | the concourse; the doc 42 §1 overhang rule |
| 14 | wall of champions, plaque | `create_map_object` | 128×48; 24×24 | plaques are code-filled with team names |
| 15 | north-road signpost + arena-gate arch (Guild Grounds) | `create_map_object` | 24×36; 112×96 | the exterior; matched to north-v3's palette |
| 16 | chips (5 denominations), kit slot frame (3 states), bet slip, odds plate, "HOP IN!" badge | `create_ui_asset` | 16×16 chips, 24×24 slots, 9-slice frames | the DOM overlays |
| 17 | double-or-nothing coin spin | `create_ui_asset` → `animate_image` | 48×48, 8 f | the Finale prompt |
| 18 | confetti, KO dust | `vfx_workbench` | 64×64, 8 f / 6 f | exports to the particle manifest |
| 19 | new kit icons (Scope Lens, banners, drum, girdle, bell, horn, gem, pennant, charms) | `create_1_direction_object` | 24×24 item icons | the existing held-item icons are reused for the bands and scarves |

Composition is by script (`scripts/colosseum-map.py`), as with square v5,
and packed into one atlas (`square_v5_atlas.py`'s approach) so the arena
is one request, not about 100. **Acceptance before owner review:** the
art-bar audit above, the `audit-map-collision.ts` pass, and three zoomed
self-reviews of each tier, gate and corner.

### §8.4 Audio

| Need | Source | Status |
|---|---|---|
| concourse ambience | the dojo theme `blue_rescue_team/1-24-makuhita-dojo` | on the CDN |
| bout music | `BOSS_BATTLE_BGM` (`explorers_of_sky/1-19-boss-battle`) for bouts 5+, and a lighter EoS battle track for 1–4 | lighter track to be verified on the CDN |
| Finale | a dedicated EoS final-battle track | to be verified on the CDN |
| hits, moves, crits, misses | `BattleSfxService` (759 `DUN_*.ogg`) | shipped |
| crowd bed (30 s seamless loop), cheer swell ×3, gasp ×2, boo, applause tail, gong, chip clink, payout register | **new**, CC0 sources (Freesound CC0 / Kenney), recorded in `asset-attribution.md` | none exist in the repo today |

The crowd bed ducks under the music and swells with the crowd's reaction
level. There is a separate "Crowd" volume in audio settings
(`audio-settings/`).

---

## §9 Tuning

### §9.1 `BALANCE.colosseum`

```ts
colosseum: {
    startPurse: 200,
    ante: [10, 20, 30, 40, 60, 80, 100, 120],
    tableLimitShare: 0.5,                  // of purse, bouts 1–8
    favouriteBand: [[0.90,0.97],[0.85,0.92],[0.78,0.86],[0.70,0.80],
                    [0.64,0.74],[0.58,0.68],[0.54,0.62],[0.50,0.58],[0.48,0.55]],
    levelBand: [[8,15],[10,18],[13,22],[16,26],[19,30],[22,33],[25,37],[28,41],[30,45]],
    edgeOpen: 0.05, edgeClose: 0.08,
    multipleMin: 1.05, multipleMax: 10, multipleStep: 0.05,
    allowancePp: [0, 0, 4, 6, 8, 10, 12, 13, 14],   // A(r): re-fit by the harness
    bankSims: 1000, liveSims: 96, closingSims: 200,
    maxPerSide: 12, maxBodies: 16, maxSpeciesPerBout: 6,
    turnLimit: 40, sight: 16,
    stepMs: { x1: 540, x2: 270, x3: 180 },
    kitSlots: 3, kitStatCap: 1.5, kitStageCap: 2, sellShare: 0.5,
    spoilsPurse: 25,                       // × bout
    stallAfter: [3, 6], stallSize: 4, rerollCost: 20,
    hopInChance: [0, 0, 0.35, 0.35, 0.35, 0.35, 0.35, 0.35, 1],
    hopInTurn: [3, 8], hopInTurnMs: 8000, hopInPerRun: 2, heroBonus: 0.1,
    finaleMultiple: 2,
    cashOutChipsPerPoke: 2, cashOutCapPerDay: 3000,
    galleryMaxBet: 1000,                   // = casino.sparMaxBet; a wire constant
    maxBackers: 4,
    windowsMs: { bet: 20000, kitCloseBefore: 5000, gallery: 10000 },
    boutLifetimeMs: 5 * 60 * 1000,
},
```

### §9.2 The harness

`scripts/colosseum-sim.ts` runs in Node like the other scripts
(`--experimental-transform-types` with `ts-extension-resolver.mjs`), once
phase 0 makes the resolver's `EventBus` and `isDevMode` imports lazy. If
that slips, the fallback is a vitest config with `phaser.mock`, as the
goldens use. It has four commands:

1. **`bank`** builds the matchup bank (§2.2). It is parallel with
   `worker_threads` and writes `public/colosseum/bank.v<simVersion>.json`
   plus a report.
2. **`calibrate`** re-simulates a 10% sample of the bank with fresh seeds
   and checks realized vs book p per band, within ±2pp. It also checks the
   draw rate (< 3%) and bout length (median 22–32 steps).
3. **`items`** rates each kit item: its Δp on the **reference set** (200
   bank matchups with p ∈ [0.45, 0.55], N = 400 each, on both sides). It
   reports tiers, flags any item over its tier, samples 300 triples for the
   +30pp corner cap, and re-fits `allowancePp` from the median-bot's kit
   per bout.
4. **`runs`** plays 20,000 whole cards with **strategy bots**:

   | Bot | Strategy |
   |---|---|
   | `favourite` | always backs the favourite at the ante |
   | `underdog` | always backs the underdog |
   | `kelly` | ½-Kelly with Scouter-Lens p |
   | `median` | heuristic kit picks |
   | `synergy` | picks the side its kit fits best |
   | `human-random` / `human-greedy` | hop-in controllers |

   Output: EV per bet per bout, P(reach the Finale), P(bust by bout), the
   cash-out distribution, and Renown per run.

**Targets** (asserted by `runs --check` in CI-nightly):

| Metric | Target |
|---|---|
| book calibration | \|realized − book\| ≤ 2pp in every band |
| EV per Chip, no kit at the opening line | 0.94–0.96 (the 5% edge) |
| EV per Chip, `median` bot | 0.97–1.00 |
| EV per Chip, `synergy` bot | 1.04–1.12, *the skill premium* |
| P(reach Finale): `favourite` / `median` / `synergy` | ≈ 45% / 65% / 80% |
| median cash-out, `median` bot | 500–900 Poké; p90 hits the 3,000 cap |
| Gallery EV at the closing line, vs `human-greedy` hop-ins | ≤ 0.95, a real Poké sink |
| hop-in swing (`human-greedy` vs AI) | ≤ +8pp, or `e_close` rises to cover it |
| draw rate | < 3% |

**House edge, stated plainly.** Chips are free, so the 5% opening edge
exists for *tempo* (runs end) and to make kit skill matter, not to drain
the economy. The economy is protected by the cash-out cap. The **only real
house edge on Poké is the Gallery's 8% closing line**, which makes the
Gallery a Poké sink, the kind doc 24 §2 asks for.

### §9.3 The fingerprint

`simVersion` is a 32-bit hash of a fixed 64-matchup probe run through
`ColosseumSim` (each matchup's full event log). It is computed by the
harness and pinned by `colosseum-sim.golden.spec.ts`. Any combat change
that moves it fails that spec, and the fix is to regenerate the bank
(`pnpm sim:colosseum bank`) in the same PR. This is the combat-goldens
workflow (`pnpm test:goldens:update`) applied to odds.

### §9.4 On-the-fly estimates

Live estimates are needed for the Grand Exhibition, guest bouts, the
closing line and a bank-version mismatch. N = 96 to 200 sims run in a Web
Worker so the scene never stalls. A worker can't share `gameplayRng`'s
module state with the page, so the sim is self-contained.

Measured budget, to be verified in phase 0: one `calculatePMDDamage` call
builds two `@smogon/calc` Pokémon, about 20–50 µs. A bout is about 80–150
strikes, so N = 200 is about 1 s on desktop. If that's too slow, cache the
calc per (attacker, defender, move, level, stages) inside a sim run. That
is safe because the roll is drawn separately.

---

## §10 Phased delivery

Each phase ships on its own, is testable, and leaves the game coherent if
the next one never comes. The sizes are lane-sized estimates (S ≈ 1–2
days, M ≈ 3–5, L ≈ 6–10 days of focused agent work, including review
round-trips).

| Phase | Scope | Size |
|---|---|---|
| **0 Sim core** | `ColosseumSim`, `SimFighter`, events, `neutralSides`, kit hooks (12 MVP items), the RNG swap, lazy `EventBus`/`isDevMode`, the harness (`bank`, `calibrate`, `items`), the first bank, `simVersion` | **M–L** (~8 days) |
| **1 MVP: a solo run** | Colosseum tab in the dojo dialog; `ColosseumScene` v0 (the pit from the dungeon floor tileset `WesternCave1`, stands as primitive tiers, as in the club's "no new art" first pass); presenter (sprites, VFX, SFX, damage numbers, mini HP bars, side panels, speed 1/2/3×); betting / kit / spoils / stall DOM overlays; book from the bank; ante, table limit, Finale double or nothing; cash-out with the daily cap; receipts and reload resume; `__pmdTestApi.colosseum*` | **L** (~10 days) |
| **2 Arena art and life** | the PixelLab batch (§8.3), composed map + atlas, the arena gate on the Guild Grounds, the square signpost and world-map node, crowd (live + baked), props, reactions, camera jolts, crowd audio, reduced motion, the perf acceptance | **L** (~8 days + owner art review) |
| **3 Hop-in (solo)** | bell, `HumanController`, the 8 s timer, input prompts, Hero bonus, Entry Pass | **M** (~4 days) |
| **4 Party multiplayer** | `col*` party actions + parsers, coordinator, book reducer, commit–reveal, lockstep checkpoints + snapshot fallback, corner merge, MP hop-in rules, windows, late joiners, disconnects | **L** (~10 days) |
| **5 Zosma public + Gallery** | `colosseum` room + `colos` action (contracts, relay budgets, relay first), the backers' box seating, Gallery real-Poké bets at the closing line, Gallery receipts | **M–L** (~6 days, plus a relay deploy) |
| **6 Roster mode + Renown** | the `dex.owned.v1` bitset + backfill + `speciesOwned` gate, Grand Exhibition, guest bouts, Renown and the unlock tree, card variants | **M** (~5 days) |
| **7 Daily Card + polish** | a seeded daily card (`day-key.ts` / `daily-gen.ts`), local personal best, "watch again" replays, a tuning pass from real play | **S–M** (~3 days) |

**MVP = phases 0 + 1**, about 18 lane-days and one deploy. That gets the
whole solo loop in front of the owner in a plain arena, so the *game* is
judged before the art budget is spent.

### §10.1 Test plan per phase

| Phase | Unit (vitest) | E2E (Playwright) |
|---|---|---|
| 0 | `colosseum-sim.golden.spec.ts` (64-matchup fingerprint); **mirror fairness** (4,000 sims, 50 ± 2pp); `neutral-sides.spec.ts` (each of the four asymmetries is bypassed, and existing goldens are unchanged); RNG isolation (a sim step between two dungeon draws leaves the dungeon sequence identical); no-leader AI (a lone fighter engages and never idles 3 turns); kit hooks (each item's event lands on the right turn); bank parse + `simVersion` mismatch fallback | — |
| 1 | `colosseum-run.spec.ts` reducer (ante bust, table limit, Spoils, stall, draw refund, Finale accept/decline); book maths (clamps, step, overround); receipts (reload mid-bout refunds once, a cash-out commits once, the daily cap across two runs, a corrupt receipt fails closed); i18n keys in en/es/ja | `colosseum-solo.spec.ts` **@smoke**: open the dojo, start a seeded run, bet, kit, watch bout 1 at 3× to the result, assert the purse; `colosseum-reload.spec.ts`: reload mid-bout, the stake is refunded and the bout replays |
| 2 | layout script assertions (pit centred, gates mirrored, no opaque crop edges); `ANIMATED_OBJECTS` rates for every strip; crowd reaction mapping | `colosseum-arena.spec.ts`: walk from the square to the gate to the concourse, frame stats ≥ 20 fps median, sprite-load ≤ 120; screenshot diff of the arena at rest |
| 3 | bell is seed-derived and identical on two sims; controller swap and back; timeout → AI; Hero bonus | `colosseum-hopin.spec.ts`: press the real keys/pad through the bout (a hop-in, a move menu choice, a timeout) |
| 4 | book reducer (stake order, corner fill, duplicates, kit close); commit–reveal (a bad reveal refunds; a nonce changes the seed); checkpoint mismatch → snapshot; coordinator migration before and after lock; `parseColosseumMessage` fuzz | `colosseum-party.spec.ts` (two real P2P peers, as `dojo-seal.spec.ts`): both bet opposite sides, both see the same winner and hashes; one disconnects mid-bout and settles on rejoin |
| 5 | contracts: `colosseum` ⊂ `PresenceLocation`, `colos` in `WORLD_ACTIONS`; relay spec (room-scoped fan-out, budget, strike on the old relay); Gallery receipts | `zosma-colosseum.spec.ts`: three clients in the world room, two backers and one Gallery; the Gallery bet settles in Poké |
| 6 | bitset backfill and add; the `speciesOwned` gate; Exhibition level-sync copy writes nothing; the Champion generator lands in band | `colosseum-exhibition.spec.ts`: a 20-species fixture save unlocks and plays the Exhibition |
| 7 | the daily card is identical for two clients on the same day key | the smoke spec extended to the Daily Card |

The harness's `calibrate` and `runs --check` run **nightly**, not per PR
(the owner's lean-CI direction). The fingerprint spec runs per PR, because
it is milliseconds.

---

## §11 Risks and open questions

**Risks**

1. **Hidden asymmetry.** Beyond the four known (§3.1), the AI may carry
   more leader- or enemy-shaped assumptions. *Mitigation:* the mirror
   fairness spec is the phase-0 gate, and nothing ships until it is green.
2. **Cross-engine float drift** breaks lockstep. *Mitigation:* checkpoint
   hashes per turn with a bucket-3 snapshot fallback. The mp-event-log
   records the turn, so drift is measurable rather than a mystery.
3. **Performance on low-end devices** with 16 fighters, a 140 crowd and
   VFX. *Mitigation:* the baked crowd bands, 4 species per side, the
   atlas, and a measured acceptance bar in phase 2.
4. **Sprite load** for 6 species per bout plus 12 crowd species.
   *Mitigation:* reduced anim sets, preload during the reveal, and crowd
   species fixed per arena (cached across bouts).
5. **Gambling optics.** Poké is never bought with real money, and Chips
   are free, so this is a game of chance with play money, like the casino
   that already exists. Still, the copy avoids casino-marketing tone and
   shows odds honestly (the Scouter Lens makes the book's p visible). No
   loss-chasing prompts: the run's end screen offers Renown, not "try
   again to win it back".
6. **Economy inflation** from EV-positive builds. *Mitigation:* the daily
   cash-out cap (3,000), and Renown absorbs the overflow.
7. **Coordinator abuse** (aborting a bad seed, or lying in a snapshot).
   *Mitigation:* commit–reveal, refunds on abort, and every client
   simulating itself. A residual: a mismatched client trusts the
   coordinator's batch. That is stated, as doc 38 states its limits.
   Decision 8 is the real fix.
8. **Bank staleness** after combat changes. *Mitigation:* the `simVersion`
   spec fails the PR that changes combat, and a mismatch falls back to
   live estimates.
9. **Art rejection** against the owner's bar. *Mitigation:* the MVP is
   judged without art. Phase 2 starts with a concept (layout sketch plus 3
   style samples) for owner approval, as square v3 did.

**Open questions (smaller than the decisions)**

1. The currency's in-game name ("Chips" is a placeholder), and whether the
   bookie is Persian or a new NPC.
2. Should the Finale be guaranteed to ring the hop-in bell outside the
   Grand Exhibition? (The recommendation is yes.)
3. Fold doc 38's spar betting into the Colosseum's book UI later, or keep
   it separate?
4. Should Gallery bets count toward the day's cash-out cap? (The
   recommendation is no: they are already capped at 1,000 per bet and
   negative EV.)
5. A leaderboard for the Daily Card would need a server
   (`/pmd/colosseum/daily`). Local personal best only until the owner
   wants one.
6. Should the arena's crowd use the player's own roster species as "your
   fans" once roster mode lands? Cheap and charming, but it adds sheet
   loads.
