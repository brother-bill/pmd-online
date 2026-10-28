# 64 — The Colosseum v2: build an army, climb the card

_Provenance: **v2 rewritten by a planning run on 2026-10-28** for #3120, from
the owner's 2026-10-27 brief (quoted in #3120). That brief replaces the v1
loop, in which you bet on one of two random sides, and the economy guard
tuned for it. v1 was planned on 2026-10-26, and its phases 0–3 shipped in
pmd-online #1148, #1163 and the PRs between them. Every claim about the code
was read at pmd-online `3d454c81`. Line numbers drift, so a child lane
re-reads its lines before building on them. The owner's asks are quoted or
closely paraphrased and marked **Owner**. Everything else is this run's
recommendation, including every number not marked measured. The v1 sections
that still stand (the sim, the presenter, scale, hop-in as built, the arena)
are kept here in shorter form. The betting loop is summarised in
[Appendix A](#appendix-a--v1-superseded), and its full text is in git history
(this file at `3d454c81`)._

Read with [doc 25](25-dojo-pvp.md) (the dojo, level sync, the §5.3 turn limit
and ties), [doc 10 §2.1](10-multiplayer.md) (the authority buckets),
[doc 26 §10.6](26-minigames.md) (the Stadium, our only public activity on
Zosma), [doc 50](50-zosma-world-server.md) (the world relay) and
[doc 42](42-art-backlog.md) (art sizes and the PixelLab pipeline).

---

## Owner decisions

### v2 (2026-10-27 brief)

**Owner:** The Colosseum becomes a **build-your-army run**. It replaces the
loop of betting on random sides and the economy guard tuned for that loop
(`kitPriceShare` 1, "every bot under 1.00"). **Strong armies and profit are
fine. But a run must end, and there must be no infinite Poké loop.**

The genre is a roguelite army auto-battler. **We design our own mode and copy
no other game's content, names or UI.** Everything in it comes from PMD and
from this game: species from our dex, seeds and orbs from `item-registry.ts`,
Marowak, Hitmonchan and Kecleon as hosts, and the shipped arena.

The brief's recommended defaults are adopted below, and each section says
where it departs from one (§1–§8):

- the entry fee is paid from carried Poké;
- draft 3 of 6;
- 9 bouts on the existing ladder;
- after a win, recruit 1 of 3 offers, or one species you just beat;
- the army cap grows to `maxPerSide`, and the army levels to each bout's band;
- 3 hearts;
- the prize for each win goes into a purse you may cash out between bouts,
  and the Final pays a bonus;
- the daily net-win cap stays;
- consumables last one bout, are used at the bell or at a turn boundary, and
  come from the stall and the Spoils, never from the bag;
- no betting in solo.

### Pending: asked 2026-10-28

Three product calls are the owner's. Each section below is written to its
recommendation, so nothing in #3120 waits on them. An answer that departs
from a recommendation changes only the sections listed.

| # | Question | Recommended | Alternative | Sections |
|---|---|---|---|---|
| (a) | Remove betting entirely, or keep an optional side bet? | **Remove entirely.** v1's book code goes. A spectator bet can come back with multiplayer if it is ever wanted (§6) | A side bet on your own army each bout, priced live (§6.2 explains the cost) | §6, §9 |
| (b) | Hearts, or does one loss end the run? | **3 hearts.** A lost bout costs one, and the run ends at 0 or after the Final | One loss ends the run, with an easier opponent curve (§1.4) | §1.4, §3.3, §5 |
| (c) | Entry fee and daily cap numbers | **A 1,000 Poké fee, and a daily net-win cap of 10,000.** A flawless run nets +3,000 (§5.1) | Keep v1's 30,000 cap, or charge a different fee (prizes scale with it) | §5 |

_Answers are recorded here when they come._

### Still standing from v1 (2026-10-26/27)

- **Scale:** bouts grow every round to a **30v30** Final (§11.4).
- **Venue:** the arena building on the Guild Grounds, with Hitmonchan at the
  gate. Marowak's dojo dialog has no Colosseum tab (§12.1).
- **Roster variety:** no species on both sides of a bout, and more species
  as the card goes on. A side has at most `maxSpeciesPerSide` (10) species,
  with copies capped by side size (`copiesCap`, §7).
- **One bout per species, per run:** `drawCard` (§7).
- **Formation placement:** stays, but **unpriced** (§2.1).
- **Hop-in as built:** tap in and out, and an order is saved before its turn
  (§2.2, §11.5).
- **Kit pieces are fun, not fair:** real held items and game changers (§4.2).
- **Launch switch:** `BALANCE.colosseum.playerOpen` is still `false`, so no
  player has ever held a v1 receipt (§9.3).

---

## §0 In one screen

- **The pitch.** *"Draft three Pokémon. Win nine bouts. By the Final, you
  command thirty."* You pay Marowak an entry fee and **draft 3 of 6** species.
  You then fight a card of **9 bouts** on the shipped ladder, from a small
  skirmish in a 16 × 10 pit to a **30v30 Final** in a 34 × 20 one. Your
  army is the Red side and always stands west. The opponent is an AI side
  from the bank. The bout is the same `ColosseumSim` battle on our own
  combat code that v1 shipped.
- **Between bouts.** After a win you **recruit** 1 of 3 offered species,
  or one species you just beat. Your **army cap** grows every bout, and the
  new slots take the recruit's squad plus **reinforcements** for squads you
  already have. Then you take **Spoils** (1 of 3: a kit piece or a pouch of
  seeds and orbs), and twice a run you visit **Kecleon's stall**. Your
  whole army is levelled to each bout's band.
- **Before and during a bout** you place your army (**formation**, now
  unpriced). You may **take control** of one fighter at any turn (hop-in as
  built), and you may use up to 2 **seeds and orbs** at the bell or at turn
  boundaries.
- **Hearts.** You have 3. A lost bout costs one. The run ends at 0 hearts
  or after the Final, whichever comes first.
- **Money.** The fee is paid once, from carried Poké. Every bout you win
  adds a **prize** to the run's **purse**, and the Final pays a bonus. You
  may **cash out** between any two bouts. If your hearts run out, you keep
  half the purse. The daily net-win cap stays. A run has 9 bouts at most,
  its payout has a fixed ceiling, and nothing from it (recruits, pieces,
  seeds) ever leaves it, so there is no Poké loop (§5.3).
- **No betting** in solo (§6).
- **What is kept from v1** is the sim, the presenter, the crowd, the 3D view,
  the gate and building, hop-in, placement and the kit. What is replaced is
  the odds book, kit and formation pricing, the v1 run and receipt reducers,
  and the harness's betting bots (§9).

---

## §1 Run structure

### §1.1 The card

| Bout | Title | Army cap | Army level | Opponent: shipped bank's larger side (measured) | Opponent: v2 bank sizing range | Opponent levels | Pit (tiles) | Prize (× fee) |
|---|---|---|---|---|---|---|---|---|
| 1 | Opening Bell | 3 | 11 | 2–4 | 2–4 | 8–14 | 16 × 10 | 0.10 |
| 2 | — | 5 | 13 | 3–6 | 3–7 | 10–17 | 16 × 10 | 0.15 |
| 3 | — | 7 | 16 | 5–10 | 5–10 | 13–20 | 18 × 12 | 0.20 |
| 4 | — | 10 | 20 | 7–17 | 7–14 | 16–24 | 22 × 14 | 0.25 |
| 5 | Main Card | 13 | 23 | 11–18 | 10–18 | 19–28 | 24 × 16 | 0.30 |
| 6 | — | 17 | 26 | 12–24 | 13–23 | 22–31 | 28 × 16 | 0.40 |
| 7 | — | 21 | 30 | 17–29 | 17–28 | 25–35 | 30 × 18 | 0.50 |
| 8 | Co-Main | 25 | 33 | 24–30 | 21–30 | 28–39 | 32 × 20 | 0.60 |
| F | **The Final** | **30** | 36 | 28–30 | 28–30 | 30–42 | **34 × 20** | **1.50** |

- **Army cap** (`armyCap`) is the most fighters you field in that bout. It
  rises from the draft's 3 to `maxPerSide` (30), and a growth of 2–5 a bout
  is what makes recruiting matter.
- **Army level** (`armyLevel`) is the midpoint of the ladder's `levels`
  band, rounded down. The opponent keeps its own level from the bank.
- **Opponent bodies.** The fifth column is the shipped bank
  (`bank.v432e5dc1.json`, 111 rows), counted per bout as the larger side of
  each row. Until recalibration ships, run core uses that side (§3.2). The
  sixth column is the range the v2 bank is sized in (§3.3).
- **The pit** is the ladder's `pit`, unchanged. The formation area (3
  columns × the pit's height) holds 30 tiles in bout 1 and 60 in the
  Final, so the army always fits.
- **Run time target:** 18–25 minutes, about v1's plus the picks.

### §1.2 Draft

**R1 — How a run starts.** *Recommend:* **draft 3 of 6** (the brief's
default). Each offer is one species, which joins as **one fighter** at
bout 1's army level with its frozen moves (§1.6).

- The offers come from the draft pool, `COLOSSEUM_SMALL` plus the base
  stage of each `COLOSSEUM_LINES` pair. Species on this run's card are left
  out (§7), as are legends and megas.
- The 6 offers cover at least 4 distinct primary types, so a draft is a
  choice and not a lottery.
- The draft is drawn from the run seed (`mixSeed(runSeed, DRAFT_SALT)`), so
  a reload shows the same six.
- **Bout 1's opponent is shown beside the draft**: species, count, level
  and types, on the same scouting cards the HUD already draws
  (`scoutSide`). Drafting against it is the first decision of the run.
- *Alternatives:* pick 3 of 9 (more choice, but a longer screen); a fixed
  starter trio (no decision at all). *No rerolls* in v2. A reroll is a later
  stall item if playtests want one.

**R2 — Can you see the whole card?** *Recommend:* **only the next bout.**
The card is drawn at the start (so it is fixed and replayable), but each
opponent is revealed on the screen before that bout, which is where every
pick is made. The title-card reveal stays part of the show. *Alternative:*
show the whole card (more planning, and nothing left to reveal).

### §1.3 After a bout: recruit, muster, Spoils, stall

The order after every bout except the Final:

```
RESULT ─► [won: PRIZE → purse] ─► RECRUIT ─► MUSTER ─► [won: SPOILS] ─► [before bouts 4, 7: STALL] ─► NEXT (scout) or CASH OUT
```

**R3 — Recruit.** *Recommend:* after a **won** bout, take 1 of 3 **offers**,
or **one species you just defeated** (the brief's default).

- An offer is a **squad**: one species, `recruitSquad[r]` bodies, at the next
  bout's army level.
- `recruitSquad` = `min(growth, copiesCap(next cap))`, which is 2, 2, 2, 2,
  3, 3, 4, 4 for recruits after bouts 1–8.
- The offers come from the recruit pool for that bout: `COLOSSEUM_SMALL`
  early, `COLOSSEUM_MID` from bout 3, and `COLOSSEUM_GIANTS` from bout 5,
  minus the card's species (§7).
- A defeated species joins at the same squad size. A legend you beat (a
  Legend vs Horde bout, 6–7) joins as **one** body, because it is a legend.
  A mega joins as its plain species.
- An eleventh species means **releasing** a squad you have (the
  `maxSpeciesPerSide` cap, 10, which is also the sheet budget, §11.4). The
  screen offers that swap the way a full kit offers one.
- You may also **skip** a recruit. The free slots then all go to
  reinforcements.

**R4 — What a lost (or drawn) bout gives.** *Recommend:* **a recruit from the
3 offers only** (no defeated foe), **no prize and no Spoils**. A loss also
costs a heart (§1.4); a draw costs nothing. Army size is the main difficulty
axis, so a loss that also froze the army's growth would compound into a
death spiral. The heart is the price. *Alternative:* a loss gives nothing
(harsh, and the harness would show the run collapsing after one loss).

**R5 — Muster: army-size growth.** *Recommend:* every bout, the cap rises to
the next `armyCap`.

- Slots the recruit does not fill are **reinforcements**: one more body for
  a squad of your choice, each squad up to `copiesCap(cap)`.
- A cursor list shows each squad with a `+` and a `−`, and a default
  ("spread evenly") so Continue alone is always valid.
- That leftover is 0, 0, 1, 1, 1, 1, 0 and 1 bodies after bouts 1–8 when you
  recruit, and the whole growth when you skip.
- With 3 drafted singles, 8 recruits (22 bodies) and the leftovers (5), a
  run that wins every bout fields exactly 30 in the Final.
- If no squad can grow (all at `copiesCap` with 10 species), the slot stays
  empty. The screen says so.
- *Alternative:* reinforcements are placed automatically. That is fewer
  clicks, but the player would no longer choose between "more Machop" and
  "more Abra".

**R6 — Healing and faints between bouts.** *Recommend:* **every fighter is
back at full HP, with no statuses, at the next bell.** A fighter that
fainted fights again. Nobody is lost for good, because hearts already carry
the cost of losing. *Alternative:* permanent faints (a second attrition
system on top of hearts, and much harder to tune).

**R7 — Evolution.** *Recommend:* **none apart from the kit's Link Cable**
(§4.2), which already evolves the army at the bell. Levelling up does not
evolve a squad. *Alternative:* evolve at the species' level threshold
between bouts. That is a later idea: it needs a sprite check per evolution
and a moveset at the new level (§1.6), and it changes army strength in a
way the harness would have to model.

**Spoils and the stall** are in §4.

### §1.4 Hearts and the end

**R8 — Hearts.** *Recommend:* **3 hearts** (owner gate (b)).

- A lost bout costs one, a draw none.
- The run ends when hearts reach 0, or after the Final.
- **The Final is played once**, whatever the hearts. A loss there costs a
  heart, and the run ends either way.
- The HUD shows each heart as an icon plus text ("Hearts 2 of 3"), so the
  count never relies on the icon alone.
- *Alternative (gate b):* one loss ends the run. The opponent bands in §3.3
  would then need to rise by about 10pp a bout (each bout must be won), and
  the cash-out decision would come every bout.

**R9 — How a run ends, and what it pays** (§5 has the numbers):

| End | When | Pays |
|---|---|---|
| **Champion** | Final won | purse + the Final's prize |
| **Cash out** | you choose it, between any two bouts | the purse |
| **Final lost, hearts left** | Final lost with ≥ 1 heart after it | the purse |
| **Out of hearts** | the last heart is lost (the Final included) | `bustKeepShare` (½) of the purse, rounded down |

Leaving the arena mid-run does not end it. The receipt waits, as in v1
(§1.5).

### §1.5 Saved state and reload

**R10 — The receipt.** *Recommend:* a new key, **`colosseum.run.v2`**, a
JSON string as v1 stored its receipt (`save-schema.ts` admits only flat
scalars or strings). **No schema bump**, and v1 is discarded (§9.3). It holds:

- `id`, `rev` (the optimistic lock, as in v1), `runSeed`, `simVersion`;
- `fee`, `purse`, `hearts`, `bout`;
- `card`: the 9 bank row ids, and which side of each is the opponent;
- `army`: squads `{ species, count, shiny?, from: 'draft' | 'recruit' | 'defeated' }`.
  Moves and levels are never stored, because they are derived (§1.6);
- `kit` (pieces, as v1 stores them) and `items` (the consumable pouch);
- the pending pick (`draft` | `recruit` | `muster` | `spoils` | `stall`), whose
  offers are re-derived from `runSeed` and the bout. A reload therefore shows
  the same offers, as v1's Spoils did;
- `boutRecord`, the open bout: `{ seed, formation, hop, uses }`. `seed` is
  crypto-drawn when Start is pressed. `formation` is v1's sealed tiles,
  `hop` v1's `ColosseumHop`, and `uses` the consumable orders (§4.3);
- `last` (the last result), `over`, `endReason`, `paid`.

**R11 — Reload replays, it doesn't refund** (v1's rule, kept). A reload
mid-bout finds `boutRecord` and re-runs the sim from its seed, formation,
orders and uses, then settles. The daily guard (`colosseum.day.v1`,
`{ dayKey, net }`) is kept unchanged and is read the same way.

**R12 — A bank that changed mid-run.** If a deploy ships a new bank (a new
`simVersion`) while a run is open, the receipt's card ids no longer resolve.
*Recommend:* **Marowak calls the card off.** The purse is paid out as a cash
out, and the fee is refunded too if no bout has been played. *Alternative:*
ship the previous bank file for one release, which costs a request and a
file per deploy.

### §1.6 Fighters: levels and moves without `await`

`getDefaultMoveset` is async (`entity-stats-factory.ts`), and a bout must
start synchronously from a receipt. So an army fighter's moves are
**frozen data**, as the bank's are:

- **v2 bank (recalibration).** The bank file carries a `movesets` table:
  for every species the draft and recruit pools can offer, its default
  moveset at each bout's `armyLevel`. The table is built offline by the
  generator, which can `await`, with the same `pitMoveUsable` and
  `COLOSSEUM_IDLE_MOVES` filters the rows use. `armyMoves(species, bout)`
  is a lookup.
- **Until then (run core).** `armyMoves` takes the moves of the species'
  latest appearance in a shipped row at or before that bout, and otherwise
  the moves of the row it was offered from. The shipped bank holds 387
  species, and the pools are restricted to species it holds.
- **Copies.** A squad's copies share one moveset. The generator's "later
  copies swap a move" rule is for variety on the opponent side; on your own
  side, identical squads read more clearly.
- **Stats** are `createEntityStats(species, armyLevel[bout])`, the same body
  a wild spawn gets. The kit reaches them through `combatBonuses` (§4.2), so
  nothing else changes in the sim.

---

## §2 What the player controls

### §2.1 Formation (v1 §1.6, now unpriced)

**C1 — Placement.** *Recommend:* **kept as built, minus pricing.**

- `app-colosseum-placement`, `colosseum-formation.ts`, the grid cursor
  (`drawPlacement`), the input table (keyboard, pad, pointer) and the live
  region all stay.
- The army is always Red (west), so the placement area is always
  `formationArea(pit, 'red')`.
- **Start seals the formation directly.** There is no quote and no "Bet at
  ×N", and nothing is refused. Placement is now skill on your own army: the
  harness measured that a moved formation can swing a bout by tens of
  points (v1 §1.6, a median of +12pp), and in v2 that is the point.
- Removed: `estimateFormationOdds`, `formationMultiple`, `formationSeed`,
  `formationUpperShare`, the store's `price` and quote states, the
  `place.priced` / refusal copy, and the `formationPriceSims`,
  `formationNoiseK`, `formationMaxEv` and `formationPriceSliceMs` knobs.
- `validFormation` still checks every saved formation, and falls back to
  the default layout on a bad one.

**C2 — Memory between bouts.** *Recommend:* the last formation is
**remembered by squad and copy**, relative to the front line. New bodies
take the default tiles, and anything that no longer fits the new pit is
re-laid by `spawnTiles`. Pressing Start straight away is always valid.
*Alternative:* the default layout every bout (simpler, but the player
re-places 30 fighters nine times).

### §2.2 Hop-in (as built)

**C3 — Control.** *Recommend:* **the code stays as built** (§11.5): H, RB or
the top bar's button taps in and out, with the pick, the order panel, facing
and Hand back. An order is saved before its turn, and a reload replays it.
Two **BALANCE knobs** change, with no code change:

- `hopInChance` becomes **1 for every bout** and `hopInBellTurns` becomes
  **[1, 1]**, so control is open from turn 1. In v1 the bell was rationed
  because a hop-in was skill the book had not priced. In v2 the army is
  yours.
- `hopInPerRun` becomes **9**: every bout.

The receipt adapters (`openHopIn`, `markHopSeen`, `recordHopOrder`,
`hopInOffer`, `hopInsLeft`) move from v1's `ColosseumBet` to v2's
`boutRecord` (§9). *Alternative:* keep v1's bell odds as a rhythm ("the
bell rings!"). Rejected because it gates the one hands-on control behind a
coin flip.

**C4 — Who you may control.** Any standing fighter of your army. The
opponent side never.

### §2.3 Seeds and orbs

Seeds and orbs are used at the bell (from the placement menu) or at a turn
boundary. §4.3 covers what they do, the cap per bout and how they are saved.

### §2.4 Speed

Unchanged from v1: 1×, 2× or 3×, with 3× the solo default
(`colosseumPresenter.soloSpeed`). The bout pauses for picks.

---

## §3 Opponent scaling

### §3.1 Shape

**O1 — Fixed or adaptive?** *Recommend:* **a fixed curve per run.** The card
is drawn from the run seed at the start (`drawCard`) and never reacts to the
army. A good draft then beats the curve, which is what an army-builder
rewards. An opponent that scaled to the army would erase that. *Alternative:*
size each opponent to your army's measured strength (dynamic difficulty).
This needs live sims at 30v30 (about 9 s, v1 §1.6), and it punishes good
picks.

**O2 — Where opponents come from.** *Recommend:* **one side of a bank row
per bout**, with frozen movesets and the bout's level band, as the brief
proposes. The side keeps its archetype for the title card: "Nine Rattata!",
"Zapdos and fourteen Geodude", the Final's two legends and a mega at the
head of an army (v1 §2.1, condensed in §7).

### §3.2 Until recalibration: the shipped bank

Run core ships **before** the v2 bank, so it reads `bank.v432e5dc1.json`
unchanged:

- The card is v1's `drawCard(bank, runSeed)`.
- The opponent is each row's **larger side** (ties go to the favourite). By
  count that matches the army cap's growth (§1.1's fifth column against its
  third).
