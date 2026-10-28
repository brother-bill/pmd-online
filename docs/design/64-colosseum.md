# 64 — The Colosseum: bet on the bout, back your side, hop in

_Provenance: **written by a planning run as a proposal** from the owner's
brief (2026-10-26), then **revised the same day with the owner's answers**
(the decisions below) and the measured numbers from **phase 0, which is
built** (pmd-online PR [#1148](https://github.com/brother-bill/pmd-online/pull/1148)). Every claim about the code was read at
pmd-online `cc427b87` (superproject `805019b7`). Line numbers drift, so a
child lane re-reads its lines before building on them. The owner's asks are
quoted or closely paraphrased and marked **Owner**. Everything else,
including every number not marked measured, is this run's recommendation._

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

**Decided 2026-10-26.** The owner answered the eight open choices from the
first draft of this doc and added a ninth (scale). They are recorded here as
decided; the rest of the doc is written to them. The small questions that are
still open are in §11.

1. **Run currency: real Poké, capped at 10,000.** **Owner:** *"real Poké
   buy-in, cap 10,000 max."* There are no Chips and no cash-out conversion.
   - **What the cap applies to.** The **buy-in** is 500–10,000 Poké in steps
     of 100, taken from **carried** Poké only, never the bank (doc 38's rule
     that banked money never funds a wager). The buy-in becomes the run's
     **purse**. **No single stake ever exceeds 10,000** (`maxStake`), the
     Finale included, however large the purse has grown.
   - **Ante, table limit, Finale.** Every bout before the Finale has a
     mandatory **ante** of 5–10% of the *buy-in* (rising by bout), staked on
     the side you back. You may stake more, up to the **table limit**: half
     the current purse, and never past 10,000. The **Finale** is *double or
     nothing, less the house*: the whole purse, up to 10,000, rides at the
     Finale's book multiple, which is held between ×1.7 and ×2.0. Anything in
     the purse over 10,000 is safe. You may cash out between any two bouts,
     and a purse that can't cover the next ante is cashed out for you.
   - **The house edge** is 6% on every bet at the book's own probability, and
     the payout is rounded down, never up (§1.3). The book prices the backed
     side *with an average kit already on it* (the allowance), so a player
     who just backs the favourite gets back about 0.95 of every Poké staked,
     and the best-informed bot about 0.975 (§9.2).
   - **Why it can't print Poké.** The owner's mitigation is the kit's shape:
     upgrades are **randomized, plentiful and subtle**, so a great build is a
     few points, never a swing (§4). Phase 0 found "subtle" has to be very
     small: a big army turns a small stat edge into results, so +1% Atk on
     a side is worth 0.4pp of win chance in a small bout and 1.7pp in a
     30v30, and regen compounds every turn. A point is therefore +0.12% of
     a stat and +0.01% regen (+1% at the first draft's values made the strongest kit worth +32pp at the
     Finale; +0.2% still let the best-informed bot return 1.01 per Poké).
     Every number is in `BALANCE.colosseum` and can be retuned the same
     day. The phase-0 harness measures it: see §9.2 for the measured EV of every strategy bot and the strongest build.
   - **Payout charms are gone.** The first draft's Lucky Ribbon, Hot Streak,
     Fat Purse, Safety Seal and Double Down each added EV directly. With real
     Poké they would be a tap, so the kit is battle affixes only.
   - **Anti-farming guard: yes, a daily net-win cap of 30,000 Poké.** Once
     a player's net Colosseum winnings for the UTC day reach it, Marowak
     closes the gate until tomorrow; a run in progress finishes. *Why keep
     one when every strategy is below 1.0 EV:* (a) the EV is measured, not
     proven, and a build or a combat change nobody has simulated yet could
     be positive; the cap bounds what that mints per player per day while
     the harness catches up; (b) a save is client-authoritative (doc 38's
     trust limits), and the cap bounds what a reload or rollback exploit is
     worth; (c) it costs an honest player almost nothing: no single run of
     the plain bots reaches it, and the best-informed bot's runs reach it
     0.6% of the time at the 10,000 buy-in. One day can mint at most the
     cap plus one run's best case.
   - **Reload closes no loophole.** The bout seed is drawn (crypto) **when
     the bet locks** and is saved with the bet, so a reload *replays the
     sealed bout* instead of refunding it (§1.4). There is nothing to gain
     by reloading a bout you are losing.
2. **Upgrades: a Kit on your backed side.** **Owner:** a Backer's Kit of 3
   slots, filled with **many small, randomized upgrades**. A piece is a
   rarity-sized budget of points rolled into one to three affixes (+0.36%
   Atk, +0.01% regen a turn, +0.48% Fire-type damage, …). It equips onto the
   side you bet on, after you bet (§4).
3. **Players: 4 backers per run, plus a Gallery.** As recommended.
4. **Gallery: real-Poké bets, capped at 1,000.** As recommended, at the
   closing line with an 8% edge. One bet per bout, no kit, no hop-in. A
   Gallery win counts toward the bettor's daily net-win cap (§6.3).
5. **Hop-in: your side only.** You may only take a fighter on the side you
   backed (§3.6).
6. **Venue: Marowak's Colosseum tab, and an arena gate on the Guild
   Grounds.** As recommended (§7). **2026-10-27:** the tab is gone; the
   arena building and Hitmonchan's gate are the way in.
7. **"20+ Pokémon": 20 distinct species ever owned.** As recommended (§5.1).
8. **Referee: P2P.** A coordinator with seeded lockstep and commit–reveal
   seeds; the world relay still simulates nothing (§6).
9. **Scale: the bouts grow to a huge size, 30v30, if performance allows.**
   **Owner (new):** battles grow every bout and end huge. Phase 0 measured
   it: a 30v30 bout simulates in about 110 ms, so the sim is not the
   limit, and the presenter has a budget to fit it (§3.7). The ladder now
   grows from a 2v1 opener to a 30v30 Finale (§1.1).

---

## §0 In one screen

- **The pitch.** *"How many Rattata does it take to beat a Charizard?"*
  The Colosseum asks that question nine times a run and lets you bet real
  Poké on the answer. Two AI teams fight a sped-up, turn-based PMD battle on
  our own combat code: `CombatResolver`, `calculatePMDDamage`, `EnemyAI`,
  `StatusEngine`, 4 moves each, and the real move particles and battle SFX.
  It is seeded but not predictable. Every roll is live, so upsets happen.
- **It grows.** Bout 1 is a 2v1 or a 3v2 in a small pit. Every bout is
  bigger, and the Finale is a **30v30** in a pit more than twice the size
  (§1.1, §3.7).
- **The run.** You buy in with 500–10,000 carried Poké, and that is your
  purse. A card is **8 bouts plus a Finale**. Each bout has five steps:
  1. **Reveal and scout** the two sides.
  2. **Bet** at the bookmaker's opening line: at least the ante (a rising
     share of your buy-in), at most half your purse, never more than 10,000.
  3. **Kit**: your 3 kit slots equip onto the side you backed.
  4. **Watch**, and maybe hop in.
  5. **Spoils**: take 1 of 3 random kit pieces, free. Kecleon's stall opens
     before bouts 4 and 7.

  The Finale is **double or nothing, less the house**: the whole purse (up
  to 10,000) at ×1.7–×2.0 on a near coin flip, or walk out with it.
- **"Harder to tell."** Every bout comes from a bank of matchups whose win
  probability was measured in seeded sims. The favourite's band narrows
  from 80–92% in bout 1 to 50–56% in the Finale. The knob is the head
  count: given an elite side, the generator binary-searches how many
  fighters the horde needs to land the band, and in half the rows the
  horde is the favourite, so the paper favourite often isn't.
- **Odds.** Payout multiple = (1 − 6%) / p, rounded down, where p already
  assumes the backed side carries an average kit. A better-than-average kit
  is a small edge on one bet, never a money machine: §9.2 measures it.
- **Sim.** A pure, synchronous `ColosseumSim` (`shared/lib/colosseum/`,
  **built in phase 0**) reuses the resolver, AI, status engine, PP tracker
  and pathfinder, not the 6.8k-line leader-centric `TurnEngine`. Both sides
  fight as true equals (`neutralSides`). A 30v30 bout simulates in about
  110 ms; the presenter plays its event log at 2–3×.
- **Multiplayer** is seeded lockstep. A coordinator (`electHost`) commits
  to a secret, and the seed mixes that secret with every accepted bet's
  nonce. It is revealed only after betting closes. Every client runs the
  sim itself, and per-turn hashes catch drift. Only seeds, bets, kits and
  human inputs cross the wire. There are two transports, as at the
  Stadium: the party mesh, and a new public Zosma `colosseum` room.
- **Where.** Marowak's Colosseum, through an arena gate on the Guild
  Grounds: a walkable concourse with the bookie, the kit stall and the gate
  to the stands, over a sand pit ringed by stone tiers and a crowd that
  cheers big hits and KOs.
- **MVP** is a solo run in a primitive-built arena (phases 0 and 1). Phase 0
  is built (§10). After that come arena art and life, solo hop-in, party
  multiplayer, public Zosma plus the Gallery, roster mode, and the Daily
  Card.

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
3. **Build synergy as the skill.** HMD's Relics map to our Kit, made of
   many small randomized pieces. The fun is finding the side your kit fits
   and tilting the book a little (§4), never breaking it: the stakes are
   real Poké.
4. **Light intervention.** HMD's consumables map to our hop-in (§3.6).
5. **Collection-only meta, no grind power.** HMD's own lesson. Renown
   unlocks cosmetics and card variants, never power or payout (§1.5).
6. **A Daily mode**, because we already have seeded day keys (§10, phase 7).

What we add that HMD doesn't have is **betting and odds**, a **shared
multiplayer crowd**, and **your own adventure Pokémon** in the ring.

### §1.1 The run card

| Bout | Name on the card | Bodies (both sides) | Levels | Favourite band | Pit (tiles) | Ante (of buy-in) |
|---|---|---|---|---|---|---|
| 1 | Opening Bell | 3–5 | 8–14 | 0.80–0.92 | 16 × 10 | 5% |
| 2 | — | 5–8 | 10–17 | 0.76–0.88 | 16 × 10 | 5% |
| 3 | — | 8–12 | 13–20 | 0.72–0.84 | 18 × 12 | 6% |
| 4 | — | 12–18 | 16–24 | 0.67–0.79 | 22 × 14 | 7% |
| 5 | Main Card | 18–24 | 19–28 | 0.62–0.74 | 24 × 16 | 8% |
| 6 | — | 24–32 | 22–31 | 0.58–0.68 | 28 × 16 | 9% |
| 7 | — | 32–42 | 25–35 | 0.54–0.63 | 30 × 18 | 10% |
| 8 | Co-Main | 42–52 | 28–39 | 0.51–0.59 | 32 × 20 | 10% |
| F | **The Finale** | **56–60 (≈30v30)** | 30–42 | 0.50–0.56 | **34 × 20** | **whole purse ≤ 10,000** |

All of it is `BALANCE.colosseum.ladder` (§9.1). The opener tops out at
0.92, not the first draft's 0.97: past that, the book's ×1.05 floor would
pay a heavy favourite more than it's worth, and with real Poké that is a
tap (§1.3). No side is ever more than
30 bodies (`maxPerSide`) and no side fields more than 4 species
(`maxSpeciesPerSide`), because sprite sheets cost requests.

- **Ante.** You must stake at least the ante each bout, on a side. If your
  purse is below the ante when the betting window opens, the run ends and
  the purse is paid out ("Marowak shows you the gate"). The rising ante is
  the pressure, and the house's steady take.
- **Table limit.** Before the Finale a stake is at most half the purse
  (`tableLimitShare`), and never more than 10,000 (`maxStake`). That keeps
  early all-ins from deciding a run and makes the Finale feel different.
- **Spoils** follow every bout, win or lose: take 1 of 3 random kit pieces,
  free (§4). A full kit swaps a piece out.
- **Kecleon's stall** opens before bouts 4 and 7 with 4 random pieces at
  2% / 3.5% / 5% of the buy-in (common / uncommon / rare), paid from the
  purse. It refuses a sale that would leave the purse short of the next
  ante.
- **Run time target:** 15–22 minutes. Early bouts take 15–25 s; a 30v30
  Finale about 40–60 s at 2× (§3.7).

### §1.2 The betting flow (one bout)

```
REVEAL ──► BET (open line) ──► KIT ──► [MP: kit lock → CLOSING LINE → GALLERY BETS] ──► LOCK + SEED ──► BOUT ──► SETTLE ──► SPOILS / STALL
```

1. **Reveal.** Marowak's title card ("Nine Rattata vs Charizard!", or for
   a Finale "Thirty against thirty!"). Both sides walk out of the gates. A
   scouting panel lists each side by species: count, level, types, the 4
   moves (hover or focus shows power, type and range) and any
   generator-assigned held item. With 30 on a side the panel groups by
   species, which is why a side has at most 6.
2. **Bet.** Pick Red or Blue, then a stake with the casino's stake control
   (`BALANCE.casino.betStep` grain, quick bets, ½, Max), bounded by
   [ante, table limit]. The opening line shows as payout multiples
   ("Red ×1.25 · Blue ×3.60"). The multiples *are* the book's probability,
   so there is no information charm.