- The other side of the row is unused. Its species are still "on the card"
  for the offer exclusion (§7), which keeps the rule simple.

Nobody has measured how hard this curve is for an army, which is why
recalibration follows (§3.3). That is acceptable while `playerOpen` is
`false`.

### §3.3 Recalibration: a v2 opponent bank

**O3 — Difficulty target.** *Recommend:* each bout's opponent is sized so a
**reference army** wins it with the target share:

| Bout | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | F |
|---|---|---|---|---|---|---|---|---|---|
| Reference army's win share | 0.85–0.95 | 0.80–0.90 | 0.75–0.85 | 0.70–0.80 | 0.65–0.75 | 0.60–0.70 | 0.55–0.65 | 0.50–0.60 | 0.40–0.50 |

- **The reference army** comes from the `steady` army bot (§13.2), as a
  set of 32 per bout: the armies it fields there over runs against the
  interim bank.
- **Sizing** is v1's generator step 3, re-aimed. It bisects the
  opponent's head count (`bankSizingSims` per probe), and moves its level
  inside the band if no count lands. The result is measured at `bankSims`
  against all 32 reference armies, each with default formation and no kit.
- **Rows** are single sides: `{ id, bout, archetype, side, pit, odds: { win,
  draw, sims } }`, where `win` is the reference army's share. The file also
  carries the `movesets` table (§1.6) and a `format: 2` field.
  `parseColosseumBank` reads both formats until the cutover, then v2 only.
- It is still keyed to the sim fingerprint (`bank.v<simVersion>.json`,
  §11.6). Recalibration adds the item probe to the fingerprint (§4.3), so
  the bank is regenerated once, in that PR.

**O4 — What the bands produce.** At those bands, the steady bot reaches the
Final in about half its runs and wins it in about a fifth (the targets in
§13.2). A better player beats the reference army through drafting, placement,
the kit, items and hop-in. The harness's `oracle` bot measures how far
skill can lift the curve.

**O5 — Hearts and the curve.** The bands assume 3 hearts. Under gate (b)'s
alternative (one loss ends the run), every band moves up by about 10pp, and
`steady` would then reach the Final in about a third of its runs.

---

## §4 Spoils, kit and consumables

### §4.1 Spoils and the stall

**S1 — Spoils.** *Recommend:* after a **won** bout (not the Final), take
**1 of 3**:

- two **kit pieces** (rolled by `rollOffer`, rarity weights
  `pieceRarityWeights` as shipped, distinct, never a unique piece you
  already carry);
- one **pouch** of 2 consumables (one kind, rolled from `consumableWeights`).

A full kit swaps a piece out. A full pouch swaps a stack out. *Alternative:*
Spoils after every bout, win or lose. That gives a loss too much, given R4.

**S2 — Kecleon's stall.** *Recommend:* open before bouts 4 and 7
(`stallAfter` [3, 6], as shipped).

- The stall shows **2 kit pieces and 3 consumable stacks**.
- It is paid **from the purse**: spending winnings on power instead of
  banking them is the stall's decision.
- Prices are fixed Poké, no longer shares of a buy-in (§5.1).
- A purchase can never take the purse below 0.

### §4.2 Kit pieces as army-wide relics