3. **Kit.** Your 3 kit slots equip onto the side you backed (§4.3). The
   panel shows what they add up to on *this* side ("+6.1% Atk, +3.0%
   Fire"), since type and head-count affixes depend on the side. In solo
   this step is untimed. In MP it is 20 s, and kits close 5 s before bets
   do (§6.3).
4. **Lock.** Bets and kits are final, and the bout seed is fixed: drawn
   with `crypto.getRandomValues` in solo and saved with the bet, or the
   commit–reveal seed in MP (§6.4).
5. **Bout** (§3). An optional hop-in bell may ring (§3.6).
6. **Settle.** A winning bet returns stake × multiple, rounded down. A draw
   (a double KO, or equal HP% at the turn limit, as in doc 25 §5.3) returns
   the stake. The purse animates.

### §1.3 Odds and payout

For side X in bout r:

- `p(X)` is P(X wins), measured over the bank's sims (§2.2). Draws are a
  push, so a side is priced on the decided bouts.
- `p_book(X) = p(X) + A(r)`, where `A(r)` (`allowancePp`) is the
  **measured** lift of the average kit for bout r (§4.4). Each side is
  priced *as if it were the backed and kitted side*, so
  `p_book(Red) + p_book(Blue) > 1`: the book's overround.
- **Opening multiple** `m_X = clamp(floor_0.05((1 − e_open)(1 − p_draw) / p_book(X)), 1.05, 10)`,
  with `e_open = 0.06`. Rounding down is part of the edge.
- **The Finale** clamps to [1.7, 2.0] instead: double or nothing, less the
  house. A clamp floor can hand the favourite an edge (a 60/40 Finale at
  ×1.7 returns 1.02 per Poké), so **the bank only ships Finale rows whose
  price is honest unclamped** (`priceIsHonest`: every side's EV at the
  book's own p is at most 1 − e/2). In practice that means near-even
  Finales, which is the point of a Finale.
- **Closing multiple** (Gallery only, MP only) uses the same formula over
  `p_close(X)` = the bank's p plus the *actual* locked corner's lift from
  the fitted lift model (§9.2), with `e_close = 0.08`. No live sims are
  needed at lock, which matters at 30v30.

All of it is `BALANCE.colosseum` (§9.1): `edgeOpen`, `edgeClose`,
`multipleMin/Max/Step`, `finaleMultipleMin/Max`, `allowancePp`.

### §1.4 Money: Poké in, Poké out

| | |
|---|---|
| **Buy-in** | 500–10,000 carried Poké (`PmdProfile.money`), steps of 100; the bank never funds it |
| **Purse** | the run's money; starts at the buy-in |
| **Stakes** | ante ≤ stake ≤ min(½ purse, 10,000); the Finale is the purse up to 10,000 |
| **Payout** | stake × multiple, rounded down; a draw is a push |
| **Spends** | Kecleon's stall (2–5% of the buy-in a piece) |
| **Out** | cash out between bouts, bust (purse < ante), or after the Finale: the purse returns to carried Poké |
| **Daily guard** | net Colosseum winnings ≥ 30,000 today → the gate closes until the next UTC day |

- **Receipts.** The run lives in `profile.settings['colosseum.run.v1']`, a
  JSON string as the casino does it (`save-schema.ts` admits only flat
  scalars or strings). It holds the buy-in, purse, bout index, kit, the
  open bet **and its sealed seed**, and the terminal state. The buy-in is
  debited from carried Poké in the same `SaveService.mutateProfile`
  transaction that writes the receipt; every settle is one transaction
  followed by `SyncService.markDirty()`; the payout and the receipt's
  terminal state commit together, so a run can't pay twice.
- **Reload replays, it doesn't refund.** A reload mid-bout finds the open
  bet with its seed and kit, re-simulates the bout from that seed (the sim
  is deterministic) and settles it. The first draft refunded an unsettled
  bet, as `casino.spar.v1` does; with real Poké and a solo seed that would
  let a player reload every bout they see going badly.
- **Daily counter:** `profile.settings['colosseum.day.v1']` =
  `{ dayKey, net }` (`day-key.ts` from the contracts). Net is wins minus
  losses across runs and Gallery bets.
- **Trust limits.** Doc 38's apply word for word: the save is the
  player's, and nothing here stops an edited save. What the rules above
  stop is every *in-game* way to turn the Colosseum into a tap.

**Double or nothing.** Before the Finale reveal Marowak asks: *"Walk out
with your purse, or put it on one bout?"* Walking out pays the purse out
now. Accepting stakes the whole purse, up to 10,000, at the Finale's
multiple (×1.7–×2.0). You pick your side after the reveal, and your kit
equips onto it. A draw returns the stake. Win or lose, the run ends.

### §1.5 Meta progression (Renown)

Renown unlocks *variety and cosmetics*, never power or payout. This is
HMD's lesson, doc 21's rule that the dojo never writes progression (doc 25
§2.3), and with real Poké it is also an economy rule:

- **Arena cosmetics:** banner colours for your backer box, a crowd-wave
  emote, your team name on the board, a plaque on the wall of champions.
- **Card variants:** "Legends Night" (a legend-led Finale), "Swarm Night"
  (counts only), and later the Daily Card's personal best.
- **No kit unlocks.** Every affix kind is in the pool from the first run,
  because a Renown-gated affix would be a power unlock with a price on it.

Renown is 1 per bout survived plus 5 for a Finale won, in
`profile.settings['colosseum.meta.v1']` = `{ renown, unlocks[] }`. It is
local and client-authoritative, like the Daily Dig (doc 34): there is no
server answer, so no gate can depend on it, by the offline rule (README).

### §1.6 Formation placement (owner, 2026-10-26)

Before a bout is sealed, the player arranges **the side they backed** on a
tile grid inside its half. The other side keeps the default line-up; the
player never moves it.

- **The area.** `formationArea(pit, side)`: the side's front line
  (`frontColumn`, `frontGap` = 5 open columns between the two lines) and
  `formationDepth − 1` = 2 columns behind it, every row of the pit. The
  depth limit is what stops a ranged team being parked out of reach.
- **The default is the auto layout** (`spawnTiles`), so pressing Start
  straight away is the bout as it was. A formation equal to the default is
  sealed as no formation at all.
- **The seal.** `ColosseumBet.formation` holds the backed side's tiles,
  in fighter order (`isFormation` on read: ≤ `maxPerSide` whole,
  non-negative tiles). The sim re-checks it (`validFormation`: the right
  count, inside the area, no tile twice) and falls back to the default when
  it fails, so an edited save cannot stand a fighter in the enemy's half.
  A reload replays the sealed seed with the sealed formation.

**Input.** The overlay is `app-colosseum-placement`, built from the
lib: a column of `libGameBtn` buttons in the lib's strong focus scope
(`lib-game-focus-strong`, the HUD's ring; no component focus CSS). In the
menu it claims the dialog bridge (`DialogService.claimInput`) on top of the
HUD's claim, so the bridge walks its own buttons and Ⓑ is Back; in the grid
the claim is `selfDriven`, so a press never both moves the cursor and walks
focus. Two modes, so the arrows never mean two things at once:

| | Keyboard | Pad | Pointer |
|---|---|---|---|
| Menu (on open): Start the bout, Move fighters, Reset, Back | arrows / WASD, Enter or Space, Esc | d-pad, Ⓐ, Ⓑ | click a button |
| Grid (Move fighters) | arrows / WASD walk the cursor; Enter or Space picks up and puts down (onto a fighter: they swap); Esc puts a held fighter back, then returns to the menu | d-pad, Ⓐ, Ⓑ | click a fighter, then a tile, in either mode |

The grid cursor lives in Phaser (`drawPlacement`): a 4 px gold frame on a
dark keyline with corner ticks, pulsing, drawn over the fighters so no body
hides it; the area is shaded in the side's colour with its grid. A polite
live region reads the cursor's row, its line from the front and who stands
there, and "Holding X" while a fighter is carried. While placing, the
camera frames the pit to the left of the panel (`PLACEMENT_PANEL_PX`), so
the panel never covers the area.

**A placed formation is priced on its own.** The bank's line is for the
default line-up, and placement moves the odds far more than a kit does.
Measured on the bank's rows (`regime` probe, 100 sims a side):

- Re-ordering the default tiles only (invert, strong in front, melee in
  front, random): mean best heuristic +1.5pp, max +11pp. Small.
- Moving them inside the depth-3 area (one column back, a 2-deep block,
  staggered, one row up or down, spread): **mean best +14.1pp, median
  +12pp, max +62pp**. One row up or down alone swung a row by ±30pp.
  Fighters that meet a column later, or out of line, fight the enemy a few
  at a time, and that decides 30v30s.

A heuristic worth 12pp on the median row is a tap against a 6% edge, so
**Start on a moved formation does not seal it at the bank's line**:

1. The book simulates the matchup with that formation and the run's kit
   (`estimateFormationOdds`) on `formationPriceSims[bout]` seeds (400 for
   the small bouts down to 200 for the Finale), each seed derived from a
   hash of the matchup, the side and the tiles (`formationSeed`), so the
   same placement always gets the same price.
2. Its probability is the measured share plus `formationNoiseK` = 3
   standard errors: `p_book = p̂ + 3·sqrt(p̂(1 − p̂)/N)` (2 until
   2026-10-27; at 2 the oracle formation bot found a Finale-eve placement
   the noise flattered, §9.2). The kit is in the
   sims, so no `allowancePp` is added; the noise margin stands in for it.
   The margin is what keeps a player who tries many placements from
   finding one that the noise flattered.
3. The multiple is the same formula, steps and clamps as §1.3
   (`formationMultiple`), at that upper share, with the floor lowered to
   **×1.01** and **0.01 steps below ×1.2** (`multipleMin`,
   `multipleFineStep`, `multipleFineBelow`), and that ×1.01 floor at the
   Finale too, instead of its ×1.7 (a 75% Finale formation was refused
   under the first draft's ×1.25 Finale floor).
   **Owner (2026-10-27): price formations, don't refuse them.** The first
   rule refused any placement whose clamped multiple paid more than
   `1 − e/2` at the book's p: a 75% Finale formation, a 93% opener. They are
   priced now, however good.
   **The one refusal is a lock.** A placement is refused only when
   `upper × ×1.01 + draw > formationMaxEv` (1): even the lowest multiple
   the book pays would return more than the stake on average, at the
   *pessimistic* estimate. With 400 trials that is a side that won about
   96% of them or more (about 94.5% of the Finale's 200). It is the one exploitable bet: one that cannot
   lose, stakeable every bout. Marowak says so (*"it won nearly every one of
   his trial bouts, so even ×1.01 would pay out more than it risks"*) and
   offers the line-up's line instead.
4. The overlay shows the price against the line-up's: *"Your formation
   pays ×N. The line-up's line was ×M."* with **Bet at ×N**, **Keep
   placing** and **Back**, or only the last two on a refusal (a lock). The menu is
   **Stop pricing** while the sims run, with a percentage.
5. `ColosseumRunService.placeBet` takes a placed formation only at the
   price `priceFormation` quoted for exactly that placement, on that
   receipt revision; anything else is refused (`price`).

The sims run on the main thread a slice at a time (24 ms, then the frame
goes back), about 1–2 s for a small bout and up to ~9 s for a 30v30
Finale at 45 ms a bout. A Web Worker (§9.4) would take it off the frame;
the slices keep the arena drawing meanwhile. Results of the oracle
formation bot, which picks the best of eight placements by their *true*
odds after the book has priced them, are in §9.2.

---

## §2 Matchup generation and the difficulty curve

### §2.1 Archetypes

A bout is drawn from an **archetype**, then sized. Every archetype has an
**elite** side (fewer, stronger bodies) and a **horde** side whose head
count is the knob; the name on the title card comes from the archetype.
Weights per bout, pools and shapes are data in `COLOSSEUM_ARCHETYPES`
(`shared/config/colosseum.config.ts`, **built in phase 0**), as doc 25
§5.4 puts dojo shapes in `dojo.config.ts`.

| Archetype | Elite vs horde | Example | Elite share | From bout |
|---|---|---|---|---|
| **Swarm vs Giant** | giants vs small fry | 9 Rattata vs Charizard; 24 Zubat vs 4 Onix | 10–30% | 1 |
| **Evolution line** | final stages vs their base stage | 3 Charmander vs Charizard | 15–35% | 1 |
| **Type clash** | the type advantage sits on the *horde* | 14 Squirtle vs 6 Arcanine | 40–50% | 3 |
| **Warband** | mixed mid-stage teams | Primeape + Haunter + Growlithe vs a mixed horde | 35–50% | 2 |
| **Legend vs Horde** | 1–3 legends vs many | Zapdos vs 14 Geodude | 1–3 bodies | 6–7 (three legends and a full horde are only 33 bodies) |
| **Spectacle** | legends and a mega at the head of a varied army, each side | Latios + Mega Steelix + Charizard, Machamp, Nidorina, Arbok vs Registeel + Entei + Mega Altaria + Scizor, Heracross, Nidorino | 47–50% | the Finale only, always |

Late bouts favour the balanced archetypes (type clash, warband), because
a 30v30 Finale is two armies, not a giant and a crowd: a horde holds at
most 30, so in a big bout the elite side grows to make up the head count.

**Roster variety (owner, 2026-10-26).** The Mirror archetype is gone. The
owner's Finale was Arbok ×14 + Furret ×14 against the same two species with
the same moves, and an earlier bout was 8 Staravia + 7 Furret against 8
Furret + 8 Staravia. So the generator now holds four rules, and the bank
spec checks every shipped row against them:

1. **No species on both sides.** Each side's picks exclude the other's.
2. **More species as the card goes on:** at least
   `minSpeciesPerSide[bout]` (1, 1, 2, 2, 3, 3, 3, 4, 5) when the side has
   that many bodies, and at most `maxSpeciesPerSide` (6).
3. **Bodies of one species differ.** Each fighter's level is the side's
   level ± `levelSpread` (1). The first fighter of a species gets the four
   moves EoS would give it at that level; later ones swap one or two of
   them for older moves from the same learnset. The generator also drops
   moves the arena AI never uses: Foresight, Odor Sleuth and Miracle Eye
   (`COLOSSEUM_IDLE_MOVES`), and every self-cast status move the AI does
   not pick (`EnemyAI.mayChoose`).
4. **The Finale is always the Spectacle.** Each side's stars are two
   legends and a mega (elite) or one legend and a mega (horde), followed by
   an army of giants and mid-stage species. Shinies roll per fighter at
   `shinyChance[bout]` (1% early, 12% in the Finale). A mega fights on its
   mega forme's dex stats and types and shows its mega coat.

**Which megas.** The CDN was checked species by species
(`assets.tahatime.com/sprites/<id>/manifest.json`, the variant names).
`COLOSSEUM_MEGAS` lists the 21 megas with a full animation set there:
Charizard X, Gengar, Aerodactyl, Lucario, Tyranitar, Steelix, Houndoom,
Absol, Manectric, Gardevoir, Gallade, Kangaskhan, Alakazam, Banette,
Altaria, Glalie, Lopunny, Sableye, Mawile, Medicham and Camerupt.
**Charizard Y has no art** (only `Mega_X` ships), so it is not in the
pool. Sceptile's mega ships 3 animations and Skarmory's has no dex entry,
so both are left out. Every candidate species ships a Shiny variant.

### §2.2 Hitting a probability band

The **bank** is generated offline (§9.2) and is the shipped source of
matchups. `colosseum-generator.ts` (phase 0):

1. **Propose.** Draw an archetype by the bout's weights, a total head count
   in the bout's `bodies` range, the elite share, the horde's level in the
   bout's `levels` range and the elite's level gap above it, and up to 4
   species per side from the archetype's pools. Each species' moveset is
   `getDefaultMoveset(species, level)`, and a species with no damaging move
   at that level is dropped (doc 25 §5.1 counted 86 such pairs). Which
   colour the elite wears is a coin flip.
2. **Aim.** Draw a target favourite share in the bout's band, then a coin
   flip for *which* side is the favourite. Half the rows make the horde the
   favourite, so the paper favourite (the elite) is the sim's underdog:
   the deception the late bouts need.
3. **Size it.** The elite's win share falls as the horde grows, so the
   generator **bisects the horde count** within the bout's head-count range
   at `bankSizingSims` (48) per probe. That is literally "how many Rattata
   does it take", and it is why the count is the headline. If no count in
   range can reach the target, the elite's level moves 2 and it tries again
   (up to 5 times), so late bouts stay inside their head-count band.
4. **Measure.** The sized matchup is measured at `bankSims` (400) and kept
   only if the favourite's share is inside the band and the price is honest
   (§1.3); if it lands just outside, the neighbouring count gets one more
   measurement before the candidate is dropped.

Rows store the frozen movesets, so the async learnset load never happens at
bout time. The bank ships as `public/colosseum/bank.v<simVersion>.json`,
one row per line, fetched once; the card draws from it with
`mixSeed(runSeed, bout)`. A client whose fingerprint differs from the
bank's falls back to on-the-fly estimates (§9.4).

**The first bank (phase 0):** 93 rows from 244 candidates
and 76,400 sims, 29 minutes on 10 processes. The target size
is about 400 rows a bout for launch; at 30v30 that is the nightly job's
work (≈ 0.11 s × 400 sims × 400 rows ≈ 5 CPU-hours for the Finale alone),
so phase 1 ships with the phase-0 bank topped up, not regenerated.

### §2.3 Roster-size, level and stat scaling

- **Bodies:** from 3–5 in bout 1 to 56–60 in the Finale; at most 30 per
  side and 10 species per side (§2.4). A 30-body side is at most 10 sprite sheets (a
  shiny or a mega is one more coat), not 30:
  a full variant is about 177 requests and 318 KB, so the arena loads only
  `COLOSSEUM_FIGHTER_ANIMATIONS` (Idle, Walk, Attack/Shoot/Charge, Hurt,
  Faint), at most 20 species a bout.
- **Levels:** 8–14 in bout 1, rising to 30–42 in the Finale
  (`BALANCE.colosseum.ladder[r].levels`). The horde's level is drawn first
  and the elite sits 1–15 above it by archetype.
- **Stats:** `createEntityStats(species, level)` (IV 15, EV 0) is the same
  body a wild spawn gets. Damage is recomputed from species and level
  inside `calculatePMDDamage`, so every buff goes through `combatBonuses`,
  `statStages` or statuses, never raw stats (§4.3).
- **Types:** the PMD chart (`pmd-type-effectiveness.ts`: ×1.4 / ×0.7 /
  ×0.5). ×1.4 is gentler than mainline, so levels and counts can beat
  types, which is what makes "type clash" a real archetype.
- **Generator items:** from bout 3 the generator may give fighters
  existing `held` items such as Power Band or Defense Scarf. They are part
  of the matchup, priced into the bank, and visible on the scouting panel.
  They are not kit. (Not in the phase-0 generator; phase 1.)

### §2.4 Roster reuse (owner, 2026-10-27)

**Owner:** *"you cant use the same pokemon in another bout"*, and a side
of thirty should not be eight Arbok.

- **No mirror** (unchanged): no bout puts a species on both sides.
- **Copies per side scale with the side** (`copiesCap(n) =
  max(2, ceil(n / 8))`, `speciesCopies`): 2 up to 16 bodies, 3 up to 24,
  4 for a 30-body side. The generator draws enough species for the cap
  (`speciesSlots`' floor is `ceil(n / cap)`, at most `maxSpeciesPerSide`
  = 10), three spare species a side for the ones with no pit move at that
  level, and rejects a candidate over the cap. `colosseum-bank.spec.ts`
  checks every shipped row.
- **The pools are the dex**, not a hand list: every gen 1–4 species with a
  sprite and a damaging pit move at levels 15 and 35, minus oddities
  (`colosseum.config.ts`: 122 small, 151 mid, 144 giants, 209 evolution
  pairs, 20 type clashes, the legends plus the Lake trio, Celebi, Jirachi,
  Mew, Shaymin, Phione and Manaphy).
- **One bout a species, per run.** The run's whole card is drawn from the
  run seed at once (`drawCard`): the most constrained bouts first (fewest
  rows, then the biggest), each taking the first row of a seeded shuffle
  that shares no species with the bouts already drawn. A bank is finite and
  a late bout fields up to 20 species, so where no row fits the bout takes
  the row that repeats the fewest; the card is drawn 8 times and the one
  with the fewest repeats kept. **The documented exception** is that
  residue, measured in §9.2 (`roster`): the share of runs with any repeat
  and the most species any card repeats. A repeat is never a whole side.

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

**Built in phase 0** (pmd-online PR [#1148](https://github.com/brother-bill/pmd-online/pull/1148)):

```
shared/lib/colosseum/
  colosseum-types.ts        matchup, fighter spec, kit piece/affix, event union, result
  colosseum-sim.ts          ColosseumSim(matchup, {seed, kits, record}) · step(): ColosseumEvent[] · run(): result
  colosseum-kit.ts          randomized pieces, side totals + caps, kit → combatBonuses/maxHp
  colosseum-book.ts         estimateOdds, payout multiples, priceIsHonest
  colosseum-generator.ts    archetype proposal + horde-count bisection (offline)
  colosseum-bank.ts         bank parse, draw by seed, simVersion check
  colosseum-fingerprint.ts  simVersion
  colosseum-run.ts          the pure Poké run reducer: buy-in, ante, table limit, Finale, stall, daily guard
shared/config/colosseum.config.ts   archetypes and species pools
```

Phase 1 adds `sim-fighter.ts` (the `HumanController` seam for hop-in) and
the presenter; neither is needed to simulate.

**What it reuses, unchanged:**

- `CombatResolver.resolve(attacker, action, context)`: static, synchronous,
  documented "for headless combat/replay callers".
- `EnemyAI.decide(entity, context, movementOnly)`, which is side-relative:
  targeting uses `areHostile`. Red is built as `isAlly: true` and Blue as
  wild, with **no** `player` entity.
- `StatusEngine` (on the sim's own stream), `PPTracker`, `EntityGrid`,
  `DungeonPathfinder`, `rollConfusedDirection`, and the engine's PP, Struggle,
  charge-release and Encore rules, mirrored in order.

**One flag, symmetric combat.** `TurnEngineContext.neutralSides: true`:

1. `CombatResolver` skips `applyEnemyDamageTuning` (the 0.9 / ×0.85 enemy
   scalars).
2. `calculatePMDDamage` gets `isTeamMember: true` for *both* sides, so the
   340/256 non-team divisor never applies.
3. The sim reports `getDungeonLevel() = 999`, past every row of the enemy
   BP cap (`getEnemyBpCap` → ∞).
4. `EnemyAI` uses `BALANCE.colosseum.sight` (40, the whole pit) instead of
   room/corridor sight and fog, and ignores ally standing orders and the
   leader-follow rungs, on both sides.

The combat goldens do not move, since the flag is absent on every existing
path. Specs hold each asymmetry (a Blue strike equals the same Red strike
under the flag, and is tuned down without it) and **mirror fairness**:
identical teams on mirrored spawns split evenly. The harness measures that
at thousands of sims per size (§9.2: 50.0% at 1v1, 50.1% at 3v3, 52.0% at 10v10 and 51.3% at 30v30, each inside its 95% interval).

**A fast path for a full-pit sight.** At sight 40, `findTarget`'s square
scan is 6,561 tile lookups per fighter per decision; it was 62% of a 30v30
bout's time. With `neutralSides` the candidates are the living bodies
themselves, visited in the same (dx, dy) order the scan would meet them, so
the pick is identical, ties included. A spec replays a crowded 30v30 board
both ways and compares every decision. It made the sim 2–4× faster (§3.7).

**The round order** follows the engine's PMD order:

1. Speed sub-rounds (movement only), for fighters with `travelSpeed` > 1.
2. Every fighter that acts this turn decides against the board with
   claimed tiles (the engine's `decideEnemyActions`), in **initiative
   order**: `travelSpeed` descending, then a seeded shuffle drawn fresh
   every turn, so neither colour always swings first.
3. Movers step together; then strikes resolve one at a time in initiative
   order (PP, Struggle, the resolver), and the bout can end mid-turn.
4. The world phase: `StatusEngine.tick`, then kit regen, then faints.

**RNG.** The stream is global (`rng.ts`). `ColosseumSim` owns a private
`mulberry32` and runs every step inside `withGameplayRng(stream, …)`, a new
`rng.ts` helper that borrows a caller-owned *stateful* stream and restores
the previous one in a `finally` (the `withSeededRng` idiom). `step()` is
synchronous, so a live floor's draws can never interleave. Specs hold that
a bout leaves the gameplay stream exactly where it was, and that a bout is
the same whatever the gameplay stream holds.

**Termination** is reused from doc 25 §5.3:

- `turnLimit` is 40 turns, 60 from 30 bodies (`turnLimitLarge`).
- At the limit, the side with the higher team HP% wins. Equal HP% or a
  double KO is a draw (a push).

**The pit** is open sand, sized by the ladder: 16 × 10 tiles of 24 px for
the opener, 34 × 20 for the Finale. Pillars are a later option.

**Start spacing (owner, 2026-10-26).** The sides used to spawn from x = 1
at each pit edge, 12 to 30 tiles apart: a ranged side got several free
turns of fire while the other walked. Now each side has a **front line**
(`frontColumn`), and the two are `frontGap` (5) empty columns apart in
every pit; the gap is odd because every pit is an even width, so the lines
mirror exactly about the centre. A side's default formation is columns
from its front line backward, each column centred (`spawnTiles`). The
measurement on the same matchups (4 rows a bout, 12 seeds): the share of
damage dealt at range fell from 15.0% to 10.1%, and bouts got about 40%
shorter (bout 7: 32.8 to 18.5 turns).

**Red is always west, Blue always east.** The phase-0 seeded gate flip is
gone: the sides line up where they will fight, and the line-up no longer
swaps sides as the bout starts (owner, 2026-10-26). The 17pp east-gate edge
the flip was covering came from the AI's tie-breaks; with the arena AI
changes below, the mirror ladder is inside its interval at every size with
fixed sides (§9.2).

**The arena AI (owner, 2026-10-26: "predictable, the way it is in a
dungeon").** All of this is gated on `neutralSides`, so dungeon AI is
unchanged; the dungeon turn-system specs (180 files, 2,430 tests) pass
unmodified.

- **No fleeing.** Two things made fighters run from ranged fire. Run
  Away's pinch terror (`terrified`) is refused in the pit
  (`applyStatusToEntity`), and A* stepping around a body could pick a step
  that took a fighter further from its target; in the pit such a step is
  a wait instead. A probe over the bank found 2,693 retreat steps from
  terror and 2,089 from pathing before, and none after (only sideways
  steps remain). A spec asserts no step ever increases a fighter's
  distance to the nearest foe unless it is confused.
- **Area moves, weighed.** Magnitude never fired because `wouldHitOwnSide`
  vetoed any `target: 'all'` move with an ally in reach. In the pit the
  AI now counts the bodies a room or area move would hit, each weighted by
  type effectiveness, and scores it `max(1, foes − aiFriendlyFireWeight ×
  allies)`: an ally hit costs 1.5 foes (`aiFriendlyFireWeight`), and the
  move is refused outright when that net is under `aiAreaMinNet` (1). So a
  Geodude among Pidgeys uses Magnitude, and a Geodude next to two of its
  own Graveler does not unless it catches four foes. Every reaching ranged
  move is a weighted pick, not the first in list order.
- **Dead move slots.** The bank probe listed the moves the AI never picks:
  self-cast status moves outside its setup and defensive lists (Double
  Team, Iron Defense, Nasty Plot, Recover and others), Foresight, Fling and
  Uproar. `EnemyAI.mayChoose` names that rule and the generator keeps them
  off arena movesets, so no fighter carries a slot it will never use.

*Superseded (phase 0): the gates were a coin flip,* because with the
phase-0 AI the east gate won 63.7% of identical 30v30 mirrors. Fixed sides
returned with the start-spacing and AI changes above, measured fair.

### §3.3 Events: one ordered log

```ts
type ColosseumEvent =
  | { k: 'turn'; n: number; hash: number }                    // checkpoint (§6.1)
  | { k: 'step'; id: string; to: GridPosition; dir: Direction8 }
  | { k: 'strike'; id: string; move: string; dir: Direction8;
      hits: { id: string; dmg: number; crit?: true; eff?: number; miss?: true;
              status?: string[]; healed?: number }[] }
  | { k: 'tick'; id: string; dmg: number; healed?: number }   // status damage, kit regen
  | { k: 'faint'; id: string; by?: string }
  | { k: 'end'; winner: 'red' | 'blue' | null; reason: 'ko' | 'turnLimit' | 'double' };
```

The log is recorded only when asked (`record: true`): the presenter wants
it, a bulk estimate does not. The resolver's own events are swallowed
through `captureCombatEvent` (doc 55 §4.3's seam), so nothing reaches the
Phaser `EventBus` during a sim step. Phase 3 adds `{ k: 'bell' }` for
hop-in. A 30v30 bout logs about 1,300 events.

### §3.4 Presentation

`ColosseumPresenter` (in `core/scenes/colosseum/`) consumes the log. The
whole bout is simulated at lock, before the first frame of it plays (it
costs 110 ms at 30v30, in a Worker or in idle chunks during the walk-out),
so the presenter never waits on the sim and the sim never costs a frame.

- **Fighters** are ordinary PMD sprites (`PokemonSpriteManager` and
  `PMDAnimationDriver`). `step` → `playWalk`, `strike` →
  `resolveAttackAnim`, damage → `Hurt`, `faint` → `Faint`, then a fade.
- **Move VFX** emit `AppEvents.PLAY_PARTICLE` through the existing
  `emitMoveVfx` and `vfxHitsFromResults` mapping (`combat-vfx.ts`;
  `inferParticleKey` in `pmd-move-adapter.ts`, with type fallbacks), under
  the VFX cap of §3.7.
- **Sound:** `BattleSfxService.playMove` / `playHit(eff)` / `playMiss` /
  `playCritical` play the 759 `DUN_<Move>.ogg` files the dungeon uses, at
  most 4 hit sounds per wave (the rest are the same sound, louder).
- **Damage numbers** reuse `showDamageNumber`'s style: red for the side you
  backed, white for the other, crit and super-effective call-outs. They are
  lifted from `dungeon.scene.ts` into a shared, **pooled** helper (§3.7).
- **HP bars.** An **in-canvas mini bar** (16 × 3 px, 1 px outline, tinted
  by side) above each fighter, drawn by one shared `Graphics` (§3.7), plus
  two **DOM side panels** that group each side by species ("Rattata ×9,
  7 standing") with a summed HP bar, status pips and the kit's totals.
- **Teams** get a coloured ring under each fighter and the side's banner
  colour on the gates.
- **Camera:** fixed and fitted to the active pit plus the first crowd tier
  (§3.7). It pushes in 10% on a crit or a KO in small bouts only, with a
  short shake; reduced motion turns it off.
- **Log ticker:** the dungeon log's keyed lines (`dungeon.log.*`), one
  line at a time, KOs and crits only from 20 bodies.

**Speed.** A turn is presented as one movement beat plus its strike waves
(§3.7):

| Setting | Move beat | Strike wave | Typical 3v2 | Typical 30v30 |
|---|---|---|---|---|
| 1× (accessibility) | 540 ms | 800 ms | 25–35 s | 90–120 s |
| **2× (MP default)** | 270 ms | 400 ms | 12–18 s | 45–60 s |
| 3× (solo default) | 180 ms | 270 ms | 8–12 s | 30–40 s |

In solo the player chooses the speed. In MP the coordinator fixes it.

**As built: one timeline with the dungeon (2026-10-27).** The owner saw
the bars "one turn off" while fighters moved. The causes:

- the scoreboard published only at a turn's start and end;
- the presenter kept a running HP of its own that never saw recoil, drain
  or Liquid Ooze;
- a turn's steps were never played;
- a strike's VFX fired at the swing, not the hit frame;
- numbers divided the projectile's flight by the speed;
- statuses were never drawn;
- faints waited for the end of the wave.

Now:

- every strike runs on the dungeon's `AttackTimeline` (swing, hit frame,
  idle);
- VFX and sounds fire at the hit frame (`emitMoveVfx`, `emitStrikeSfx`);
- each hit's outcome lands at `outcomeDelayMs`, after the hit frame plus
  the projectile's flight, as in the dungeon. HP is set to the sim's own
  value after the hit, written beside the sim's log by the run service
  (`annotateTurn`, `colosseum-shown.ts`: `hit.hp`, the attacker's `self`
  for recoil and drain, and the turn's status and HP snapshot `st` / `hp`,
  read from the sim's entities after each `step()`; the sim itself is
  untouched, so `simVersion` cannot move). Then come the damage number, the
  `playHitBlink` flash, the status badge (`StatusBadgeRig`, the dungeon's)
  and the faint;
- the scoreboard redraws when a hit lands, at most every 80 ms;
- in-canvas bars show only on a fighter below its max HP.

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

Because the bell is bucket 1 (seed-derived), every viewer agrees on it.

**What.** At the bell, the presenter pauses for 6 s with a *"HOP IN!"*
prompt. A claimant picks any standing fighter **on the side they backed** (owner,
decision 5).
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
- If your fighter lands the KO that wins the bout, you get a **Hero**
  plaque and +1 Renown, never a payout bonus: with real Poké, a payout
  bonus is EV the book didn't price.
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

**As built, solo (2026-10-26, `colosseum-hop-in.ts`; control reworked
2026-10-27).** This replaces the 6 s prompt and the 8 s timer: solo has
nobody to wait for, so the bout simply pauses.

- **The bell.** `hopInBell(seed, bout)` draws from `mixSeed(seed, 0x4b0b)`,
  a stream of its own. The battle's stream never sees it, so a bout nobody
  hops into plays exactly the draws the bank measured. It is offered while
  the run has a hop-in left (`hopInPerRun`). When its turn comes it does
  **not** stop the bout: it opens control (`openHopIn` saves
  `{ at, id: null, orders: [], seen }` and spends nothing), logs "the
  hop-in bell", and control stays open to the last turn. The top bar says
  so before and after ("Hop-in opens at turn 5", "Hop-in open", "You
  control Machop #2").
- **Tap in and out, any time (owner, 2026-10-27).** The control key
  (`INPUT_ACTIONS.COLOSSEUM_CONTROL`: **H**, the pad's **RB**, or the top
  bar's **Take control** button for a pointer or a finger) asks to take a
  fighter at the next turn boundary; pressed again before then it cancels.
  Pressed before the bell, the request waits for it. At the boundary the
  bout pauses on the **pick**: the backed side's standing fighters as
  numbered cards, the same numbers drawn over them on the field. The
  first fighter a bet takes spends its hop-in. Switching fighters and
  taking control again later do not.
- **Under control** (turn-based pause). On each of the pilot's turns
  (`ColosseumSim.actsNextTurn`) the bout stops on the **order** panel.
  It has three columns:
  - **Moves:** the four moves, each with PP and whether the nearest foe is
    in range.
  - **Target:** every standing foe for the picked move, numbered as on the
    field, nearest reachable first. Each says what choosing it does:
    strike it, step toward it, or wait when boxed in (`hopMoveChoices`,
    which reads the board through the sim's own context and draws
    nothing).
  - **Facing:** the dungeon's face-in-place control turns the pilot before
    the move: hold **Z**, **C** or **R**, or the pad's **Y**
    (`FACE_IN_PLACE_KEYS` / `FACE_IN_PLACE_BUTTON`), and press a direction
    (two arrows make a diagonal). A tap faces the next foe, as the dungeon's
    snap does. A pointer or a finger uses ⟲ / ⟳. The field outlines the
    tile faced and marks who the move reaches that way (`hopAimHits`, the
    resolver's own range rule). **"Karate Chop facing ↗"** gives that
    order. While the order panel is up, the pad's Y is the face control,
    and the kit stays on K and its button.

  Below the columns are **Wait**, **Switch fighter** (back to the pick)
  and **Hand back to the AI**. Hand back is also Esc, the pad's B, and the
  control key. The control key pressed while the bout plays hands back at
  the next turn. When the pilot faints, the next turn pauses on the pick:
  take another fighter or hand back.
- **On the field.**
  - The fighter under control has the **gold** ring and chevron.
  - The fighter or target under the HUD's cursor gets a **white** reticle,
    larger and pulsing.
  - The other candidates get dim reticles tinted by what choosing them
    does: red for in range, grey for a step or a wait, blue for a fighter
    to pick.
  - Every mark carries the card's number, so two Machop are never
    confused.
  - Each prompt line names the input in use: the real keys, the pad's
    buttons (through the controls dialog's own `keyName` /
    `padButtonName`), or what to tap.
- **What is saved** (`ColosseumBet.hop`, one save transaction BEFORE the
  turn it governs is simulated or shown):
  - **An order** names its fighter: `{ turn, id, type, move?, dir?, to? }`.
    `{ turn, id, auto }` keeps a fighter that sits the turn out under
    control. `{ turn, release }` hands back. Who is under control is
    derived from the orders (`hopPilot`).
  - **A turn the AI plays** after the bell, with nobody under control or
    a pilot that does not act, is saved as the watermark `seen` before it
    is shown (`markHopSeen`).
  - An order is only accepted for a turn after both the last order and
    `seen` (`hopFrontier`). So a reload mid-bout replays everything
    already shown and cannot reach back to take control of a turn whose
    outcome the player has seen.
  - An older save (one fighter, no `seen`) reads as that fighter under
    control throughout, as it was played.
  - `isHop` reads all of this fail-closed: ids `^[rb]\d{1,2}$` on the
    first fighter's side, forward turns, and a release carrying nothing
    else.
- **The sim hook** is unchanged and still the only change on the sim side:
  `ColosseumSim.order(id, action)` sets a fighter's action for the next
  `step()` only (`openBout` passes each order's own fighter). An order the
  board no longer allows when the fighter's turn comes (a tile a faster
  fighter took first, a move out of PP) falls back to `EnemyAI.decide`, the
  same way every time.
- **Determinism.** The bout seed is unchanged and still crypto-drawn at
  lock. The bell is derived from it, and every order, release and seen
  turn is a player INPUT saved beside it. So a replay, a reload and the
  settle all run the sim from the same seed and the same orders
  (`planBout` caches by the hop's JSON) and agree. The payout is the run
  service's own re-run, settled once by the bet's seed. Specs:
  `colosseum-hop-in.spec.ts`.
- **Tests** ring the bell on any bout with `__pmdTestApi.colosseumHopBell(turn)`.
  That is a dev/e2e hook (`ColosseumRunService.useTestHopBell`), and the
  run's hop-in count still applies.
- **Not built yet:** the Hero plaque and Renown, and everything multiplayer.
- **Control, as built (owner, 2026-10-27).** H (pad RB) taps in or out at
  any point of a bout: on the pick it closes the panel, on an order it hands
  the fighter back to the AI. The top bar's toggle stays enabled while a
  fighter is under control, so a mouse can hand back too. The panel puts
  its actions (Wait, Switch fighter, Hand back) top right beside the title,
  ahead of the cards in look but last in tab order, so the move and target
  cards get the full width and nothing clips at 1080p. Turning in place
  (hold Z + arrows, C/R, pad Y) turns the pilot's sprite on the field as it
  turns the aim, before the move is confirmed. The pilot keeps a gold ring
  on the field, the aimed target a reticle, and the hovered card's fighter
  is marked too.

---


### §3.7 Scale: 30v30 (owner, 2026-10-26)

**Owner:** battles grow every bout to a huge size by the end, "e.g. 30v30",
if performance allows. Phase 0 measured the sim; this is the budget for the
rest.

**The sim (measured, phase 0).** `pnpm sim:colosseum bench`, Node 22 under
vitest on the operator's WSL2 desktop (one core of a 24-thread CPU, the box
otherwise idle), moves frozen, caches warm:

| Bout | Bodies | ms / bout | ms / turn | turns | strikes | events (recorded) |
|---|---|---|---|---|---|---|
| 2v1 | 3 | 2.9 | 0.22 | 13.0 | 16 | 57 (recorded bout 3 ms) |
| 10v10 | 20 | 24.3 | 1.03 | 23.6 | 86 | 342 (19 ms) |
| 30v30 | 60 | 113.7 | 3.62 | 31.4 | 172 | 1,264 (122 ms) |

The `findTarget` fast path (§3.2) was measured on a separate micro-bench
(the same three sizes, other species, the box under load): 1.20 / 7.17 / 16.73 ms a
turn at 2v1 / 10v10 / 30v30 before it, 0.56 / 1.68 / 5.35 after it, a speed-up of
2.1× / 4.3× / 3.1×. What is left is spread thin (A* pathing, `@smogon/calc`'s
Pokémon construction, `getPMDMove`'s adapter, room-tile scans for wide
moves); none is over 10%. If a phone needs it, the next step is to cache
`getPMDMove` per sim and the calc per (attacker, defender, move, stages)
inside a bout, which is safe because the roll is drawn separately.

So a 30v30 bout costs about a tenth of a second on an idle desktop (a
third of one with the box loaded), and perhaps 0.5–1 s on a mid phone. That is spent once, at lock, off the frame loop.

**The presenter budget (phase 1–2).** A 30v30 turn is about 6 strikes and
40 steps.

- **Waves, not a queue.** All of a turn's steps tween together in one move
  beat. Strikes are grouped into **waves**: consecutive strikes whose
  attackers and targets are all distinct play at the same time, up to 8
  per wave. At 30v30 that is 1–2 waves a turn, so a turn takes about
  0.7–1.1 s at 2× and a Finale 45–60 s, not the 4 minutes a strike-by-strike
  queue would take. Faints wait for the end of their wave.
- **Sprite batching.** At most 8 species are on the field, each one sheet
  per animation, so 60 fighters draw from ≤ 8 textures plus the arena
  atlas. Phaser 4's multi-texture batcher takes 16 textures a batch on
  WebGL1-class GPUs, so 60 fighters are 1–2 draw calls whatever their
  y-sorted order. Rings under fighters are one tinted atlas frame, in the
  same batch.
- **VFX cap.** At most **8 concurrent move emitters** (`vfxMaxConcurrent`);
  past the cap a strike plays its **type burst** (the fallback sheet), and
  past 16 nothing but the hit flash. Particle counts per emitter scale by
  the degrade tier below.
- **Damage-number pooling.** A pool of 24 text objects
  (`addReadableWorldText` built once, re-tinted and re-positioned); when
  the pool is dry, the smallest live number is recycled. From 20 bodies,
  non-crit numbers under 5% of max HP are merged per target per wave.
- **HP bars.** One `Graphics` object draws every bar, redrawn only on
  frames where some fighter's HP changed. Bars at full HP are hidden from
  20 bodies.
- **Camera framing.** The pit grows instead of crowding: 16 × 10 tiles
  (384 × 240 px) for the opener, 34 × 20 (816 × 480 px) for the Finale.
  The arena map is laid out for the largest pit; a smaller bout uses the
  centre of the same sand, with the gates' rope lines moved in. The camera
  fits the **active** pit plus the first crowd tier: 3× for the opener, 2×
  mid-card, and 1.5× for bouts 7–Finale at 1600 × 900 (the one
  non-integer step; the pit camera never scrolls, so the jitter
  `camera-pixel-grid.ts` guards against cannot occur). The zoom eases
  between bouts during the walk-out, so the growth reads as spectacle.
- **The crowd stays cheap.** From 30 fighters the live front rows drop
  from 48 bodies to 24 and the rest of the crowd is the baked bands
  (§8.2); reactions become band-level (a whole band swaps to its cheer
  frames) instead of per-body ripples.

**Targets.** `__pmdTestApi.frameStats()`, 1600 × 900, crowd and props live:

| Machine | Bout | Target |
|---|---|---|
| mid laptop (integrated GPU, Iris Xe / Radeon 680M class) | 30v30 | 60 fps median, **≥ 45 fps p5** |
| SwiftShader (CI acceptance) | ≤ 16 bodies | ≥ 20 fps median |
| SwiftShader (CI acceptance) | 30v30 | ≥ 15 fps median |

**Fallback: degrade tiers.** The presenter watches its own frame times
over 2 s windows and steps down (never up during a bout):

| Tier | Trigger | What changes |
|---|---|---|
| High | default | the full budget above |
| Medium | p50 frame > 20 ms | VFX cap 4, particles ×0.5, damage numbers for the backed side + crits only, crowd fully baked |
| Low | p50 frame > 28 ms at Medium | type bursts only (no move sheets), numbers on KOs and crits only, HP bars only below 100%, one hit sound per wave |

A settings toggle forces a tier, and reduced motion implies at least
Medium. If a device still can't hold Low, it hides the crowd and the
fighters' rings. The bout itself never shrinks per device: the bank prices
a fixed matchup, and in MP every client must simulate the same bout. If
the owner wants smaller late bouts everywhere, that is one `BALANCE` knob
(`ladder[r].bodies`) and a bank rebuild.

---

## §4 Upgrades: the Backer's Kit

**Owner (2026-10-26):** a Kit on your backed side, 3 slots, randomized, all
tunable from `BALANCE`. **Owner (2026-10-27), redesign:** *"spoils are
lame"*. The first kit was a budget of tiny affixes (+0.36% Atk) so no build
could print Poké; it worked, and nobody could feel it. The kit is now
**held items and game changers**, numbers you notice, rarities that mean
something, and the book **prices the kit you carry** instead of assuming
an average one (§4.4). `colosseum-kit.ts` (templates, rolls),
`colosseum-kit-effects.ts` (what changes who fights),
`colosseum-sim.ts` (what changes the bout), `colosseum-kit-price.ts`
(the price).

### §4.1 Three slots, four rarities

You carry **3 kit slots** through a run. Each holds one **piece**; the whole
kit equips onto the side you back, every fighter on it, for that bout.
Pieces are not consumed. A fourth piece means swapping one out.

| Rarity | Spoils weight | Stall weight | What it means |
|---|---|---|---|
| common | 50% | 50% | a plain number at its low roll |
| uncommon | 32% | 35% | a plain number at its middle roll, or a **held item** |
| rare | 15% | 15% | a plain number at its high roll, or a **game changer** |
| legendary | 3% | never | one of four run-defining pieces, **Spoils only** |

An effect piece is drawn over a plain one `effectTemplateWeight` = 1.5 to 1
at the rarities that have both, so roughly half of what you see at uncommon
and rare does something other than add a number.

**Every piece describes itself** (for the UI and screen readers):
`piece.name` and `piece.text` are i18n keys
(`story.colosseum.piece.<template>.{name,text}`; a type piece is named
after its item, `…piece.typeBoost.items.charcoal`), `piece.params` fills
them (`value`, `type`, `move`, `pct`, `hpPct`, `sharePct`, `count`,
`from`, `ratio`), and `piece.icon` is an asset key (`kit-<template>`,
`kit-type-<type>`). Older receipts' pieces (no template) still read, as
plain affix pieces.

### §4.2 The pieces

**Plain pieces** (common / uncommon / rare, a roll inside the range):

| Piece | What it does | common | uncommon | rare |
|---|---|---|---|---|
| Muscle Band, Wise Glasses, Defense Scarf, Zinc Band | Atk / SpAtk / Def / SpDef | +6–10% | +12–18% | +22–30% |
| Oran Charm | max HP (and HP at the bell) | +8–12% | +15–22% | +28–36% |
| Leftovers | max HP healed each turn | 1–1.5% | 2–3% | 4–5% |
| Charcoal, Mystic Water, … (18 type items) | Atk and SpAtk for fighters of that type | +12–18% | +25–35% | +45–60% |
| Rally Flag | Atk and SpAtk per body past the first 3 | +0.6–1% | +1.2–1.8% | +2.4–3% |
| Giant's Belt | max HP, when the other side fields ≥ 2× the bodies | +20–30% | +35–50% | +60–80% |

Side caps: `kitStatCapPct` 75% per stat, `kitRegenCapPct` 8% a turn.

**Held items** (uncommon):

| Piece | What it does |
|---|---|
| Choice Band / Choice Specs | Atk / SpAtk +50%, each fighter locked into the first move it uses |
| Focus Sash | each fighter survives its first knock-out blow at 1 HP |
| Lum Berry | the side is immune to sleep, poison, burn, paralysis, freeze, confusion |
| Quick Claw | the side acts first among fighters of equal speed (first strike) |
| TM *move* | each fighter forgets its weakest move (a status move first) and learns one of 18 pit-usable damaging moves (Flamethrower, Surf, Crunch, …) |

**Game changers** (rare):

| Piece | What it does |
|---|---|
| Reviver Seed | the first 25% of the side to faint (at least one) get up once, at 50% HP |
| Call for Backup | +1 fighter at the bell: a copy of the side's strongest, on a free tile of its area (stacks) |
| Link Cable | every fighter that can evolve fights as its evolution (mid-run evolution) |
| Tera Shard | the side turns the one type that best resists the other side's damaging moves |
| Heat Rock / Damp Rock | the bout is fought in sun / rain, for both sides (weather at the bell) |

**Legendary** (Spoils only, about one run in ten sees one):

| Piece | What it does |
|---|---|
| Sacred Ash | every fighter gets up once after fainting, at 50% HP |
| Rescue Team | +3 fighters at the bell, copies of the strongest (stacks) |
| Soul Dew | Atk, SpAtk, Def and SpDef +40% |
| Wishing Star | Focus Sash + Lum Berry + Quick Claw in one slot |

An effect that does nothing twice (a second Lum Berry) is **unique**: an
offer never shows one you already carry, and the price counts it once.
Reinforcements and Soul Dew stack.

**Offers are distinct** (owner, 2026-10-27, after a Spoils offered the same
piece three times): the 3 Spoils pieces never share a signature (template,
plus type or move), never repeat a unique piece in the kit, and the stall's
4 never repeat the kit's uniques or the Spoils just offered
(`rollOffer`, `rollKitPiece`'s `exclude`). `colosseum-kit.spec.ts` checks
3,000 offers.

### §4.3 How a kit enters the fight

- **Before the bell, who fights changes** (`kittedMatchup`): Link Cable
  evolves (`evolutionTargets`, a sprite must exist, no megas), a TM
  rewrites movesets, reinforcements are appended. `ColosseumSim.matchup`
  is the kitted one, so the presenter, the log and the receipt all see the
  same fighters; reinforcements stand on free tiles of the side's area after
  its own (a placed formation keeps its tiles) and are announced at the
  bell as `{ k: 'kit', effect: 'reinforce' }` events.
- **Stats** fold into capped totals (`kitTotals`) and reach each fighter
  as `combatBonuses`, rounded up with the odds of their fraction from the
  sim's kit stream (§4.3 of the first build, unchanged). Choice adds its
  stat here.
- **In the bout**: Tera sets the side's types; weather is the bout's;
  first strike sorts after speed and before the roll; the choice lock is
  set on first use; the Sash holds at 1 HP and trims the hit's logged
  damage; a revive happens in the faint sweep with a heal tick; Lum refuses
  the statuses in `applyStatusToEntity`. Each logs a `kit` event
  (`sash`, `revive`, `reinforce`) the presenter can show generically
  (`story.colosseum.kitEvent.*`).
- **A kitless side plays the same draws** as before: every kit effect reads
  its own stream or none.

### §4.4 Pricing the kit you carry

**The kit goes on the side you bet on, and only after you bet.** Buffing a
side *is* betting on it.

The first book added an *allowance*: the lift of an average kit. With
pieces worth tens of percent and effects worth a whole bout, an average no
longer describes anyone's kit. So the book **prices the kit you carry**:

1. **Measured lifts.** `pnpm sim:colosseum items` measures every template
   (a plain one at its rarity's middle roll, a TM averaged over 4 moves) on
   each bout's 6 closest-to-even bank rows, both sides, on common random
   numbers, and writes `colosseum-kit-power.generated.ts`: lift per piece
   per bout, the **typical kit's** lift per bout (the median kit a player who
   always takes the rarest piece carries into that bout, over 4,000 runs),
   and the swarm reference. The table carries the `simVersion` it was
   measured on, and `colosseum-kit-price.spec.ts` fails if it is stale.
2. **A kit's lift** (`kitLift`): each piece **cuts the backed side's
   chance of losing** by the fraction it cut it on the reference rows (its
   lift over `REFERENCE_LOSS` = 0.5, the mean losing share of a side
   measured from both ends of near-even rows), and the cuts compound: two
   pieces that each halve the losses leave a quarter. So a kit never lifts
   a side past certainty, and a 90% favourite gains a fifth of what a
   50/50 side gains from the same piece. A piece's own lift: a plain
   piece scaled by its roll, a type piece by the share of the side of that
   type, a titan piece only when the side is outnumbered, a swarm piece by
   its bodies; a repeated unique counts once; nothing below zero (the book
   never pays more for a kit than for none). The first draft **added** the
   lifts, which counted a strong kit two and three times over (the typical
   Finale kit read +72pp; compounded it is +45pp, and its measured Δp is in
   the same range, §9.2).
3. **The charge** (`pricedKitLift`): the whole lift up to the bout's
   typical lift, then `kitPriceShare` of what a build adds past it.
   **Shipped at 1: the whole kit is priced.** The first draft had 0.5 (a
   strong build keeps half its excess); measured (§9.2), strong builds then
   returned 1.1–1.4 per Poké in bouts 1–4, which is a Poké faucet, not a
   sink. The knob stays for the owner's sign-off. The priced lift is added
   to the backed side's probability before the usual formula (§1.3).
4. **The kitted floor is ×1.00** (`kitMultipleMin`), at every bout and the
   Finale too, where it replaces the ×1.7 double-or-nothing floor. The kit
   can make a side a near-certainty, and the book's lowest regular multiple
   (×1.01) on a bet that cannot lose is a riskless +1% a bout; the first
   draft's ×1.25 kitted Finale floor was +25%. At ×1.00 a sure thing gives
   the stake back and nothing more, so **no kitted bet is ever worth more
   than it risks, whatever the model gets wrong**.

What a strong kit buys, then, is not a better price but **a likelier
win**: the run survives to the Finale, the bout is a show of the kit
working, and the purse grows at a modest multiple instead of riding a
coin flip. The knobs, cheapest first: `kitPriceShare` (charge less of a
strong build: more fun, but +EV at 0.5, §9.2), `pieceRolls` and the
effect values (a weaker kit leaves more of the price on the bout),
`pieceRarityWeights`, and `kitMultipleMin`. None of them needs the bank
rebuilt; changing an effect's *behaviour* changes the fingerprint and does.

### §4.5 Kit in multiplayer: the corner

Each side has **3 corner slots in total**, filled from its backers' pieces
in **stake order** (highest first, ties by earliest bet). A piece that
doesn't make the cut returns to its owner unused. The live corner is
visible to everyone, including the other side, from the moment a piece is
committed. Kits close 5 s before bets, so nobody snipes a corner in the
last second (§6.3). The corner's totals feed the closing line through the
lift model (§1.3).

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
- The stake and payout are as for the Finale (the purse up to 10,000 at
  ×1.8–×2.0, priced live with N = 200 sims during the reveal), plus 5
  Renown and a once-only wall plaque on the concourse ("Team ___ fought
  here").

### §5.3 Guest bouts and rival exhibitions (later)

- **Guest bout** (10+ species): once per card, one side of a regular bout
  is drawn from your roster, level-synced into the bank's band and priced
  on the fly. *"Your Rattata are in the ring!"*
- **Rival exhibition** (MP): two backers' rosters fight while the room
  bets. Real-Poké Gallery bets on roster teams require each team's doc 62
  **seat seal**, so it rides the shipped attestation and is blocked until
  `PMD_REGISTRY_PUBLIC_KEY` is filled in. Without seals, a rival
  exhibition has no Gallery bets.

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

- **Backers:** up to 4 (`maxBackers`). Each buys in with their own carried
  Poké (500–10,000), and has a purse, a kit and hop-in. A late joiner
  becomes a backer *between bouts* with a fresh buy-in, the same rule as
  the Stadium ("start from 0", doc 26 §10).
- **Gallery:** everyone else in the room. They watch, emote and
  Quick-Chat, and make one real-Poké bet per bout at the closing line
  (≤ 1,000, decision 4).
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
| 20 | **bet close** → coordinator prices the closing line from the bank's p and the corner's lift (§1.3; no sims) | — |
| 21–31 | — | bet (closing line), ≤ 1,000 carried Poké |
| 31 | **lock**; coordinator reveals `secret` → seed | lock |
| 32+ | bout at 2× | bout |

In solo every window is untimed. An MP backer who doesn't bet by the bet
close auto-bets the ante on the side the room backed more, a rule stated
on screen at the reveal. If they can't cover the ante, their run ends and
they watch as Gallery.

**Gallery bets, in Poké.** One bet per bout, from carried Poké, at most
1,000 (`galleryMaxBet`), at the closing line's 8% edge. A Gallery bettor
gets no kit and no hop-in, and the closing line already holds the locked
corner, so a Gallery bet is a plain negative-EV wager: the Colosseum's
Poké sink, the kind doc 24 §2 asks for. The stake leaves the bettor's
save when the bet is accepted, the payout lands on settle, and both count
toward the bettor's daily net (§1.4). A Gallery receipt is
`profile.settings['colosseum.gallery.v1']` (the open bet with its wager id),
settled against the book's accepted wager ids as `casino.spar.v1` does.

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

A reload **before the seed reveal** refunds an unsettled bet (nothing about
the result is knowable yet); a reload **after it** replays the bout from the
revealed seed and settles, as in solo (§1.4). Either way the player rejoins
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

- **Marowak hosts it.** The Colosseum's master of ceremonies is Marowak,
  which fits his want in doc 25 §1: names back on a wall, and the arena
  has a wall of champions.
  - **Changed (owner, 2026-10-27): no Colosseum tab.** The dojo dialog
    was built with a Colosseum tab ("Walk to the arena") next to Mazes
    and Spar. It is gone: the dojo dialog is Mazes, Spar and Belts again,
    and the only way in is the arena building and Hitmonchan at its gate
    (below). `colosseum-solo.spec.ts` asserts the dojo has no Colosseum
    tab and walks in through the gate.
- **An arena gate** is a new station `colosseum` on the Guild Grounds,
  east of the plaza and re-picked with `station-reach.ts` like the
  Stadium's move. It is a PixelLab stone arch (§8.3) with two braziers,
  and its keeper is **Hitmonchan** as the gate announcer. Walking in loads
  `ColosseumScene`. The arch is a hole, not a collider, as doc 32 §7
  requires.
  - **Built (2026-10-26, owner: "a COLOSSEUM BUILDING outside it in the
    overworld, not just a lone Marowak standing there").** The gate is now
    a round sandstone arena on the east lawn (`colosseum-building.ts`,
    `feature/district/colosseum-facade.png`, PixelLab): crenellated rim,
    Marowak's bone on three banners, one arched gate. Hitmonchan stands on
    its threshold step (the `colosseum` marker moved from the road at
    (688, 440) to (770, 352); `colosseum-gate` to (770, 418)), and `[E]` at
    him walks in as before. Unlike the café and the club its footprint IS
    solid: a stone drum a player walks through reads as broken. The solid
    stops 8px short of the ground line, so a walker at the wall always
    draws in front of it; behind the drum the building fades and the gate
    is not offered. It shows only while `ColosseumGateService.open()` (the
    building is a Colosseum affordance; dark, the lawn is the painting),
    and `colosseum-building.spec.ts` floods the map with its solids.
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

### §8.1 Layout (1280 × 896 world px, 16 px cells, 80 × 56)

The map is laid out for the **largest** pit (34 × 20 tiles of 24 px, the
Finale); smaller bouts fight in the middle of the same sand, with rope lines
drawn in (§3.7). The sketch below keeps the first draft's proportions.

```
 y=0    ┌──────────────────────────────────────────────────────────┐
        │ NORTH STANDS: 4 stone tiers of crowd, flags on the rim   │
 y=176  │  torch     [ ODDS BOARD 128×64 ]     [ GONG ]     torch  │
        │ ┌─WEST──┐ ┌────────────────────────────────┐ ┌──EAST──┐ │
        │ │STANDS │ │ PIT up to 34×20 @24 = 816×480  │ │ STANDS │ │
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
- **As built (2026-10-27, `colosseum-crowd.ts`).**
  - **Half the seats (2026-10-28).** Owner, 2026-10-27: "we don't need so
    many rows of a crowd … maybe halve the amount of audience members". Who
    sits where is one pure plan, `colosseum-crowd-plan.ts`, which both the
    2D crowd and the 3D stands draw. `crowdSeats` keeps half of the seats
    `crowdSlots` packs (`CROWD_FILL`), stand by stand, front tiers first.
    The tiers by the pit wall stay full, and the back thins to a seeded
    scatter of stragglers: the opener seats 377 of 756, the Finale 633 of
    1,270.
  - **Drawing.** Each stand is one Phaser 4 `SpriteGPULayer`, drawn straight
    to the screen every frame. Every frame a body shows is packed once into
    a single canvas texture, cut down to its opaque pixels with a pivot that
    keeps the body where its untrimmed frame stood. A PMD frame is mostly
    empty margin, so the trim is most of the saving in fill. The old crowd
    was drawn into each stand's texture one stand a frame, at most every
    100 ms, so its bodies moved at 10 Hz or less. That was the choppiness
    the owner saw ("they aren't animated that well (very choppy)").
  - **Motion.** A body's `y` is a member animation on the layer's own clock
    (`crowdTraits`, seeded by the seat):
    - 50% bob, an eased sine;
    - 22% hop, a parabola (the layer's `Quad.easeOut` and its yoyo);
    - 14% breathe in place;
    - 8% stand tall;
    - 6% sit low.

    Each body has its own period, height and phase. Most hold their Idle
    loop's first frame; `CROWD_ANIMATED_SHARE` (14%) and every legend play
    the loop. Now and then a body glances one facing either side (a held
    body holds that side's first frame). A cheer is two parabolic hops a
    body, 3 + 6 × the moment's share in height (`cheerHop`), rippling out
    from the action as before.
  - **Guests, seeded per bout** (`crowdCast`, seed `crowdSeed`: the
    matchup's id). Three common species wear their shiny coat on about one
    seat in six of theirs. 0–2 legends or mythicals (`CROWD_LEGENDS`, none
    bigger than a Raikou; one more at the Finale) take a front seat of the
    north stand (the scoreboard covers the south stand's front through a
    bout), and the seats at their elbows stay empty. A seat's common
    species is its own stable pick, so the stands do not reshuffle between
    bouts; only the guests change. The scene loads each guest's Idle sheet
    in its coat before seating, and a sheet that fails falls back to the
    normal coat, then to a common.
  - **Calm tier.** When the frame budget drops the presenter to its `low`
    tier (and always under reduced motion), each stand is shown as its
    texture again, resting bodies hold still and a stand is redrawn only
    while one of its bodies is reacting. Cheers, gasps and emotes still
    play.
  - **The 3D stands** draw the same plan: one instanced batch a sheet, each
    body's bob or hop, idle loop and cheer worked out in the vertex shader
    from per-body attributes and each stand's cheer (`cheerWave`: when it
    began, from where, how big). So a 3D body hops when its 2D twin does.
  - **Reactions** come from the presenter's moments as hits land
    (`onMoment`):
    - a super-effective hit draws a cheer that ripples out from the hit's
      x at 0.45 px/ms (`rippleDelayMs`);
    - a crit makes the fans near it gasp (a held frame, a dip) while the
      other side's fans cheer;
    - a KO makes the fallen side's fans gasp and the winners' fans hop;
    - a comeback fires once a bout, when the side that trailed by
      max(2, ⌈total/8⌉) draws level;
    - the Finale opens with a cheer.

    Emote bubbles (the chat's own `createSpeechBubble` emotes) mark the
    big ones: at most 3 at once and one burst per 1.8 s.
    The emotes are named by registry id (`CROWD_EMOTES` in
    `colosseum-crowd.ts`, `emoji.*`; a spec resolves each through
    `getEmoteDef`), and only seats the player can see are picked, front row
    first: the scene passes an `onScreen` test so no bubble lands under the
    scoreboard or the side panel.
  - **Baking a calm stand.** A calm stand bakes into its own render
    texture through a view camera scrolled to the stand's corner
    (`camera.setScroll`). A draw offset is not enough: the SpriteGPULayer's
    shader reads only the drawing camera, so an offset left the east and
    south stands blank (fixed 2026-10-27). Going calm re-bakes every stand
    at once.
- **With 60 fighters.** From 30 fighters the live front rows drop to 24
  bodies and reactions go band-level (§3.7), so the crowd costs the same
  few quads at 30v30 as at 2v1.
- **Budget.** The club measured 14 fps fully dressed on SwiftShader against
  25–28 in a district, and most of the gap was fill from painted
  primitives, not bodies. The arena is a tilemap plus atlas, so phase 2's
  acceptance is the §3.7 table (≥ 20 fps median on SwiftShader with ≤ 16
  fighters, ≥ 15 at 30v30; 60 fps median and ≥ 45 p5 on a mid laptop). It
  also needs `spriteLoadStats()` ≤ 120 sheet requests for a bout.

### §8.2a HUD type and side cards (owner, 2026-10-27)

- **Text size.** Every Colosseum overlay steps its type up about 2 design
  px (9→11 … 14→16), still `calc(Npx * var(--ui-font-scale))`, no new
  multiplier; `--lib-game-btn-font-size` is 13 design px. The side panel
  is 640 px wide to hold it.
- **Types on the side cards.** Each Red/Blue card shows each species'
  types as `app-type-chip` (`shared/components/type-chip`), in the main
  series' colours with black or white lettering, whichever passes 4.5:1
  (`type-colours.config.spec.ts`). The row reads as one image named
  "Type: Grass / Poison". No per-team tally: a card already lists every
  species, and a tally would crowd a 30-fighter card.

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
| 16 | Poké coin stack (3 sizes), kit slot frame (3 rarity states), bet slip, odds plate, "HOP IN!" badge | `create_ui_asset` | 16×16 coins, 24×24 slots, 9-slice frames | the DOM overlays |
| 17 | double-or-nothing coin spin | `create_ui_asset` → `animate_image` | 48×48, 8 f | the Finale prompt |
| 18 | confetti, KO dust | `vfx_workbench` | 64×64, 8 f / 6 f | exports to the particle manifest |
| 19 | kit piece icons: one glyph per affix kind (9) on a rarity-tinted gem frame (3) | `create_ui_asset` | 16×16 glyphs, 24×24 frames | a piece shows its top affix's glyph; the 18 type glyphs reuse the shipped type icons |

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

**Built in phase 0** (`shared/config/balance.config.ts`). The shape, with
the phase-0 values:

```ts
colosseum: {
    ladder: [ // bodies (both sides), levels, favourite band, pit (tiles)
        { bodies: [3, 5],   levels: [8, 14],  band: [0.80, 0.92], pit: [16, 10] },
        { bodies: [5, 8],   levels: [10, 17], band: [0.76, 0.88], pit: [16, 10] },
        { bodies: [8, 12],  levels: [13, 20], band: [0.72, 0.84], pit: [18, 12] },
        { bodies: [12, 18], levels: [16, 24], band: [0.67, 0.79], pit: [22, 14] },
        { bodies: [18, 24], levels: [19, 28], band: [0.62, 0.74], pit: [24, 16] },
        { bodies: [24, 32], levels: [22, 31], band: [0.58, 0.68], pit: [28, 16] },
        { bodies: [32, 42], levels: [25, 35], band: [0.54, 0.63], pit: [30, 18] },
        { bodies: [42, 52], levels: [28, 39], band: [0.51, 0.59], pit: [32, 20] },
        { bodies: [56, 60], levels: [30, 42], band: [0.50, 0.56], pit: [34, 20] },
    ],
    maxPerSide: 30, maxBodies: 60, maxSpeciesPerSide: 4,
    turnLimit: 40, turnLimitLarge: 60, turnLimitLargeFromBodies: 30,
    sight: 40, dungeonLevel: 999,
    edgeOpen: 0.06, edgeClose: 0.08,
    multipleMin: 1.05, multipleMax: 10, multipleStep: 0.05,
    finaleMultipleMin: 1.7, finaleMultipleMax: 2,
    bankSims: 400, bankSizingSims: 48, liveSims: 96, closingSims: 200,
    minBuyIn: 500, maxBuyIn: 10_000, buyInStep: 100, maxStake: 10_000,
    anteShare: [0.05, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1, 0.1],
    tableLimitShare: 0.5,
    dailyNetWinCap: 30_000,
    kitSlots: 3,
    pieceBudget: { common: 3, uncommon: 5, rare: 7 },
    pieceRarityWeights: { common: 60, uncommon: 30, rare: 10 },
    pieceAffixes: { common: [1, 1], uncommon: [1, 2], rare: [2, 3] },
    affixPerPoint: { atkPct: 0.12, spAtkPct: 0.12, defPct: 0.12, spDefPct: 0.12, hpPct: 0.15,
                     regenPct: 0.01, swarmPct: 0.03, titanPct: 0.3, typePct: 0.12 },
    kitStatCapPct: 4, kitRegenCapPct: 0.5, swarmFrom: 3, titanShare: 0.5,
    piecePriceShare: { common: 0.02, uncommon: 0.035, rare: 0.05 },
    stallAfter: [3, 6], stallSize: 4,
    allowancePieces: [0, 1, 2, 3, 3, 3, 3, 3, 3], allowancePieceBudget: 4,
    allowancePp: [0, 0.002, 0.005, 0.012, 0.012, 0.019, 0.02, 0.02, 0.032],  // fitted by `pnpm sim:colosseum items`
    galleryMaxBet: 1000,
},
```

Phase 1 adds the presenter's knobs (`stepMs`, `waveMs`, `vfxMaxConcurrent`,
`damageNumberPool`, the degrade thresholds), the hop-in knobs (phase 3)
and the MP windows (phase 4), each with the phase that reads it.

### §9.2 The harness

**Built in phase 0.** `pnpm sim:colosseum <command> [--shards N]`
(`scripts/colosseum-sim.mjs`) fans a command out over N vitest processes,
each running `src/testing/colosseum/colosseum-harness.run.ts` with
`COLOSSEUM_SHARD=i/N`, then runs its merge step. It runs under vitest
(`vitest.colosseum.config.ts`, the scoped-run config pointed at the one
harness file) because the combat chain imports Angular-decorated modules
that plain Node can't load; that also means it needs none of the
first draft's lazy-import surgery on the resolver. A shard is a ~1.5 GB
process, so the default is at most 10. Reports land in
`node_modules/.cache/colosseum/*.txt`.

| Command | What it does |
|---|---|
| `bench` | sim cost per bout and per turn at 2v1, 10v10 and 30v30, plus one recorded bout (§3.7) |
| `bank` | generates the bank (§2.2) → `public/colosseum/bank.v<simVersion>.json` |
| `calibrate` | re-measures every row on fresh seeds, and the mirror-fairness ladder at 1v1, 3v3, 10v10 and 30v30 |
| `items` | fits the lift model: Δp per 1% of each stat by bout size, on the closest-to-even rows, both sides, on **common random numbers** (the same seeds with and without the affix, which cancels most of the noise); simulates the strongest reachable builds directly; fits `allowancePp` per bout |
| `runs` | plays whole runs with strategy bots against the bank and the lift model, at buy-ins of 500, 2,000 and 10,000 |

**Phase-0 results** (2026-10-26, the first bank, `simVersion 97e74a7d`):

*The bank.* 93 rows (98 measured; 5 Finale rows dropped by the honesty rule at the final allowance), 76,400 sims, 244 candidates tried.

| Bout | Rows | Bodies | Favourite band | Favourite share (median) | Draws | Archetypes |
|---|---|---|---|---|---|---|
| 1 | 13 | 3–5 | 80–92% | 81.0%–92.0% (87.8%) | 0.2% | evolution 7, swarm 6 |
| 2 | 14 | 5–8 | 76–88% | 76.0%–87.5% (81.3%) | 0.0% | evolution 6, swarm 6, warband 2 |
| 3 | 13 | 8–12 | 72–84% | 72.0%–83.0% (76.3%) | 0.0% | evolution 3, swarm 2, typeClash 3, warband 5 |
| 4 | 10 | 12–18 | 67–79% | 68.0%–79.0% (73.8%) | 1.1% | evolution 1, swarm 1, typeClash 3, warband 5 |
| 5 | 9 | 19–23 | 62–74% | 62.3%–71.8% (64.0%) | 0.9% | evolution 2, mirror 1, swarm 1, typeClash 3, warband 2 |
| 6 | 7 | 27–31 | 58–68% | 58.5%–67.3% (64.5%) | 0.4% | evolution 1, mirror 1, swarm 1, typeClash 2, warband 2 |
| 7 | 5 | 36–41 | 54–63% | 54.3%–58.8% (54.5%) | 1.7% | evolution 1, mirror 2, warband 2 |
| 8 | 4 | 45–51 | 51–59% | 52.0%–58.5% (56.0%) | 0.1% | evolution 1, mirror 2, typeClash 1 |
| 9 | 18 | 56–60 | 50–56% | 50.0%–53.0% (51.5%) | 0.1% | mirror 8, typeClash 6, warband 4 |

The smaller side is the favourite in about half the rows of every bout (the elite is not always the pick), and draws stay under 2%.

*Calibration.* All 98 measured rows re-measured on fresh seeds (two independent 400-sim estimates):

| Book band | Rows | Book | Realized | \|diff\| |
|---|---|---|---|---|
| 0–10% | 1 | 9.5% | 9.5% | 0.00pp |
| 10–20% | 11 | 15.8% | 15.3% | 0.52pp |
| 20–30% | 14 | 24.5% | 24.6% | 0.11pp |
| 30–40% | 8 | 35.3% | 35.7% | 0.44pp |
| 40–50% | 12 | 47.4% | 48.5% | 1.10pp |
| 50–60% | 21 | 53.9% | 54.4% | 0.50pp |
| 60–70% | 7 | 65.8% | 66.5% | 0.75pp |
| 70–80% | 9 | 75.1% | 75.2% | 0.06pp |
| 80–90% | 12 | 84.5% | 83.8% | 0.73pp |
| 90–100% | 3 | 90.8% | 91.3% | 0.50pp |

Every band is inside the 2pp target. The mean per-row \|diff\| is 2.56pp, which is the sampling noise of two 400-sim estimates (about ±2.4pp each at 50%), not bias. Median bout length is 27 turns.

*Mirror fairness* (identical teams on mirrored spawns; red's share of
decided bouts, 95% interval): 

| Size | Red's share | Decided bouts | 95% interval | Draws |
|---|---|---|---|---|
| 1v1 | 50.0% | 6,000 | ±1.3pp | 0.0% |
| 3v3 | 50.1% | 2,847 | ±1.8pp | 5.1% |
| 10v10 | 52.0% | 1,200 | ±2.8pp | 0.0% |
| 30v30 | 51.3% | 300 | ±5.7pp | 0.0% |

Before the seeded gate flip (§3.2) the 30v30 mirror read 36.3% (the east gate's tie-break edge); with it every size is inside its interval.

*The lift model* (Δp on the backed side per 1% of a stat; regen per 1% of
max HP a turn): 

| Bout size | Atk | SpAtk | Def | SpDef | max HP | regen |
|---|---|---|---|---|---|---|
| small (bouts 1–3) | 0.36pp | 0.24pp | 0.41pp | 0.29pp | 0.90pp | 6.1pp |
| mid (bouts 4–6) | 1.05pp | 0.32pp | 0.84pp | 0.25pp | 1.24pp | 3.9pp |
| large (bouts 7–9) | 1.77pp | 0.39pp | 1.44pp | 0.44pp | 2.11pp | 9.6pp |

Physical stats matter more than special ones because the ladder's pools lean physical. The same stat is worth four to five times as much at 30v30 as at 2v1.

*The strongest builds* (three rare pieces = 21 points, under the caps;
Δp over no kit, mean over the reference rows): 

| Bout size | typed offense | offense | bulk | regen |
|---|---|---|---|---|
| small | +1.3pp (max 4.0) | +0.6pp (max 3.0) | +1.3pp (max 5.3) | +1.0pp (max 5.0) |
| mid | +2.8pp (max 5.5) | +2.4pp (max 5.5) | +2.4pp (max 6.0) | +1.6pp (max 5.5) |
| large | +4.6pp (max 17.0) | +3.8pp (max 10.0) | +4.7pp (max 11.0) | +2.7pp (max 9.0) |

A "max" is one row-side out of 16, at 100 sims a side for the large tier, so part of it is noise; the means are what the book has to cover.

*Allowance* (the average kit's measured lift, now `allowancePp`):
`[0, 0.002, 0.005, 0.012, 0.012, 0.019, 0.02, 0.02, 0.032]`, the larger of the lift model applied to `allowanceKit(r)` and the direct measurement, bout by bout (both are noisy at this size; the larger errs toward the house). A backer is assumed to carry 0, 1, 2, then 3 average pieces.

*Strategy bots*, 20,000 runs each. The bots that pick sides or stakes by
"true p" (`median`, `synergy`, `kelly`) are given the sim's p plus the lift
model for their actual kit, which no player has: they are an upper bound on
skill, not a simulation of it. `quitter` plays like `favourite` and walks
out before the Finale. EV/stake is Poké returned per Poké staked; run EV is
the final purse over the buy-in.

| Bot | Buy-in | EV / stake | Run EV | Reaches Finale | Busts | Median net | p99 net | Max net | Runs ≥ daily cap |
|---|---|---|---|---|---|---|---|---|---|
| favourite | 500 | 0.949 | 0.920 | 100% | 0% | +159 | +548 | +597 | 0% |
| favourite | 10,000 | 0.955 | 0.932 | 100% | 0% | +3,302 | +9,420 | +10,115 | 0% |
| underdog | 500 | 0.949 | 0.921 | 100% | 0% | +19 | +985 | +1,622 | 0% |
| underdog | 10,000 | 0.954 | 0.933 | 100% | 0% | +500 | +14,589 | +21,625 | 0% |
| median | 10,000 | 0.955 | 0.932 | 100% | 0% | +3,302 | +9,420 | +10,115 | 0% |
| synergy (oracle) | 500 | 0.977 | 0.918 | 99.7% | 0.3% | −187 | +1,829 | +8,516 | 0% |
| synergy (oracle) | 2,000 | 0.978 | 0.920 | 99.7% | 0.3% | −742 | +7,392 | +26,262 | 0% |
| synergy (oracle) | 10,000 | 0.974 | 0.918 | 99.7% | 0.3% | −1,959 | +25,426 | +60,745 | 0.6% |
| kelly (oracle) | 10,000 | 0.962 | 0.907 | 100% | 0% | +582 | +12,975 | +19,150 | 0% |
| quitter | 10,000 | 0.937 | 0.962 | 0% | 0% | −345 | +2,365 | +2,655 | 0% |

(The 2,000 rows not shown sit between the 500 and 10,000 ones; the full report is `runs.txt`.) A median net above zero with a run EV below 1 is the Finale: most runs win a little on the way and give it back, with interest, at double or nothing. Run EV is below EV per stake for the bots that buy stall pieces, because a piece costs Poké.

**Does any build break the economy?** **No, at the shipped values; two earlier versions did, and that is what the harness is for.**

1. At the first draft's +1% a point, the average kit was worth +18pp at the Finale and the strongest +32pp.
2. At +0.2% a point (and regen at +0.04%), **regen broke it**. The sim floored every heal at 1 HP, so any regen at all healed a small fighter about 3% a turn: the regen build measured +10–12pp on average and +49pp on one row, and the oracle `synergy` bot returned **1.01 per Poké staked** (1.8% of its 10,000-buy-in runs netted the daily cap). Fixed by carrying regen's fraction (`regenCarry`) and making a point +0.01% a turn.
3. Measuring the fix showed the opposite problem: stats are whole numbers, so a +0.36% bonus on an Attack of 60 rounded to nothing and the average kit measured **0.00pp in every bout**. Fixed by rounding each bonus up with the odds of its fraction, from the sim's kit stream (§4.3).
4. With both fixes and **+0.12% a point**, every bot at every buy-in returns **0.94–0.98 per Poké staked**; the best-informed bot, which knows its kit's exact lift on every row, returns 0.974–0.978, and its runs reach the daily cap 0.6% of the time at the 10,000 buy-in.

What is left above the edge is the top end of one build: a typed-offense kit on a 30v30 whose side is all that type measured +17pp on one row-side. The mean is +4.6pp against a 3.2pp allowance and a 6% edge, so it is a good bet sometimes, never a tap; the daily cap bounds it while phase 1's `runs --check` keeps measuring. If it needs to come down, `typePct` is the knob.

**Arena-AI, spacing and roster pass** (2026-10-26, `simVersion f6e97cb2`):
no fleeing, friendly-fire-aware AoE, start lines 5 columns apart, Red
always west, no shared species between sides, a species floor per bout,
and a spectacle Finale (§2.1, §3.2). The bank was regenerated and every
command re-run.

*The bank.* 92 rows, 71,488 sims, 269 candidates; every row inside its
band, none dropped by the honesty rule. A candidate that cannot field
its bout's species floor (a short type pool, a species with no usable
moves) is dropped by the generator, and `colosseum-bank.spec.ts` checks
the floor, the no-shared-species rule and the spectacle Finale on every
shipped row.

| Bout | Rows | Bodies | Favourite share (median) | Draws | Archetypes |
|---|---|---|---|---|---|
| 1 | 14 | 3–5 | 80.8%–90.0% (86.3%) | 0.1% | evolution 9, swarm 5 |
| 2 | 11 | 5–8 | 76.5%–88.0% (84.5%) | 0.0% | evolution 7, swarm 2, warband 2 |
| 3 | 12 | 8–12 | 72.0%–83.8% (76.8%) | 0.3% | evolution 6, swarm 1, typeClash 3, warband 2 |
| 4 | 11 | 12–18 | 69.8%–79.0% (76.3%) | 0.3% | evolution 2, swarm 2, warband 7 |
| 5 | 9 | 18–24 | 62.0%–73.8% (65.0%) | 0.2% | evolution 1, swarm 1, typeClash 4, warband 3 |
| 6 | 5 | 29–32 | 58.5%–65.8% (64.3%) | 0.1% | evolution 1, swarm 1, typeClash 2, warband 1 |
| 7 | 6 | 32–42 | 54.3%–58.5% (56.0%) | 0.8% | swarm 1, typeClash 3, warband 2 |
| 8 | 5 | 42–48 | 52.3%–57.5% (54.3%) | 0.3% | evolution 1, swarm 1, typeClash 1, warband 2 |
| 9 | 19 | 56–59 | 50.0%–53.8% (52.3%) | 0.3% | spectacle 19 |

*Calibration* (all 92 rows, two independent 400-sim estimates): every
band within 1.40pp (0.03, 1.17, 1.40, 0.54, 0.60, 0.79, 0.63, 0.02pp for
the 10–90% bands); mean per-row |diff| 2.75pp, the sampling noise. Median
bout length 13 turns, down from 27: the closer start lines.

*Mirror fairness, Red always west:* 1v1 49.4% (±1.3pp), 3v3 49.5%
(±1.9pp), 10v10 51.2% (±2.8pp), 30v30 53.0% (±5.7pp). Two extra probes
outside the harness: 30v30 51.7% over 1,000 bouts, 10v10 49.6% over
1,500.

*Allowance.* The kit fit came out at or under the shipped `allowancePp`
in every bout (`[0, 0.001, 0.003, 0.005, 0.013, 0.012, 0.008, 0.017,
0.026]` against `[0, 0.002, 0.005, 0.015, 0.015, 0.019, 0.02, 0.02,
0.032]`), so it is unchanged.

*Strategy bots*, 20,000 runs each, EV per Poké staked:

| Bot | 500 | 2,000 | 10,000 | P(net ≥ cap) |
|---|---|---|---|---|
| favourite | 0.912 | 0.914 | 0.918 | 0% |
| underdog | 0.905 | 0.905 | 0.909 | 0% |
| median | 0.912 | 0.914 | 0.918 | 0% |
| synergy (oracle) | 0.919 | 0.920 | 0.916 | 0% |
| kelly (oracle) | 0.919 | 0.920 | 0.916 | 0% |
| quitter | 0.914 | 0.920 | 0.919 | 0% |

*The oracle formation bot* (§1.6), one row a bout, both sides: eight
placements a side (inverted order, one and two columns back, staggered,
one row up and down, a 3-deep block) priced by the book exactly as the
game prices them, then each scored at its **true** odds on 400 fresh
seeds the book never saw. Of 93 priced placements, none returned 1 or
more per Poké (max 0.997, mean 0.819); the bot's best placement averaged
0.876 a row-side; the book refused 9 placements as too sure a thing.

*Bench:* 2v1 3.0 ms a bout, 10v10 15.4 ms, 30v30 42.5 ms.

**Fun kit, priced formations, one bout a species** (2026-10-27,
`simVersion 432e5dc1`, owner sign-off on the economy pending). The bank
was regenerated (111 rows; calibration mean per-row |diff| 2.45pp, every
band within 2pp but 0–10% with one row and 60–70% at 2.68pp over 7 rows;
mirror fairness unchanged), then `items`, `runs` and `formations`.

*Piece lifts* (Δp to the side carrying it, `items`, middle roll): plain
stat pieces +1–4pp at bout 1 rising to +8–24pp at the Finale; type items
+6–70pp (by how much of the side they reach); Focus Sash +15–45pp,
Reviver Seed +20–30pp, Link Cable +9–37pp, a TM +16–34pp, Call for Backup
+38pp at bout 1 falling to +11pp at the Finale (one body matters less in
60); the legendaries +27–52pp each. Weather is ±3pp (it helps both sides),
Tera Shard 0–8pp. The **typical kit** (the median a rarest-piece taker
carries, compounded): 0, 5.9, 16.1, 22.8, 28.0, 36.2, 40.0, 40.7, 45.3pp
by bout. The pieces are big on purpose (§4.1); that is why the book prices
them in full.

*Named builds* (three pieces, Δp measured vs. the book's priced lift, EV
per Poké at the priced line, mean over 12 row-sides a bout): every build
at every bout 0.85–1.00 mean. Some single row-sides read more (a held-item
kit on one bout-2 row 1.30; at bouts 1–3 three pieces are not reachable
anyway); the late-bout maxima of 1.000–1.005 are a sure thing at ×1.00
(the stake back). Under the first draft (lifts added, `kitPriceShare`
0.5, a ×1.25 kitted Finale floor) the same builds returned **1.1–1.4** in
bouts 1–3 and **1.25 at the Finale**.

*Strategy bots* (EV per Poké staked; run EV is the final purse over the
buy-in, stall purchases included). `oracle` spends 40 private sims a side
a bout on its true odds with its kit, which no player can; `kelly` and
`synergy` know only the model.

| Bot | Buy-in | EV / stake | Run EV | P(net ≥ daily cap) |
|---|---|---|---|---|
| favourite | 2,000 / 10,000 | 0.932 / 0.936 | 0.89 / 0.90 | 0% |
| underdog | 2,000 / 10,000 | 0.890 / 0.912 | 0.83 / 0.87 | 0% |
| kelly, synergy | 2,000 / 10,000 | 0.963 / 0.961 | 0.86 / 0.86 | 0% |
| quitter | 2,000 / 10,000 | 0.953 / 0.961 | 0.97 / 0.98 | 0% |
| oracle | 2,000 / 10,000 | 1.023 / 0.978 | 0.98 ±0.07 / 0.87 ±0.05 | 0.1% / 1.7% |

(favourite, kelly and oracle at `kitPriceMargin` 0.1, 1,000 runs each;
underdog and quitter from the 1,500-run pass just before the margin,
which only lowers them.) The oracle is the one row at or over 1 per
stake, inside its noise, and it still **loses Poké per run** (run EV
under 1) once the stall is paid; its tail hits the daily cap 1.7% of
10,000-buy-in runs. Without the margin it read 1.025 / 1.003.

*Formation oracle* (797 placements on 54 row-sides; pick the best on one
set of sims, score it on a held-out set): at `formationNoiseK` 2 it
returned 0.77–0.97 a bout but **1.010 at bout 8**, from one ×9.4 underdog
placement the pricing sims had flattered (priced on 6.5%, true 14–16%).
At **3** every bout is 0.77–0.97 and the mean priced placement 0.75; 41
of 797 are refused as locks (all ≥ 96% true), 85 sit at the ×1.01 floor.

*Roster* (`roster`, 5,000 real cards): species per side 1–2 at bout 1 up
to 9–10 at the Finale; most copies of one species on a side 2 / 3 / 4 at
sides of ≤16 / ≤24 / 30, none over the cap; across a run's bouts 99.8%
of cards repeat no species and the rest repeat one.

**Targets** (asserted by `runs --check` nightly from phase 1):

| Metric | Target |
|---|---|
| book calibration | \|realized − book\| ≤ 2pp per band, at ≥ 400 sims a side |
| mirror fairness | 50 ± 2pp at every size |
| EV per Poké staked, every bot, every buy-in | **< 1.00** |
| EV per Poké staked, `favourite` / `underdog` | 0.93–0.96 (the edge and rounding, less the free Spoils pieces) |
| EV per Poké staked, `synergy` / `kelly` (oracle bots) | 0.95–0.99, the skill premium, still under 1 |
| a named kit build's mean EV at the priced line | ≤ 1.00 at every bout |
| P(one run nets ≥ the daily cap) | < 1% at the 10,000 buy-in |
| Gallery EV at the closing line | ≤ 0.93 |
| draw rate | < 3% |

**House edge, stated plainly.** Every Poké staked returns about 0.94 to an
average player and a little more to a good one, never 1.0 or more if the
targets hold. The Colosseum is a Poké sink by design, the kind doc 24 §2
asks for, and the fun is in the spectacle and the upsets, not in the
return.

### §9.3 The fingerprint

`simVersion` is a 32-bit FNV hash of a fixed probe (5 literal matchups
from 2v1 to 9v1 with a kit, 4 seeds each) run through `ColosseumSim` with
every event recorded (`colosseum-fingerprint.ts`, built in phase 0). The
probe is literal data, so the fingerprint measures the combat and not the
learnset loader. It is pinned by `colosseum-bank.spec.ts`, which also
checks that a bank for that fingerprint ships and that every row sits in
its band. The phase-0 value was `97e74a7d`; the arena-AI and spacing pass
(2026-10-26, §3.2) moved it to `f6e97cb2`, with the bank regenerated in
the same PR. Any combat change
that moves it fails that spec, and the fix is to regenerate the bank
(`pnpm sim:colosseum bank`) in the same PR. This is the combat-goldens
workflow (`pnpm test:goldens:update`) applied to odds.

### §9.4 On-the-fly estimates

Live estimates are needed for the Grand Exhibition, guest bouts, the
closing line and a bank-version mismatch. N = 96 to 200 sims run in a Web
Worker so the scene never stalls. A worker can't share `gameplayRng`'s
module state with the page, so the sim is self-contained.

Measured in phase 0 (§3.7): a 2v1 bout is about 3 ms and a 10v10
about 24 ms, so N = 200 is about 1–2 s for a small bout and 15 s for a
10v10 on desktop. That is fine for the Grand Exhibition (3–6 a side,
priced during the reveal) and too slow for a 30v30, which is why the
closing line uses the lift model, not sims (§1.3). A stale bank can't
reach players, because the fingerprint spec fails the PR that changes
combat without regenerating it; live estimates are for roster bouts, whose
sides are not in any bank. If phones need more,
cache `getPMDMove` and the calc per (attacker, defender, move, stages)
inside a bout; that is safe because the roll is drawn separately.

---

## §10 Phased delivery

Each phase ships on its own, is testable, and leaves the game coherent if
the next one never comes. The sizes are lane-sized estimates (S ≈ 1–2
days, M ≈ 3–5, L ≈ 6–10 days of focused agent work, including review
round-trips).

| Phase | Scope | Size |
|---|---|---|
| **0 Sim core — built** | `ColosseumSim`, `neutralSides` + the `findTarget` fast path, `withGameplayRng`, the randomized kit, the book, the generator, the bank + `simVersion`, the Poké run reducer, the harness (`bench`, `bank`, `calibrate`, `items`, `runs`), the first bank. PR [#1148](https://github.com/brother-bill/pmd-online/pull/1148) | done |
| **1 MVP: a solo run** | Colosseum tab in the dojo dialog; `ColosseumScene` v0 (the pit from the dungeon floor tileset `WesternCave1`, stands as primitive tiers); presenter with waves, VFX cap, pooled numbers, the shared HP-bar `Graphics`, the zoom steps and degrade tiers (§3.7); betting / kit / spoils / stall DOM overlays; buy-in from carried Poké with the receipt transaction; sealed-seed reload replay; the daily guard; `__pmdTestApi.colosseum*`; topping up the bank | **L** (~10 days) |
| **2 Arena art and life** | the PixelLab batch (§8.3), composed map + atlas sized for the 34 × 20 pit, the arena gate on the Guild Grounds, the square signpost and world-map node, crowd (live + baked, the 30-fighter fallback), props, reactions, crowd audio, reduced motion, the perf acceptance (§3.7) | **L** (~8 days + owner art review) |
| **3 Hop-in (solo)** | bell, `HumanController`, the 8 s timer, input prompts, the hop-in lift measured into `e_close` | **M** (~4 days) |
| **4 Party multiplayer** | `col*` party actions + parsers, coordinator, book reducer, commit–reveal, lockstep checkpoints + snapshot fallback, corner merge, MP hop-in rules, windows, late joiners, disconnects | **L** (~10 days) |
| **5 Zosma public + Gallery** | `colosseum` room + `colos` action (contracts, relay budgets, relay first), the backers' box seating, Gallery real-Poké bets at the closing line, Gallery receipts | **M–L** (~6 days, plus a relay deploy) |
| **6 Roster mode + Renown** | the `dex.owned.v1` bitset + backfill + `speciesOwned` gate, Grand Exhibition, guest bouts, Renown cosmetics, card variants | **M** (~5 days) |
| **7 Daily Card + polish** | a seeded daily card (`day-key.ts` / `daily-gen.ts`), local personal best, "watch again" replays, a tuning pass from real play | **S–M** (~3 days) |

**MVP = phases 0 + 1**, one deploy. That gets the whole solo loop in front
of the owner in a plain arena, so the *game* (and its economy) is judged
before the art budget is spent.

### §10.1 Test plan per phase

| Phase | Unit (vitest) | E2E (Playwright) |
|---|---|---|
| 0 (built) | determinism + termination + turn limit; mirrored spawns; a 30v30 plays out; **neutral sides** (a Blue strike equals the Red one under the flag and is tuned down without it; the BP cap lifted; both sides close in from turn one with no leader); a mirror match splits evenly (400 sims, within 3σ; the harness holds 50 ± 2pp at thousands); the `findTarget` fast path decides exactly as the scan on a crowded 30v30 board; RNG isolation (the gameplay stream is untouched, and a bout ignores it); kit rolls, totals, caps, swarm/titan, type affixes, the kit stream's rounding (a small kit's mean bonus is its exact value), regen's carried fraction; the book (EV ≤ 1 − edge, step, clamps, the Finale band, `priceIsHonest`); the run reducer (buy-in rules, ante, table limit, the 10,000 stake cap, push, bust, Finale, stall, daily gate); bank parse + draw + the pinned `simVersion` + the shipped bank in band | — |
| 1 | receipts (a reload mid-bout replays the sealed bout and settles once; a payout commits once; the daily guard across two runs; a corrupt receipt fails closed); presenter wave grouping; degrade tier stepping; i18n keys in en/es/ja | `colosseum-solo.spec.ts` **@smoke**: open the dojo, buy in, bet, watch bout 1 at 3× to the result, assert carried Poké; `colosseum-reload.spec.ts`: reload mid-bout, the same result settles once |
| 2 | layout script assertions (pit centred, gates mirrored, no opaque crop edges); `ANIMATED_OBJECTS` rates; crowd reaction mapping | `colosseum-arena.spec.ts`: walk from the square to the concourse, frame stats at the §3.7 targets, sprite-load ≤ 120; screenshot diff of the arena at rest |
| 3 | bell is seed-derived and identical on two sims; controller swap and back; timeout → AI | `colosseum-hopin.spec.ts`: press the real keys/pad through the bout |
| 4 | book reducer (stake order, corner fill, kit close); commit–reveal; checkpoint mismatch → snapshot; coordinator migration; `parseColosseumMessage` fuzz | `colosseum-party.spec.ts` (two real P2P peers): both see the same winner and hashes; one disconnects and settles on rejoin |
| 5 | contracts + relay spec; Gallery receipts and the 1,000 cap | `zosma-colosseum.spec.ts`: two backers and one Gallery; the Gallery bet settles in Poké |
| 6 | bitset backfill; the `speciesOwned` gate; Exhibition copy writes nothing | `colosseum-exhibition.spec.ts` |
| 7 | the daily card is identical for two clients on the same day key | the smoke spec on the Daily Card |

The harness's `calibrate`, `items` and `runs` run **nightly**, not per PR
(the owner's lean-CI direction). The fingerprint spec runs per PR, because
it is milliseconds.

---

## §11 Risks and open questions

**Risks**

1. **An undiscovered positive-EV build.** The kit is randomized, so the
   harness samples builds rather than enumerating them. *Mitigation:* the
   strongest reachable builds are simulated directly (§9.2), the caps
   bound every stat, every knob is `BALANCE`, and the daily net-win cap
   bounds the damage per player per day while a fix ships.
2. **Hidden asymmetry.** Phase 0 found one: the shipped AI's fixed
   tie-break order favours the east gate by ~17pp in a 30v30 mirror
   (§3.2), at 1v1–10v10 it is inside the noise. The seeded gate flip makes
   it fair in expectation and the bank prices it, but a watcher may notice
   that close big bouts lean east. *Follow-up (phase 1, S):* make
   `findTarget`'s and the step choice's tie-breaks relative to the
   fighter's facing under `neutralSides`, then rebuild the bank.
3. **Cross-engine float drift** breaks lockstep. *Mitigation:* checkpoint
   hashes per turn with a snapshot fallback; phase 4 adds an e2e check
   that the browser computes the same `simVersion` as Node.
4. **Presenter performance at 30v30** on low-end devices. *Mitigation:*
   the §3.7 budget (waves, ≤ 8 textures, VFX cap, pooling, one HP-bar
   `Graphics`), measured targets, and degrade tiers that never change the
   bout itself.
5. **Bank cost at 30v30.** A Finale row is ~0.3 s × 400 sims, plus sizing.
   *Mitigation:* the bank is a nightly, sharded job; the Finale band is
   narrow, so few candidates are wasted; the phase-1 bank is topped up,
   not rebuilt, unless `simVersion` moves.
6. **Gambling optics.** Poké is never bought with real money, so this is a
   game of chance with play money, like the casino that already exists. The
   copy avoids casino-marketing tone, the multiples show the odds honestly,
   and there are no loss-chasing prompts: the end screen offers Renown and
   a replay, not "win it back".
7. **Coordinator abuse** (aborting a bad seed, or lying in a snapshot).
   *Mitigation:* commit–reveal, refunds on abort, and every client
   simulating itself. A residual: a mismatched client trusts the
   coordinator's batch, stated as doc 38 states its limits.
8. **Bank staleness** after combat changes. *Mitigation:* the `simVersion`
   spec fails the PR that changes combat, and a mismatch falls back to
   live estimates.
9. **Art rejection** against the owner's bar. *Mitigation:* the MVP is
   judged without art; phase 2 starts with a concept for owner approval.

**Open questions (small)**

1. The bookie: a Meowth from the casino's family business, or Persian?
2. Should the Finale always ring the hop-in bell? (Recommended: yes.)
3. Fold doc 38's spar betting into the Colosseum's book UI later, or keep
   it separate?
4. `dailyNetWinCap` at 30,000 and `minBuyIn` at 500 are this run's numbers
   (§1.4); the owner may want a lower cap for the first week.
5. A leaderboard for the Daily Card would need a server
   (`/pmd/colosseum/daily`). Local personal best only until the owner
   wants one.