**S3 — Kit.** *Recommend:* **kept as built**: `colosseum-kit.ts`,
`colosseum-kit-effects.ts`, the 3 slots (`kitSlots`), the four rarities and
every template (v1's piece tables):

- **plain:** Muscle Band, Wise Glasses, Defense Scarf, Zinc Band, Oran
  Charm, Leftovers, the 18 type items, Rally Flag, Giant's Belt;
- **held:** Choice Band and Specs, Focus Sash, Lum Berry, Quick Claw, TMs;
- **game changers:** Reviver Seed, Call for Backup, Link Cable, Tera Shard,
  Heat Rock, Damp Rock;
- **legendary:** Sacred Ash, Rescue Team, Soul Dew, Wishing Star.

They now equip onto **your army**, every fighter on it, every bout. Two
changes:

- **No pricing.** The book no longer exists, so a strong kit is simply
  strong. `colosseum-kit-price.ts` and `colosseum-kit-power.generated.ts`
  are deleted (§9).
- **Reinforcements stop at `maxPerSide`.** Call for Backup and Rescue Team
  add copies at the bell. In v1 the side was the bank's, while in v2 a
  30-strong army could reach 33, so `kittedMatchup` clamps the additions
  to 30 bodies.

*Alternative:* 4 slots after bout 5. Left as a knob (`kitSlots`), to be
tuned by playtest.

### §4.3 Consumables: seeds and orbs

**S4 — What.** *Recommend:* one-bout consumables, named after and drawn as
PMD's items (`item-registry.ts`: their `texture` icon and `particle`). Each
is a **Colosseum token**, never a bag item: it is not in `PmdProfile`'s
inventory, cannot be sold, and vanishes at the run's end. The arena has no
rooms, so an orb's "room" is a **5 × 5 square** (`orbRadius` 2) that you aim
by its centre tile, and it touches at most `orbMaxTargets` (8) bodies. A
whole-pit orb would decide a 30v30 on its own.

| Token | Registry id | In the pit | Aim |
|---|---|---|---|
| Blast Seed | `blast_seed` | `blastSeedPct` (25%) of the target's max HP, as damage | one foe |
| Sleep Seed | `sleep_seed` | sleep (the status engine's own duration) | one foe |
| Stun Seed | `stun_seed` | paralysis | one foe |
| Heal Seed | `heal_seed` | cures every status, and heals `healSeedPct` (20%) | one ally |
| Violent Seed | `violent_seed` | Atk and SpAtk +`violentSeedStages` stages | one ally |
| Reviver Seed | `reviver_seed` | held: this ally gets up once at 50% HP if it faints this bout | one ally |
| Slumber Orb | `slumber_orb` | sleep on foes in the square | a tile |
| Petrify Orb | `petrify_orb` | petrified on foes in the square | a tile |
| Totter Orb | `totter_orb` | confusion on foes in the square | a tile |
| All-Protect Orb | `all_protect_orb` | `protect` for 1 turn on allies in the square | a tile |

Every effect is a status or stat stage the engine already has (`StatusType`
in `entity-types.ts`: sleep, paralysis, confusion, petrified, protect),
applied through `applyStatusToEntity` with `neutralSides` on, so the pit's
rules hold. One example: Run Away's terror stays refused. Wonder, Luminous,
Escape and Warp Orbs mean nothing in an open pit and are not offered.

**S5 — When, and how many.** *Recommend:*

- **At the bell:** the placement menu gains **Use an item**, saved as a use
  for turn 0.
- **At a turn boundary:** `INPUT_ACTIONS.COLOSSEUM_ITEM` (recommended: **U**
  and the pad's **LB**, checked against the arena's map; a pointer or a
  finger uses the top bar's **Items** button) asks for a pause at the next
  boundary. Pressed again before then, it cancels, as H does for control.
  At the boundary the item panel opens: the pouch, then a target (the hop-in
  pick's numbered cards for a fighter, the placement grid cursor for a
  tile).
- **Caps:** at most `itemsPerBout` (2) a bout, at most one a turn, and a
  pouch of `pouchSlots` (4) stacks.
- **The opponent uses none** in v2. A Final opponent that uses one item at
  the bell is a later idea.

**S6 — Saved input, as hop orders.** *Recommend:* a use is
`{ turn, item, target: fighterId | { x, y } }`, appended to
`boutRecord.uses` in **one save transaction before the turn it governs is
simulated or shown**.

- It follows hop-in's frontier: a use is accepted only for a turn after the
  last order, the last use and `seen` (`hopFrontier` generalised to
  `inputFrontier`).
- A reload therefore replays it, and cannot reach back into a turn the
  player has seen.
- The item leaves the pouch in the same transaction.
- `isUse` reads it fail-closed: a known token id, a target of the right kind
  and inside the pit, and forward turns.

**S7 — The sim side.** *Recommend:* a pure resolver,
`colosseum-items.ts`, called by a new `ColosseumSim.use(side, item, target)`
at the **start** of the turn it is saved for, before decisions.

- It draws from **its own stream**, `mixSeed(seed, ITEM_SALT)`: the battle's
  stream never sees an item, so a bout with no uses plays exactly the draws
  it would have without the feature. That is the same rule as the hop-in
  bell and the kit stream.
- It logs `{ k: 'item', item, side, at, targets, effects }`. The presenter
  shows the token's icon over the pit, its registry `particle` on each
  target, and the status badges through the existing `StatusBadgeRig`.
- The fingerprint probe gains one matchup with two uses (§11.6). That
  moves `simVersion` once, in the recalibration PR, which rebuilds the bank
  anyway.

**S8 — Supply.** From the Spoils (a pouch) and the stall (stacks) only.
*Never from the player's bag*, as the brief requires: a bag item brought in
would make the Colosseum a sink for dungeon loot, and an item taken out
would make it a faucet.

### §4.4 Stall prices

| Thing | Poké (from the purse) |
|---|---|
| kit piece, common / uncommon / rare | 150 / 300 / 600 (no legendaries for sale, as shipped) |
| seed stack (2) | 80 |
| orb stack (1) | 150 |

These are `BALANCE.colosseum.stallPrices`. With a 1,000 fee, the purse
before bout 4 holds at most 450 (§5.1), so a first-visit buy is one or two
things. That is the intent: a choice, not a shopping list.

---

## §5 Economy

### §5.1 The numbers (owner gate (c))

| | Recommended | Knob |
|---|---|---|
| **Entry fee** | **1,000 Poké**, one fixed fee, from **carried** Poké only (never the bank, doc 38's rule) | `entryFee` |
| **Prize per bout won** | 100, 150, 200, 250, 300, 400, 500, 600 for bouts 1–8 (shares of the fee: 0.10–0.60) | `prizeShare` |
| **The Final** | 1,500 (1.5 × fee): the bonus | `finalShare` |
| **Flawless run** | 4,000 gross, **+3,000 net** | derived |
| **Break-even** | win bouts 1–5 (1,000) | derived |
| **Out of hearts** | keep half the purse | `bustKeepShare` 0.5 |
| **Daily net-win cap** | **10,000**: once today's net reaches it, the gate closes until the next UTC day; a run in progress finishes | `dailyNetWinCap` |

**E1 — One fee or a choice of stakes?** *Recommend:* **one fee.** In v1 the
buy-in sized the stakes. In v2 a bigger fee would only multiply the
prizes, and a skilled player's run returns more than it costs (which the
owner accepts), so a fee chooser would just be a profit multiplier.
*Alternative:* three tiers (500 / 1,000 / 2,000) with prizes scaled to
match, with the daily cap as the only bound.

**E2 — The daily cap number.** *Recommend:* **10,000**, down from v1's
30,000. In v1 every strategy lost money, so the cap almost never bound.
In v2 a good player profits, so the cap is the real ceiling. 10,000 is three
flawless runs and a bit more, about an hour of play.
*Alternative:* 30,000 (v1's), or no cap. The brief keeps the cap, so "no
cap" is out.

**E3 — Prizes scale with the fee** (`prizeShare` × `entryFee`). If the owner
changes the fee, the whole table moves with it, and the ratios (break-even
at bout 5, a flawless run at 4×) stay.

### §5.2 Money flow

| | |
|---|---|
| **In** | the fee leaves carried Poké in the same `SaveService.mutateProfile` transaction that writes the new receipt |
| **Purse** | starts at 0. A win adds its prize, and the stall spends from it |
| **Out** | at the end (§1.4) the payout returns to carried Poké, committed together with the receipt's terminal state (`paid`), then `SyncService.markDirty()`. A run cannot pay twice |
| **Daily net** | `payout − fee` per run, added to `colosseum.day.v1` at the end of the run |

### §5.3 Why there is no infinite Poké loop

Each invariant is held by a spec:

1. **A run ends.** It has at most 9 bouts, and the reducer refuses any step
   once `over` is set. The Final always ends it.
2. **Each run has a fixed ceiling.** The gross payout is at most
   `Σ prizeShare + finalShare` = 4.0 × the fee, and the stall can only lower
   it. A spec plays the flawless path and asserts the exact number.
3. **Every run costs the fee**, paid up front from carried Poké.
4. **Nothing leaves a run except the payout.** Recruits never join the
   player's roster, and kit pieces and tokens never enter the bag (§4.3 S4,
   S8), so nothing from the arena can be sold or carried into a dungeon.
5. **The daily cap** bounds what a day can mint: the cap plus one run's best
   case (+3,000).
6. **Reload replays** (R11). A bout you are losing cannot be undone, and
   offers are seeded, so they cannot be rerolled by reloading.
7. **Trust limits** (doc 38, word for word): the save is the player's own.
   These rules stop every in-game route to a tap. They do not stop an edited
   save.

### §5.4 Removed

The ante, table limit, `maxStake`, buy-in range and step, the Finale's double
or nothing, the house edge, the book's multiples, the kit price
(`kitPriceShare`, `kitPriceMargin`, `kitMultipleMin`), the buy-in-share
stall prices (`piecePriceShare`) and Gallery bets (`galleryMaxBet`). The
"every bot under 1.00 per Poké" target is gone, by the owner's brief
(§13.2 has the v2 targets).

---

## §6 Betting

### §6.1 Decision

**B1 — Solo.** *Recommend, and the brief's default:* **no betting in solo.**
The player fights for prizes, not odds.

**B2 — At all (owner gate (a)).** *Recommend:* **remove betting entirely.**
`colosseum-book.ts`'s pricing, the stake control, the bet panel and every
bet receipt go (§9). Only the odds *estimator* survives (`estimateOdds`,
moved to `colosseum-odds.ts`), because the generator and the harness
measure win shares with it.

### §6.2 What keeping a side bet would cost

Gate (a)'s alternative is a side bet: before each bout, stake extra Poké on
your own army at a book line. Its cost:

- **Live pricing.** The army is unique to each run, so no bank row prices
  it. A 30v30 needs about 200 sims, which took about 9 s in v1's formation
  pricing, before every bout.
- **The tap returns.** Formation, kit, items and hop-in all move the true
  odds after the line is quoted. v1 needed formation pricing, kit pricing,
  noise margins and a ×1.00 kitted floor to stop exactly this (Appendix A).
  The brief removed that machinery.
- **The spectator form** (a Gallery bet on someone else's run, at a line
  priced before the seed is known) is the only shape that avoids both
  problems. It belongs to multiplayer (§8), which is not in #3120.

---

## §7 Species variety

**V1 — No species reused as an opponent across bouts.** *Recommend:*
**kept**, as today's `drawCard` does it:

- Bouts are drawn most constrained first, each taking the first row of a
  seeded shuffle that shares no species with the bouts already drawn.
- The card is drawn 8 times, and the try with the fewest repeats is kept.
- The measured residue is 99.8% of cards repeating nothing and the rest
  repeating one species (v1 §9.2, `roster`).

**V2 — No mirror.** v1's rule was no species on both sides of a bout. In v2
the army's species and the card's species are kept apart:

- **Draft and recruit offers exclude every species on the card**, on both
  sides of every row, played or not.
- **A defeated species** may be recruited. It cannot meet itself later,
  because opponents never repeat (V1). In the 0.2% residue where the card
  does repeat it, that recruit option is not offered.
- **Link Cable** may evolve a squad into a species that is on the card. That
  is allowed: it is a kit effect at the bell, not a recruit.

**V3 — Variety inside the army.** The army keeps `maxSpeciesPerSide` (10)
and `copiesCap` (2 up to 16 bodies, 3 up to 24, 4 at 30). These are the
rules the opponent sides follow, so the HUD's side cards and the sheet
budget (§11.4) see the same shapes on both sides.

**V4 — Variety on the opponent side** is v1's generator rules, unchanged:

- a species floor per bout (`minSpeciesPerSide` 1, 1, 2, 2, 3, 3, 3, 4, 5);
- a level spread of ±1;
- later copies swap a move;
- a spectacle Final: two legends and a mega leading an army, with shinies
  at 12%;
- the dex pools in `colosseum.config.ts`.

---

## §8 Multiplayer and spectating

The v1 plan for phases 4–5 (seeded lockstep, a coordinator, commit–reveal,
the corner, Gallery bets, a Zosma `colosseum` room) **was never built**.
v2 changes what it would carry.

**M1 — v2 ships solo.** *Recommend:* **#3120 is solo only.** Nothing new
goes on the wire, and the run is bucket 2 (your own save, doc 10 §2.1).

**M2 — Spectating first, later.** *Recommend:* the first multiplayer step is
**watching a party member's run**. The sim is deterministic, so a spectator
needs only the inputs:

- the run seed, the picks, each `boutRecord`'s seed, formation, orders and
  uses;
- a few hundred bytes a bout, which is v1 §6.1's lockstep argument
  unchanged;
- per-turn `hash` checkpoints, with v1's snapshot fallback for a drifted
  client.

One party action (`colRun`, with its `parseColosseumRun` validator, as the
house rule requires) is enough. A public Zosma room is the same stream,
plus a `WORLD_ACTIONS` entry and relay budgets, with the relay deployed
before the client (v1 §6.5's order). Spectators emote and Quick-Chat and
cannot affect the bout. There is no commit–reveal, because there is no bet
to protect.

**M3 — Co-op army, later.** Two players build **one army**:

- They alternate draft and recruit picks, and each controls their own
  squads under hop-in.
- Hearts are shared.
- Each pays their own fee and takes half the purse.
- Lockstep and a coordinator (`electHost`) order the picks and orders.

This is the natural multiplayer form of an army builder. It is an M-sized
lane after spectating.

**M4 — Versus, later.** Army against army: the Final against a friend's army
(level-synced, as in doc 25's dojo), or an **async ghost**, a stored army
snapshot fought offline. The ghost would need an api-time endpoint, so it is
outside "no server in the live loop" only in the way the daily board is.
This is noted, not planned.

**What v1 MP text is dropped:** bets, the book's windows, kit close, the
corner, Gallery bets and receipts, and `galleryMaxBet`.

---

## §9 Code kept vs replaced

### §9.1 Table

Paths are under `src/app/` unless noted.

| File | Verdict | What changes |
|---|---|---|
| `shared/lib/colosseum/colosseum-sim.ts` | **kept** | + `use(side, item, target)` and the item stream (§4.3) |
| `shared/lib/colosseum/colosseum-types.ts` | **kept** | + the `item` event, army squad and token types |
| `shared/lib/colosseum/colosseum-fingerprint.ts` | **kept** | + one probe case with item uses (recalibration) |
| `shared/lib/colosseum/colosseum-generator.ts` | **kept** (offline) | opponent-side sizing against reference armies, the `movesets` table, `priceIsHonest` dropped (§3.3) |
| `shared/lib/colosseum/colosseum-bank.ts` | **kept** | `drawCard`, `rowSpecies`, `bankMatchesSim` stay; `parseColosseumBank` reads `format: 2` |
| `shared/lib/colosseum/colosseum-kit.ts`, `colosseum-kit-effects.ts` | **kept** | army-wide relics; `kittedMatchup` clamps reinforcements to `maxPerSide` |
| `shared/lib/colosseum/colosseum-hop-in.ts` | **kept** | receipt adapters retargeted from `ColosseumBet` to `boutRecord`; `hopFrontier` → `inputFrontier` (orders and uses) |
| `shared/lib/colosseum/colosseum-formation.ts` | **kept** | — |
| `shared/lib/colosseum/colosseum-book.ts` | **replaced** | deleted; `estimateOdds`, `favouriteShare`, `ColosseumOdds` move to a new `colosseum-odds.ts` |
| `shared/lib/colosseum/colosseum-kit-price.ts` (+ spec) | **deleted** | no pricing |
| `shared/config/colosseum-kit-power.generated.ts` | **deleted** | the harness's `items` becomes a report only |
| `shared/lib/colosseum/colosseum-run.ts` | **rewritten** | the v2 reducer: draft, recruit, muster, hearts, purse, cash out, end (§1, §5) |
| `shared/lib/colosseum/colosseum-receipt.ts` | **rewritten** | `colosseum.run.v2` (§1.5); `readColosseumDay` and `COLOSSEUM_DAY_KEY` kept |
| new `shared/lib/colosseum/colosseum-army.ts` | **new** | squads, `armyMoves`, `armyMatchup(run, card)`, offer draws (§1.2–§1.6, §7) |
| new `shared/lib/colosseum/colosseum-items.ts` | **new** | the token resolver (§4.3) |
| `shared/config/colosseum.config.ts` | **kept** | + the draft and recruit pool selectors |
| `shared/config/balance.config.ts` `colosseum` | **edited** | §13.1 lists every key added and removed |
| `shared/config/input-bindings.config.ts` | **edited** | + `COLOSSEUM_ITEM` |
| `core/services/colosseum/colosseum-run.service.ts` | **rewritten** | around v2; `planBout`, `annotateTurn` and the hop plumbing kept |
| `core/services/colosseum/colosseum-hud.store.ts` | **edited** | the v2 stages (draft, recruit, muster, spoils, stall, place, bout, result, over) |
| `core/services/colosseum/colosseum-placement.store.ts` | **edited** | pricing and quote states removed |
| `core/services/colosseum/colosseum-gate.service.ts` | **kept** | + the daily-cap read for the gate's line |
| `core/services/colosseum/colosseum-shown.ts`, `colosseum-3d-view.service.ts` | **kept** | — |
| `core/scenes/colosseum/*` (scene, presenter, crowd, waves, degrade, layout, arena paint, bar layout) | **kept** | the scene builds its matchup from `armyMatchup`; the presenter draws the `item` event |
| `features/colosseum-3d/*` | **kept** | — |
| `shared/components/overlays/colosseum/colosseum-phase-panel.component.ts` | **replaced** | the v2 run panels: entry, cash out or next, result, spoils, stall |
| new `shared/components/overlays/colosseum/colosseum-army-picker.component.ts` | **new** | draft, recruit, muster, release (§1.2–§1.3) |
| new `shared/components/overlays/colosseum/colosseum-item-panel.component.ts` | **new** | the pouch and the target pick (§4.3) |
| `shared/components/overlays/colosseum/colosseum-hud.model.ts` | **edited** | `stakeLadder`, `stakeIndex`, `snapStake` and `quickBuyIns` removed; scouting and kit lines kept |
| `…/colosseum-hud.component.ts`, `colosseum-hop-panel`, `colosseum-kit-panel`, `colosseum-log-panel`, `colosseum-piece`, `colosseum-view-toggle`, `colosseum-3d-host` | **kept** | the HUD shell gains the hearts, purse and Items button |
| `shared/components/overlays/colosseum-placement/*` | **kept** | priced and refusal states removed; + Use an item |
| `features/wiki/wiki.content.ts` | **edited** | + the `colosseum` section (§10.6) |
| `core/services/test-api/test-api.service.ts` | **edited** | + pick and use hooks for the draft, recruit and items; `colosseumState`, `colosseumExhibition`, `colosseumHopBell`, `colosseumGate` kept |
| `public/i18n/{en,es,ja}.json` `story.colosseum.*` | **edited** | `buyin`, `bet`, `book`, `finale`, `refusal`, `place.priced` and the stake keys removed; draft, recruit, muster, hearts, purse and item keys added |
| `src/testing/colosseum/colosseum-harness.run.ts`, `scripts/colosseum-sim.mjs` | **rewritten in part** | `runs` → army bots, `formations` dropped, `items` report-only, `bank` → v2 (§13.2) |
| `public/colosseum/bank.v432e5dc1.json` | **replaced** | by the v2 bank in recalibration |
| `e2e/tests/colosseum-solo.spec.ts`, `colosseum-reload.spec.ts` | **rewritten** | the v2 journey (§10.8) |

### §9.2 Kept untouched

`ColosseumSim`'s loop, `neutralSides` and its four effects, the
`findTarget` fast path, `withGameplayRng`, the events log, the presenter
and its budget, the crowd, the arena paint and building, the 3D view, the
gate service, `drawCard`, the generator's propose and size steps, and every
kit template.

### §9.3 Cutover: v1 is discarded, without a schema bump

`BALANCE.colosseum.playerOpen` is `false` (`balance.config.ts`), and
`ColosseumGateService.open()` admits only that switch, the e2e test gate or
a `?dev` admin. So **no player holds a `colosseum.run.v1` receipt**. Only
dev and e2e saves can.

- The cutover writes `colosseum.run.v2` only, and on its first write
  **deletes** a `colosseum.run.v1` key, with no refund. A dev's open v1
  purse is lost, by design.
- `profile.settings` keys are free-form strings, so this is not an RxDB
  schema change, and `generate:save-schema-fixture` is not involved.
- `colosseum.day.v1` keeps its key and shape, because `net` means the same
  thing.

---

## §10 Delivery: the #3120 children

Each child reads its scope from the sections named. Sizes are lane
estimates: S is about 1–2 days, M 3–5, L 6–10.

| # | Child | Sections | Depends on | Size |
|---|---|---|---|---|
| 1 | **Run core** (pure) | §1, §3.2, §5, §7, §9.1's `colosseum-run`, `-receipt`, `-army`, `-odds` rows | — | M |
| 2 | **Army picker** (UI) | §1.2–§1.3, §2.1 C2, §9.1's picker row | 1 | M |
| 3 | **Cutover** | §2.1 C1, §2.2 C3, §5.4, §6, §9 | 1, 2 | M |
| 4 | **Consumables sim** | §4.3 S4, S7 | — | S–M |
| 5 | **Consumables wiring** | §2.3, §4.1, §4.3 S5, S6, S8, §4.4 | 3, 4 | M |
| 6 | **Manual** | §10.6 | 3 | S |
| 7 | **Recalibration** | §3.3, §13 | 1, 4 | M–L |
| 8 | **e2e** | §10.8 | 3 (stacked), then 5 | S–M |

### §10.1 Run core

- `colosseum-army.ts`: squads, `armyMoves` (the interim lookup, §1.6),
  `armyMatchup(run, card)` (army as Red at `armyLevel`, opponent as Blue),
  and the draft, recruit and defeated-foe offers with the card exclusion
  (§7 V2).
- `colosseum-run.ts`: the v2 reducer (R1–R9, E1–E3), pure.
- `colosseum-receipt.ts`: `colosseum.run.v2` (R10–R12), fail-closed parse,
  `id` and `rev` locking, offers re-derived from the seed.
- `colosseum-odds.ts`: `estimateOdds` and friends moved out of the book.
  The book stays importable until the cutover deletes it.
- The new `BALANCE.colosseum` keys (§13.1). The removed keys stay until the
  cutover.
- Specs: each R decision; the §5.3 invariants (9 bouts at most, the
  flawless payout exact, bust at half, the fee and the receipt in one
  transaction); offer exclusion; a reload that replays.

### §10.2 Army picker

The draft, recruit, muster and release screens, built from the lib:

- a cursor list (`appPmdCursorList`) of `libGameBtn` card buttons;
- each offer's scouting card (species, count, level, types as `app-type-chip`,
  the four moves);
- the next opponent shown beside it (R2);
- muster's `+`/`−` per squad.

Keyboard, pad and pointer parity, a live region, and `story.colosseum.*`
keys in en, es and ja. Remembered formation (C2).

### §10.3 Cutover

- `ColosseumRunService` and the HUD store move to v2.
- The phase panel is replaced.
- Placement loses its pricing (C1), and the hop-in knobs change (C3).
- Delete the book's pricing, `colosseum-kit-price.ts`,
  `colosseum-kit-power.generated.ts`, the stake helpers, the v1 reducer and
  receipt, the removed BALANCE keys and the removed i18n keys.
- Discard v1 (§9.3).
- The harness keeps compiling, with `runs` stubbed until recalibration.
- Keep `colosseum-solo` and `colosseum-reload` green: they test the seam
  this child changes, so the e2e child (8) is stacked on this branch and
  merges with it.
- `pnpm exec eslint . --no-cache` (exported types change).

### §10.4 Consumables sim

`colosseum-items.ts`, `ColosseumSim.use`, the item stream, the `item`
event, the 5 × 5 square and target cap, and the tokens table in BALANCE.

Specs:

- each token's effect;
- a bout with no uses is draw-for-draw identical to today;
- two sims with the same uses agree;
- an orb touches at most `orbMaxTargets`.

The fingerprint probe change waits for recalibration (§3.3), so this child
leaves `simVersion` alone.

### §10.5 Consumables wiring

- Pouch in the receipt; `uses` saved before the turn (S6) with
  `inputFrontier`.
- The item panel and **Use an item** at the bell.
- `COLOSSEUM_ITEM` in the bindings and the controls dialog.
- Spoils pouches and stall stacks; the presenter's item moment.
- Specs: frontier refusals; a reload replays a use; the item cap.

### §10.6 Manual

A `colosseum` entry in `WIKI_SECTIONS` (`features/wiki/wiki.content.ts`,
English-only data like every section). It is opened in game with
`JournalService.openJournal('colosseum')` from:

- Marowak's line at the arena ("How does this work?");
- a **Rules** button in the HUD's top bar.

Topics (each with the `{ title, paragraphs, note?, difference? }` shape):

1. The run: fee, draft, the 9 bouts, hearts, the Final.
2. Building your army: recruit, defeated foes, muster, release, levels and
   moves.
3. Formation and taking control, naming the real keys and pad buttons
   from the bindings.
4. Seeds and orbs: the token table, the cap, the bell.
5. Kit pieces: the template tables.
6. Prizes, cashing out and the daily limit, with every number interpolated
   from `BALANCE` (as the fishing section does).

`sources` lists the files. A spec asserts that the section exists and that
the HUD button calls `openJournal('colosseum')`.

### §10.7 Recalibration

- The army bots (§13.2).
- The v2 bank (opponent sides sized against reference armies, the `movesets`
  table, `format: 2`), and the item probe in the fingerprint, in one PR
  (§11.6).
- `runs --check` against the §13.2 targets.
- `armyMoves` switches to the table.
- §13's results are filled in this doc, as v1 §9.2 recorded its results.

### §10.8 e2e

`colosseum-solo.spec.ts` stays the **@smoke** journey:

- the gate;
- pay the fee (real carried Poké);
- draft 3;
- Start a bout at 3×;
- win or lose to the result;
- recruit;
- cash out;
- assert carried Poké against the receipt;
- leave.

The K, L and J panels and the 3D toggle checks stay. `colosseum-reload.spec.ts`
covers a reload mid-bout with a hop order **and an item use** saved, which
replays and settles once.

Hearts, bust and the Final are **unit** specs (the reducer), not browser
journeys (the app's "a browser test has to need a browser" rule). No new e2e
file. A fleet job cannot run Playwright, so the lane states that, and the
nightly is the check.

---

## §11 The battle simulation (v1, kept)

### §11.1 Why not `TurnEngine`

`TurnEngine` (`turn-system/turn-engine.ts`) is built around one leader
against wild enemies:

- it holds a single Phaser-backed player adapter;
- it sorts enemies by distance to "player";
- its store injects `DungeonRunService`;
- `EnemyEntity` needs a `Scene`;
- its loop awaits animations.

Its sides are not equal either:

- enemy damage tuning (`enemyDamageScalar` 0.9, ranged ×0.85);
- the 340/256 non-team divisor in `calculatePMDDamage`;
- the enemy BP cap;
- fog for the AI only.

A bout on it would be rigged.

### §11.2 `ColosseumSim`

A pure, synchronous loop (`shared/lib/colosseum/colosseum-sim.ts`).

**What it reuses, unchanged:**

- `CombatResolver.resolve`;
- `EnemyAI.decide`, which is side-relative through `areHostile`, with Red
  built as `isAlly: true` and Blue as wild, and no `player`;
- `StatusEngine`, `PPTracker`, `EntityGrid`, `DungeonPathfinder`;
- the engine's PP, Struggle, charge-release and Encore rules.

**`TurnEngineContext.neutralSides: true`** makes the fight symmetric, and is
absent on every dungeon path (the goldens never moved). It does four things:

1. It skips enemy damage tuning.
2. It counts both sides as team members for the divisor.
3. It reports `getDungeonLevel() = 999`, past every BP cap.
4. It gives the AI whole-pit sight (`sight` 40), with no standing orders
   and no leader-follow.

**Mirror fairness** (identical teams on mirrored spawns, Red always west):

| 1v1 | 3v3 | 10v10 | 30v30 |
|---|---|---|---|
| 49.4% ±1.3pp | 49.5% ±1.9pp | 51.2% ±2.8pp | 53.0% ±5.7pp |

Extra probes: 51.7% over 1,000 30v30 bouts.

**The rest of the sim:**

- **The `findTarget` fast path** visits living bodies in the scan's own
  (dx, dy) order, so its pick is identical to the scan's. It cut a 30v30
  bout's time 2–4×.
- **The round order** is the engine's PMD order:
  1. Speed sub-rounds, for fighters with `travelSpeed` > 1.
  2. Decisions in initiative order (`travelSpeed`, then a fresh seeded
     shuffle).
  3. Movers step together.
  4. Strikes resolve one at a time, and the bout may end mid-turn.
  5. The world phase: status tick, kit regen, faints.
- **RNG.** A private `mulberry32` is run inside `withGameplayRng`, so a bout
  leaves the gameplay stream exactly where it was and ignores whatever the
  stream holds.
- **Termination** (doc 25 §5.3): `turnLimit` 40, or 60 from 30 bodies. At
  the limit the higher team HP% wins, and equal HP% or a double KO is a draw.
- **Start spacing.** The front lines are `frontGap` (5) columns apart in
  every pit. That cut ranged damage's share from 15.0% to 10.1%, and bouts
  got about 40% shorter.
- **The arena AI** (gated on `neutralSides`):
  - no fleeing: terror refused, and no A* step away from the target;
  - area moves weighed by the bodies hit, each weighted by type
    effectiveness, with an ally hit costing 1.5 foes
    (`aiFriendlyFireWeight`, `aiAreaMinNet`);
  - dead move slots (`EnemyAI.mayChoose`, `COLOSSEUM_IDLE_MOVES`) kept off
    movesets.
- **Every roll is live**: accuracy, crits, the damage roll, secondaries and
  weighted picks. What is fixed is the seed, which makes reloads, replays,
  the harness and (later) lockstep possible, while upsets still happen.

### §11.3 Events

```ts
type ColosseumEvent =
  | { k: 'turn'; n: number; hash: number }
  | { k: 'step'; id: string; to: GridPosition; dir: Direction8 }
  | { k: 'strike'; id: string; move: string; dir: Direction8; hits: { id: string; dmg: number; crit?: true; eff?: number; miss?: true; status?: string[]; healed?: number }[] }
  | { k: 'tick'; id: string; dmg: number; healed?: number }
  | { k: 'faint'; id: string; by?: string }
  | { k: 'kit'; effect: 'sash' | 'revive' | 'reinforce'; … }
  | { k: 'item'; item: string; side: ColosseumSide; at: string | GridPosition; targets: string[]; … } // v2, §4.3
  | { k: 'end'; winner: 'red' | 'blue' | null; reason: 'ko' | 'turnLimit' | 'double' };
```

The log is recorded only when asked (`record: true`). The resolver's own
events are swallowed through `captureCombatEvent`, so nothing reaches the
`EventBus` during a step. A 30v30 bout logs about 1,300 events.

### §11.4 Presentation and scale

**The presenter** (`core/scenes/colosseum/colosseum-presenter.ts`) plays a
log that is fully simulated before its first frame:

- **Fighters** are PMD sprites (`PokemonSpriteManager`, `PMDAnimationDriver`).
- Every strike runs on the dungeon's `AttackTimeline`, with VFX and sound at
  the hit frame (`emitMoveVfx`, `emitStrikeSfx`).
- Each outcome lands at `outcomeDelayMs`, and HP is the sim's own value
  (`annotateTurn`).
- Numbers, `playHitBlink`, status badges (`StatusBadgeRig`) and faints play
  as in a dungeon.
- The scoreboard redraws when a hit lands, at most every 80 ms.

| Speed | Move beat | Strike wave |
|---|---|---|
| 1× | 540 ms | 800 ms |
| 2× | 270 ms | 400 ms |
| **3× (solo default)** | 180 ms | 270 ms |

**Sim cost** (measured, `pnpm sim:colosseum bench`, after the AI pass):

| Bout | Cost |
|---|---|
| 2v1 | 3.0 ms |
| 10v10 | 15.4 ms |
| 30v30 | 42.5 ms |

That is spent once, at lock, off the frame loop.

**The presenter's budget at 30v30:**

- **Waves.** Consecutive strikes with all-distinct fighters play together,
  up to 8 (`maxPerWave`).
- **Sprite sheets.** At most 10 species a side, so at most 20 sheets a
  bout. Each loads only what its moves need (`animationsForMoves` plus
  `Hurt`), never a full variant.
- **VFX cap.** 8 concurrent move emitters (`vfxMaxConcurrent`). Past that a
  strike shows its type burst, and past 16 only the hit flash.
- **Damage numbers.** A pool of 24 readable texts.
- **HP bars.** One shared `Graphics`, and bars are shown only below max HP.
- **Camera.** It fits the active pit plus the first crowd tier, at 3× /
  2× / 1.5×.
- **Degrade tiers.** High, Medium (p50 > 20 ms) and Low (p50 > 28 ms at
  Medium), stepping down only, never up, during a bout. A settings toggle
  forces a tier, and reduced motion implies at least Medium.

The bout itself never shrinks per device.

**Targets** (`__pmdTestApi.frameStats()`, 1600 × 900, crowd and props live):

| Machine | Bout | Target |
|---|---|---|
| mid laptop | 30v30 | 60 fps median, ≥ 45 fps p5 |
| SwiftShader | up to 16 bodies | ≥ 20 fps median |
| SwiftShader | 30v30 | ≥ 15 fps median |

**v2 note.** The army is always Red. The bout-to-bout growth now comes from
the player's own picks, but it stays inside `maxPerSide`, the species cap
and the same pits, so the budget does not move.

### §11.5 Hop-in, as built

`colosseum-hop-in.ts`, reworked on 2026-10-27. Kept unchanged in v2 except
for the knobs (§2.2 C3) and the receipt adapters (§9.1).

- **The bell** is `hopInBell(seed, bout)`, drawn on its own stream
  (`mixSeed(seed, 0x4b0b)`). The battle's draws never see it. When its turn
  comes it opens control (`openHopIn` saves
  `{ at, id: null, orders: [], seen }`), and control stays open to the last
  turn.
- **Tap in and out.** `COLOSSEUM_CONTROL` (H, the pad's RB, or the top
  bar's Take control) asks for a fighter at the next turn boundary, and
  pressing it again cancels. The pick shows your standing fighters as
  numbered cards, with the same numbers on the field.
- **Under control.** On each of the pilot's turns
  (`ColosseumSim.actsNextTurn`) the order panel opens with three columns:
  - **Moves**, with PP and range;
  - **Target**, nearest reachable first, each saying whether it is a strike,
    a step or a wait (`hopMoveChoices`);
  - **Facing**: hold Z, C or R, or the pad's Y, plus a direction, or ⟲ / ⟳
    for a pointer. It marks who the move would reach (`hopAimHits`).
- **Panel actions.** Wait, Switch fighter and Hand back (also Esc, the pad's
  B, and H). When the pilot faints, the next turn pauses on the pick.
- **Field marks.** A gold ring on the pilot, a white reticle on the cursor's
  target, tinted reticles on the other candidates, and the card numbers on
  every mark. Prompts name the real keys and buttons (`keyName`,
  `padButtonName`).
- **What is saved** (`ColosseumHop`, one save transaction before the turn
  is simulated or shown):
  - `{ turn, id, type, move?, dir?, to? }` orders;
  - `{ turn, id, auto }` for a turn the pilot sits out;
  - `{ turn, release }` hand-backs;
  - the AI-played watermark `seen`.
- **The frontier.** An order is accepted only for a turn after the last one
  and after `seen` (`hopFrontier`), so a reload cannot reach back. `isHop`
  reads all of it fail-closed.
- **The sim hook.** `ColosseumSim.order(id, action)` covers the next
  `step()` only. An order the board no longer allows falls back to
  `EnemyAI.decide`.
- **Tests.** `__pmdTestApi.colosseumHopBell(turn)`. The specs are in
  `colosseum-hop-in.spec.ts`.

### §11.6 The fingerprint

`simVersion` is a 32-bit FNV hash of a fixed literal probe: 5 matchups from
2v1 to 9v1 with a kit, 4 seeds each, every event recorded
(`colosseum-fingerprint.ts`). `colosseum-bank.spec.ts` pins it and checks
that a bank ships for it.

- It is `432e5dc1` today.
- Any combat change that moves it fails that spec, and the fix is
  `pnpm sim:colosseum bank` in the same PR.
- v2 adds one probe case with two item uses (§4.3 S7). That lands in
  recalibration, which regenerates the bank anyway.

---

## §12 Arena, art and life (v1, kept)

### §12.1 Where it lives

- **The building.** A round sandstone arena on the Guild Grounds' east lawn
  (`colosseum-building.ts`, `feature/district/colosseum-facade.png`,
  PixelLab). Its footprint is solid, and the solid stops 8 px short of the
  ground line.
- **Hitmonchan** stands on the threshold (the `colosseum` marker at
  (770, 352), `colosseum-gate` at (770, 418)). `[E]` walks in to
  `ColosseumScene`.
- **When it shows.** The building appears only while
  `ColosseumGateService.open()` is true, and `colosseum-building.spec.ts`
  floods the map with its solids.
- **The dojo** (mazes, spars, belts) is untouched and has no Colosseum tab.
- **Marowak** is the master of ceremonies: the entry fee, the title cards,
  and in v2 the "How does this work?" line into the manual (§10.6). Kecleon
  keeps the stall. The bookie window of the v1 plan is not built in v2.

### §12.2 Layout

The map is 1280 × 896 world px in 16 px cells, laid out for the Final's
34 × 20 pit of 24 px tiles. Smaller bouts fight in the centre of the same
sand, with the rope lines drawn in:

- stone tiers of crowd on the north, west and east sides;
- a low wall and the front-row crowd on the "above" layer, so the pit reads
  as sunken;
- Red's gate in the west wall, Blue's in the east;
- the concourse south of the pit;
- the south door back to the Guild Grounds.

The pit is centred, the gates mirror, and the layout script asserts both.

### §12.3 The crowd and props

The crowd (`colosseum-crowd.ts`, as built on 2026-10-27):

- **Bodies.** About 140 real SpriteCollab Pokémon, never generated
  lookalikes.
- **Drawing.** Each stand is one Phaser 4 `SpriteGPULayer` drawn into the
  stand's texture. The textures re-bake round-robin, at most every 100 ms
  (`CROWD_BAKE_MS`), so the screen pays for four quads.
- **Calm tier.** At the presenter's Low tier, resting bodies hold still.
- **Tempers** (`crowdTraits`): 70% bob, 18% breathe, 7% stand tall, 5% sit
  low. Each seat also gets its own phase, period and glances.
- **Reactions** (`onMoment`):
  - a cheer ripples out from a super-effective hit at 0.45 px/ms;
  - a crit makes nearby fans gasp while the other side's cheer;
  - a KO makes the fallen side's fans gasp and the winners' fans hop;
  - a comeback cheer fires once a bout;
  - the Final opens with a cheer.
- **Emotes.** At most 3 at once, one burst per 1.8 s, and only on seats
  the player can see (`onScreen`).
- **v2 additions.** An item use draws a gasp from the side it hits, and
  each recruit gets a cheer as it walks out at the next bell.

Props (braziers, torches, flags, banners, bunting, gong, portcullis gates,
confetti, KO dust) and the PixelLab asset list are v1 §8.2–§8.3. They are
unchanged: the odds board's frame becomes the **card board** (bout, title,
hearts and turn), and the "double-or-nothing coin spin" UI asset is dropped.

**HUD type and side cards** (2026-10-27):

- type is about 2 design px larger, still `calc(Npx * var(--ui-font-scale))`;
- the side panel is 640 px wide;
- species types show as `app-type-chip`.

### §12.4 Audio

| Use | Track or sound | Status |
|---|---|---|
| concourse | the dojo theme | — |
| bouts 5+ | `BOSS_BATTLE_BGM` | — |
| bouts 1–4 | a lighter EoS battle track | to verify on the CDN |
| the Final | a dedicated final-battle track | to verify on the CDN |
| hits | `BattleSfxService` | shipped |
| crowd bed and reactions | CC0 sources | new; listed in `asset-attribution.md` |

---

## §13 Tuning

### §13.1 `BALANCE.colosseum`: v2 shape

**Kept:**

- `playerOpen`, `ladder`, `maxPerSide`, `maxBodies`, `maxSpeciesPerSide`;
- `speciesCopies`, `minSpeciesPerSide`, `shinyChance`, `levelSpread`;
- `turnLimit*`, `sight`, `frontGap`, `formationDepth`;
- `aiFriendlyFireWeight`, `aiAreaMinNet`, `dungeonLevel`;
- `bankSims`, `bankSizingSims`, `liveSims`;
- `dailyNetWinCap` (value per gate (c));
- every kit knob except the priced ones;
- `stallAfter`, `stallSize`, `spoilsChoices`;
- `hopIn*` (values per §2.2).

**Added:**

```ts
entryFee: 1_000,
prizeShare: [0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.60],
finalShare: 1.5,
bustKeepShare: 0.5,
hearts: 3,
armyCap: [3, 5, 7, 10, 13, 17, 21, 25, 30],
armyLevel: [11, 13, 16, 20, 23, 26, 30, 33, 36],
draftOffers: 6, draftPicks: 3, draftMinTypes: 4,
recruitOffers: 3,
stallPrices: { common: 150, uncommon: 300, rare: 600, seeds: 80, orbs: 150 },
stallPieces: 2, stallTokens: 3,
pouchSlots: 4, itemsPerBout: 2,
orbRadius: 2, orbMaxTargets: 8,
blastSeedPct: 25, healSeedPct: 20,
consumableWeights: { blast_seed: 3, sleep_seed: 3, stun_seed: 3, heal_seed: 2, violent_seed: 2, reviver_seed: 1, slumber_orb: 1, petrify_orb: 1, totter_orb: 1, all_protect_orb: 1 },
opponentBand: [[0.85, 0.95], [0.80, 0.90], [0.75, 0.85], [0.70, 0.80], [0.65, 0.75], [0.60, 0.70], [0.55, 0.65], [0.50, 0.60], [0.40, 0.50]],
```

**Removed** at the cutover:

- the book: `edgeOpen`, `edgeClose`, `multiple*`, `finaleMultiple*`,
  `closingSims`;
- the buy-in and stakes: `minBuyIn`, `maxBuyIn`, `buyInStep`, `maxStake`,
  `anteShare`, `tableLimitShare`;
- kit pricing: `kitPriceShare`, `kitPriceMargin`, `kitMultipleMin`,
  `piecePriceShare`;
- Gallery bets: `galleryMaxBet`;
- formation pricing: `formationPriceSims`, `formationNoiseK`,
  `formationMaxEv`, `formationPriceSliceMs`.

### §13.2 The harness

`pnpm sim:colosseum <command> [--shards N]` (`scripts/colosseum-sim.mjs` →
`src/testing/colosseum/colosseum-harness.run.ts` under vitest; a shard is
about 1.5 GB, at most 10).

| Command | v2 |
|---|---|
| `bench` | unchanged |
| `bank` | the **v2 opponent bank** (§3.3), plus the `movesets` table |
| `calibrate` | each row's reference-army share re-measured on fresh seeds; the mirror ladder, unchanged |
| `items` | **report only**: each kit piece's and each token's lift for an army, no generated file |
| `runs` | **army bots** play whole runs (below); `--check` asserts the targets |
| `formations` | **dropped**: it existed to price placements |

**Army bots** (each plays the reducer the game plays, so what they measure is
what players get):

| Bot | Draft and recruit | Muster | Formation | Items and hop-in | Cash out |
|---|---|---|---|---|---|
| `random` | uniform | even spread | default | none | never |
| `steady` (the reference) | the highest base-stat total at the army level, defeated foe if higher | the strongest squad | default | at the bell, on the largest foe or squad | never |
| `typer` | covers the next opponent's types | the squad best against the next opponent | default | as steady | never |
| `oracle` (upper bound) | every option tried in 40 private sims against the next opponent | the same | the best of 8 placements | as steady, plus the best target from sims | never |
| `quitter` | as steady | as steady | default | as steady | at 1 heart with purse ≥ fee |

**Targets** (`runs --check`, nightly, not per PR):

| Metric | Target |
|---|---|
| mirror fairness | 50 ± 2pp at every size (unchanged) |
| calibration | \|realized − bank\| ≤ 2pp per band at ≥ 400 sims |
| `steady` reaches the Final | 40–60% of runs |
| `steady` wins the Final | 15–30% of runs |
| `steady` run EV (payout ÷ fee) | 0.8–1.3 |
| `random` run EV | 0.3–0.8 (a careless run loses money) |
| `oracle` run EV | ≤ 3.0, and **any value is acceptable** up to the 4.0 ceiling (owner: profit is fine) |
| P(a run's net reaches the daily cap) | **0** by construction (+3,000 < 10,000) |
| a run's gross payout | ≤ 4.0 × fee, every run (asserted, not sampled) |
| draw rate | < 3% |
| median run length | 18–25 minutes at 3× (estimated from turns) |

The economy invariants that are not statistical (§5.3) are unit specs, not
harness targets.

**v1's results** (the betting-bot tables, kit lifts, formation oracle) stay
in git history at `3d454c81`. Two of them are still useful for v2 tuning:

- **Kit piece lifts** (Δp to the side carrying a piece, middle roll): plain
  stat pieces +1–4pp at bout 1, rising to +8–24pp at the Finale; type
  items +6–70pp by reach; Focus Sash +15–45pp; Reviver Seed +20–30pp; Link
  Cable +9–37pp; legendaries +27–52pp each.
- **Placement** moves a row by +14pp on the mean best heuristic and up to
  62pp.

Both say the same thing: an army with a good kit and a good formation beats
the reference curve by a lot. §3.3's bands are pitched with that in mind.

---

## §14 Risks and open questions

**Risks**

1. **The interim curve is unmeasured** (§3.2). Run core and the cutover
   play against the shipped bank's larger sides before any army bot has
   measured them. *Mitigation:* `playerOpen` stays `false` until
   recalibration's `runs --check` passes.
2. **A snowballing army** makes the late card trivial for a strong draft.
   *Mitigation:* that is acceptable by the brief (strong armies are fine).
   The run still ends at the Final, and payouts have a fixed ceiling.
   `opponentBand` is the knob if the Final stops being an event.
3. **A death spiral after an early loss.** *Mitigation:* R4 (still recruit
   after a loss) and R6 (no permanent faints). The harness's `steady` bot
   reports runs by first-loss bout.
4. **30v30 on a phone** with items' particles on top. *Mitigation:* items
   go through the same VFX cap and degrade tiers (§11.4). An orb's square
   caps its targets.
5. **Move tables at a new level** (§1.6) can lag the generator's filters.
   *Mitigation:* the table is generated by the same code as the rows, and
   `colosseum-bank.spec.ts` checks every moveset with `pitMoveUsable`.
6. **Copying another game.** *Mitigation:* the owner's rule is in the
   decisions. Every name is PMD's or ours, and the UI is the shipped HUD.
   A review checklist line goes in each UI child: no borrowed terms, icons
   or layouts.

**Open questions (small, this run's to settle in the children)**

1. The player-facing word for hearts. "Hearts" is the plain word; the arena
   could use Marowak's bone emblem as the icon.
2. Should the Final always ring the bell? This is moot under §2.2, where
   control is always open.
3. Whether the Daily Card (v1 phase 7) returns as a seeded daily army run.
   It needs no server for a local best.
4. Roster mode (v1 §5, the Grand Exhibition at 20 species owned) fits v2 as
   "your own Pokémon in the draft". That is a later lane, not #3120.
5. Renown (v1 §1.5: cosmetics only, never power) is unbuilt and stays
   later.

---

## Appendix A — v1 (superseded)

v1 (2026-10-26 to 27, phases 0–3 built, never opened to players) was a
**betting** roguelite:

- **The loop.** You bought in with 500–10,000 carried Poké as a purse, and
  backed Red or Blue in 9 bouts drawn from the bank. Each bout had an ante
  of 5–10% of the buy-in and a table limit of half the purse, never more
  than 10,000. The Finale was double or nothing on the purse at ×1.7–×2.0.
- **The book** priced each side at `(1 − 6%) / p`, rounded down, from the
  bank's measured p.
- **The Backer's Kit** equipped onto the side you backed, and the book
  priced the kit you carried (`kitPriceShare` 1, compounded loss cuts, a
  ×1.00 kitted floor).
- **Placed formations** were priced by live sims at 3 standard errors, and
  only a lock was refused.
- **Hop-in** was limited to 2 bouts a run.
- **The economy target** was every strategy bot under 1.00 per Poké staked.
  The last measurement, `simVersion 432e5dc1`, put every bot at 0.89–0.98,
  and the oracle at 1.02 inside its noise.
- **The daily net-win cap** was 30,000.
- **Planned and never built:** party and Zosma multiplayer with a
  coordinator, commit–reveal seeds, a shared kit corner and Gallery bets
  capped at 1,000; roster mode; Renown; the Daily Card.

The owner's 2026-10-27 brief replaced it: building the army is the game,
profit is allowed, and betting is not the point. §9 lists what of its code
survives.
