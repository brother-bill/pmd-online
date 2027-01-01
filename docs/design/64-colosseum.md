# 64 — The Colosseum v2: build an army, climb the card

_Provenance: **v2 rewritten by a planning run on 2026-10-28** for #3120, from
the owner's 2026-10-27 brief (quoted in #3120). That brief replaces the v1
loop, in which you bet on one of two random sides, and the economy guard
tuned for it. v1 was planned on 2026-10-26, and its phases 0–3 shipped in
pmd-online #1148, #1163 and the PRs between them. Every claim about the code
was read at pmd-online `3d454c81`. Line numbers drift, so a child lane
re-reads its lines before building on them. The owner's asks are quoted or
closely paraphrased and marked **Owner**. Everything else is this run's
recommendation, including every number not marked measured. **Revised the
same day with the owner's answers** to the three questions the first draft
asked, plus a fourth decision the owner added (Owner decisions, below).
**Revised again on 2026-10-29 for the owner's v2.1 rules** (one random
starter, one more Pokémon a bout, 6v6, 6 bouts, an entry fee, the Final's
bet only), applied to run core, the picker and the scene before the manual
(#3136), the recalibration (#3137) and the e2e lane (#3138). Where the two
disagree, the v2.1 section wins, and the text it replaces is struck.
**Revised on 2026-10-31 for the owner's starter pick** (2026-10-30: pick 1
of 3 starters instead of one random one; [Owner decisions](#the-starter-pick-2026-10-30),
§1.2, §10.3b). The v1 sections
that still stand (the sim, the presenter, scale, hop-in as built, the arena)
are kept here in shorter form. The betting loop is summarized in
[Appendix A](#appendix-a--v1-superseded), and its full text is in git history
(this file at `3d454c81`)._

Read with [doc 25](25-dojo-pvp.md) (the dojo, level sync, the §5.3 turn limit
and ties), [doc 10 §2.1](10-multiplayer.md) (the authority buckets),
[doc 26 §10.6](26-minigames.md) (the Stadium, our only public activity on
Zosma), [doc 50](50-zosma-world-server.md) (the world relay) and
[doc 42](42-art-backlog.md) (art sizes and the PixelLab pipeline).

---

## Owner decisions

### Polish (2026-12-22)

**Owner:** fix all 12 findings of the [polish report](64-colosseum-polish.md).
Three of them change this design: fights start at 1× (§2.4, built
2026-12-24), control is open from turn 1 in every bout (§2.2, built
2026-12-23), and `opponentLevelGap` is tuned again (done 2026-12-23, §9.7, and
2026-12-24 and 2026-12-25, §9.8 to §9.13).
Each ticket updates the section it changes.

### The starter pick (2026-10-30)

**Owner**, verbatim: *"when starting the first bout, maybe give an option of
3 pokemon to choose from to start so it doesn't feel so random."*

This replaces v2.1 rule 1's "1 random Pokémon". The three are drawn from the
same pool, by the same rules, from the run seed, so a reload shows the same
three (§1.2). The same feedback asked for AOE moves to hit one target at a
time, in the Colosseum and in dungeons; that is a ticket of its own, not
this change.

**Behavior (decided by this run, 2026-10-31),** each in §1.2:

- **Three different primary types where the pool allows.** The owner's
  complaint is randomness, and three of one type is barely a choice; the
  old draft (`draftMinTypes`) had the same rule. Where the pool (after the
  card's species are left out) has fewer types, the rest are filled in seed
  order.
- **The screen is the army picker** in a `starter` mode: the three cards
  (portrait, species, types, level, moves, each move previewable), the empty
  army column, and bout 1's opponent beside them, as every recruit shows the
  next opponent (R2). One pick, then Confirm; no skip.
- **The fee is taken at Start, before the pick**, as before. A run left
  during the pick waits on it, as any run does; it can be cashed out (for the
  empty purse) only through the same rules as any other step, and the HUD
  offers no Cash out on the picker, as it offers none on a recruit.

### v2.1 rules (2026-10-29)

**Owner**, verbatim: *"stick with your same pokemon squad as the team grows
throughout each bout ... accumulate pokemon / choose from the ones I beat
... 30v30 for the final bout is way too out of hand and not fun to predict.
keep things maxed out at 6v6, so we can focus more on pokemon variance,
building your team and stats, so you can fight the final team. Maybe start
out as 1 random pokemon, and you can pick a new pokemon every bout you win.
And only keep 6 bouts ... entrance fee and only last bout gets a big bet. I
don't like the multiplier."*

The owner's answers the same day:

| # | Rule | **Owner** | Replaces | Sections |
|---|---|---|---|---|
| 1 | Start | **1 random Pokémon**, seeded from the run seed, so a reload shows the same one | the draft of 3 of 6 | §0, §1.2 |
| 2 | Growth | **+1 Pokémon after every bout**, one body per species: no squads, no reinforcements, no copies. After a **win**, 1 of the species just beaten or 1 of 3 offers; after a **loss**, 1 of 3 offers ("still pick one"), and the heart as before | recruit squads, the muster | §1.3 |
| 3 | Cap | **6v6**: the team caps at 6 and an opponent never fields more than 6. Bouts are N v N-ish, scaled by level and species, not head count. The pits are re-cut for 6 a side | the army cap to 30, the 30v30 Final | §1.1, §3.2, §11.4 |
| 4 | Length | **6 bouts, the Final included**; team size 1, 2, 3, 4, 5, 6 (the same with a loss pick) | 8 bouts (d) | §1.1, §3, §10, §13 |
| 5 | Fee | **An entry fee** to start a run, 500 Poké as a placeholder in BALANCE, final value in #3137 (300, §9.4), then **100** (owner, 2026-11-04: "300 feels like a lot"). Prizes per win and the daily cap stay | "no entry fee" (c) | §5 |
| 6 | Betting | **None during the run; one optional big bet on the Final only.** No odds or multiplier shown anywhere. The Final bet stays a flat stake, double or nothing: **the one fixed payout, not an odds multiplier** | — (narrows (a)) | §6 |
| 7 | The rest | hearts 3 (2 since 2026-10-30, §1.4), levels per bout band, Spoils, the stall, consumables, hop-in, formation and cash out all stay | — | — |

Also: **no species on both sides of a bout**, and the recruit-from-defeated
flow must not put one there next bout (§7 V2).

**Behavior (decided by this run, 2026-10-29),** each in its section:

- **N v N.** The opponent's cap per bout is the army's, 1 to 6
  (`opponentCap`, a knob of its own so #3137 can make a bout 2v3).
- **The cut.** Until #3137 ships a 6-a-side bank, an opponent is the
  shipped row's larger side cut to that cap, one of each species first
  (legends and megas first, so the Final keeps its spectacle), then copies
  (`cutSide`, §3.2). Its levels and moves are the bank's.
- **The six bouts** are ladder rows 1, 3, 4, 6, 7 and 9 (`cardRows`), so the
  army level climbs 11, 16, 20, 26, 30, 36 and the Final stays the big
  night's row.
- **The pits** are 12 × 8, 12 × 8, 14 × 8, 14 × 10, 16 × 10, 16 × 10
  (`pits`), never larger than the ladder row's.
- **The pick is mandatory.** There is no Skip: the army grows by exactly one
  a bout. If no offer exists (a pool exhausted), the run goes on without one.
- **Prizes** (kept by #3137, §9.4; bout 1 lowered to 50 by the owner,
  2026-11-04): 50, 200, 350, 550, 800, and 1,500 for the Final. Flawless
  pays 3,450, or 5,400 with the bet; less the 100 fee (owner, 2026-11-04;
  #3137 set 300, from a 500 placeholder), that is 3,350 or 5,300 net.
- **The daily cap counts net winnings**: the fee leaves `colosseum.day.v1`'s
  `net` at the start, and the payout goes in at the end.
- **A card called off** (R12) returns the purse **and the fee**: it is not
  the player's doing.
- **Kecleon's stall** opens before bouts 3 and 5 (`armyStallBefore`).
- **A kit's reinforcements** (Call for Backup, the Rescue Team) stop at 6
  (`sideCap`), so a full team gains nothing from them. Whether to drop them
  from the v2 offers is #3137's call. Since #7349 (2026-12-21) the piece
  text names the cap, the next bout's panel and the kit panel say how many
  join this bout and who they copy (`reinforceNote`), and the copy is the
  highest level, then the highest base stat total: on level alone every
  army member ties, so the copies had always been the starter.
- **The receipt key moves to `colosseum.run.v3`**, and the first write drops
  `colosseum.run.v2` with v1's. No player ever held either (`playerOpen` is
  off), and a v2 receipt's 8-bout card would otherwise read as corrupt.
- **`playerOpen` is untouched** (still `false`).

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
where it departs from one (§1–§8). Two of them were overruled by the owner's
answers of 2026-10-28 (the next section), and more by the v2.1 rules
(above); both are struck through here:

- ~~the entry fee is paid from carried Poké~~: ~~**no entry fee** (c)~~:
  **an entry fee** again (v2.1, 5);
- ~~draft 3 of 6~~: ~~**1 random starter** (v2.1, 1)~~: **pick 1 of 3
  starters** (owner, 2026-10-30);
- ~~9 bouts on the existing ladder~~: ~~**8 bouts, the Final included**
  (d)~~: **6 bouts** (v2.1, 4);
- after a win, recruit 1 of 3 offers, or one species you just beat (v2.1:
  one Pokémon, not a squad, and after a loss 1 of 3 offers);
- ~~the army cap grows to `maxPerSide`~~: **one more a bout, to 6**
  (v2.1, 3), and the army levels to each bout's band;
- ~~3 hearts~~ **2 hearts** (owner, 2026-10-30, §1.4);
- the prize for each win goes into a purse you may cash out between bouts,
  and the Final pays a bonus;
- the daily net-win cap stays;
- consumables last one bout, are used at the bell or at a turn boundary, and
  come from the stall and the Spoils, never from the bag;
- no betting in solo, ~~at all~~: **except one optional bet on the Final** (a).

### Decided 2026-10-28 (the owner's answers)

The first draft of v2 asked three questions (a)–(c). The owner answered them
and added (d). The whole doc is written to these answers.

| # | Question | **Owner** | Was recommended | Sections |
|---|---|---|---|---|
| (a) | Betting | *"No betting during the run, EXCEPT an optional bet on the final bout only, to raise the stakes (double-or-nothing style on your accumulated winnings). The final bet's odds do not need to be fair."* | remove betting entirely | §1.4, §5, §6 |
| (b) | Hearts or one loss | *"3 hearts: each lost bout costs one; survive to the end."* (2 hearts since 2026-10-30: *"3 hearts is too much. 2 hearts is enough"*) | 3 hearts (as recommended) | §1.4 |
| (c) | Fee and daily cap | ~~*"No entry fee.~~ Keep prizes per win plus a final bonus; daily win cap stays 30,000."* (the fee is back: v2.1, 5) | a 1,000 fee and a 10,000 cap | §5, §13 |
| (d) | Run length (added by the owner) | ~~*"8 bouts per run instead of 9 (final included)."*~~ (6 bouts: v2.1, 4) | 9 bouts on the ladder | §1.1, §3, §10, §13 |

What follows from them, decided by this run (each is in its section):

- **The Final bet** stakes the **whole purse**, double or nothing, chosen on
  the Final's placement screen and sealed with the bout. A loss takes the
  staked purse, and a draw returns it. The Final's own prize is paid on a win
  either way. The bet is not priced from any odds, as the owner allows (§6).
- ~~**Without a fee, a run cannot lose Poké.**~~ (v2.1: with the fee, a run
  that wins too little loses Poké.) What is at risk is the fee and the
  purse: half of the purse when the hearts run out (§1.4), all of it on a
  lost Final bet. The daily cap of 30,000 is the ceiling on what the arena
  mints, and prizes are weighted to the late bouts so that quitting early and
  restarting is the slowest way to earn (§5.3).
- ~~**8 bouts** are ladder rows 1 and 3–9~~ (v2.1: **6 bouts**, ladder rows
  1, 3, 4, 6, 7 and 9). Until recalibration rebuilds the ladder, run core
  maps bouts to rows through `cardRows` (§3.2).

### Still standing from v1 (2026-10-26/27)

- ~~**Scale:** bouts grow every round to a **30v30** Final (§11.4).~~
  v2.1: **6v6 at most**, N v N every bout (§1.1). The sim and presenter
  still handle 30 a side for the exhibitions.
- **Venue:** the arena building on the Guild Grounds, with Hitmonchan at the
  gate. Marowak's dojo dialog has no Colosseum tab (§12.1).
- **Roster variety:** no species on both sides of a bout, and more species
  as the card goes on. A bank side has at most `maxSpeciesPerSide` (10)
  species, with copies capped by side size (`copiesCap`, §7); the army is
  one of each (v2.1).
- **One bout per species, per run:** `drawCard` (§7).
- **Formation placement:** stays, but **unpriced** (§2.1).
- **Hop-in as built:** tap in and out, and an order is saved before its turn
  (§2.2, §11.5).
- **Kit pieces are fun, not fair:** real held items and game changers (§4.2).
- **Launch switch:** `BALANCE.colosseum.playerOpen` stayed `false` through
  the rework, so no player ever held a v1 or v2 receipt (§9.3). It is `true`
  since the owner opened the arena on 2026-11-04 (§10.9).

---

## §0 In one screen

- **The pitch.** *"One Pokémon in. Six bouts. Build the team that beats the
  Final."* Entry costs a **fee** (100 Poké; owner, 2026-11-04, was 300 from §9.4). ~~Marowak hands you
  **one random Pokémon**~~ Marowak offers you **three Pokémon and you pick
  one** (owner, 2026-10-30), and you fight a card of **6 bouts**, from a 1v1 in
  a 12 × 8 pit to a **6v6 Final** in a 16 × 10 one. Your army is the Red
  side and always stands west. The opponent is an AI side cut from the
  bank, N v N. The bout is the same `ColosseumSim` battle on our own combat
  code that v1 shipped.
- **Between bouts.** After **every** bout you take **one more Pokémon**:
  after a win, 1 of the species you just beat or 1 of 3 offers; after a
  loss or a draw, 1 of 3 offers. One body per species, up to 6. After a
  win you also take **Spoils** (1 of 3: a kit piece or a pouch of seeds and
  orbs), and twice a run you visit **Kecleon's stall**. Your whole army is
  leveled to each bout's band.
- **Before and during a bout** you place your army (**formation**,
  unpriced). You may **take control** of one fighter at any turn (hop-in as
  built), and you may use up to 2 **seeds and orbs** at the bell or at turn
  boundaries.
- **Hearts.** You have 2. A lost bout costs one. The run ends at 0 hearts
  or after the Final, whichever comes first.
- **Money.** Every bout you win adds a **prize** to the run's **purse**, and
  the Final pays a bonus. You may **cash out** between any two bouts. If
  your hearts run out, you keep half the purse. The daily cap of 30,000 net
  winnings stays. A run has 6 bouts at most, its payout has a fixed ceiling
  (5,500), and nothing from it (recruits, pieces, seeds) ever leaves it, so
  there is no unbounded Poké loop (§5.3).
- **One bet, on the Final only.** Before the Final you may stake the whole
  purse, double or nothing (§6). No other betting, and no odds or
  multiplier on any screen.
- **What is kept from v1** is the sim, the presenter, the crowd, the 3D view,
  the gate and building, hop-in, placement and the kit. What is replaced is
  the odds book, kit and formation pricing, the v1 run and receipt reducers,
  and the harness's betting bots (§9).

---

## §1 Run structure

### §1.1 The card

**Owner (v2.1): 6 bouts, the Final included, 6v6 at most.**

| Bout | Ladder row (today) | Title | Army | Opponent (cap) | Army level | Opponent level (army + gap) | Pit (tiles) | Prize (Poké) |
|---|---|---|---|---|---|---|---|---|
| 1 | 1 | Opening Bell | 1 | 1 | 12 | 13 (+1) | 12 × 8 | 100 |
| 2 | 3 | — | 2 | 2 | 16 | 16 (+0) | 12 × 8 | 200 |
| 3 | 4 | — | 3 | 3 | 20 | 23 (+3) | 14 × 8 | 350 |
| 4 | 6 | Main Card | 4 | 4 | 25 | 30 (+5) | 14 × 10 | 550 |
| 5 | 7 | Co-Main | 5 | 5 | 30 | 42 (+12) | 16 × 10 | 800 |
| F | 9 | **The Final** | **6** | **6** | 36 | 40 (+4) | **16 × 10** | **1,500** (the bonus) |

(Army levels as re-tuned on 2026-10-30, §9.5; gaps as re-tuned on
2026-12-25, §9.13, where §9.12 had +5 in the Final. #3137 had the army
at 16, 19, 22, 27, 31, 36 against the bank's own levels moved by a shift,
which put a Lv 16 starter against a Lv 9 opener, §9.4; the draft had the
army at the band's midpoint, 11, 16, 20, 26, 30, 36, and no shift.)

- **Which rows.** Rows 1, 3, 4, 6, 7 and 9 (`cardRows` [0, 2, 3, 5, 6, 8]):
  the army level climbs 4–6 a bout, and the Final keeps the ladder's last
  row, with its two legends and a mega. *Alternative:* rows 1, 3, 5, 6, 8, 9
  (a flatter start and a 3-level step into the Final). Rejected: the Final
  should be the biggest step.
- **Army** (`armyCap`) is the team you field: one starter, one more a bout,
  `teamCap` (6) at most. One body per species.
- **Opponent** (`opponentCap`) is N v N: the same count as the army. It is
  a knob of its own so recalibration can make a bout 2v3 if N v N proves
  too easy.
- **Army level** (`armyLevel`) climbs every bout. ~~It is the midpoint of the
  ladder row's `levels` band, rounded down.~~ ~~The opponent keeps the bank's
  levels moved by the bout's `opponentLevelShift`~~ **The opponent's level
  is read off the army's**: its cut side is moved as one so its mean level
  is `armyLevel` plus the bout's `opponentLevelGap`, keeping the side's own
  spread (an elite stays above its horde). The gap, not the army level, sets
  how hard each bout is, and it is the number the player sees beside their
  own (owner, 2026-10-30; §9.5). It is uneven because the bank's rows are:
  bout 5's, say, are hordes of basic forms.
- **The pit** (`pits`) is cut for 6 a side, never larger than the ladder
  row's: the front lines stay `frontGap` apart, and the formation area (3
  columns × the pit's height) holds 24 tiles at least.
- **Run time target:** 8–12 minutes: six small bouts, plus the picks.

### §1.2 The starter

**Owner (2026-10-30): pick 1 of 3 starters** ("so it doesn't feel so
random"). ~~**Owner (v2.1, 1): start out as 1 random Pokémon.**~~ ~~R1 —
draft 3 of 6~~.

- The offers (`starterOffers`, `BALANCE.colosseum.starterOffers` = 3) are
  drawn from the starter pool (`COLOSSEUM_DRAFT_POOL`: `COLOSSEUM_SMALL`
  plus the base stage of each `COLOSSEUM_LINES` pair), leaving out every
  species the card's opponents field (§7), legends, and any species the bank
  has no moves for: the pool and the rules the one random starter was drawn
  by.
- They are three distinct species, each of a different primary type where
  the pool allows, the rest in seed order when it does not. Fewer only when
  the pool runs short; none refuses the start (`card`).
- They are drawn from the run seed (`mixSeed(runSeed, STARTER_SALT)`), so a
  reload, and the same seed, show the same three. The receipt stores none of
  them: it stores the pick (`starter`) and, once made, the member.
- Start takes the fee and leaves the run on the `starter` pick, with an
  empty army. The army picker shows the three in its `starter` mode: each
  card's portrait, species, types, level (bout 1's army level) and frozen
  moves (§1.6), and bout 1's opponent beside them (R2). Confirm takes the one
  picked (`chooseArmyStarter`, by index, keyed by `id`/`rev`), and the run
  goes on to bout 1's panel, where both sides are scouted.

**R2 — Can you see the whole card?** *Recommend:* **only the next bout.**
The card is drawn at the start (so it is fixed and replayable), but each
opponent is revealed on the screen before that bout, which is where every
pick is made. The title-card reveal stays part of the show. *Alternative:*
show the whole card (more planning, and nothing left to reveal).

### §1.3 After a bout: the new Pokémon, Spoils, stall

The order after every bout except the Final:

```
RESULT ─► [won: PRIZE → purse] ─► NEW POKÉMON ─► [won: SPOILS] ─► [before bouts 3, 5: STALL] ─► NEXT (scout) or CASH OUT
```

**R3 — The new Pokémon.** **Owner (v2.1, 2):** after **every** bout, one
more Pokémon joins, one body of a species the army lacks.

- After a **win**: 1 of the **species just beaten**, or 1 of 3 **offers**.
- After a **loss** or a **draw**: 1 of 3 offers (the owner: "still pick
  one"). The loss costs a heart as before (§1.4).
- The offers come from the recruit pool for the bout it joins: small bodies
  for bout 1, `COLOSSEUM_MID` from bout 2 and `COLOSSEUM_GIANTS` from bout 4
  (`recruitTierFrom`), minus the card's opponent species (§7) and the army's.
- A defeated species joins as its plain species (a mega unmega'd) in a
  shiny coat if one of them wore it. A legend beaten in the Final is moot:
  the run is over.
- **There is no skip** (decided 2026-10-29): the team size by bout is 1, 2,
  3, 4, 5, 6 whatever the results. If a pool ever has nothing to offer, the
  run goes on without a pick rather than stall.
- ~~An eleventh species means releasing a squad~~: the team never passes 6,
  so there is no release.

~~**R4 — What a lost (or drawn) bout gives.**~~ Folded into R3: a loss or a
draw gives the 3 offers, no prize and no Spoils.

~~**R5 — Muster: army-size growth.**~~ **Removed** (v2.1): no squads, no
reinforcements, no copies. The +1 a bout is the growth.

**R6 — Healing and faints between bouts.** *Recommend:* **every fighter is
back at full HP, with no statuses, at the next bell.** A fighter that
fainted fights again. Nobody is lost for good, because hearts already carry
the cost of losing. *Alternative:* permanent faints (a second attrition
system on top of hearts, and much harder to tune).

**R7 — Evolution.** *Recommend:* **none apart from the kit's Link Cable**
(§4.2), which already evolves the army at the bell. Leveling up does not
evolve a Pokémon. *Alternative:* evolve at the species' level threshold
between bouts. That is a later idea: it needs a sprite check per evolution
and a moveset at the new level (§1.6), and it changes army strength in a
way the harness would have to model.

**Spoils and the stall** are in §4.

### §1.4 Hearts and the end

**R8 — Hearts.** ~~**Owner (b): 3 hearts.**~~ **Owner, 2026-10-30: 2 hearts**
(*"3 hearts is too much. 2 hearts is enough"*). **Each lost bout costs one;
survive to the end.**

- A lost bout costs one, a draw none.
- The run ends when hearts reach 0, or after the Final.
- **The Final is played once**, whatever the hearts. A loss there costs a
  heart, and the run ends either way.
- The HUD shows each heart as an icon plus text ("Hearts 1 of 2"), so the
  count never relies on the icon alone.

**R9 — How a run ends, and what it pays** (§5 has the numbers). The **Final
bet** (§6, owner (a)) is chosen before the Final's bell. "Bet" below means it
was taken.

| End | When | Pays |
|---|---|---|
| **Champion** | Final won | purse + the Final's prize; **with the bet**, 2 × purse + the Final's prize |
| **Cash out** | you choose it, between any two bouts (before the Final's bell at the latest), once the purse is above 0; the button asks first | the purse |
| **Final drawn** | the Final is a draw | the purse (a bet is a push), no Final prize |
| **Final lost, bet** | Final lost with the bet | nothing: the bet took the purse |
| **Final lost, hearts left** | Final lost without the bet, with ≥ 1 heart after it | the purse |
| **Out of hearts** | the last heart is lost (the Final included), without the bet | `bustKeepShare` (½) of the purse, rounded down |
| **Called off** | the bank changed mid-run (R12) | the purse **and the entry fee** back (v2.1) |

The entry fee is never returned except on a called-off card: it is the price
of the run (§5).

**R9a — Why half on running out of hearts.** ~~There is no fee (owner (c)),
so~~ the fee is spent at the start, so the purse is the only thing a run can
still lose. If running out of hearts kept the
whole purse, cash out would never be a decision. If it kept nothing, one bad
bout after a strong run would wipe it out. Half makes "one more bout?" a real
question. *Alternative:* keep none (harsher; v1's bust paid out the purse
because the buy-in was the risk).

Leaving the arena mid-run does not end it. The receipt waits, as in v1
(§1.5).

### §1.5 Saved state and reload

**R10 — The receipt.** A key of its own, **`colosseum.run.v3`** since the
v2.1 rules (it was `colosseum.run.v2`), a JSON string as v1 stored its
receipt (`save-schema.ts` admits only flat scalars or strings). **No schema
bump**, and v1's and v2's receipts are discarded (§9.3). It holds:

- `id`, `rev` (the optimistic lock, as in v1), `runSeed`, `simVersion`;
- `purse`, `hearts`, `bout`, and `fee`: the entry fee this run took, so a
  called-off card returns exactly that even after the knob changes;
- `card`: the 6 bank row ids, and which side of each is the opponent;
- `army`: members `{ species, shiny?, from: 'starter' | 'recruit' | 'defeated' }`,
  one body each, at most one more than the bouts played. Moves and levels
  are never stored, because they are derived (§1.6). The starter is stored
  once picked; its offers are re-derived from `runSeed`. The army is empty
  only before bout 1: on the `starter` pick, or a run ended during it;
- `kit` (pieces, as v1 stores them) and `items` (the consumable pouch);
- the pending pick (`starter` | `recruit` | `spoils` | `stall`), whose
  offers are re-derived from `runSeed` and the bout. `starter` is the pick
  a run opens on, and the only one with no army. A reload therefore shows the same
  offers, as v1's Spoils did;
- `boutRecord`, the open bout: `{ seed, rules, formation, hop, uses, finalBet? }`.
  `rules` is the number of the rules it was sealed under, and is replayed and
  settled by; none is a bout from before 2026-12-31 (§11.7).
  `seed` is crypto-drawn when Start is pressed (the Daily Card's is derived,
  §16.3). `formation` is v1's sealed tiles, `hop` v1's `ColosseumHop`, and
  `uses` the consumable orders (§4.3).
  `finalBet: { stake }` is the Final bet, sealed with the seed (§6), so a
  reload can neither add it nor take it back;
- `last` (the last result), `over`, `endReason`, `paid`.

**R11 — Reload replays, it doesn't refund** (v1's rule, kept). A reload
mid-bout finds `boutRecord` and re-runs the sim from its seed, formation,
orders and uses, then settles. The daily guard (`colosseum.day.v1`,
`{ dayKey, net }`) keeps its key and shape; its `net` is today's payouts less
today's fees (§5.2).

**R12 — A bank that changed mid-run.** If a deploy ships a new bank (a new
`simVersion`) while a run is open, the receipt's card ids no longer resolve.
*Recommend:* **Marowak calls the card off.** The purse is paid out as a cash
out, the entry fee is returned with it (v2.1), and a sealed Final bet is
returned unplayed. *Alternative:*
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
  the moves of the row it was offered from. The shipped bank holds 391
  species (2026-12-15), and the pools are restricted to species it holds.
- ~~**Copies.**~~ The army fields one of each species (v2.1), so there are
  no copies to give a moveset; the generator's "later copies swap a move"
  rule stays on the opponent side.
- **Stats** are `createEntityStats(species, armyLevel[bout])`, the same body
  a wild spawn gets. The kit raises those stats themselves (§4.2), as a
  vitamin does, and the damage calc reads them (since 2026-12-07; before, the
  kit went through `combatBonuses` as a ratio), so nothing else changes in
  the sim.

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
**remembered by species** (v2.1: one of each), relative to the front line. New bodies
take the default tiles, and anything that no longer fits the new pit is
re-laid by `spawnTiles`. Pressing Start straight away is always valid.
*Alternative:* the default layout every bout (simpler, but the player
re-places up to 6 fighters six times).

### §2.2 Hop-in (as built)

**C3 — Control.** H, RB or the top bar's button taps in and out, with the
pick, the order panel, facing and Hand back (§11.5). An order is saved before
its turn, and a reload replays it. **Control is open from turn 1 in every
bout** (owner, 2026-12-22; built 2026-12-23):

- `hopInChance` is **1 for every bout** and `hopInBellTurns` is **[1, 1]**. In
  v1 the bell was rationed because a hop-in was skill the book had not priced.
  In v2 the army is yours.
- `hopInPerRun` is **6**: every bout (this said 8 when a run had 8 bouts).
- The save's turn rules took it as they were: a seed at the bell is turn 0 and
  the order beside it turn 1, the use saved first. Two things around them did
  not, and changed:
  - The button is up **while the fighters walk in**. It used to appear with
    the scoreboard, and turn 1 follows that at once. The walk is 0.7 s at 3×
    and 1.3 s at 1×, plus any loading. Pause holds it.
  - A bout sealed under the old numbers can reopen with turns watched and no
    hop. `openBoutHop` keeps those turns behind the watermark. Only a bout
    watched with an empty pouch and no bell saved no trace of it, so such a
    bout, open across the update, can be controlled from its start, once.
- No player text says "bell" of control, or "hop-in", or counts them.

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

1×, 2× or 3×. A bout starts at **1×** (`colosseumPresenter.soloSpeed`; owner
2026-12-22, it was 3×, and bout 1 was over in 1.1 s) until the player presses a
speed on the scoreboard. The device remembers that one (localStorage, as it does
the 2D/3D choice; `ColosseumSpeedService`) and every later bout starts at it. A
stored value that is not a speed counts as 1×. The bout pauses for picks.

When a bout starts and nothing has focus, the Pause button takes it. The press
that started the bout has to be let go before Enter or Ⓐ can press Pause.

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

Run core ships **before** the v2 bank, so it reads the v1-format bank
(`bank.v432e5dc1.json` then, `bank.vc756b77b.json` from #3268, `bank.v4caea36c.json` from dungeon moves 1/2, `bank.vd2420d4e.json` from dungeon moves 2/2, `bank.v4c24a7e6.json` from the EoS stage table, `bank.v43879917.json` from the EoS poisons, `bank.v0918954e.json` from the EoS stat-move counts, `bank.v63262338.json` from the EoS fixed, OHKO and HP-based damage, `bank.ve88997e1.json` from the EoS status moves, `bank.vfd8bd16f.json` from the EoS move ranges on top of them, `bank.vc601aba1.json` from the EoS trapping moves, `bank.v25b14937.json` from a Pokémon taking both of its abilities, `bank.vbf060ee5.json` from the EoS charge, recharge and Set Damage rules on top of them, `bank.vecd95fd8.json` from a move's own critical-hit ratio, `bank.vf69027f0.json` from Normal and Fighting moves into a Ghost halved and fixed damage reading no type, `bank.v8355b65e.json` from stat stages on EoS's offensive table and Huge Power as EoS's roll, `bank.v52ff64a9.json` since damage reads each body's actual stats, `bank.v22a6528e.json` from the 2026-12-09 combat merges, `bank.v1d763771.json` since no type grants an immunity, `bank.v0dc84b44.json` since a line stops at the first body, `bank.v9cee13ff.json` since doc 83's move riders, §11.6)
unchanged:

- The card is drawn with `drawDistinctRows` on the run seed, over the rows
  of the ladder rows the run plays.
- **6 bouts from 9 rows** (v2.1, 4). The run plays the rows named in
  `cardRows` = `[0, 2, 3, 5, 6, 8]` (0-based), and never draws the others.
  Bout `k` of the run reads ladder row `cardRows[k]` for its level band, and
  its own pit from `pits[k]` (§1.1), never the row's.
- The opponent is each row's **larger side** (ties go to the favorite),
  **cut to the bout's `opponentCap`** (v2.1, 3) by `cutSide`: a round of one
  fighter per species, the species with a legend or a mega first, then a
  second round, in the side's own order, so the cut keeps the side's
  variety and its spectacle and fills with copies only where the side has
  fewer species than the cap. The cut is draw-free, so a reload cuts the
  same side. Levels, moves and coats are the bank's.
- The other side of the row, and the fighters cut, are unused. "No species
  twice" (§7 V1) and the offer exclusion read the CUT side only.

Nobody has measured how hard this curve is for an army, which is why
recalibration follows (§3.3). That is acceptable while `playerOpen` is
`false`. A cut side also drops its row's measured odds: a 30-body side cut to
6 is a different fight from the one the bank measured.

### §3.3 Recalibration: a v2 opponent bank

*Not built (#3137, 2026-10-30).* Recalibration tuned the shipped bank's cut
sides with a per-bout `opponentLevelShift` instead, and every run target was
met, so the bank, `cardRows` and `cutSide` stay (§9.4 has the numbers and
the reasons). What follows is the plan, kept for when a bank built for six
a side is wanted.

**O3 — Difficulty target.** *Recommend:* each bout's opponent is sized so a
**reference army** wins it with the target share:

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| Reference army's win share | 0.85–0.95 | 0.76–0.86 | 0.68–0.78 | 0.60–0.70 | 0.52–0.62 | 0.40–0.50 |

(v2.1: six bands, re-spread from the eight; #3137 owns the numbers.)

- **The ladder becomes 6 rows** in this PR (v2.1; was 8).
  `BALANCE.colosseum.ladder` keeps rows 1, 3, 4, 6, 7 and 9,
  `minSpeciesPerSide`, `shinyChance` and `hopInChance` keep the same
  entries, `cardRows` is deleted, and the regenerated bank is indexed 0–5.
  The bank is rebuilt in this PR anyway, so the indices move once.
- **Sides of at most 6** (`teamCap`), sized N v N first (`opponentCap`), in
  the `pits` of §1.1: the bank's rows then need no cut, and `cutSide` goes.

- **The reference army** comes from the `steady` army bot (§13.2), as a
  set of 32 per bout: the armies it fields there over runs against the
  interim bank.
- **Sizing** is v1's generator step 3, re-aimed. With the head count fixed
  by `opponentCap` (v2.1), it moves the opponent's level inside the band
  and its species mix (`bankSizingSims` per probe) until the share lands. The result is measured at `bankSims`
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

**O5 — Hearts and the curve.** ~~The bands assume 3 hearts (owner (b)) over 6
bouts (v2.1; was 8). Five bouts before the Final means fewer chances to lose
a heart, so each pre-Final band sits lower than the 8-bout draft's for the
same Final rate.~~ With 2 hearts (2026-10-30) the second loss ends the run,
so the curve is pitched for bouts won about two times in three, falling
bout by bout, and the Final is reached in about two runs of five (§9.5).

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

**S2 — Kecleon's stall.** *Recommend:* open before bouts 3 and 5
(`armyStallBefore` [2, 4], v2.1; was before bouts 4 and 7 of 8).

- The stall shows **2 kit pieces and 3 consumable stacks**.
- It is paid **from the purse**: spending winnings on power instead of
  banking them is the stall's decision.
- Prices are fixed Poké, no longer shares of a buy-in (§5.1).
- A purchase can never take the purse below 0.
- What the purse cannot cover is grayed out, stays focusable, and says how
  much is missing ("You need 30 P more."). A visit where every item costs
  more than the purse is skipped (owner 2026-12-22); a run saved at the
  stall before that still opens on it.

### §4.2 Kit pieces as army-wide relics

**S3 — Kit.** *Recommend:* **kept as built**: `colosseum-kit.ts`,
`colosseum-kit-effects.ts`, the 3 slots (`kitSlots`), the four rarities and
every template (v1's piece tables):

- **plain:** Muscle Band, Wise Glasses, Defense Scarf, Zinc Band, Oran
  Charm, Leftovers, the 18 type items, Rally Flag, and Giant's Belt (no
  longer offered since #6467, §9.4);
- **held:** Choice Band and Specs, Focus Sash, Lum Berry, Quick Claw, TMs;
- **game changers:** Reviver Seed, Call for Backup, Link Cable, Tera Shard,
  Heat Rock, Damp Rock;
- **legendary:** Sacred Ash, Rescue Team, Soul Dew, Wishing Star.

They now equip onto **your army**, every fighter on it, every bout. Two
changes:

- **No pricing.** The book no longer exists, so a strong kit is simply
  strong. `colosseum-kit-price.ts` and `colosseum-kit-power.generated.ts`
  are deleted (§9).
- **Reinforcements stop at the side's cap.** Call for Backup and Rescue
  Team add copies at the bell. ~~In v2 a 30-strong army could reach 33, so
  `kittedMatchup` clamps the additions to 30 bodies.~~ v2.1: the army
  matchup carries `sideCap` = `teamCap` (6), and `kittedSide` stops there,
  so a full team gains nothing from them; a smaller one fills its empty
  slots. Whether to keep them in the v2 offers is #3137's call.

*Alternative:* 4 slots after bout 5. Left as a knob (`kitSlots`), to be
tuned by playtest.

### §4.3 Consumables: seeds and orbs

**S4 — What.** *Recommend:* one-bout consumables, named after and drawn as
PMD's items (`item-registry.ts`: their `texture` icon and `particle`). Each
is a **Colosseum token**, never a bag item: it is not in `PmdProfile`'s
inventory, cannot be sold, and vanishes at the run's end. The arena has no
rooms, so an orb's "room" is a **5 × 5 square** (`orbRadius` 2) that you aim
by its center tile, and it touches at most `orbMaxTargets` (8) bodies. A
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
  last order, the last use and `seen` (`hopFrontier` generalized to
  `inputFrontier`).
- A reload therefore replays it, and cannot reach back into a turn the
  player has seen.
- The item leaves the pouch in the same transaction.
- `isUse` reads it fail-closed: a known token id, a target of the right kind
  and inside the pit, and forward turns.

**S7 — The sim side.** *Recommend:* a pure resolver,
`colosseum-items.ts`, called by a new `ColosseumSim.use(side, item, target)`
at the **start** of the turn it is saved for, before decisions.
*Built (2026-10-29) as* `colosseum-consumables.ts` *and*
`ColosseumSim.useConsumable(turn, item, target, side = 'red')`, which
queues the use for its turn and returns a `ConsumableRefusal` or null; the
stream's salt is `ITEM_STREAM`.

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

These are `BALANCE.colosseum.stallPrices`. The purse before bout 3 holds at
most 300 (§5.1), so a first-visit buy is one thing, or two cheap ones. That
is the intent: a choice, not a shopping list. The second visit is before
bout 5, so the purse the Final bet stakes (§6) is settled before the Final's
screen opens.

---

## §5 Economy

### §5.1 The numbers

**Owner (v2.1, 5):** *"entrance fee"*; prizes per win and the daily cap stay.
~~**Owner (c):** *"No entry fee.*~~

| | Value | Knob |
|---|---|---|
| **Entry fee** | **100**, from carried Poké, at the start (owner, 2026-11-04; #3137 set 300, §9.4, from a 500 placeholder) | `entryFee` |
| **Prize per bout won** | 50, 200, 350, 550, 800 for bouts 1–5 (1,950 in all; bout 1 was 100 until the owner lowered it, 2026-11-04) | `prizes` |
| **The Final** | 1,500: the bonus, paid on a win | `finalPrize` |
| **Flawless run, no bet** | 3,450 paid; **3,350 net** of the fee | derived |
| **Flawless run, Final bet** | 2 × 1,950 + 1,500 = **5,400**: the ceiling for any played run; 5,300 net | derived |
| **Out of hearts** | keep half the purse (R9a) | `bustKeepShare` 0.5 |
| **Called off** | the purse and the fee back (R12) | — |
| **Daily win cap** | **30,000 net** (payouts less fees): once today's reaches it, the gate closes until the next game day (02:00 New York, `ServerClock.gameDay()`); a run in progress finishes | `dailyNetWinCap` (kept) |

#3137 measured the prizes and the fee against the army bots and kept the
prizes; the fee went from 500 to 300 (§9.4). The owner lowered it to 100
on 2026-11-04 ("300 feels like a lot"). §9.7's bot tables are measured at
100, the older ones in §9 at 300 or more.

**E1 — Prize curve.** *Decided:* **back-loaded**. With the 100 fee and
bout 1 at 50 (owner, 2026-11-04) the cheapest loop still loses: "win bout 1,
cash out, start again" nets 50 − 100 = −50; cashing out after bout *k* nets
the prizes to *k* less the fee, which turns positive at bout 2 (250 − 100)
and rises with every bout won after. (At 300 it was −200 at bout 1, 0 at
bout 2 and positive from bout 3.) The harness checks the
per-minute ordering (§13.2, measured in §9.4).
*Alternative:* a flat curve (a fee-sized prize for bout 1), which makes the
short loop break even.

**E2 — The daily cap.** Kept at **30,000** (owner). It counts net winnings:
each run's fee leaves `net` at the start and its payout goes in at the end.
So the cap is the arena's whole net output for the day: six flawless
Final-bet runs, or ten flawless runs without the bet.

**E3 — The fee and the cash-out decision.** The fee is spent the moment the
run starts. After that the tension is in the purse: cash out now, risk half
of it on the next bout once you are down to one heart, or stake all of it
on the Final.

### §5.2 Money flow

| | |
|---|---|
| **Start** | the fee leaves carried Poké in the same save that writes the receipt (`purse: 0`, `fee` recorded); the day's `net` drops by it. A player who cannot pay is refused (`fee`) and nothing moves |
| **Purse** | a win adds its prize, and the stall spends from it |
| **Final bet** | sealed with the Final's seed (§6). No Poké moves until the settle |
| **Out** | at the end (§1.4) the payout returns to carried Poké, committed together with the receipt's terminal state (`paid`), then `SyncService.markDirty()`. A run cannot pay twice |
| **Daily** | the payout is added to `colosseum.day.v1`'s `net` at the end of the run. The key and shape are kept; `net` can now be below 0 |

### §5.3 Why there is no infinite Poké loop

Every run costs the fee, and what bounds the arena is that runs end, payouts
have a fixed ceiling, time is spent, and the day has a cap. Each invariant
is held by a spec:

1. **A run ends.** It has at most 6 bouts, and the reducer refuses any step
   once `over` is set. The Final always ends it.
2. **Each run has a fixed ceiling.** The payout is at most
   `2 × Σ prizes + finalPrize` = 5,400 (a called-off card adds back only its
   own fee), and the stall can only lower it. A spec plays the flawless path,
   with and without the bet, and asserts both numbers exactly.
3. **The daily cap** bounds a day: 30,000 net plus one run's best case.
   The gate is checked when a run starts.
4. **Restarting is the slowest path** (E1): the shortest loop loses Poké,
   and a spec asserts the net of cashing out rises with every bout won.
5. **Nothing leaves a run except the payout.** Recruits never join the
   player's roster, and kit pieces and tokens never enter the bag (§4.3 S4,
   S8), so nothing from the arena can be sold or carried into a dungeon.
6. **Reload replays** (R11). A bout you are losing, or a Final bet you
   regret, cannot be undone, and the starter and every offer are seeded, so
   they cannot be rerolled by reloading.
7. **Trust limits** (doc 38, word for word): the save is the player's own.
   These rules stop every in-game route to a tap. They do not stop an edited
   save.

### §5.4 Removed

The buy-in (range and step), the ante, the table limit, `maxStake`, the
house edge, the book's multiples and the priced Finale band
(`finaleMultipleMin`/`Max`; the Final bet is a flat double or nothing
instead), the kit price (`kitPriceShare`, `kitPriceMargin`, `kitMultipleMin`),
the buy-in-share stall prices (`piecePriceShare`) and Gallery bets
(`galleryMaxBet`). The "every bot under 1.00 per Poké" target is gone, by the
owner's brief (§13.2 has the v2 targets).

---

## §6 Betting

**Owner (a):** *"No betting during the run, EXCEPT an optional bet on the
final bout only, to raise the stakes (double-or-nothing style on your
accumulated winnings). The final bet's odds do not need to be fair."*
**Owner (v2.1, 6):** *"only last bout gets a big bet. I don't like the
multiplier."* None during the run, one optional big bet on the Final, and
**no odds or multiplier shown anywhere**.

### §6.1 Bouts 1–5: no betting

There is no stake, line or bet panel before any bout but the Final. The
player fights for prizes, not odds. The cutover removed every v1 odds and
multiplier screen; the 2026-10-29 pass found none left in the v2 UI, and
reworded the last "book" lines (the gate's daily-cap line and the loading
and closed panels) so nothing reads as a bookmaker.

### §6.2 The Final bet

**B1 — What is staked.** *Decided by this run:* **the whole purse**, as
"double or nothing on your accumulated winnings" reads. The Final's own
prize is not part of the stake: it is paid on a win either way.
*Alternative:* a choice of half or all. Rejected, because it is a second
control for one decision, and "half" is close to what cashing out already
offers.

**B2 — The payout.** **Double or nothing: a flat stake with one fixed
payout** (`finalBetMultiple` 2: a win returns the stake twice over). This
is the one fixed payout in the mode, **not an odds multiplier**: it never
moves with the matchup, it is never priced from odds (the owner: they need
not be fair), and no "×" figure is shown for it; the screen names the Poké
amounts instead. No book, no sims and no live estimate are involved. At the
Final's target band (the reference army wins 40–50%, §3.3), the bet loses
Poké for an average army and wins it for a strong one. That is the stakes
the owner asked for, and §5.3 bounds the result at 5,500.

**B3 — When.** On the **Final's placement screen**, beside Start, when the
purse is above 0:

- The opponent has been scouted by then (R2).
- The menu row reads *"Double or nothing: stake your 1,950 Poké on the
  Final"*, with a confirm (`DialogService.confirm()`) that says, in Poké,
  what a win pays and what a loss takes. Keyboard, pad and pointer, as every placement row.
- The bet is **sealed with the bout's seed** when Start is pressed
  (`boutRecord.finalBet`, R10), in the same save transaction. A reload
  replays the Final with the bet, and the bet cannot be taken after the
  seed exists or withdrawn once it does.
- No bet is offered on a purse of 0.

**B4 — Settle** (R9's table):

| Final | With the bet |
|---|---|
| won | 2 × purse + the Final's prize |
| draw | the purse back (a push), no Final prize |
| lost | nothing, whatever the hearts |

**B5 — Wording.** The copy reads as Marowak raising the stakes, never as a
casino: no odds shown (they are not computed), no "win it back" prompt
after a loss, and no multiplier (v2.1). That is v1's gambling-optics rule
(§14) kept.

**B6 — Code.** v1's `finaleOffer` / `acceptFinale` flow in the receipt and
its `story.colosseum.finale.*` copy are the model. Both are rewritten in the
v2 receipt and panels; neither keeps the book. Only the odds *estimator*
survives `colosseum-book.ts` (`estimateOdds`, moved to `colosseum-odds.ts`),
because the generator and the harness measure win shares with it.

### §6.3 What is still not built

A spectator's bet on someone else's run (v1's Gallery) belongs to
multiplayer (§8), which is not in #3120.

---

## §7 Species variety

**V1 — No species reused as an opponent across bouts.** *Recommend:*
**kept**, as today's `drawCard` does it:

- Bouts are drawn most constrained first, each taking the first row of a
  seeded shuffle that shares no species with the bouts already drawn.
- The card is drawn 8 times (tries, not bouts), and the try with the fewest
  repeats is kept.
- The measured residue is 99.8% of cards repeating nothing and the rest
  repeating one species (v1 §9.2, `roster`).

**V2 — No mirror.** v1's rule was no species on both sides of a bout. In v2
the army's species and the card's species are kept apart:

- **The starter and the recruit offers exclude every species the card's
  opponents field** (as cut, §3.2, run core's reading since 2026-10-28), and
  every species already on the army.
- **A defeated species** may be recruited. It cannot meet itself later,
  because opponents never repeat (V1). Where the card does repeat it, that
  recruit option is not offered (`defeatedOffers`' `later`).
- **Checked (2026-10-29, owner):** a spec plays 150 runs that recruit a
  beaten foe whenever one is offered and asserts no bout ever has a species
  on both sides (`colosseum-army-receipt.spec.ts`).
- **Link Cable** may evolve a squad into a species that is on the card. That
  is allowed: it is a kit effect at the bell, not a recruit.

**V3 — Variety inside the army.** ~~The army keeps `maxSpeciesPerSide` (10)
and `copiesCap`~~ (v2.1): **one body per species**, up to 6, so the army is
always 1 to 6 species. An opponent may still field two of a kind where its
bank side has fewer species than the cap (§3.2).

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
- Each takes half the purse (there is no fee), and the Final bet is one
  shared choice that both must confirm.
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
| `features/colosseum/lib/colosseum-sim.ts` | **kept** | + `use(side, item, target)` and the item stream (§4.3) |
| `features/colosseum/lib/colosseum-types.ts` | **kept** | + the `item` event, army squad and token types |
| `features/colosseum/lib/colosseum-fingerprint.ts` | **kept** | + one probe case with item uses (recalibration) |
| `features/colosseum/lib/colosseum-generator.ts` | **kept** (offline) | `priceIsHonest` dropped (#3137); opponent-side sizing and the `movesets` table wait for a v2 bank (§3.3, §9.4) |
| `features/colosseum/lib/colosseum-bank.ts` | **kept** | `drawCard`, `rowSpecies`, `bankMatchesSim` stay; `parseColosseumBank` reads `format: 2` |
| `features/colosseum/lib/colosseum-kit.ts`, `colosseum-kit-effects.ts` | **kept** | army-wide relics; `kittedMatchup` clamps reinforcements to `maxPerSide` |
| `features/colosseum/lib/colosseum-hop-in.ts` | **kept** | receipt adapters retargeted from `ColosseumBet` to `boutRecord`; `hopFrontier` → `inputFrontier` (orders and uses); v1's wrappers (`hopInOffer`, `openHopIn`, `markHopSeen`, `recordHopOrder`) deleted by #3137 |
| `features/colosseum/lib/colosseum-formation.ts` | **kept** | — |
| `features/colosseum/lib/colosseum-book.ts` (+ spec) | **deleted** (#3137) | `estimateOdds`, `favouriteShare`, `ColosseumOdds` moved to `colosseum-odds.ts` |
| `features/colosseum/lib/colosseum-kit-price.ts` (+ spec) | **deleted** (#3137) | no pricing |
| `shared/config/colosseum-kit-power.generated.ts` | **deleted** (#3137) | the harness's `items` is a report only |
| `features/colosseum/lib/colosseum-run.ts` (+ spec) | **deleted** (#3137) | replaced by `colosseum-army-run.ts`, built beside it (§10.1) |
| `features/colosseum/lib/colosseum-receipt.ts` (+ spec) | **deleted** (#3137) | replaced by `colosseum-army-receipt.ts` (`colosseum.run.v3`, §1.5), which holds `readColosseumDay` and `COLOSSEUM_DAY_KEY` |
| new `features/colosseum/lib/colosseum-army.ts` | **new** | members, the starter, `armyMoves`, `armyMatchup(run, card)`, offer draws (§1.2–§1.6, §7) |
| new `features/colosseum/lib/colosseum-consumables.ts` | **new** (built) | the token table, the orb's square, the cap and the offer rolls (§4.3); the sim resolves |
| `features/colosseum/config/colosseum.config.ts` | **kept** | + the draft and recruit pool selectors |
| `shared/config/balance.config.ts` `colosseum` | **edited** | §13.1 lists every key added and removed |
| `shared/config/input-bindings.config.ts` | **edited** | + `COLOSSEUM_ITEM` |
| `features/colosseum/services/colosseum-run.service.ts` | **rewritten** | around v2; `planBout`, `annotateTurn` and the hop plumbing kept |
| `features/colosseum/services/colosseum-hud.store.ts` | **edited** | the v2 stages (recruit, spoils, stall, place, bout, result, over) |
| `features/colosseum/services/colosseum-placement.store.ts` | **edited** | pricing and quote states removed |
| `features/colosseum/services/colosseum-gate.service.ts` | **kept** | + the daily-cap read for the gate's line |
| `features/colosseum/services/colosseum-shown.ts`, `colosseum-3d-view.service.ts` | **kept** | — |
| `features/colosseum/scenes/*` (scene, presenter, crowd, waves, degrade, layout, arena paint, bar layout) | **kept** | the scene builds its matchup from `armyMatchup`; the presenter draws the `item` event |
| `features/colosseum/view-3d/*` | **kept** | — |
| `features/colosseum/ui/colosseum-phase-panel.component.ts` | **replaced** | the v2 run panels: start (the fee), cash out or next, result, spoils, stall |
| new `features/colosseum/ui/colosseum-army-picker.component.ts` | **new** | the new Pokémon after each bout (§1.3) |
| new `features/colosseum/ui/colosseum-item-panel.component.ts` | **new** | the pouch and the target pick (§4.3) |
| `features/colosseum/ui/colosseum-hud.model.ts` | **edited** | `stakeLadder`, `stakeIndex`, `snapStake` and `quickBuyIns` removed; scouting and kit lines kept |
| `…/colosseum-hud.component.ts`, `colosseum-hop-panel`, `colosseum-kit-panel`, `colosseum-log-panel`, `colosseum-piece`, `colosseum-view-toggle`, `colosseum-3d-host` | **kept** | the HUD shell gains the hearts, purse and Items button |
| `features/colosseum/ui/placement/*` | **kept** | priced and refusal states removed; + Use an item; + the Final bet row on the Final (§6.2 B3) |
| `features/wiki/wiki.content.ts` | **edited** | + the `colosseum` section (§10.6) |
| `shell/test-api/test-api.service.ts` | **edited** | + pick and use hooks for the draft, recruit and items; `colosseumState`, `colosseumExhibition`, `colosseumHopBell`, `colosseumGate` kept |
| `public/i18n/{en,es,ja}.json` `story.colosseum.*` | **edited** | `buyin`, `bet`, `book`, `refusal`, `place.priced` and the stake keys removed; `finale.*` reworded for the Final bet; recruit, hearts, purse, fee and item keys added (`muster.*`, `recruit.*` and the draft keys went with v2.1) |
| `src/testing/colosseum/colosseum-harness.run.ts`, `scripts/colosseum-sim.mjs` | **rewritten in part** (#3137) | `runs` → army bots, `formations` dropped, `items` report-only, `curve` added; `bank` unchanged (§13.2) |
| `public/colosseum/bank.v432e5dc1.json` | **kept** (#3137), then **regenerated** (#3268) as `bank.vc756b77b.json` | not regenerated by #3137: the curve was tuned with `opponentLevelShift` on the cut sides (§9.4), now `opponentLevelGap` on the army's level (§9.5). #3268 moved `simVersion` and regenerated it with the same `bank` command (§11.6) |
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
  purse is lost, by design. Since the v2.1 rules the receipt is
  `colosseum.run.v3`, and the first write deletes `colosseum.run.v2` the same
  way (`COLOSSEUM_DISCARDED_RUN_KEYS`).
- `profile.settings` keys are free-form strings, so this is not an RxDB
  schema change, and `generate:save-schema-fixture` is not involved.
- `colosseum.day.v1` keeps its key and shape. `net` is today's payouts less
  today's fees (v2.1), so it may be negative; the cap check is unchanged.

### §9.4 Recalibration, as measured (#3137, 2026-10-30)

`pnpm sim:colosseum runs` on `simVersion 432e5dc1` (the bank shipped then,
unchanged; #3268 has since regenerated it at `c756b77b`, §11.6, and the
knobs were re-measured on it in §9.6), 2,000 runs a bot and 150 for the oracle, every bot on the same
run seeds, every bout really simulated through the receipt. Reproduce with
`pnpm sim:colosseum runs --shards 3` (41 minutes on the build machine, the
oracle most of it; `COLOSSEUM_BOTS` without `oracle` takes about 4).
The bots are §13.2's. The full report is `node_modules/.cache/colosseum/runs.txt`.

**What was tuned** (`BALANCE.colosseum`):

| Knob | Was | Now | Why |
|---|---|---|---|
| `armyLevel` | 11, 16, 20, 26, 30, 36 (band midpoints) | 16, 19, 22, 27, 31, 36 | climbs every bout, so the team visibly grows; an opener the army usually wins |
| `opponentLevelShift` (new) | — | −2, −1, +4, −1, +9, +6 | the curve's knob: the cut sides of the shipped rows are uneven in strength (bout 5's row was far softer than bout 4's), so each bout gets its own shift |
| `entryFee` | 500 (placeholder) | **300** | at 500 a reference run turned a profit 49% of the time, a tax; at 300, 58%, and the shortest farm loops still lose |
| `prizes`, `finalPrize` | 100–800, 1,500 | unchanged | back-loaded enough: every per-minute check passes |
| `blastSeedPct`, `healSeedPct` | 25, 20 | **35, 40** | the two weakest tokens (`items`: +5.9pp and +3.6pp a pouch, against +20–25pp for a status orb; now +9.4 and +8.3) |
| `swarmFrom` | 3 | **2** | a Rally Flag counted only the fighters past the third, near nothing in a team of six |
| `armyCap`, `opponentCap`, `teamCap`, `recruitOffers`, stall prices | | unchanged | the owner's v2.1 shape; the offers and prices measured fine |

Curve (`pnpm sim:colosseum curve`): the reference army's share per bout,
steady's line-up on a card it wins every bout of, no kit, 32 cards × 60
sims, before and after.

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| shipped draft (army at band midpoints, no shift) | 42.8% | 60.3% | 67.1% | 47.2% | 74.6% | 44.7% |
| as tuned (no kit) | 75.5% | 76.8% | 57.3% | 51.6% | 35.5% | 27.8% |
| as tuned, in `steady`'s real runs (its Spoils kit on) | 83.5% | 82.6% | 68.8% | 58.7% | 58.9% | 38.1% |

The tuning target is the last row: the kit a run picks up is part of what
the curve is for (late bouts are harder without it, by design), so the
shifts were set on whole runs, with `curve` for the first guess.

**Reach**: the share of runs that played each bout, and won the Final.

| Bot | b2 | b3 | b4 | b5 | Final | Champion |
|---|---|---|---|---|---|---|
| `random` | 100% | 100% | 97.7% | 89.8% | 72.5% | 20.0% |
| `steady` | 100% | 100% | 98.3% | 92.6% | **81.5%** | **31.1%** |
| `typer` | 100% | 100% | 98.9% | 93.7% | 84.9% | 39.4% |
| `spender` | 100% | 100% | 98.3% | 94.3% | 85.7% | 29.5% |
| `oracle` | 100% | 100% | 98.7% | 98.0% | 94.7% | 67.3% |
| `quitter` | 100% | 96.8% | 86.6% | 70.9% | — | — |

**Bouts** (`steady`): the win share of each bout it played, and its length.
Draws are 0.4% of all 67,733 bouts played by every bot, and 0.1% end at
the turn limit.

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| win | 83.5% | 82.6% | 68.8% | 58.7% | 58.9% | 38.1% |
| turns (median / p90) | 5 / 10 | 6 / 10 | 7 / 12 | 7 / 11 | 8 / 12 | 8 / 13 |
| play time at 3× (median, estimated) | 2.3 s | 2.7 s | 3.1 s | 3.1 s | 3.6 s | 3.6 s |

**Poké per run, against the 300 fee** (± 1.96 SE; minutes are estimated:
the bouts' own time at 3× plus an assumed 30 s of screens a bout).

| Bot | Mean payout | Mean net | P(net > 0) | Median net | p90 net | Net / min | Final bet taken / won |
|---|---|---|---|---|---|---|---|
| `random` | 1,061 | 761 ± 65 | 50.4% | 25 | 3,200 | 221 | 51% / 29% |
| `steady` | 1,506 | **1,206 ± 76** | 58.4% | 250 | 4,100 | **345** | 52% / 38% |
| `typer` | 1,855 | 1,555 ± 82 | 64.0% | 1,150 | 4,500 | 443 | 52% / 48% |
| `spender` | 1,183 | 883 ± 63 | 53.0% | 140 | 3,020 | 248 | 51% / 36% |
| `oracle` | 2,959 | 2,659 ± 260 | 90.7% | 3,140 | 4,260 | 737 | 67% / 97% |
| `quitter` | 1,120 | 820 ± 30 | 77.1% | 900 | 1,700 | 289 | — |
| `restart1` | 84 | **−217** | 0% | −200 | −200 | −247 | — |
| `restart2` | 249 | **−51** | 0% | 0 | 0 | −36 | — |
| `restart3` | 490 | 190 ± 9 | 68.8% | 350 | 350 | 96 | — |

`steady` loses its first bout in 16% of runs and still wins the Final in
22% of those (31% overall): an early loss is not a death spiral. Stall
spending averaged 429 a run for the spender and 532 for the oracle.

**Seeds and orbs.** Two measures. Paired, in the runs: every bout with a
use replayed on the same seed without it (11,707 bouts; win 1, draw ½).
And `items`: one pouch of a token used by the spender's rule on steady's
reference army, against none, on shared seeds.

| Token | Paired, in runs (pp) | `items`, mean over bouts (pp) |
|---|---|---|
| Blast Seed | +11.1 | +9.4 |
| Sleep Seed | +10.6 | +5.7 |
| Stun Seed | +8.8 | +3.5 |
| Heal Seed | +8.1 | +8.3 |
| Violent Seed | +10.2 | +9.3 |
| Reviver Seed | +11.1 | +7.6 |
| Slumber Orb | +18.4 | +20.7 |
| Petrify Orb | +20.2 | +26.0 |
| Totter Orb | +15.3 | +11.4 |
| All-Protect Orb | +11.6 | +12.2 |
| every use | +10.5 ± 0.7 | |

Whole runs tell the other half: the `spender` takes every pouch in place of
a kit piece and spends at the stall, and ends level with `steady` on the
Final (29.5% against 31.1%) and below it on Poké (883 against 1,206). Items
are a real swing in the bout they are used in, about the price of the
piece they replace; buying them trades Poké for wins.

**Kit pieces** (`items`, the same reference armies; Δ win share of one
piece at the middle of its roll, mean over the six bouts). The plain stat
pieces are small (Muscle Band +0.6 to +2.3pp by rarity; Oran Charm, the
best, +8.0 at rare). The effects carry the kit: Focus Sash +9.4, Reviver
Seed +7.7, Link Cable +6.4, Call for Backup +11.3 (+35.2 in the 1v1, 0 in
the Final), and the legendaries +13 to +19 (Sacred Ash +19.0, Soul Dew
+16.9). Rally Flag gives +0.9 at rare even past the first two, and
Giant's Belt gives 0.0 at every bout. These are 12 reference cards × 80
sims a probe, so read them to a few points; one card's matchup can move a
bout's figure a lot.

**Best case.** A run pays at most 5,500 (5,200 net), and 313 of 16,150
runs paid exactly that; none paid more. A day's gate closes once its net
reaches 30,000, and a run under way finishes, so a day nets at most
35,199. At its mean, `steady` needs about 25 runs (about 1.3 hours at the
estimate) to reach the cap, the `oracle` about 12, and `restart3` about
159 (5.3 hours). `restart1` and `restart2` never get there.

**Targets** (§13.2): all met. `steady` reaches the Final in 81.5% of runs
(target 65–85%) and wins it in 31.1% (20–35%); `steady` nets 1,206 a run,
`random` 761; every farm loop earns less a minute than playing on, and
the two shortest lose Poké; no run passed 5,500; draws 0.4%.

**Behavior (decided by #3137)**:

- **The bank is not regenerated.** §3.3 planned a v2 bank of single sides
  of at most 6, sized against reference armies, with a `movesets` table
  and an item probe in the fingerprint. The cut sides of the shipped bank,
  each moved by its bout's `opponentLevelShift`, met every target. On
  5,000 army cards (`roster`) no opponent species repeated. A v2 bank would also have
  moved `simVersion`, and taken the whole rows the exhibitions play.
  So `cardRows`, `cutSide` and `bank.v432e5dc1.json` stayed, and the
  fingerprint stayed pinned (until #3268, §11.6). A v2 bank is still the way to get rows built
  for six (moves at the army's own levels, no cut), if playtest asks.
- **The run targets were revised** (§13.2). With 3 hearts over five bouts
  before the Final, reaching it in 40–60% of runs needs every bout near a
  coin flip; "fun first" won. Bouts 1 and 2 are wins most of the time, and
  the Final is the one the reference army usually loses.
- **Run length is reported, not checked.** The bouts themselves are short:
  a median 8 turns, about 3.6 s at 3× by the presenter's beat table. The
  doc's 8–12 minutes rests on screens nobody has timed; at an assumed 30 s
  a bout a run is about 3.6 minutes. Playtest should time it before a knob
  is turned for it.
- **Call for Backup and the Rescue Team stay in the offers.** They add a
  body to a small team (+35pp to the 1v1 opener in `items`) and nothing to
  a full one, which their text and the manual already say.
- **Giant's Belt does nothing in the army run** (0.0pp at every bout in
  `items`): bouts are N v N, so no side is ever outnumbered two to one.
  The manual already says it rarely applies. Left as it is here, because
  making it work is a content change (its text names the ratio).
  **Dropped from the offers** (#6467, 2026-12-14): the Spoils and the stall
  draw from `OFFERED_KIT_TEMPLATES`, which leaves it out (`offered: false`
  on its `KIT_TEMPLATES` row). The template stays, so a kit that already
  holds one reads back and still shows its text; the wiki's kit table and
  the harness's `items` probe list only offered pieces. Rewording it to
  "when not outnumbered" would have made it a second Oran Charm.

### §9.5 Re-tune for 2 hearts and an honest opener (2026-10-30)

Owner, 2026-10-30: *"why is my army/pokemon much higher levels in the
beginning than the enemy? it feels too easy compared to later rounds. also
3 hearts is too much. 2 hearts is enough."*

**Where the gap came from.** §9.4 tuned the curve with the army's level
and a per-bout shift on the bank's own levels. Bout 1's ladder row (levels
8–14) moved by −2 put the opener at a mean Lv 9.4 against a Lv 16
starter; bout 2 was Lv 19 against 15.3. The gap was the tuning: the
opener's cut sides are mostly middle evolutions (Kadabra, Vigoroth,
Charmeleon, Onix, Poliwhirl) and the starter is a basic form, so at equal
levels the starter wins 41% of 1v1s, and #3137 bought its 75% with seven
levels. Bout 5 went the other way (Lv 31 against 39.7): its row's sides are
hordes of basic forms, against an army that has its giants by then.

**What changed** (`BALANCE.colosseum`; `simVersion` unmoved: no combat
changed, and the bank, `cardRows` and `cutSide` stay):

| Knob | Was | Now | Why |
|---|---|---|---|
| `hearts` | 3 | **2** | the owner |
| `armyLevel` | 16, 19, 22, 27, 31, 36 | **12, 16, 20, 25, 30, 36** | near each card row's band, so the moves the bank froze there still fit; climbs 4–6 a bout |
| `opponentLevelShift` | −2, −1, +4, −1, +9, +6 on the bank's levels | deleted | |
| `opponentLevelGap` (new) | — | **−3, 0, +4, +1, +11, +5** on the army's level | the opponent's cut side is moved as one so its mean level is the army's plus this, the side's own spread kept (`opponentFighters`). The number on screen beside your own is the knob |

So the card reads Lv 12 against Lv 9, 16 against 16, 20 against 24, 25
against 26, 30 against 41, and 36 against 41.

**Curve** (`pnpm sim:colosseum curve --shards 4`, 32 cards × 60 sims, no
kit). Opponent level is the mean the bout fields.

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| before: army / opponent level | 16 / 9.4 | 19 / 15.3 | 22 / 24.0 | 27 / 25.8 | 31 / 39.7 | 36 / 41.1 |
| before: share | 75.5% | 76.8% | 57.3% | 51.6% | 35.5% | 27.8% |
| after: army / opponent level | 12 / 9.0 | 16 / 15.7 | 20 / 23.8 | 25 / 25.9 | 30 / 40.8 | 36 / 41.0 |
| after: share | 60.7% | 61.2% | 47.9% | 45.1% | 23.2% | 17.0% |

**Runs** (`pnpm sim:colosseum runs --shards 4 --check`, 2,000 runs a bot and
300 for the oracle, the same run seeds as §9.4). `steady`'s win share of the
bouts it played, before (§9.4's settings, 3 hearts) and after:

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| before | 83.5% | 82.6% | 68.8% | 58.7% | 58.9% | 38.1% |
| after | **70.2%** | **68.5%** | **66.2%** | **62.5%** | **58.0%** | **45.5%** |

Before, the first two bouts were won five times in six and then the curve
fell 14pp in one step. Now it falls 2–5pp a bout to bout 5 and 12pp into
the Final, the biggest step (§1.1). The later bouts' shares rise a little
because, with 2 hearts, only the stronger armies reach them.

**Reach** (share of runs that played each bout) and Poké, after:

| Bot | b3 | b4 | b5 | Final | Champion | Mean net | P(net > 0) |
|---|---|---|---|---|---|---|---|
| `random` | 86.2% | 63.6% | 43.6% | 26.6% | 9.0% | 272 | 34.0% |
| `steady` | 88.2% | 72.2% | 57.0% | **41.9%** | **19.1%** | **747** | 45.0% |
| `typer` | 89.8% | 74.6% | 60.1% | 46.9% | 24.6% | 972 | 48.9% |
| `spender` | 88.2% | 77.3% | 63.7% | 45.7% | 17.0% | 446 | 35.6% |
| `oracle` | 96.0% | 93.0% | 88.3% | 83.3% | 61.3% | 2,388 | 80.0% |
| `quitter` | 51.6% | 37.9% | 25.9% | — | — | 286 | 37.9% |

(§9.4, for comparison: `steady` reached the Final in 81.5% of runs, won it in
31.1% and netted 1,206.) `restart1` and `restart2` still lose Poké (−230,
−93), every farm loop still earns less a minute than `steady` playing on, no
run paid more than 5,500, and draws are 0.3%. Every `runs --check` target
passes, the revised ones included (§13.2).

**Behavior (decided, 2026-10-30)**:

- **The opponent's level follows the army's.** Not lower army levels on
  the old shifts: the owner's complaint was the two numbers on screen, so
  the gap between them is now the knob itself. It stays uneven per bout
  (−3 to +11) because the cut sides are: an honest equal-level opener
  would be a 41% 1v1, and a coin-flip-or-worse opener with 2 hearts ends
  most runs early.
- **The opener's target is 60–75% for `steady`** (70.2%): a real fight,
  lost about three times in ten, no longer the 83.5% walk-over. Its gap is
  pinned to at most 3 levels either way (`colosseum-opponents.spec.ts`).
- **The run targets were revised for 2 hearts** (§13.2): reaching the Final
  35–55% (was 65–85%) and winning it 15–30% (was 20–35%). With the second
  loss ending the run, bouts won two times in three put the Final at about
  two runs in five. `runs --check` also fails now if `steady`'s opener
  leaves 60–75%, or if any bout's share rises more than 2pp over the one
  before it.
- **The entry fee stays 300.** `steady` still nets 747 a run on average, but
  profits in only 45% of runs (58% before): a run that busts keeps half its
  purse, so it must win three bouts to beat the fee, and any fee from 150 to
  300 draws that line in the same place. Changing it is the owner's call
  on the economy, not this re-tune's.

### §9.6 Re-measured on the post-AOE bank (2026-10-31)

#3268 moved `simVersion` from `432e5dc1` to `c756b77b`: area moves now hit
their targets one at a time, and the Focus Sash is checked on every hit
(§11.6). The starter pick (§1.2, #1218) landed the same day. §9.5's gaps had
been tuned on the old bank and with a random starter, so the curve and the
§13.2 targets were measured again on the shipped `bank.vc756b77b.json`.
The commands were `pnpm sim:colosseum curve --shards 3` and
`pnpm sim:colosseum runs --check --shards 3`: 2,000 runs a bot, 300 for the
oracle, on the same run seeds as §9.4 and §9.5.

**At §9.5's gaps (−3, 0, +4, +1, +11, +5), one target missed.** `steady`
won the opener in **75.9%** of its runs (target 60–75%). The rest passed,
two of them only just: `steady` was champion in 16.0% (floor 15%) and
reached the Final in 44.0%. The starter pick did most of this, because
`steady` now picks its strongest starter instead of taking a random one
(§1.2 measured 79.0% against 67.3% on 400 runs). The bank moved the late
bouts: bout 5 lost 11pp against §9.5.

**What changed** (`BALANCE.colosseum`; nothing else did. `armyLevel`,
`entryFee` and `hearts` are unchanged, and so are the bank and `simVersion`):

| Knob | Was | Now | Why |
|---|---|---|---|
| `opponentLevelGap` | −3, 0, +4, +1, +11, +5 | **−2, +2, +5, +2, +9, +2** | the opener back inside its band; bouts 2–4 one or two levels harder so the share keeps falling after it; bout 5 and the Final easier, where the new bank had made them harder |

The card now reads Lv 12 against Lv 10, 16 against 18, 20 against 25, 25
against 27, 30 against 39, and 36 against 38.

**Runs**: `steady`'s win share of the bouts it played, with the kit it
picks up along the way.

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| §9.5 on `432e5dc1` (random starter) | 70.2% | 68.5% | 66.2% | 62.5% | 58.0% | 45.5% |
| §9.5's gaps on `c756b77b`, starter pick | **75.9%** | 75.3% | 66.5% | 61.4% | 47.1% | 36.3% |
| re-tuned | **67.0%** | **63.6%** | **61.6%** | **59.4%** | **56.3%** | **47.3%** |

The re-tuned ramp falls 2–4pp a bout up to bout 5, then 9pp into the Final,
which is still the biggest step (§1.1). At the old gaps the shares stayed
flat for two bouts and then fell 14pp at bout 5.

**Curve** (`curve`, 32 cards × 60 sims, no kit, at each row's gap):

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| §9.5's gaps: army / opponent level | 12 / 9.0 | 16 / 15.8 | 20 / 23.8 | 25 / 26.0 | 30 / 40.9 | 36 / 41.1 |
| §9.5's gaps: share | 73.2% | 66.4% | 59.2% | 39.7% | 24.7% | 19.2% |
| re-tuned: army / opponent level | 12 / 10.0 | 16 / 17.8 | 20 / 24.8 | 25 / 27.0 | 30 / 38.9 | 36 / 38.1 |
| re-tuned: share | 67.3% | 53.6% | 53.7% | 35.7% | 32.4% | 24.5% |

`curve`'s "suggested" gaps aim at its built-in no-kit targets, which are
§9.5's curve (60, 60, 48, 45, 23 and 17%). The gaps were therefore set on
whole runs, as §9.4 did, using `curve` only for the first guess.

**Reach and Poké**, before (§9.5's gaps) → after:

| Bot | Final | Champion | Mean net | P(net > 0) |
|---|---|---|---|---|
| `random` | 23.3% → 18.8% | 7.3% → 8.3% | 225 → 211 | 35.0% → 26.0% |
| `steady` | 44.0% → **36.6%** | 16.0% → **17.3%** | 608 → **606** | 47.0% → 39.8% |
| `typer` | 50.2% → 42.9% | 23.5% → 25.0% | 944 → 943 | 53.4% → 45.9% |
| `spender` | 46.7% → 39.8% | 13.6% → 16.1% | 328 → 380 | 35.0% → 32.6% |
| `oracle` | 83.3% → 81.3% | 61.3% → 63.3% | 2,388 → 2,431 | 80.0% → 79.7% |
| `quitter` | — | — | 335 → 195 | 44.0% → 32.3% |
| `restart1` / `2` / `3` | | | −224 / −74 / 131 → −233 / −106 / 65 | |

The oracle was not run at §9.5's gaps on the new bank, so its "before" is
§9.5's own (old bank, random starter). The full run took 2,363 s on three
shards, most of it the oracle. Draws were 0.3% of 53,215 bouts. 203 of
16,300 runs paid the 5,500 ceiling and none paid more. Consumables add
12.8 ± 0.9pp in the bouts they are used in (§9.4: 10.5).

**Targets** (§13.2, `runs --check`, exit 0): every one passes.

| Target | Result |
|---|---|
| `steady` reaches the Final, 35–55% | 36.6% |
| `steady` wins the Final, 15–30% | 17.3% |
| `steady` wins the opener, 60–75% | 67.0% |
| `steady`'s share never rises by more than 2pp a bout | −2.1pp (it never rises) |
| `steady` mean net > 0 | 606 |
| `random` mean net below `steady`'s | 211 |
| `restart1`–`3` earn less a minute than `steady` (218/min) | −265, −74, 34/min |
| `restart1`, `restart2` lose Poké | −233, −106 |
| a run pays at most 5,500 | 5,500 |
| draw rate < 3% | 0.3% |

**How it was tuned** (`runs` without the oracle, about 1.5 minutes a pass on
three shards; the bots' results do not depend on whether the oracle runs):

| Gaps | Opener | Max rise | Final reach | Champion | Fails |
|---|---|---|---|---|---|
| −3, 0, +4, +1, +11, +5 (§9.5) | 75.9% | −0.7pp | 44.0% | 16.0% | opener |
| −2, 0, +4, +1, +11, +5 | 67.0% | +8.0pp | 41.3% | 14.9% | rise, champion |
| −2, +1, +4, +1, +10, +5 | 67.0% | +3.7pp | 40.6% | 14.8% | rise, champion |
| −2, +2, +4, +1, +10, +4 | 67.0% | +3.6pp | 38.7% | 14.9% | rise, champion |
| −2, +2, +5, +1, +10, +3 | 67.0% | +1.9pp | 37.1% | 16.1% | — (thin) |
| −2, +2, +5, +2, +9, +3 | 67.0% | −2.1pp | 36.6% | 15.8% | — |
| **−2, +2, +5, +2, +9, +2** | 67.0% | −2.1pp | 36.6% | 17.3% | — |

**Behavior (decided, 2026-10-31)**:

- **The opener goes back to 67%, not to 74%.** Gaps are whole levels, and
  one level on the 1v1 opener is 9pp: −3 gives 75.9%, which misses, and −2
  gives 67.0%, the middle of the band. The pick still shows: `steady`
  wins that 67% with the starter it picked, against a Lv 10 opponent where
  §9.5's was Lv 9.
- **Only `opponentLevelGap` moved.** `armyLevel` stays. The money check
  passed (`steady` nets 606 a run), so `entryFee` stays at 300. `steady`
  profits in 39.8% of its runs (45.0% in §9.5). The fee is still the
  owner's call (§9.5), and this re-tune does not reopen it.
- **The Final's gap is +2, not +3.** At +3 `steady` was champion in 15.8%
  of runs, 0.8pp above the floor. At +2 it is 17.3%, and the Final is still
  the biggest step (−9pp). `colosseum-opponents.spec.ts` requires the
  Final's gap to be at least 0, and +2 meets it.
- **Reaching the Final is the tight target now** (36.6% against a 35%
  floor). It is set by the ramp: once the opener is at 67%, each later bout
  can only fall from it. Moving the floor, or giving the run a third heart,
  is a target change for the owner, not a gap to tune.

### §9.7 Re-tuned on the `c6614ebc` bank (2026-12-23)

Finding 5 of the [polish report](64-colosseum-polish.md). §9.6's gaps were
tuned on `simVersion c756b77b`, and the bank has been rebuilt several times
since (§11.6) without a new check. This is the same measurement on the
shipped `bank.vc6614ebc.json`, with the same run seeds and 2,000 runs a bot.

**What changed** (`BALANCE.colosseum`; the prizes, the fee, the hearts,
`armyLevel` and the bank did not):

| Knob | Was | Now |
|---|---|---|
| `opponentLevelGap` | −2, +2, +5, +2, +9, +2 | **+1, +1, +3, +6, +11, +6** |

The card now reads Lv 12 against Lv 13, 16 against 17, 20 against 23, 25
against 31, 30 against 41, and 36 against 42.

**Runs**: `steady`'s win share of the bouts it played.

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| before, §9.6's gaps | **87.4%** | 57.6% | 45.9% | **80.2%** | 60.6% | 62.5% |
| after | **70.3%** | **63.3%** | **61.0%** | **59.7%** | **56.8%** | **47.3%** |

Every bout is now harder than the one before it, and the Final is the
biggest step (9.5pp).

**Curve** (`curve`, 32 cards × 60 sims, no kit) at §9.6's gaps: 83.3, 42.5,
31.3, 62.4, 44.1 and 35.3%. Its suggestion (+1, −1, +2, +5, +14, +8) aims at
§9.5's no-kit shares, so it was only the first guess, as in §9.6.

**Reach and Poké**, before → after:

| Bot | Final | Champion | Mean net | P(net > 0) |
|---|---|---|---|---|
| `random` | 22.3% → 17.2% | 8.5% → 4.6% | 387 → 236 | 42.7% → 44.0% |
| `steady` | 42.9% → **37.2%** | 26.8% → **17.6%** | 1,150 → **819** | 57.1% → 58.3% |
| `typer` | 46.8% → 39.7% | 28.6% → 18.3% | 1,249 → 853 | 61.9% → 60.5% |
| `spender` | 45.2% → 37.6% | 23.1% → 13.4% | 797 → 466 | 48.3% → 40.3% |
| `oracle` (300 runs) | not run → 76.3% | not run → 50.0% | not run → 2,054 | not run → 75.7% |
| `quitter` | — | — | 424 → 386 | 52.0% → 48.1% |
| `restart1` / `2` / `3` | | | −56 / 59 / 199 → −65 / 62 / 235 | |

These are the first tables at the 100 fee and the 50 prize for bout 1
(owner, 2026-11-04), so the net columns do not compare with §9.6's.

**Targets** (§13.2, `runs --check --shards 3`): all but one passed, so the
check exited 1. The owner dropped that one, `restart2` loses Poké, later the
same day (below), and the check exits 0 since.

| Target | Before | After | |
|---|---|---|---|
| `steady` reaches the Final, 35–55% | 42.9% | 37.2% | pass |
| `steady` wins the Final, 15–30% | 26.8% | 17.6% | pass |
| `steady` wins the opener, 60–75% | **87.4%** | 70.3% | pass (missed before) |
| `steady`'s share never rises by more than 2pp a bout | **+34.3pp** | −1.3pp (it never rises) | pass (missed before) |
| `steady` mean net > 0 | 1,150 | 819 | pass |
| `random` mean net below `steady`'s | 387 | 236 | pass |
| `restart1`–`3` earn less a minute than `steady` | −64, 41, 103 against 401 | −74, 43, 123 against 295 | pass |
| `restart1` loses Poké | −56 | −65 | pass |
| `restart2` loses Poké | **+59** | **+62** | **miss, before and after**; dropped 2026-12-23 |
| a run pays at most 5,400 | 5,400 | 5,400 | pass |
| draw rate < 3% | 0.1% | 0.0% | pass |

**No gaps can make `restart2` lose Poké.** It cashes out after bout 2, so it
nets 50 × (bout 1's win share) + 200 × (bout 2's) − 100. The opener must be
won at least 60% of the time, so bout 2 would have to be won less than 35%
of the time. No later bout may then rise by more than 2pp, and with 2 hearts
at most about 10% of runs would reach the Final, against a floor of 35%.
The target was set at the 300 fee (§9.4). The 100 fee broke it: §5.1 E1
already says that cashing out after two won bouts pays (250 − 100). The other
half of the farm rule still holds: `restart2` earns 43 Poké a minute, against
295 for playing on.

**How it was tuned** (`runs` with `COLOSSEUM_BOTS=steady`, about a minute a
pass on three shards):

| Gaps | Opener | Max rise | Final reach | Champion | Fails (`steady`'s targets) |
|---|---|---|---|---|---|
| −2, +2, +5, +2, +9, +2 (§9.6) | 87.4% | +34.3pp | 42.9% | 26.8% | opener, rise |
| +1, +1, +2, +6, +10, +4 | 70.3% | +5.3pp | 40.1% | 20.8% | rise |
| +1, +1, +3, +6, +10, +4 | 70.3% | +1.1pp | 38.1% | 20.2% | — |
| +1, +1, +3, +6, +11, +4 | 70.3% | −1.3pp | 37.2% | 19.8% | — |
| **+1, +1, +3, +6, +11, +6** | 70.3% | −1.3pp | 37.2% | 17.6% | — |

**Behavior (decided, 2026-12-23)**:

- **The Final's gap is +6, not +4.** Both pass. At +4 the Final was a 3.6pp
  step, smaller than the one from bout 1 to bout 2, and §1.1 wants the Final
  to be the biggest.
- **`restart2` no longer has to lose Poké** (owner, 2026-12-23: change only
  the check). Its target is the one it already had beside it: it earns less a
  minute than `steady`. The fee and the prizes stay, and `restart1` must
  still lose Poké.
- **The full check now takes about 3 hours** on three shards, nearly all of
  it the oracle (about 135 CPU-seconds a run). `COLOSSEUM_BOTS` without the
  oracle takes about 8 minutes and checks every target.

### §9.8 Re-tuned after the 40 chosen move ranges (2026-12-24)

The owner changed the range of 40 moves (`CHOSEN_MOVE_RANGES`, doc 83). 28
of the bank's 117 rows fielded a fighter that knows one of them (Psyshock,
Moonblast, Round, Mystical Fire, Hurricane), so the bank was rebuilt
(§11.6). On it, §9.7's gaps missed two targets: `steady` reached the Final in
33.5% of runs (35 to 55% wanted) and won it in 12.5% (15 to 30%).

| Knob | Was | Now |
|---|---|---|
| `opponentLevelGap` | +1, +1, +3, +6, +11, +6 | **+1, 0, +2, +6, +10, +4** |

The card now reads Lv 12 against Lv 13, 16 against 16, 20 against 22, 25
against 31, 30 against 40, and 36 against 40.

**Runs**: `steady`'s win share of the bouts it played, 2,000 runs.

| Bout | 1 | 2 | 3 | 4 | 5 | F | Final reach | Champion |
|---|---|---|---|---|---|---|---|---|
| §9.7, its own bank | 70.3% | 63.3% | 61.0% | 59.7% | 56.8% | 47.3% | 37.2% | 17.6% |
| §9.7's gaps, new bank | 70.0% | 62.4% | 58.1% | 56.8% | 52.1% | 37.4% | **33.5%** | **12.5%** |
| **§9.8** | 70.0% | 68.2% | 63.4% | 56.9% | 55.0% | 44.6% | 38.1% | 17.0% |

`COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check` passes every
target on it. `steady` nets 797 Poké a run (819 in §9.7). Nine sets of gaps
were tried. This one was picked because it lands nearest §9.7's reach and
champion share, every bout is harder than the one before, and the Final is
the biggest step (10.4pp). The oracle was not run.

### §9.9 Re-tuned after room moves reached the whole pit (2026-12-24)

A room move used to stop after the 100 tiles nearest its user (doc 07 §3.5),
and the bank's pits are 160 to 680 tiles (a run's own, 96 to 160). It takes
the whole pit, so the bank was rebuilt again (§11.6). On it, §9.8's gaps
missed one target: `steady`'s win share rose by 11.2pp from bout 4 to bout 5
(2pp at most wanted).

| Knob | Was | Now |
|---|---|---|
| `opponentLevelGap` | +1, 0, +2, +6, +10, +4 | **+1, +1, +4, +5, +13, +5** |

The card now reads Lv 12 against Lv 13, 16 against 17, 20 against 24, 25
against 30, 30 against 43, and 36 against 41.

**Runs**: `steady`'s win share of the bouts it played, 2,000 runs.

| Bout | 1 | 2 | 3 | 4 | 5 | F | Final reach | Champion |
|---|---|---|---|---|---|---|---|---|
| §9.8, its own bank | 70.0% | 68.2% | 63.4% | 56.9% | 55.0% | 44.6% | 38.1% | 17.0% |
| §9.8's gaps, new bank | 72.1% | 76.9% | 76.2% | 54.7% | **65.9%** | 48.2% | 47.9% | 23.1% |
| **§9.9** | 72.1% | 70.7% | 65.4% | 60.5% | 56.4% | 45.8% | 41.3% | 18.9% |

`COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check` passes every
target on it. `steady` nets 904 Poké a run (797 in §9.8). Eight sets of gaps
were tried. This one was picked because every bout is harder than the one
before and the Final is the biggest step (10.6pp), with the shares close to
§9.8's. The oracle was not run.

### §9.10 Re-tuned after 2-tile moves pass teammates (2026-12-24)

A 2-tile move aimed at a foe passes its user's own side again (doc 07), so
the bank was rebuilt once more, with §9.9's room moves in it too (§11.6). On
it, §9.9's gaps still passed every target, but bout 4 was won a little more
often than bout 3, and the owner wants each bout harder than the last.

| Knob | Was | Now |
|---|---|---|
| `opponentLevelGap` | +1, +1, +4, +5, +13, +5 | **+1, +1, +3, +5, +14, +6** |

The card now reads Lv 12 against Lv 13, 16 against 17, 20 against 23, 25
against 30, 30 against 44, and 36 against 42.

**Runs**: `steady`'s win share of the bouts it played.

| Bout | Runs | 1 | 2 | 3 | 4 | 5 | F | Final reach | Champion |
|---|---|---|---|---|---|---|---|---|---|
| §9.9, its own bank | 2,000 | 72.1% | 70.7% | 65.4% | 60.5% | 56.4% | 45.8% | 41.3% | 18.9% |
| §9.9's gaps, new bank | 2,000 | 68.9% | 64.8% | 59.6% | **60.7%** | 58.7% | 46.6% | 38.0% | 17.8% |
| §9.9's gaps, new bank | 8,000 | 69.7% | 65.6% | 59.4% | **60.2%** | 60.2% | 47.0% | 38.6% | 18.1% |
| **§9.10** | 2,000 | 68.9% | 64.8% | 65.0% | 60.7% | 53.3% | 42.3% | 38.1% | 16.2% |
| **§9.10** | 8,000 | 69.7% | 65.6% | 65.3% | 59.8% | 54.6% | 43.6% | 38.5% | 16.8% |

`COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check` passes every
target on it. `steady` nets 781 Poké a run (904 in §9.9). The oracle was not
run.

- **Bouts 2 and 3 are nearly even.** Over 8,000 runs bout 3 is 0.3pp harder,
  and the 2,000 of the check are too few to show it (they read 0.1pp the
  other way). At +4, bout 3 is clearly harder than bout 2, but then bout 4
  is easier than bout 3 at +5, and at +6 too few runs reach the Final
  (34.3%, 35% wanted). None of the 15 sets tried did better.
- **Bout 5's +14 is the bank's, not a choice.** Its rows are weak for their
  level: `steady` wins 73% at +10 and 76% at +9. At +13 it is as easy as
  bout 4 (59.8% each, 8,000 runs).
- **The Final is at +6, not +5.** Both pass. +6 is the smaller drop from
  bout 5's +14, and makes the Final the biggest step (11.0pp).

### §9.11 Re-tuned after multi-hit strikes counted once (2026-12-25)

Double Hit, Double Kick and the other moves that always strike two or three
times lost half or two thirds of their damage (doc 83 §3.1), so the bank was
rebuilt (§11.6). On it, §9.10's gaps missed one target: `steady` won bout 3
more often than bout 2.

| Knob | Was | Now |
|---|---|---|
| `opponentLevelGap` | +1, +1, +3, +5, +14, +6 | **+1, 0, +3, +5, +14, +6** |

The card now reads Lv 12 against Lv 13, 16 against 16, 20 against 23, 25
against 30, 30 against 44, and 36 against 42.

**Runs**: `steady`'s win share of the bouts it played, all on the new bank.

| Gaps | Runs | 1 | 2 | 3 | 4 | 5 | F | Final reach | Champion |
|---|---|---|---|---|---|---|---|---|---|
| §9.10's | 2,000 | 67.7% | 60.7% | **65.3%** | 61.1% | 52.3% | 46.8% | 36.1% | 16.9% |
| **§9.11** | 2,000 | 67.7% | 66.5% | 65.4% | 60.4% | 51.5% | 46.9% | 37.5% | 17.6% |
| **§9.11** | 8,000 | 67.2% | 66.7% | 65.4% | 60.3% | 52.8% | 44.5% | 37.8% | 16.8% |

`COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check` passes every
target on it. `steady` nets 834 Poké a run (794 with §9.10's gaps). The oracle
was not run.

- **Bout 2 was made easier, not bout 3 harder.** At +4, and at +4 with bout
  4 at +6, too few runs reach the Final (34.4% and 32.9%, 35% wanted).
- **Bouts 1 and 2 are nearly even**: 0.5pp apart over 8,000 runs.

### §9.12 Re-tuned after the moves with a condition (2026-12-25)

Thirteen moves began to check their condition (doc 83 §3.18): Rollout strikes
until it misses, at 20 power a strike, Pursuit is a Counter, False Swipe
leaves 1 HP. Over half of the bank's rows fielded one of them, Rollout most
often, so the bank was rebuilt (§11.6), with §9.11's multi-hit moves in it.
On it, §9.11's gaps missed one target: `steady` won 13.8% of its runs (15% at
least wanted).

| Knob | Was | Now |
|---|---|---|
| `opponentLevelGap` | +1, 0, +3, +5, +14, +6 | **+1, 0, +3, +5, +12, +5** |

The card now reads Lv 30 against 42 in bout 5 and 36 against 41 in the Final.

**Runs**: `steady`'s win share of the bouts it played, all on the new bank.

| Gaps | Runs | 1 | 2 | 3 | 4 | 5 | F | Final reach | Champion |
|---|---|---|---|---|---|---|---|---|---|
| §9.11's | 2,000 | 68.5% | 69.5% | 64.4% | 61.0% | 43.3% | 37.4% | 36.9% | **13.8%** |
| **§9.12** | 2,000 | 68.5% | 69.5% | 64.4% | 61.0% | 52.6% | 38.7% | 39.5% | 15.3% |
| **§9.12** | 8,000 | 69.5% | 68.8% | 63.2% | 58.2% | 53.7% | 42.6% | 38.2% | 16.3% |

`COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check` passes every target
on it. `steady` nets 736 Poké a run (834 in §9.11). The oracle was not run.

- **Bout 5 and the Final both came down.** Over 8,000 runs every bout is
  harder than the one before, and the Final is the biggest step (11.1pp). At
  +11, bout 5 is as easy as bout 4 (58.0% and 58.2%).
- **Bout 2 stays at the army's level.** At +1 it is harder than bout 3, and
  `steady` wins too few runs (14.5%).
- **The check sits close to one target:** 15.3% of runs won, 15% wanted. The
  8,000 runs put it at 16.3%.
- **In the pit** Snore is the plain strike on its user's own turn, as Shell
  Trap is (nothing there strikes out of turn), and a Vital Throw hurts the
  two it brings together without moving them, as a Fling does. A fighter
  with no move worth its turn (a False Swipe on a foe at 1 HP) swings the
  regular attack.

### §9.13 Re-tuned on the bank with both moves changes (2026-12-25)

§9.12's bank (`70d3a812`) had the moves with a condition (#3623, doc 83
§3.18), and #3625 had rebuilt one of its own (`27c74958`) for the item moves,
Rapid Spin, Feint and Shadow Force (doc 83 §3.9, §3.14, §3.19). Neither had
the other's moves, so the bank was rebuilt once with both (`e5111062`,
§11.6). 96 of §9.12's 105 rows came out the same to the last digit, eight
moved by at most 4.5pp, and one of the Final's thirteen was replaced. On it,
§9.12's gaps missed one target: `steady` won 13.8% of its runs (15% at least
wanted).

| Bout | 1 | 2 | 3 | 4 | 5 | F |
|---|---|---|---|---|---|---|
| Gap, §9.12 | +1 | 0 | +3 | +5 | +12 | +5 |
| **Gap, §9.13** | +1 | 0 | +3 | +5 | +12 | **+4** |
| Army / opponent level | 12 / 13 | 16 / 16 | 20 / 23 | 25 / 30 | 30 / 42 | 36 / 40 |

**Runs**: `steady`'s win share of the bouts it played, all on the new bank.

| Gaps | Runs | 1 | 2 | 3 | 4 | 5 | F | Final reach | Champion |
|---|---|---|---|---|---|---|---|---|---|
| §9.12's | 2,000 | 68.5% | 68.3% | 62.9% | 57.3% | 54.1% | 36.1% | 38.3% | **13.8%** |
| §9.12's | 8,000 | 69.5% | 68.9% | 63.6% | 59.1% | 53.1% | 39.6% | 38.6% | 15.3% |
| +3 in the Final | 2,000 | 68.5% | 68.3% | 62.9% | 57.3% | 54.1% | 45.5% | 38.3% | 17.4% |
| **§9.13** | 2,000 | 68.5% | 68.3% | 62.9% | 57.3% | 54.1% | 39.7% | 38.3% | 15.2% |
| **§9.13** | 8,000 | 69.5% | 68.9% | 63.6% | 59.1% | 53.1% | 43.1% | 38.6% | 16.6% |

`COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check` passes every target
on it. `steady` nets 723 Poké a run (736 in §9.12). The oracle was not run.

- **Only the Final moved, by one level.** The replaced row itself accounts
  for little: `steady` won 61.8% of the old one and 54.2% of the new one, one
  row in thirteen. The bank is also where the army's species and moves come
  from (§1.6), and the swap gave eleven species it can recruit other moves in
  the Final: Drifblim lost Hex and Shadow Ball, Magnezone lost Discharge. The
  Final's other twelve rows, not a fighter changed, were won 37.3% of the
  time where it was 41.2% (6,000 runs on each bank, both at +5).
- **+4, not +3.** Both pass. +4 is the smaller change, and over 8,000 runs it
  puts the Final and the runs won back where §9.12 had them (42.6% and
  16.3%).
- **The curve holds.** Over 8,000 runs every bout is harder than the one
  before, and the Final is the biggest step (10.0pp).
- **The check still sits close to one target:** 15.2% of runs won, 15%
  wanted. The 8,000 runs put it at 16.6%.

---

## §10 Delivery: the #3120 children

**These subsections are the children's briefs.** Each child reads its scope
from its subsection and the sections named. They were revised on 2026-10-28
for the owner's answers (a)–(d), and each says which answers bind it. Sizes are
lane estimates: S is about 1–2 days, M 3–5, L 6–10.

The answers, once for all children (the v2.1 rules of 2026-10-29 bind
#3136, #3137 and #3138, and replace (c) and (d)):

- **(a)** betting only on the Final: an optional whole-purse bet, double or
  nothing, sealed with the seed, no multiplier shown (§6.2);
- **(b)** 3 hearts;
- ~~**(c)** no entry fee, prizes 50–850~~ **v2.1:** a 500 entry fee
  (placeholder), prizes 100–800 plus a 1,500 Final bonus, a daily net win
  cap of 30,000 (§5.1);
- ~~**(d)** 8 bouts~~ **v2.1:** 6 bouts, the Final included: ladder rows 1,
  3, 4, 6, 7 and 9, through `cardRows` until recalibration makes the
  ladder 6 rows (§1.1, §3.2);
- **v2.1:** ~~one random starter~~ (1 of 3 since 2026-10-30, §1.2), one
  more Pokémon after every bout, 6v6 at most, N v N (§1.1–§1.3).

| # | Child | Sections | Depends on | Size |
|---|---|---|---|---|
| 1 | **Run core** (pure) | §1, §3.2, §5, §6.2, §7, §9.1's `colosseum-run`, `-receipt`, `-army`, `-odds` rows | — | M |
| 2 | **Army picker** (UI) | §1.2–§1.3, §2.1 C2, §9.1's picker row | 1 | M |
| 3 | **Cutover** | §2.1 C1, §2.2 C3, §5.4, §6.2 B3–B6, §9 | 1, 2 | M |
| 4 | **Consumables sim** | §4.3 S4, S7 | — | S–M |
| 5 | **Consumables wiring** | §2.3, §4.1, §4.3 S5, S6, S8, §4.4 | 3, 4 | M |
| 6 | **Manual** | §10.6 | 3 | S |
| 7 | **Recalibration** | §3.3, §13 | 1, 4 | M–L |
| 8 | **e2e** | §10.8 | 3 (stacked), then 5 | S–M |

### §10.1 Run core

*The brief as written on 2026-10-28; §10.3a records what the v2.1 rules
changed in it.*

- `colosseum-army.ts`: squads, `armyMoves` (the interim lookup, §1.6),
  `armyMatchup(run, card)` (army as Red at `armyLevel`, opponent as Blue),
  and the draft, recruit and defeated-foe offers with the card exclusion
  (§7 V2).
- `colosseum-run.ts`: the v2 reducer (R1–R9a, E1–E3, the Final bet B1–B4),
  pure. A run starts free, with `purse: 0` (c). 8 bouts, with bout `k` on
  ladder row `cardRows[k]` (d). Hearts as in R8 (b).
- `colosseum-receipt.ts`: `colosseum.run.v2` (R10–R12), fail-closed parse,
  `id` and `rev` locking, offers re-derived from the seed, and
  `boutRecord.finalBet` sealed with the Final's seed.
- `colosseum-odds.ts`: `estimateOdds` and friends moved out of the book.
  The book stays importable until the cutover deletes it.
- The new `BALANCE.colosseum` keys (§13.1), `cardRows` among them. The
  removed keys stay until the cutover.
- Specs: each R and B decision; the §5.3 invariants (8 bouts at most; the
  flawless payout exact at 4,200 without the bet and 6,900 with it; bust at
  half; a lost Final bet pays 0 whatever the hearts; a Final draw is a push;
  the payout and `paid` in one transaction); offer exclusion; a reload that
  replays a sealed bout, the Final bet included.

**As built (2026-10-28).** Run core landed as new modules BESIDE v1, so
the app and the harness keep importing v1 until the cutover:
`colosseum-army.ts` (squads, offers, muster, `armyMoves`, `armyMatchup`;
`copiesCap` moved here from the offline generator, which re-exports it),
`colosseum-opponents.ts` (the card), `colosseum-army-run.ts` (the
reducer) and `colosseum-army-receipt.ts` (`colosseum.run.v2`). The
hop-in reducers now work on any bout record (`openBoutHop`,
`markBoutHopSeen`, `recordBoutHopOrder`), and v1's receipt functions wrap
them. `drawCard`'s draw is `drawDistinctRows`, shared with the v2 card.
`colosseum-odds.ts` was not part of this lane and is still to do. What
run core settled that the sections above leave open:

- **The card counts only the opponent's side** for "no species twice",
  and the offers leave out only the opponents' species. The unused side of
  a row never fights, so it neither blocks a row nor shrinks the pools.
  On the shipped bank, 0 of 3,000 cards repeat an opponent species.
- **A stored card must be its seed's deal.** `armyCard` re-deals and
  compares, so an edited card is called off like a changed bank (R12).
- **Recruit tiers replace each other** (small, then mid from bout 2, then
  giants from bout 4: `recruitTierFrom`), rather than adding up.
- **Muster places every slot a squad has room for.** The even spread is
  the default, and a short allocation is refused.
- **Spoils are 2 pieces and the stall 2 pieces** (`spoilsPieces`,
  `stallPieces`). The consumables child adds the pouch and the stacks. The
  stall's offer ignores the kit so a purchase cannot reshuffle it, and a
  duplicate unique piece is refused at the till instead.
- **The parser checks the money.** The purse is at most the prizes the
  bouts played could pay, a payout must follow from its end reason, and a
  Final bet must stake exactly the purse.
- **The hop-in knobs are unchanged.** `hopInChance` is read at the bout's
  ladder row, so the v2 bell rings as v1's does until C3's values are set
  (2026-12-23, §2.2).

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
- Placement loses its pricing (C1), and the hop-in knobs change (C3,
  `hopInPerRun` 8).
- The Final bet (§6.2 B3–B6): the placement row on the Final, its confirm,
  and the reworded `finale.*` copy. No odds anywhere on screen.
- No buy-in screen: the start panel says the run is free and offers Draft.
- Delete the book's pricing, `colosseum-kit-price.ts`,
  `colosseum-kit-power.generated.ts`, the stake helpers, the v1 reducer and
  receipt, the removed BALANCE keys and the removed i18n keys.
- Discard v1 (§9.3).
- The harness keeps compiling, with `runs` stubbed until recalibration.
- Keep `colosseum-solo` and `colosseum-reload` green: they test the seam
  this child changes, so the e2e child (8) is stacked on this branch and
  merges with it.
- `pnpm exec eslint . --no-cache` (exported types change).

**As built (2026-10-29).** The playable arena runs the army run. The
app imports nothing from v1's run, receipt, book or kit pricing any more;
those modules stay for the harness until recalibration deletes them (the
cutover ticket narrowed this lane's deletes to the UI's).

- `BoutOutcome` and the daily guard (`armyGateOpen`) live in
  `colosseum-army-run.ts`, and `COLOSSEUM_DAY_KEY`, `ColosseumDay` and
  `readColosseumDay` in `colosseum-army-receipt.ts`. v1 re-exports them.
- `ColosseumRunService` drives `colosseum.run.v2`, one `mutateProfile` and
  one `markDirty` a step. Its first write drops `colosseum.run.v1`
  (`COLOSSEUM_DISCARDED_RUN_KEY`, §9.3). A run whose card the bank in hand
  cannot replay is called off on entry (R12). The offers, the next opponent
  and the next matchup are signals over the receipt and the bank.
- The flow: the start panel (free) → the army picker (draft, beside bout
  1's opponent) → the next bout's panel (both sides scouted, the prize, the
  kit on the army, To the sand or Cash out) → the reveal and the placement
  → the bout → the result → the picker again (recruit, or Skip) → the
  muster's − and + (the even spread by default) → Spoils → the stall.
- The placement is unpriced: Start seals what stands. On the Final, with a
  purse above 0, its menu has the Final bet as a toggle (`aria-pressed`)
  behind `DialogService.confirm`. Start seals it with the seed.
- Not in this lane: the release swap for an eleventh species (an 8-bout
  run reaches 10 species at most, so the screen offers Skip alone if the
  army is ever full), the remembered formation (C2: every bout starts on
  the default line-up), and C3's hop-in knobs (set on 2026-12-23, §2.2).

### §10.3a The v2.1 rules, as built (2026-10-29)

Owner feedback of 2026-10-29 (Owner decisions, v2.1), applied to run core,
the picker and the scene before #3136, #3137 and #3138. `playerOpen` is
untouched.

- **BALANCE** (§13.1): `bouts` 6, `cardRows` [0, 2, 3, 5, 6, 8],
  `entryFee` 500, `prizes` 100–800, `teamCap` 6, `armyCap` 1–6,
  `opponentCap` 1–6, `armyLevel` [11, 16, 20, 26, 30, 36], `pits`,
  `armyStallBefore` [2, 4]. `draftOffers`, `draftPicks` and `draftMinTypes`
  are deleted.
- **`colosseum-army.ts`**: `ArmyMember` (`{ species, from, shiny? }`, one
  body) replaces `ArmySquad`; `starterFor` replaces `draftOffers`;
  `addMember` replaces `addSquad`; `recruitSquad`, the muster
  (`musterRoom`, `defaultMuster`, `applyMuster`) and the release are gone.
  `armyMatchup` fights in `armyPitFor(bout)` with `sideCap` 6.
- **`colosseum-opponents.ts`**: `cutSide` / `opponentFighters` cut each
  bank side to `opponentCapFor(bout)`, and the card's "no species twice"
  and the offer exclusion read the cut side.
- **`colosseum-army-run.ts`**: `startArmyRun(starter, fee)`; the run records
  its `fee`; a called-off card pays the purse plus the fee; the stall opens
  on `armyStallBefore`.
- **`colosseum-army-receipt.ts`**: `colosseum.run.v3`, dropping v1's and
  v2's keys on the first write. `startArmyRunReceipt(..., money)` takes the
  fee (`moneyDelta` −fee, the day's `net` −fee, refusal `fee`) and seats the
  starter, so the run opens on bout 1's placement (since 2026-10-31 it
  opens on the `starter` pick, §10.3b). The picks are `recruit`,
  `spoils` and `stall`; the recruit has no skip and no release, and the
  settle (which now takes the bank) skips it only when nothing is on offer.
  The parser holds the army to 1 to `armyCap` members, one more than bouts
  played at most, with nothing but `species`, `from` and `shiny` on one.
- **`kittedSide`** takes the matchup's `sideCap` (default `maxPerSide`, so
  v1 and the harness are unchanged).
- **Service, store, HUD, scene**: `draft`, `muster` and `draftOffer` are
  gone; the start panel names the fee, and holds the door shut with
  `start.short` when carried Poké is short; the picker is the recruit only,
  with no Skip, and shows a copies count only above one; the scene stages
  each bout in its v2.1 pit.
- **i18n** (en, es, ja): `muster.*`, `recruit.*`, `picker.offers.draft` and
  `picker.source.draft` removed; `picker.source.starter`, `start.short` and
  `refusal.fee` added; `start.lede`, `start.go`, `picker.offers.recruit` and
  `end.calledOff` reworded; the "book" lines reworded so nothing reads as a
  bookmaker.
- **Not changed**: the sim, the fingerprint (`simVersion` 432e5dc1 and its
  pinned spec stand: no probe matchup sets `sideCap`, and the sim loop is
  untouched), the bank file, the presenter, hop-in, consumables.
- **e2e** (`colosseum-solo`, `colosseum-reload`): edited to pay in rather
  than draft; not run here (an automated job cannot run Playwright), so #3138 and
  the nightly are their check.
- **Merged with child 5** (#1196, seeds and orbs in play) on 2026-10-30:
  the pouch, the Spoils pouch and the stall's stacks run on the v2.1 card
  (the stall before bouts 3 and 5, the Spoils after wins, a 6-fighter cap),
  and a saved orb's tile is checked against the bout's own pit
  (`armyPitFor`), no longer its ladder row's.

### §10.3b The starter pick, as built (2026-10-31)

The owner's 2026-10-30 starter pick (Owner decisions) on the v2.1 run:

- **`balance.config.ts`**: `starterOffers: 3`.
- **`colosseum-army.ts`**: `starterOffers(bank, runSeed, exclude)` replaces
  `starterFor`: the same pool, exclusions and stream, three distinct species
  of distinct primary types where the pool allows.
- **`colosseum-army-run.ts`**: `startArmyRun(starter | null, fee)`; null is a
  run waiting on its pick, with an empty army.
- **`colosseum-army-receipt.ts`**: the pick `starter`, first in
  `ARMY_PICKS`. `startArmyRunReceipt` takes the fee and opens the run on it
  (refused with `card` when no starter can be offered); `armyStarterOffer`
  re-derives the three; `chooseArmyStarter(r, expect, index, bank, day)`
  seats the one picked and moves on to placement. The parser allows an empty
  army only at bout 0, and only with the `starter` pick (or on a run that
  ended during it), and a `starter` pick only with an empty army and no
  settled bout.
- **Service, store, HUD, scene**: `ColosseumRunService.starterOffer` and
  `chooseStarter(index)`; the HUD action `starter(index)`; the army picker's
  `starter` mode (`picker.offers.starter`, "Pick your starter"), whose first
  card takes focus as a recruit's does. The HUD's input claim walks it with
  the arrows and the d-pad, and A or Enter picks and confirms.
- **i18n** (en, es, ja): `picker.offers.starter` added; `start.lede`
  reworded. The manual's "The run" topic says the same.
- **Harness**: every bot picks its starter by its own recruit rule
  (`speciesChoice`: random, strongest, type synergy against bout 1, or the
  oracle's private sims), so the bots' runs now start on a chosen starter.
  The tuning of §9.5 (`opponentLevelGap`) was measured with a random one.
  Measured 2026-10-31 (`pnpm sim:colosseum runs`, `steady` and `typer`, 400
  runs each, the same seeds, the random baseline being the first offer
  taken): `steady` wins bout 1 79.0% of the time with its pick against
  67.3% with a random starter (bout 2 73.5 against 66.5%, the Final 44.8
  against 48.7%), is champion in 22.5% of runs against 19.3%, and nets 876
  ± 168 Poké a run against 710 ± 162; `typer` is champion in 31.5% against
  27.8%. The opener got easier, as the owner asked ("so it doesn't feel so
  random"), and the economy moved within its error. Not retuned here: re-run
  `pnpm sim:colosseum curve` before the next retune if the opener should go
  back to ~70%. It was re-tuned on 2026-10-31: the opener, at 75.9% on the
  full run, had left §13.2's 60–75% band (§9.6).
- **Not changed**: the sim, the fingerprint, the bank, the receipt key
  (`colosseum.run.v3`: a live v2.1 receipt, army of one and no pick, still
  reads, and `playerOpen` is still off).
- **Specs**: `colosseum-army.spec` (the offers), `colosseum-army-receipt.spec`
  (start, pick, refusals, reload, forgeries), `colosseum-run.service.spec`
  (the same three after a reload, the pick kept after the next),
  `colosseum-hud-run.component.spec` (the cards, the keyboard's and the pad's
  walk, a remount), `colosseum-army-picker.component.spec` (the mode).
  e2e: `colosseum-solo` picks by pointer; `colosseum-reload` picks with one
  Enter on the focused first card and checks the starter after its mid-bout
  reload. It first walked the cards with the arrows, a page round trip a
  step (about twenty), and ran out its 90s on a loaded CI runner (run
  41155499683), so the walk stays the HUD spec's (keyboard and pad).

### §10.4 Consumables sim

`colosseum-items.ts`, `ColosseumSim.use`, the item stream, the `item`
event, the 5 × 5 square and target cap, and the tokens table in BALANCE.
**Built 2026-10-29** as `colosseum-consumables.ts` and
`ColosseumSim.useConsumable` (§4.3 S7), with the pouch and stall rolls
(`rollPouch`, `rollStallStacks`) for child 5 to wire. The battle log
already writes an `item` line; the item MOMENT (icon over the pit, the
particle) is still child 5's.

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

**As built (2026-10-29).**

- **The pouch** is `run.items` on the v2 receipt (absent is empty), at most
  `pouchSlots` (4) stacks of distinct tokens. A token already in it adds to
  its stack. A fifth kind goes in only in place of a stack, the way a full
  kit swaps a piece (`addToPouch`).
- **Supply.** The Spoils' third choice is `armySpoilsPouch`, and the stall
  sells `armyStallStacks` beside its pieces at `stallStackPrices` (80 a
  seed stack, 150 an orb) from the purse. A bought stack is recorded in
  `stallBought` as `stallPieces + i`. Both have salts of their own, so the
  piece offers deal exactly as they did.
- **A use** is `useArmyConsumable`: it is appended to `boutRecord.uses` and
  the token leaves the pouch in one save, before its turn plays. It is
  keyed by the bout's seed. It is refused (`stale`) at or before
  `inputFrontier` (`colosseum-hop-in.ts`: the last use, the last hop order,
  `hop.seen` and the record's own `seen`), and refused (`cap`) past
  `itemsPerBout` or a second time in one turn. A use before turn 1 is the
  bell's (turn 0). `isUse` reads each saved use fail-closed against the
  bout's ladder pit.
- **The watermark.** `markArmyTurnSeen` saves a turn as watched before it
  is shown. It moves the record's `seen` and, once the hop-in's bell has
  rung, `hop.seen` too. The scene writes it only while something could
  still reach back into that turn: the hop-in is open, or a use is still
  possible. Control is open from turn 1 (§2.2), so since 2026-12-23 that is
  every turn of every bout. At one boundary the use is saved
  first and the order second, so a hop order never comes before a use of
  the same turn.
- **The scene** plays every run bout live (`openLiveBout`), with the uses
  fed to the sim just before the step that resolves them (`openBout`). The
  sealed plan is only the fallback.
- **Input.** `INPUT_ACTIONS.COLOSSEUM_ITEM` is **U** and the pad's **LB**.
  The top bar's Items button names both. A press asks for the item panel at
  the next turn boundary, and a second press before then calls it off. The
  placement's "Use an item at the bell" toggle opens the panel before turn 1.
  The panel shows the pouch, then the targets, every choice a `libGameBtn`.
- **An orb is aimed by a fighter.** Its square centers on the tile of the
  fighter picked, and each card says how many bodies the square would reach
  from there. This replaces the free tile cursor S5 describes: one list of
  numbered cards, the hop-in pick's, serves keyboard, pad and pointer alike.
  The field shows the square round the card under the cursor. What is saved
  is still the tile.
- **The item moment.** The presenter gives the turn's items a beat of their
  own before the movement beat (`groupTurn`'s `items` and `itemFaints`). In
  that beat the token's icon rises over where it landed, its particle plays
  on each body it reached, and the HP, damage number, badges and any
  knock-out land on each. The log's `item` line was already there.
- **Tests.** `__pmdTestApi.colosseumGrantItems(item, count)` (dev or
  `debugHooks` only) puts tokens in the pouch between bouts. It is refused
  mid-bout, because the watermark is only written while a use is possible.
- **Not in this lane:** the e2e (`colosseum-reload` with an item use, child
  8), the manual's seeds-and-orbs topic (child 6), and the fingerprint's
  item probe (recalibration, child 7).

### §10.6 Manual

A `colosseum` entry in `WIKI_SECTIONS` (`features/wiki/wiki.content.ts`,
English-only data like every section). It is opened in game with
`JournalService.openJournal('colosseum')` from:

- Marowak's line at the arena ("How does this work?");
- a **Rules** button in the HUD's top bar.

Topics (each with the `{ title, paragraphs, note?, difference? }` shape):

1. The run (v2.1): the entry fee, ~~the one random starter~~ the pick of
   1 of 3 starters (2026-10-30), the 6 bouts, 3 hearts, the Final and its optional double-or-nothing bet.
2. Building your team: one new Pokémon after every bout (a defeated foe
   after a win, 1 of 3 offers either way), one of each species, 6 at most,
   levels and moves.
3. Formation and taking control, naming the real keys and pad buttons
   from the bindings.
4. Seeds and orbs: the token table, the cap, the bell.
5. Kit pieces: the template tables.
6. The entry fee, prizes, cashing out, half the purse on running out of
   hearts, the Final bet, and the daily limit (30,000 net), with every number
   interpolated from `BALANCE` (as the fishing section does). No odds or
   multiplier: the bet is written as Poké amounts.

`sources` lists the files. A spec asserts that the section exists and that
the HUD button calls `openJournal('colosseum')`.

**As built (2026-10-30).**

- The section is `colosseum` in `WIKI_SECTIONS`, after the dojo, public at
  `/wiki#colosseum`. Seven topics: the run, the card (a derived bout table:
  army, opponent, levels, pit, the prize; the hop-in bell's chance too until
  2026-12-23),
  building the army, placing it, watching and taking control, kit pieces
  (a table over `KIT_TEMPLATES`), seeds and orbs (a table over
  `CONSUMABLE_IDS`), and prizes with the Final bet and the daily limit (a
  table of the run's ends). Keys come from `DEFAULT_INPUT_BINDINGS`. While
  `playerOpen` is off, a note says the arena is not open yet.
- The HUD's button is **How to play** (`story.colosseum.howTo`), after Log
  in the top bar, every stage. It opens `JournalService.openJournal('colosseum')`.
  The dialog opens after the HUD's `claimInput`, so it drives the pad, the
  arrows and B until it closes, and CDK's Escape is prevented, so the
  arena's Escape-to-leave never sees it. A bout playing is paused while the
  manual is open and stays paused after (the PAUSED card's Resume does not
  take focus from under the dialog). Focus returns to the button.
- Marowak's line (2026-12-14, #6468): the start step of the phase panel
  (`colosseum-phase-panel.component.ts`), under the entry fee, carries
  Marowak's greeting (`story.colosseum.start.marowak`) and a **How does
  this work?** button (`story.colosseum.start.howTo`). It shows on every
  start step, a player who cannot pay the fee or has hit the day's cap
  included, and nowhere else: once a run is under way the top bar's How to
  play is the way in. It opens the same manual through the HUD's
  `openHowTo`, so one Journal is up at a time whichever button asked, and
  focus returns to the button that opened it. Reading it pays nothing and
  starts nothing.
- The section opens on **In short** (2026-12-24, polish finding 11): six
  bullets, at most 90 words, on the fee, the starter, the bouts, the new
  Pokémon after each, the hearts, cashing out or the Final, and Take control.
  Everything else stays below it.
- Specs: `wiki.content.spec.ts` (Marowak's Colosseum manual),
  `colosseum-hud-how-to.component.spec.ts`, and Marowak's line in
  `colosseum-hud-run.component.spec.ts`.

### §10.7 Recalibration

- The army bots (§13.2), the Final bet included (the bots take it by their
  rule).
- **The 6-row ladder** (v2.1): keep rows 1, 3, 4, 6, 7 and 9 in `ladder` and
  the per-bout arrays, delete `cardRows` (§3.3).
- The v2 bank (opponent sides of at most 6, N v N by `opponentCap`, sized
  against reference armies at the 6 bands of §3.3, in the v2.1 `pits`, the
  `movesets` table, `format: 2`), and the item probe in the fingerprint, in
  one PR (§11.6). `cutSide` is deleted with it.
- **The money** (v2.1): `entryFee` (500 is a placeholder) and `prizes`
  against the army bots, so a flawless `steady` run is worth playing and the
  shortest loop still loses.
- Whether Call for Backup and the Rescue Team stay in the v2 offers, now
  that they stop at 6 (§4.2).
- `runs --check` against the §13.2 targets.
- `armyMoves` switches to the table.
- §13's results are filled in this doc, as v1 §9.2 recorded its results.

**As built (2026-10-30).** The measured tables and the decisions are §9.4.

- **Deleted**: v1's `colosseum-run.ts`, `colosseum-receipt.ts`,
  `colosseum-book.ts`, `colosseum-kit-price.ts`,
  `colosseum-kit-power.generated.ts` and their specs, v1's hop-in receipt
  wrappers, the generator's honest-price filter, and every `BALANCE` knob
  only they read (§13.1). `estimateOdds`, `favouriteShare` and
  `ColosseumOdds` live in `colosseum-odds.ts`. The hop-in and kit specs
  that drove v1's receipt now drive the bout record and the army receipt.
- **The harness** (§13.2): the army bots play `runs` through the receipt,
  `items` is a report, `curve` is new, and `formations` is gone.
- **Tuned**: `armyLevel`, the new `opponentLevelShift`, `entryFee` 300,
  `blastSeedPct` 35, `healSeedPct` 40, `swarmFrom` 2. The wiki's card table
  shows the shifted opponent levels.
- **Not done, by decision**: the v2 bank, the 6-row ladder and the
  fingerprint's item probe (§9.4), and `armyMoves` from a table (it still
  reads the bank's rows). `simVersion` stayed `432e5dc1` (#3268 moved it
  to `c756b77b`, §11.6).

### §10.8 e2e

`colosseum-solo.spec.ts` stays the **@smoke** journey:

- the gate;
- start the run (v2.1: carried Poké drops by exactly the entry fee; since
  2026-10-31 the run opens on the starter pick, and the card clicked is the
  army);
- Start a bout, and press 3×;
- win or lose to the result;
- the new Pokémon (no skip);
- cash out;
- assert carried Poké rose by exactly the receipt's payout;
- leave.

The K, L and J panels and the 3D toggle checks stay. `colosseum-reload.spec.ts`
covers a reload mid-bout with a hop order **and an item use** saved, which
replays and settles once.

Hearts, bust and the Final are **unit** specs (the reducer), not browser
journeys (the app's "a browser test has to need a browser" rule). No new e2e
file. An automated job cannot run Playwright, so the lane states that, and the
nightly is the check.

### §10.9 Launch (2026-11-04)

**Owner** (2026-10-27): *"For the colosseum, after making these changes, you
can make it public."* On 2026-11-04, with #3120 done, the owner approved it,
and `BALANCE.colosseum.playerOpen` is `true`.

The way in from a normal save, unchanged by the launch:

- **Hitmonchan and the arena building** stand on the Guild Grounds' east lawn
  for every player (`GuildGroundsScene.districtStations`,
  `createColosseumBuilding`). The building's painting loads with the district
  now, not only for `?dev`.
- **The dojo's Gate decides who enters.** `openColosseum` reads the `dojo`
  town feature (`FeatureGateService.isRemembered('dojo')`: Act 1 complete, or
  Silver rank). Before that, Marowak blocks the arch (`story.colosseum.gate.closed`)
  and Hitmonchan's station stands forgotten (`stationForgotten`), like the dojo's door.
- The manual's "not opened to players yet" note drops by itself
  (`wiki.content.ts` reads the switch).

`ColosseumGateService` and `__pmdTestApi.colosseumGate` stay: turning the
switch off again hides the gate and the building from players, while `?dev`
admins and the e2e suite still see them.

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

- enemy damage tuning (`enemyDamageScalarByLevel`, ×0.9 to ×1.5 by level, ranged ×0.85);
- the 340/256 non-team divisor in `calculatePMDDamage`;
- the enemy BP cap;
- fog for the AI only.

A bout on it would be rigged.

### §11.2 `ColosseumSim`

A pure, synchronous loop (`features/colosseum/lib/colosseum-sim.ts`).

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
- **Focus Sash is checked per hit** (#3268). An area move resolves its
  targets one at a time (doc 07 §3.5), and the sim holds the sash in the
  resolver's `endTargetHit` hook. The body that hit would knock out keeps
  1 HP at that hit, so the strike's next hit (the next target, or a
  multi-hit's next strike) meets a standing body. Struggle and the moves the
  resolver branches by name have one hit each, and are checked after the
  strike. The held hit's `dmg` in the log is what it took, down to 1 HP.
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

**Hit order.** An area move's `hits` are in the resolver's target order
(nearest first, ties clockwise from the facing, doc 07 §3.5; #3268), and
a target after the one whose reaction knocked the attacker out is not in
them, because it was never hit. A multi-hit's repeat on a target keeps
that target's place.

**Reactions, beside the log (#3268).** What each hit did back to its
attacker is a side record, `ColosseumSim.reactions`, read with the
`step()` that returned the events: by the strike's index in the turn's
log, then the hit's index in its `hits`, a `ColosseumReaction` with the
attacker's HP once the hit settled (when it moved), the statuses it
caught, its stage changes, and the defender's ability when one fired
(Rough Skin, Liquid Ooze, Static, Flame Body, Effect Spore and the other
on-hit abilities of `resolveDefenderOnHit`). The sim reads the attacker
around each target through the resolver's per-target hooks
(`beginTargetHit` / `endTargetHit`) and hears the ability from the
resolver's own `dungeon.log.ability.*` line, so it changes no combat and
no draw. It is NOT in `ColosseumEvent`: the fingerprint (§11.6) hashes the
log alone, so recording it moved neither `simVersion` nor the bank. A
change no hit accounts for (a cost after the last target, Explosion, a
strike outside the per-target loop such as Struggle) is still the
strike's leftover, `strike.self`.

### §11.4 Presentation and scale

*Since the v2.1 rules a run is 6v6 at most; the 30v30 numbers below are the
exhibitions' and the presenter's own budget, kept.*

**The presenter** (`features/colosseum/scenes/colosseum-presenter.ts`) plays a
log that is fully simulated before its first frame:

- **Fighters** are PMD sprites (`PokemonSpriteManager`, `PMDAnimationDriver`).
- Every strike runs on the dungeon's `AttackTimeline`, with VFX and sound at
  the hit frame (`emitMoveVfx`, `emitStrikeSfx`).
- Each outcome lands at `outcomeDelayMs`, and HP is the sim's own value
  (`annotateTurn`).
- **An area move plays its targets one at a time** (#3268), in the hit
  order above: hit j lands at `outcomeDelayMs` (its own flight) plus
  `aoeHitStaggerMs(j)`, scaled by `1 / animScale`, so 80, 53 and 40 ms
  apart at 1×, 2× and 3× (`hitStaggerMs`, `colosseum-waves.ts`). Its
  number, flash, status badges, HP bar and the faint after the flash
  follow it, and so does its log line (the per-hit cue,
  `onShown(strike, j)`). The ETA (`turnDurationMs`) adds each wave's
  longest stagger. The 3D view draws from the presenter's shown state, so
  it follows with nothing of its own.
- **The attacker's reactions land with the hit that caused them**
  (`ShownHit.selfHp` / `selfDmg` / `selfHealed` / `selfStatus` /
  `selfStages` / `selfAbility`, from the side record): its bar, its own
  number and flash, the badge it caught, and its fall right there when a
  Rough Skin or Liquid Ooze knocked it out. The log writes them after that
  hit's line, on its moment: `hurtBy` ("hurt by Carvanha's Rough Skin: 2
  damage"), `statusBy` ("affected by Pikachu's Static"), `recoil` (HP
  lost with no ability named), and `healed` for a drain. `strike.self`,
  the leftover, lands at the hit frame as before, or after the last hit
  when the hits carry the attacker's own changes (it is the later value).
  The turn's end still reconciles every bar and badge row with the sim
  (`turn.hp`, `turn.st`).
- Numbers, `playHitBlink`, status badges (`StatusBadgeRig`) and faints play
  as in a dungeon.
- The scoreboard redraws when a hit lands, at most every 80 ms.

| Speed | Move beat | Strike wave |
|---|---|---|
| **1× (solo default)** | 540 ms | 800 ms |
| 2× | 270 ms | 400 ms |
| 3× | 180 ms | 270 ms |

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
- **Damage numbers.** A pool of 24 readable texts, one number per hit as
  that hit lands (an area move lands one on each body it reached). A body
  hit again within `numberMergeMs` (250 ms) adds to its live number and
  pops it again instead of drawing a second one on top; older numbers
  stack. The look is the dungeon's (`damage-number.ts`): its own 18 CSS px
  floor (24 from 2026-10-30 to 2026-11-01; on a DPR 1 screen both draw 32
  CSS px, the raster's step), a heavy outline and drop shadow, a pop-in,
  then a float and fade, 1.3× on a crit (owner 2026-10-30, "bigger floating
  over pokemon who get hit"; 2026-11-01, "a little smaller … just not as
  hard to see as before"). Until then a bout of 20+ bodies silently dropped
  any non-crit hit under 5% of max HP.
- **HP bars.** One shared `Graphics`, and bars are shown only below max HP.
- **Camera.** It fits the active pit plus the first crowd tier, at 3× /
  2× / 1.5×.
- **Degrade tiers.** High, Medium (p50 > 20 ms) and Low (p50 > 28 ms at
  Medium), stepping down only, never up, during a bout. A settings toggle
  forces a tier, and reduced motion implies at least Medium. Medium halves
  the VFX cap and keeps every number; Low plays type bursts only and keeps
  the player's own side's numbers plus crits and KOs (it was KOs and crits
  only, which hid every hit on the player's team).
- **Area moves** (every `special`: Powder Snow, Earthquake, Discharge, Rock
  Slide…) cast once on the attacker and play their particle on every body
  they reached (`emitMoveVfx`, the dungeon's too). They used to play one
  copy per target stacked on the attacker, so a room-wide hit showed
  nothing where it landed.

The bout itself never shrinks per device.

**As built: pause, and a log that keeps pace (2026-10-27).** The owner
asked to "be able to pause combat", and saw the battle log "not updating
all that quickly in real time": a turn's lines landed when the turn ended.
Both live in the presenter and the log panel, which v2 keeps (§9.2).

- **Pause** is the top bar's Pause button (`aria-pressed`), P or START
  (`COLOSSEUM_PAUSE`), or Escape with nothing to close; the scene also
  pauses when the tab is hidden, so the bout waits for the player's
  return. The result is the sim's already, so a pause only holds the
  screen: each turn and wave waits at the presenter's gate
  (`PlaybackGate`), the attack timeline runs on a playback clock that
  skips paused time, and what is in flight (timers, tweens, sprite
  animations, the crowd, the 3D view's clock) freezes on its frame
  (`freezeSceneClock`, `colosseum-pause.ts`). The log, the kit, control
  (H) and the hop-in pick all still work while paused; a PAUSED card with
  Resume sits over the field. Multiplayer (§8) decides whether a pause
  there is local or the coordinator's.
- **The log** writes each line with the moment it lands
  (`LogWriter.turnCued`: a target's hit, a strike's hit frame, a faint, a
  tick; a heal, a kit effect or the end lands with the line before it),
  and `LogPacer` lets it out when the presenter shows that moment
  (`PlayHooks.onShown`), so lines keep pace at 1×, 2× and 3× and hold
  while paused. In the panel a new line rises in with a brief gold wash
  (still under reduced motion, the newest marked instead); scrolled up,
  a button counts the lines below and jumps to them; a screen reader hears
  them through the CDK's polite region, at most once per
  `logAnnounceMs`, the latest `logAnnounceLines` and a count of the rest.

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
  (`mixSeed(seed, 0x4b0b)`). The battle's draws never see it. It rings before
  turn 1 of every bout (§2.2), and nothing on screen mentions it. When its turn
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

- It is `ff55c1c2` today (2026-12-24). A 2-tile move (`front-2`) aimed at a
  foe passes its user's own side again and hits the foe behind, unless the
  user is confused; longer lines still stop at the first body. That moved it
  from `c6614ebc`, and the token hash in `colosseum-consumables.spec.ts` to
  `026a5bbc`. The bank was regenerated with `pnpm sim:colosseum bank --shards
  4`: "simVersion ff55c1c2: 110 rows, 86608 sims, 329 candidates"; exhibition
  cards 98.5% repeat-free (never more than one repeat), army cards 100%.
  `bank.vc6614ebc.json` is gone; a live army run whose card no longer re-deals
  the same is called off on its next entry, as below. The opponents' levels
  were tuned again on it (§9.10). On 2026-12-25 moves that always strike two
  or three times stopped counting every strike twice or three times over (doc
  83 §3.1). The probe fields none of them, so `simVersion` did not move, but
  23 of the bank's 110 rows had a fighter with one (Double Hit and Double Kick
  mostly). It was rebuilt under the same name with `--shards 3`: 110 rows,
  85872 sims, 326 candidates; exhibition cards 98.2% repeat-free (never more
  than one repeat), army cards 100%. The levels were tuned again on it
  (§9.11). Later that day thirteen moves began to check their condition (doc
  83 §3.18). The probe fields none of those either, and the bank was rebuilt
  once more with `--shards 4`: 105 rows, 80192 sims, 329 candidates;
  exhibition cards 99.5% repeat-free (never more than one repeat), army cards
  100%, about an hour. The levels were tuned again on it (§9.12). It lacked
  the eight moves of doc 83 §3.9, §3.14 and §3.19 (Rapid Spin, Feint, Knock
  Off and the rest), built the same day on another branch, so it was rebuilt
  with both, `--shards 4`, still under the same name: 105 rows, 80592 sims,
  330 candidates; exhibition cards 99.8% repeat-free (never more than one
  repeat), army cards 100%, 56 minutes. The levels were tuned again on it
  (§9.13).
  That day Rough Skin and Iron Barbs took Static's rule: a physical hit
  only, contact or ranged. The probe has no holder, so `simVersion` did not
  move, but six of the 110 rows of the bank before these rebuilds have a Carvanha or Sharpedo facing
  special moves. Played under both rules on the same seeds, red's share went
  from 69% to 80% in `4-typeClash-ebb74acd` (90 bouts), 56% to 67% in
  `5-typeClash-7e654668` (110), 36% to 41% in `4-typeClash-d17872e1` (140),
  21% to 18% in `2-typeClash-94f198cb` (390) and 64% to 63% in
  `6-typeClash-52da7b6e` (70), and did not move in `7-typeClash-bbed3565`
  (80). The bank was not rebuilt for it; see Open items.
- It was `c6614ebc` before that (2026-12-21). Two changes share it. Static, Poison
  Point and Flame Body answer a physical hit only, on every body (owner
  2026-12-21, option B on #7240): a special move never sets them off, at any
  range, and draws nothing from the stream. Outrage, Thrash, Petal Dance and
  Raging Fury strike several weaker times (doc 83 §3.1, #7188). The token
  hash in `colosseum-consumables.spec.ts` moved with it, to `2da8e9ab`. The
  bank was regenerated once for both. On 2026-12-24 the owner's 40 move
  ranges (`CHOSEN_MOVE_RANGES`) changed how some of the bank's fighters play.
  The probe fields none of those moves, so `simVersion` did not move, but the
  bank was rebuilt under the same name with `pnpm sim:colosseum bank --shards
  4`: 115 rows, 87264 sims, 322 candidates; exhibition cards 99.8%
  repeat-free (never more than one repeat), army cards 100%. A live army run
  whose card no longer re-deals the same is called off on its next entry, as
  below. The levels were tuned again on it (§9.8). Later the same day room
  moves stopped missing the tiles past the nearest 100 (doc 07 §3.5). The
  probe's fingerprint did not move for that either, but the bank's fights
  did, so it was rebuilt under the same name with `--shards 3`: 106 rows,
  80960 sims, 341 candidates; exhibition cards 99.9% repeat-free (never more
  than one repeat), army cards 100%. The levels were tuned again on it
  (§9.9).
- It was `3c417a39` before that (2026-12-21): a reinforcement copies the
  highest base stats among fighters of the top level (#7349).
- It was `9cee13ff` before that (2026-12-20). Doc 83's move riders (#7114:
  Glaive Rush's Wide Open, Rage Fist's count, Smack Down's grounding, Core
  Enforcer, Alluring Voice and Burning Jealousy, the stat riders of Clear
  Smog, Fell Stinger and Spectral Thief) moved it from `0dc84b44`. The bank
  was regenerated with `pnpm sim:colosseum bank --shards 3`: "simVersion
  9cee13ff: 115 rows, 89344 sims, 327 candidates"; exhibition cards 99.7%
  repeat-free (never more than one repeat), army cards 100%.
  `bank.v0dc84b44.json` is gone; a live army run whose card no longer
  re-deals the same is called off on its next entry, as below. §9.5's curve
  was not re-measured on it.
- It was `0dc84b44` before that (2026-12-20). A non-piercing line and a 2-tile
  move (front-1, front-2, front-10, front-endlessly) now stop at the first
  body in the way, as in Explorers of Sky: they hit that body only if it is
  a valid target, so a teammate standing in front of a foe shields it and
  the move hits nothing. That moved it from `1d763771`. The bank was
  regenerated with `pnpm sim:colosseum bank --shards 3`: "simVersion
  0dc84b44: 116 rows, 90032 sims, 328 candidates"; exhibition cards 99.5%
  repeat-free (never more than one repeat), army cards 100%. The branch
  was then rebased over 26 later merges on `main`, and the fingerprint
  stayed `0dc84b44`, so the bank stands. `bank.v1d763771.json` is gone; a
  live army run whose card no longer re-deals the same is called off on its
  next entry, as below. §9.5's curve was not re-measured on it.
- It was `1d763771` before that (2026-12-14). No type grants an immunity (owner
  2026-12-10, epic #84) and moved it from `22a6528e`: Ghost into a Normal
  type and Electric into a Ground type are half damage ("It had little
  effect") where they did nothing, Levitate turns a Ground move away (it
  took 1 where the calc gave 0), and Erratic Player leaves a near-neutral
  composite (×0.98, a weakness and a resistance) at ×1. A one-hit KO still
  fails on a main-series immune matchup, as in EoS. The bank was
  regenerated with `pnpm sim:colosseum bank --shards 3` on top of the
  same day's merges (the army run without Giant's Belt, #2811, and the
  holder immunities, #2855; neither moves the probe): "simVersion
  1d763771: 117 rows, 89920 sims, 320 candidates"; exhibition cards 99.9%
  repeat-free, army cards 100%, about 62 minutes on three shards. And
  `bank.v22a6528e.json` is gone. §9.5's curve was not re-measured on it.
  - The same file was regenerated on 2026-12-15 with modern moves (#6785
    part 4): `fighterMovePool` reads the last eight implemented moves of a
    species' newest level-up list (`levelUpLearnset`, `defaultMovesetFrom`)
    where it read the Explorers of Sky table, with no fallback. The
    fingerprint's probe plays fixed literal movesets, so `simVersion` did not
    move. `pnpm sim:colosseum bank --shards 3`: "simVersion 1d763771: 115
    rows, 90896 sims, 331 candidates"; exhibition cards 92.2% repeat-free
    (never more than one repeat), army cards 100%, about 67 minutes on three
    shards. `calibrate` was not run: §13.2 no longer checks it. The army
    run's moves come off these rows (§1.6), so they changed too.
  - A run in progress does not survive it. `armyCard` re-deals the card
    from the run seed and compares row ids, and on 2,000 run seeds not one
    dealt the same card on the new rows as on the old. So every live army
    run is called off on its next entry (`callOffArmyRun`), which pays back
    the purse and the entry fee. None plays on with changed rows.
- It was `22a6528e` before that (2026-12-09). Today's dungeon combat merges moved
  it from `52ff64a9`: strike accuracy and weather rules split into their own
  files (#2529), Meloetta's Relic Song forme switch (#2535, #2595) and the
  Explorers of Sky wild move draw (#2554). The bank was regenerated with
  `pnpm sim:colosseum bank --shards 8` ("simVersion 22a6528e: 119 rows,
  90432 sims, 318 candidates"; exhibition cards 99.5% repeat-free, army
  cards 100%), and `bank.v52ff64a9.json` is gone. §9.5's curve was not
  re-measured on it.
- It was `52ff64a9` before that. Damage reads each body's actual stats (owner
  2026-12-07, doc 01 rows 2, 3 and 13) and moved it from `8355b65e`: the
  calc rolls with the fighters' own Attack, Defense, Sp. Atk and Sp. Def
  (IV 15, as `createEntityStats` builds them) where it rebuilt both sides at
  IV 31, and a kit piece raises those stats where it was a ratio
  (`combatBonuses`) over the calc's own. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 3` ("simVersion 52ff64a9: 118 rows,
  88592 sims, 315 candidates"; exhibition cards 99.7% repeat-free, army
  cards 100%, about 57 minutes on three shards), and `bank.v8355b65e.json`
  is gone. §9.5's curve was not re-measured on it.
- It was `8355b65e` before that. Stat stages on Explorers of Sky's offensive table
  and Huge Power as EoS's roll (2026-12-07, #5821, doc 01 row 12) moved it
  from `f69027f0`: an Attack stage is EoS's offensive table (+10 ×1.85, was
  ×2.25), a Defense stage the same table read from the other end (−10 lets a
  hit through at ×1.85, was ×4; +10 halves it), and Huge Power and Pure Power
  are ×1.5 on a third of physical hits instead of ×2 on every one. The bank
  was regenerated with `pnpm sim:colosseum bank --shards 3` ("simVersion
  8355b65e: 118 rows, 88064 sims, 321 candidates"; exhibition cards 99.6%
  repeat-free, army cards 100%, 49 minutes on three shards), and
  `bank.vf69027f0.json` is gone. §9.5's curve was not re-measured on it.
- It was `f69027f0` before that. Explorers of Sky's type immunities (2026-12-06,
  #5647, owner's Option A) moved it from `ecd95fd8`: a Normal or Fighting
  move into a Ghost is half damage ("It had little effect") where it did
  nothing, every other main-series immunity but Ghost on Normal and
  Electric on Ground is real half damage where it did 1, and the fixed
  family (Seismic Toss, Night Shade, Sonic Boom …) reads no type at all.
  The probe's Karate Chop into its Gastly reads it. The
  bank was regenerated with `pnpm sim:colosseum bank --shards 3`
  ("simVersion f69027f0: 114 rows, 85024 sims, 318 candidates"; exhibition
  cards 99.3% repeat-free, army cards 100%), and `bank.vecd95fd8.json` is
  gone. Its cards are cleaner: 99.0% of 2000 runs repeat no species
  (`CARD_CLEAN_SHARE` back to 0.97). §9.5's curve was not re-measured on it.
- It was `ecd95fd8` before that. A move's own critical-hit ratio counting in the
  crit roll (2026-12-06, doc 83's critical-hit rows) moved it from
  `bf060ee5`: a move whose dex `critRatio` is above 1 (Slash, Karate Chop,
  Night Slash, Razor Leaf, Stone Edge …) crits at `BALANCE.highCritRate`
  (30%, Explorers' number) instead of 12%, and Wicked Blow and Surging
  Strikes always crit; still one draw a strike. The probe's Karate Chop and
  Mega Charizard X's Slash read it. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 3` ("simVersion ecd95fd8: 109 rows, 81824 sims, 341 candidates"; exhibition cards 95.9% repeat-free, army cards 100%), and
  `bank.vbf060ee5.json` is gone. Its cards repeat a little more: 95.6% of
  2000 runs repeat no species (`CARD_CLEAN_SHARE` 0.95). §9.5's curve was not re-measured on it.
  (This branch had first regenerated it as `5782f71e` over `e88997e1`,
  before the range, trapping, ability and charge tickets landed beside it.)
- It was `bf060ee5` before that. The charge, recharge and Set Damage rules held to
  Explorers of Sky (2026-12-06, #5461, doc 83 §3.8 and §3.17) moved it from
  `25b14937`: a body on the charge turn of Fly, Dig, Dive, Bounce or Shadow
  Force is out of reach of every move but the ones that name its place (and
  Gust, Earthquake and Surf double on it), a Hyper Beam's recharge now costs
  the turn it promised instead of being ticked away first, Focus Punch
  charges, and Future Sight and Doom Desire give their user Set Damage (every
  hit lands for 30) where they did nothing. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 3` ("simVersion bf060ee5: 113 rows, 84944
  sims, 337 candidates"), and `bank.v25b14937.json` is gone. Its cards are
  cleaner: 99.05% of 2000 runs repeat no species (`CARD_CLEAN_SHARE` back to
  0.97). §9.5's curve was not re-measured on it. (This branch had first
  regenerated it as `c0f4134f` over `63262338`, before the status, range,
  trapping and ability tickets landed beside it.)
- It was `25b14937` before that. A Pokémon taking BOTH of its abilities at once
  (Explorers of Sky's rule, 2026-12-06, the player-reported ability ticket)
  moved it from `c601aba1`: a Rattata is Run Away and Guts, a Machop Guts
  and No Guard. Two damage fixes ride with it. The type swap that makes the
  regular attack typeless (and lets Scrappy, or an Exposed Ghost, take
  Normal and Fighting moves) now reaches the calc, which clones its Pokemon
  from the species record, so the regular attack no longer deals 1 to a
  Ghost or half to a Rock type. And Iron Fist, Reckless, Sniper and Dry Skin
  take EoS's numbers. The bank was regenerated with `pnpm sim:colosseum bank
  --shards 3` ("simVersion 25b14937: 110 rows, 84848 sims, 323 candidates"),
  and `bank.vc601aba1.json` is gone. §9.5's curve was not re-measured on it.
  (This branch had first regenerated it as `9a3d14d0` over `63262338`,
  then as `a29043dd` over `fd8bd16f`, before the trapping ticket landed
  beside it.)
- It was `c601aba1` before that. The trapping moves taking Explorers of Sky's
  own holds (2026-12-05, doc 83 §3.9 and §5.1) moved it from `fd8bd16f`:
  Bind, Clamp, Fire Spin, Whirlpool, Sand Tomb and Magma Storm constrict
  on 10% of hits where they held on every one, a constriction lasts 3 to 5
  turns, and a freed body cannot be held again until it has had a turn. The
  bank was regenerated with `pnpm sim:colosseum bank --shards 3` ("simVersion c601aba1: 111 rows, 88272 sims, 313 candidates"),
  and `bank.vfd8bd16f.json` is gone. §9.5's curve was not re-measured on it.
  (This branch had first regenerated it as `fcc773d0` over `0918954e`, then
  as `0f9e3d76` over `63262338`, before the range, status, counter and
  protection tickets landed beside it. The counter and protection tickets
  had not moved it on their own.)
- It was `fd8bd16f` before that. Every Explorers of Sky move taking its Explorers
  range (2026-12-05, the range and field ticket under #5461) moved it from
  `e88997e1`: Leer, Tail Whip, Cotton Spore and Poison Gas are aimed at the
  foe in front instead of the room, Psychic, Thunder and Giga Drain strike in
  front instead of down a line, Rock Slide no longer hits the whole room,
  Thunder Wave, Toxic, Will-O-Wisp and Confuse Ray lost their ten-tile reach,
  and the 58 EoS moves the classifier let cut corners no longer do. The bank
  was regenerated with `pnpm sim:colosseum bank --shards 3` ("simVersion fd8bd16f: 113 rows, 88064 sims, 307 candidates"),
  and `bank.ve88997e1.json` is gone. §9.5's curve was not re-measured on it.
  (This branch had first regenerated it as `72282a6f` over `43879917`, then
  as `dbedbb25` over `63262338`, before the stat-move counts, the
  fixed-damage rules and the status ticket landed beside it.)
- It was `e88997e1` before that. The status moves and side effects taking
  Explorers of Sky's numbers (2026-12-05, #5461's status ticket) moved it
  from `63262338`: a status move rolls its EoS accuracy (Thunder Wave 65,
  Spore 88), a damaging move its EoS status chance (Thunderbolt 15,
  Body Slam 15), a gen-5-onward move is held to a 30% turn-costing status,
  confusion lasts 7 to 12 turns and freeze 1 to 3, a body that wakes or
  sheds a paralysis takes a turn before it can get it back, and a paralysis
  never skips two turns running. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 2` ("simVersion e88997e1: 113 rows, 85936 sims, 340 candidates"), and
  `bank.v63262338.json` is gone. §9.5's curve was not re-measured on it.
  (This branch had first regenerated it as `32f22a77` over `43879917`,
  before the stat-move counts and the fixed-damage rules landed beside it.)
- It was `63262338` before that. The fixed, one-hit KO and HP-based damage rules
  held to Explorers of Sky (2026-12-05, #5461, doc 83 §3.2 to §3.4) moved it
  from `0918954e`: Flail, Reversal, Crush Grip, Wring Out, Low Kick, Grass
  Knot, Gyro Ball, Trump Card and Punishment multiply calc-scale power
  instead of an EoS power bar (they dealt 1 to 3), Eruption and Water Spout
  take EoS's falloff, Psywave takes type matchup and STAB, Super Fang fails
  on 1 HP, and a one-hit KO has no effect on a higher level. The bank was
  regenerated with `pnpm sim:colosseum bank --shards 3` ("simVersion 63262338: 108 rows, 79648 sims, 346 candidates"), and
  `bank.v0918954e.json` is gone. §9.5's curve was not re-measured on it.
  (This branch had first regenerated it as `94e40244` over `43879917`,
  before the stat-move counts landed beside it.)
- It was `0918954e` before that. Stat moves taking Explorers of Sky's own stage
  counts (2026-12-05, doc 83 §3.10 and §4.9) moved it from `43879917`: a
  Swords Dance is +2 steps where it was +4, a Growl or Leer −1 where it was
  −2, and a move EoS never had is one step a mainline stage under a cap, so
  every stat move in a bout does half what it did. The bank was regenerated
  with `pnpm sim:colosseum bank --shards 3` ("simVersion 0918954e: 105 rows,
  78944 sims, 345 candidates"), and `bank.v43879917.json` is gone. §9.5's
  curve was not re-measured on it.
- It was `43879917` before that. The poisons ticking at Explorers of Sky's rates
  (2026-12-04, #5509) moved it from `4c24a7e6`: poison is 2 HP at the end
  of the next turn and every 20 after, bad poison 6 HP the same way every 5
  (it was 1 and 2 HP every 2 turns), so a poisoned fighter loses a
  different amount on different turns. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 3` ("simVersion 43879917: 111 rows,
  84608 sims, 339 candidates"), and `bank.v4c24a7e6.json` is gone. §9.5's
  curve was not re-measured on it.
- It was `4c24a7e6` before that. Damage reading stat stages off the EoS table
  (2026-12-03) moved it from `d2420d4e`: a stage used to reach damage as a
  mainline boost (+10 was ×4), and is now `stageToMultiplier`'s factor (+10
  is ×2.25, −10 ×0.25), so every Growl, Tail Whip, Screech and Swords Dance
  in a bout hits for less. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 3` ("simVersion 4c24a7e6: 112 rows,
  84576 sims, 328 candidates"), and `bank.vd2420d4e.json` is gone. §9.5's
  curve was not re-measured on it.
- It was `d2420d4e` before that. Dungeon moves 2/2 (2026-11-18) moved it from
  `4caea36c`: the foe, link and floor-wide status moves (Destiny Bond,
  Haze, the stage swaps, the move callers and the rest) are performed now,
  so they reach fighters' movesets. The bank was regenerated with
  `pnpm sim:colosseum bank --shards 3` ("simVersion d2420d4e: 109 rows,
  82800 sims, 338 candidates"), and `bank.v4caea36c.json` is gone. §9.5's
  curve was not re-measured on it.
- It was `4caea36c` before that. Dungeon moves 1/2 (2026-11-18) moved it from
  `c756b77b`: Focus Energy, Endure and the other self and team status moves
  do something now, and the probe's Machop carries Focus Energy. The bank
  was regenerated with `pnpm sim:colosseum bank --shards 3` ("simVersion
  4caea36c: 109 rows, 82112 sims, 322 candidates"), and `bank.vc756b77b.json`
  is gone. §9.5's curve was not re-measured on it.
- It was `c756b77b` before that. #3268 (2026-10-30) moved it from `432e5dc1`: an
  area move resolves its targets one at a time, in a fixed order (doc 07
  §3.5), and the Focus Sash is checked per hit (§11.2). The bank was
  regenerated in the same PR with `pnpm sim:colosseum bank --shards 3`
  ("simVersion c756b77b: 109 rows, 79456 sims, 323 candidates", 1,501 s on
  three shards; the old bank had 111 rows). Regenerated again on top of
  §9.5 (#1216), it came out byte-identical: the bank is built on the ladder
  rows, and `armyLevel` and `opponentLevelGap` act only when a run cuts a
  side.
- **What `c756b77b` did to §9.5's curve** (2026-10-31, the same commands
  and seeds; `runs` without the oracle, 2,000 runs a bot). Every
  `runs --check` target still passes but one: `steady` wins the Final in
  14.6% of runs (target 15–30%, 19.1% before). It still reaches the Final
  in 38.1% (41.9%), and nets 552 a run (747). Its bout shares went from
  70.2, 68.5, 66.2, 62.5, 58.0 and 45.5% to 69.3, 69.4, 63.7, 61.9, 47.2
  and 38.5%. `curve` (no kit) at the shipped gaps went from 60.7, 61.2,
  47.9, 45.1, 23.2 and 17.0% to 60.2, 65.2, 61.4, 49.9, 25.1 and 15.5%,
  and it suggests gaps of −3, +1, +6, +2, +11 and +5. Re-tuning
  `opponentLevelGap` for the miss belongs to the recalibration ticket, not
  to #3268. It was re-tuned on 2026-10-31, together with the starter pick's
  easier opener (§9.6).
- Any combat change that moves it fails that spec, and the fix is
  `pnpm sim:colosseum bank` in the same PR.
- v2 adds one probe case with two item uses (§4.3 S7). That lands in
  recalibration, which regenerates the bank anyway.

### §11.7 The rules a bout is fought by (2026-12-31)

A sealed bout is replayed from its seed, by a reload and by the settle, so a
combat change can end an open bout for the other side. Where `simVersion`
moves, the run is called off and paid back (R12). Two-turn moves are not in
the fingerprint's probe, so for them a bout says which rules it was sealed
under instead (`boutRecord.rules`, `colosseum-rules.ts`). Owner, 2026-12-31:
only new battles get the fix.

- **Rules 3, every bout sealed since 2027-01-01.** A strike has one type
  (doc 83 §3.20). Before, a few moves were rolled as one type and read on the
  type chart, or by an absorbing ability, as another: a Tauros breed's Raging
  Bull, Revelation Dance, Terrain Pulse, Weather Ball in snow, the
  variable-power moves under Normalize or Ion Deluge, Liquid Voice and
  Galvanize. The Tera Shard counts a breed's Raging Bull and Revelation Dance
  as the type they strike as. A move the calculator has no data for (Cut, Hold
  Back, Burn Up, V-create) has its power, where each hit dealt 1 (doc 83
  §3.21). Steel Roller, Poltergeist, Synchronoise and Sky Drop fail where
  their condition is not met, and no fighter chooses one there, where each hit
  for 1 (doc 83 §3.18). The pit has no terrain, so nobody uses Steel Roller in
  it. No row of the bank fields one, so its odds stand; 40,192 strikes by
  the old rules (628 moves) rolled the same before and after. A bout sealed by
  rules 1 or 2 keeps the 1, and both types
  (`DungeonEntity.oldMoveTypes`): 117,312 strikes (24 users, eight floors,
  every damaging move) gave the same types and the same 16 rolls before and
  after the change.
- **Rules 2, the bouts sealed before that.** Two-turn moves as in the dungeon (doc
  83 §3.8):
  - a fighter with extra speed takes no extra steps while it charges, and
    releases on its turn. Its first extra step used to spend the charge on
    nothing: at double speed a Venusaur's ten Solar Beams were ten charges
    and no hit;
  - a fighter that cannot act on its turn loses the charge;
  - a move sealed, or shut by Disable, Torment, Taunt or Terrified since it
    charged, does not go off, and the charge and the turn are spent.
- **Rules 1, a bout with no number.** It replays as it did, to the blow. 1,260
  bouts of the shipped bank (every row, six seeds, also with its two-turn
  fighters at double speed) gave the same log before and after the change.
- **An open run is not called off.** Its sealed bout plays out by its own
  rules, with its bet, its items and its orders, and the next bout it seals
  is by rules 2. A Daily Card open across the update can so hold bouts of
  both, under one card code.
- **What it changes.** Of 630 bouts of the shipped bank (every row, six
  seeds), 27 play out differently and 3 change winner.
- **The bank** says the rules its odds were measured by (`rules`), and
  `colosseum-bank.spec.ts` holds that to today's. `pnpm sim:colosseum odds`
  measured the 28 rows with a two-turn move again, each on the seed it was
  built from: 19 moved, all inside their bands. The two that moved most,
  `4-typeClash-d17872e1` (32% to 37%) and `6-typeClash-d990f4cc` (55% to 43%),
  measure the same by rules 1 to within a point: older combat changes had
  moved them and the odds had missed it (Open items, #7240). The fighters and their order are
  as they were. `8-spectacle-748f95a9` went from 50.2% to 48.5%, which would
  have dealt its other side to an army, so the row names the side it had
  (`opponent`). 5,000 run seeds deal the same cards on both files.
- **The levels** were checked on it with rules 2: all 15 targets pass with
  §9.13's gaps. `steady` reaches the Final in 38.6% of runs, wins 15.3% and
  nets 728 Poké a run.
- **Rules 3 and the bank.** Five of its 105 rows field a fighter rules 3 could
  play otherwise, all of them a Skitty with Normalize. None changes its odds by
  rules 3: the three that no longer measure what the file says measure the same
  by rules 2, so only the file's `rules` moved. They are stale for an older
  reason (Open items, #7240). The levels were checked again with rules 3: all
  15 targets pass.
- **The server is not involved.** api-time keeps the save as it is sent, and
  of a Daily Card only the outcomes, how it ended and what it paid.
- **A save from a newer build** with a rules number this one does not know is
  refused as unreadable, not replayed by the wrong rules.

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
- **Marowak** is the master of ceremonies: the start of a run, the title
  cards, the Final bet, and in v2 the "How does this work?" line into the
  manual (§10.6). Kecleon
  keeps the stall. The bookie window of the v1 plan is not built in v2.

### §12.2 Layout

The map is 1280 × 896 world px in 16 px cells, laid out for the Final's
34 × 20 pit of 24 px tiles. Smaller bouts fight in the center of the same
sand, with the rope lines drawn in:

- stone tiers of crowd on the north, west and east sides;
- a low wall and the front-row crowd on the "above" layer, so the pit reads
  as sunken;
- Red's gate in the west wall, Blue's in the east;
- the concourse south of the pit;
- the south door back to the Guild Grounds.

The pit is centered, the gates mirror, and the layout script asserts both.

### §12.3 The crowd and props

The crowd (`colosseum-crowd.ts` and `colosseum-crowd-plan.ts`, as built
on 2026-10-28; owner 2026-10-27: "we don't need so many rows of a crowd …
they aren't animated that well (very choppy)"):

- **Bodies.** Real SpriteCollab Pokémon, never generated lookalikes. One
  pure plan (`crowdCast`) says who sits where, in which coat and how each
  moves, and both the 2D crowd and the 3D stands draw it.
- **Half the seats.** `crowdSeats` keeps half of what `crowdSlots` packs
  (`CROWD_FILL`), stand by stand, front tiers first. The tiers by the pit
  wall stay full and the back thins to a seeded scatter: the opener seats
  377 of 756, the 30v30 bout 633 of 1,270.
- **Drawing.** Each stand is one Phaser 4 `SpriteGPULayer` drawn straight
  to the screen every frame. Every frame a body shows is packed once,
  trimmed to its opaque pixels, with a pivot that keeps the body in place
  (a PMD frame is mostly margin, and the trim is most of the fill saved).
  Until 2026-10-28 each stand was re-baked into a texture at most every
  100 ms, one stand a frame, so a body moved at 10 Hz or less: the
  choppiness the owner saw.
- **Calm tier.** At the presenter's Low tier, and under reduced motion,
  each stand is shown as its baked texture again (`CROWD_BAKE_MS`), and
  resting bodies hold still.
- **Motion** (`crowdTraits`, seeded by the seat): 50% bob (an eased sine),
  22% hop (a parabola), 14% breathe, 8% stand tall, 6% sit low, each with
  its own period, height and phase. Most hold their Idle loop's first
  frame; 14% (`CROWD_ANIMATED_SHARE`) and every legend play the loop. Each
  seat also glances to a side now and then.
- **Guests, seeded per bout** (`crowdSeed`: the matchup's id). Three
  common species wear their shiny coat on about one seat in six of theirs.
  0–2 legends or mythicals (`CROWD_LEGENDS`, none bigger than a Raikou; one
  more in the Final) take a front seat of the north stand, which the
  scoreboard never covers, and the seats at their elbows stay empty. A
  seat's common species is its own stable pick, so only the guests change
  between bouts.
- **3D.** The 3D stands draw the same plan, one instanced batch a sheet,
  with each body's bob or hop, Idle loop and cheer worked out in the vertex
  shader. Each stand's cheer comes from `cheerWave` (when it began, from
  where, how big), so a 3D body hops when its 2D twin does.
- **Evidence.** `records/captures/art/evidence/colosseum-crowd-oct28/` holds the 1440p
  screenshots and the before/after frame times (taken with a one-off
  probe, `scripts/probe-colosseum-crowd.cjs`, deleted 2026-11-14).
- **Reactions** (`onMoment`):
  - a cheer ripples out from a super-effective hit at 0.45 px/ms, two
    parabolic hops a body, 3 + 6 × the moment's share high (`cheerHop`);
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

- `playerOpen`, `ladder` (9 rows until recalibration keeps 6, §3.3),
  `maxPerSide`, `maxBodies`, `maxSpeciesPerSide`;
- `speciesCopies`, `minSpeciesPerSide`, `shinyChance`, `levelSpread` (the
  per-bout arrays lose the same entry as the ladder);
- `turnLimit*`, `sight`, `frontGap`, `formationDepth`;
- `aiFriendlyFireWeight`, `aiAreaMinNet`, `dungeonLevel`;
- `bankSims`, `bankSizingSims` (`liveSims` went with the book, #3137);
- `dailyNetWinCap` (30,000, unchanged: owner (c));
- every kit knob except the priced ones (`swarmFrom` 3 → 2, #3137, §9.4);
- `hopIn*` (values per §2.2).

**Added** (as shipped after the v2.1 rules, 2026-10-29; the struck values
are the 2026-10-28 draft's):

```ts
bouts: 6,                              // was 8
cardRows: [0, 2, 3, 5, 6, 8],          // run core only; deleted when the ladder is 6 rows
entryFee: 100,                         // owner 2026-11-04 (was 300 from #3137, §9.4; the v2.1 placeholder was 500; was: no fee)
prizes: [50, 200, 350, 550, 800],      // owner 2026-11-04: bout 1 100 → 50 (kept by #3137; was 50–850 over 7)
finalPrize: 1_500,
finalBetMultiple: 2,                   // double or nothing: the one fixed payout, never shown as a multiplier
bustKeepShare: 0.5,
hearts: 2,                             // owner 2026-10-30 (was 3)
teamCap: 6,                            // v2.1: 6v6 at most
armyCap: [1, 2, 3, 4, 5, 6],           // was [3, 6, 9, 13, 17, 21, 25, 30]
opponentCap: [1, 2, 3, 4, 5, 6],       // v2.1: N v N
armyLevel: [12, 16, 20, 25, 30, 36],   // 2026-10-30 (§9.5); #3137 had 16–36, the draft the band midpoints 11–36
opponentLevelGap: [1, 0, 3, 5, 12, 4],      // 2026-12-25 on the bank rebuilt with both moves changes (§9.13); earlier that day [1, 0, 3, 5, 12, 5] on the bank rebuilt for the moves with a condition (§9.12) and [1, 0, 3, 5, 14, 6] on the bank rebuilt for multi-hit moves (§9.11); 2026-12-24 had [1, 1, 3, 5, 14, 6] (§9.10), and earlier that day [1, 1, 4, 5, 13, 5] on the bank rebuilt for room moves (§9.9) and [1, 0, 2, 6, 10, 4] (§9.8); 2026-12-23 had [1, 1, 3, 6, 11, 6] (§9.7); 2026-10-31 had [-2, 2, 5, 2, 9, 2] (§9.6); 2026-10-30 had [-3, 0, 4, 1, 11, 5] (§9.5); was opponentLevelShift on the bank's
pits: [[12, 8], [12, 8], [14, 8], [14, 10], [16, 10], [16, 10]],
armyStallBefore: [2, 4],               // before bouts 3 and 5
// draftOffers, draftPicks, draftMinTypes: deleted (v2.1, one random starter)
starterOffers: 3,                      // owner 2026-10-30: pick 1 of 3 starters (§1.2)
recruitOffers: 3,
stallPrices: { common: 150, uncommon: 300, rare: 600, seeds: 80, orbs: 150 },
stallPieces: 2, stallTokens: 3,
pouchSlots: 4, itemsPerBout: 2,
orbRadius: 2, orbMaxTargets: 8,
blastSeedPct: 35, healSeedPct: 40,     // #3137 (was 25 and 20: the weakest tokens, §9.4)
consumableWeights: { blast_seed: 3, sleep_seed: 3, stun_seed: 3, heal_seed: 2, violent_seed: 2, reviver_seed: 1, slumber_orb: 1, petrify_orb: 1, totter_orb: 1, all_protect_orb: 1 },
opponentLevelGapCheckedOn: { simVersion: 'ff55c1c2', bank: 'b9233062' }, // the opponents the gaps were last checked on (§13.2)
ownPokemonOpen: true, ownPerRun: 1, ownSizeBelow: { small: 340, mid: 470 }, // 2026-12-24, your own Pokémon (§15); switched on the same day (§15.10)
// opponentBand: not built; recalibration tuned the curve with opponentLevelShift instead (§9.4), now opponentLevelGap (§9.5–§9.13)
```

**Removed** by recalibration (#3137), with the v1 code that read them (the
cutover had left them for the harness):

- the book: `edgeOpen`, `edgeClose`, `multiple*`, `finaleMultiple*` (the
  Final bet's `finalBetMultiple` replaces it), `closingSims`, `liveSims`;
- the buy-in and stakes: `minBuyIn`, `maxBuyIn`, `buyInStep`, `maxStake`,
  `anteShare`, `tableLimitShare`;
- kit pricing: `kitPriceShare`, `kitPriceMargin`, `kitMultipleMin`,
  `piecePriceShare`;
- Gallery bets: `galleryMaxBet`;
- formation pricing: `formationPriceSims`, `formationNoiseK`,
  `formationMaxEv`, `formationPriceSliceMs`;
- v1's stall and Spoils: `stallAfter`, `stallSize`, `spoilsChoices`.

### §13.2 The harness

`pnpm sim:colosseum <command> [--shards N] [--check]`
(`scripts/colosseum-sim.mjs` → `src/testing/colosseum/colosseum-harness.run.ts`
under vitest; a shard is about 1.5 GB, at most 10; on the build machine's
4-CPU, 8 GB cgroup use `--shards 3`). As built by #3137:

| Command | v2 |
|---|---|
| `bench` | 1v1, 3v3 and 6v6 in the run's pits, and the exhibitions' 10v10 and 30v30 |
| `bank` | **unchanged** (v1-shaped rows; not regenerated, §9.4), less the honest-price filter |
| `odds` | **new** (2026-12-31): the shipped rows that field a two-turn move, measured again by today's rules, the fighters and the sides dealt kept, so no open run is called off (§11.7) |
| `calibrate` | the bank's rows re-measured on fresh seeds; the mirror ladder, with a 6v6 added |
| `items` | **report only**: what one pouch of each token (used by the spender's rule) and one kit piece of each template and rarity add to steady's army, per bout; no generated file |
| `runs` | **army bots** play whole runs through the receipt (below); `--check` lists the missed targets and exits 1, or prints the line that records the pass |
| `curve` | **new**: the reference army's win share per bout at army levels −6 to +8 around `armyLevel`, the opponent's mean level, and the gap each bout's target share wants. The tuning aid for `opponentLevelGap` (§9.5) |
| `formations` | **dropped**: it existed to price placements |
| `roster` | kept, plus opponent species repeats over army cards |

**Army bots** (as built by #3137). Each plays whole runs through the
receipt the game plays (`colosseum-army-receipt.ts`: start, recruit,
Spoils, stall, seal, uses, settle, cash out), every bout really simulated,
so what they measure is what players get. All bots play the same run seeds
(common random numbers), so they face the same cards and starters. The
Final bet is a coin flip for every bot but the oracle, which takes it when
its sims make the army the favorite.

| Bot | Recruit | Spoils | Stall | Seeds and orbs | Cash out |
|---|---|---|---|---|---|
| `random` | uniform | uniform over the two pieces and the pouch | nothing | the spender's rule | never |
| `steady` (the reference, greedy) | the highest stat total at the bout's level, a beaten foe included | the rarest piece (a full kit swaps its least rare for a rarer one) | nothing | none (it never takes a pouch) | never |
| `typer` | type synergy against the next opponent (best move's power × STAB × effectiveness, over what the foes' moves do to it), times the stat total | as steady | nothing | none | never |
| `spender` (the consumable spender) | as steady | always the pouch | every stack it can afford, cheapest first | two a bout (`planUse`, below) | never |
| `oracle` (upper bound) | every option tried in 40 private sims against the next opponent | every piece and slot tried in sims, else the pouch | a piece that adds ≥ 5pp in sims, then stacks | as spender | never |
| `quitter` | as steady | as steady | nothing | none | at 1 heart, or before the Final |
| `restart1`–`3` (the farm) | as steady | as steady | nothing | none | after bout k, to start again |
| `owner`, `ownerMax` (§15.5) | as steady, with one of its own: an ordinary roster's, or the best case | as steady | nothing | none | never |
| `ownerR2`, `ownerMaxR2` (their farm) | as those two | as steady | nothing | none | after bout 2, to start again |

`planUse`, the spender's rule: at the bell a Reviver Seed on the strongest
ally, a status orb on the biggest cluster of foes (at least two), a Sleep,
Stun or Blast Seed on the strongest foe, else a Violent Seed on the hardest
hitter; from turn 2 a Heal Seed on an ally under 40%, an All-Protect Orb
over two allies a foe is on, and whatever attacking token is left. Every
use goes through `useArmyConsumable` before the sim's `useConsumable`, as
the scene does.

Every bot pays the entry fee, and its results are reported net of it.

**Targets** (`runs --check`, nightly, not per PR). Revised by #3137 and
again for 2 hearts on 2026-10-30 where struck (§9.4 and §9.5 say why):

| Metric | Target |
|---|---|
| mirror fairness | 50 ± 2pp at every size (unchanged) |
| `steady` reaches the Final | ~~40–60%~~ ~~65–85%~~ **35–55%** of runs |
| `steady` wins the Final | ~~15–30%~~ ~~20–35%~~ **15–30%** of runs |
| `steady` wins the opener | **60–75%** of its bout 1s (new, 2026-10-30: a real fight, not a walk-over) |
| `steady`'s win share bout to bout | never rises by more than 2pp (new, 2026-10-30: difficulty ramps) |
| `steady` mean net per run (payout − fee) | above 0, so a reference player's run is worth its fee |
| `random` mean net per run | below `steady`'s |
| `oracle` mean payout per run | **any value is acceptable** up to the 5,400 ceiling (owner: profit is fine) |
| **Poké per minute** (E1) | `restart1`–`3` each earn less per minute than `steady` playing on, and `restart1` loses Poké (~~`restart2` too~~, dropped 2026-12-23, §9.7) |
| **Poké per minute**, bringing one's own (§15.5) | `ownerR2` earns less per minute than `owner`, and `ownerMaxR2` less than `ownerMax` (new, 2026-12-24) |
| a run's payout | ≤ 5,400, every run |
| P(one run reaches the daily cap) | **0** by construction (5,500 < 30,000) |
| draw rate | < 3%, over the bots that bring nobody |
| ~~median run length~~ | ~~8–12 minutes at 3×~~ reported, not checked: the bouts' own time is measured, the menus' is an assumption (30 s a bout) |
| ~~calibration~~ | ~~\|realized − bank\| ≤ 2pp per band~~ `calibrate` still reports it, but the army run reads cut sides, whose odds the bank never measured |

Last measured on 2026-12-31 (§11.7), on `simVersion ff55c1c2` by rules 2,
with the levels of §9.13: every target passes, so `runs --check` exits 0. Re-run `curve` and `runs --check` whenever `simVersion` or the
starter rules move.

**After rebuilding the bank** (2026-12-24, finding 5 of the
[polish report](64-colosseum-polish.md)):

1. `pnpm sim:colosseum bank --shards 3` writes the new bank. Delete the old
   file and pin the new `simVersion` in `colosseum-bank.spec.ts`.
2. `COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --check --shards 3`
   checks the levels on it. It takes about 11 minutes. Without the variable
   it also plays the oracle, about 3 hours, and no target needs that (§9.7).
3. If every target passes, paste the line it prints over
   `opponentLevelGapCheckedOn` in `balance.config.ts`. If it misses, it lists
   the missed targets and exits 1: tune `opponentLevelGap` with `curve`, then
   go back to step 2.

`colosseum-levels-checked.spec.ts` fails until step 3 is done, because the
check is too slow for the unit suite. The line holds the `simVersion` and a
hash of the bank file: #6785 rebuilt the bank with other fighters and
`simVersion` did not move, so the version alone would have missed it. A run
under 2,000 runs a bot (the oracle aside) prints no line.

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

## §14 Risks, and the small calls this run left

**Risks**

1. ~~**The interim curve is unmeasured** (§3.2).~~ Measured and tuned by
   recalibration (§9.4); `runs --check` passes. The owner turned
   `playerOpen` on on 2026-11-04 (§10.9).
2. **A snowballing army** makes the late card trivial for a strong draft.
   *Mitigation:* that is acceptable by the brief (strong armies are fine).
   The run still ends at the Final, and payouts have a fixed ceiling.
   `opponentBand` is the knob if the Final stops being an event.
3. **A death spiral after an early loss.** *Mitigation:* R4 (still recruit
   after a loss) and R6 (no permanent faints). The harness's `steady` bot
   reports runs by first-loss bout.
4. ~~**30v30 on a phone**~~ Moot for the run since v2.1 (6v6 at most); the
   exhibitions still play 30v30 rows, through the same VFX cap and degrade
   tiers (§11.4).
5. **Move tables at a new level** (§1.6) can lag the generator's filters.
   *Mitigation:* the table is generated by the same code as the rows, and
   `colosseum-bank.spec.ts` checks every moveset with `pitMoveUsable`.
6. ~~**A free faucet.**~~ v2.1 brought the fee back, so a run can lose Poké
   and the shortest loop does (§5.1 E1). The new risk is the reverse: a fee
   that makes the run feel like a tax. *Mitigation:* #3137 set the fee to
   300 against `steady`'s net, so 58% of reference runs turn a profit
   (§9.4); with 2 hearts it is 45%, at a mean net of 747 (§9.5), and on the
   post-AOE bank 39.8% at 606 (§9.6). The
   30,000 daily net cap and the ceiling (5,500 then, 5,400 since bout 1's prize fell to 50 on 2026-11-04) stay.
9. **Small fights swing harder.** A 1v1 opener and N v N bouts make a single
   type matchup decisive (the owner wants "pokemon variance"). *Mitigation:*
   ~~three hearts~~ two hearts (2026-10-30), the offers after a loss, an
   opener tuned for the army (`steady` wins ~~83.5%~~ ~~70.2%~~ ~~67.0%~~ 70.3% of 1v1s, §9.5–§9.7),
   and `opponentCap` as a knob if N v N proves too swingy or too easy.
7. **The Final bet reads as gambling.** *Mitigation:* §6.2 B5 (no odds on
   screen, no "win it back"), and it is one optional choice a run, on
   winnings only. Poké is never bought with money.
8. **Copying another game.** *Mitigation:* the owner's rule is in the
   decisions. Every name is PMD's or ours, and the UI is the shipped HUD.
   A review checklist line goes in each UI child: no borrowed terms, icons
   or layouts.

**Small calls, this run's to settle in the children** (status checked
2026-12-12)

1. The player-facing word for hearts. "Hearts" is the plain word; the arena
   could use Marowak's bone emblem as the icon. *Settled:* the HUD and the
   result lines say "Hearts" (`story.colosseum.hearts`).
2. Should the Final always ring the bell? *Settled:* control is open from
   turn 1 of every bout (§2.2).
3. Whether the Daily Card (v1 phase 7) returns as a seeded daily army run.
   It needs no server for a local best. *Designed and approved
   2026-12-22* in §16 (#6469); the run core is built, the screen is not.
4. Roster mode (v1 §5, the Grand Exhibition at 20 species owned) fits v2 as
   "your own Pokémon in the draft". That is a later lane, not #3120.
   *Designed 2026-12-22, built and open since 2026-12-24* (§15).
5. Renown (v1 §1.5: cosmetics only, never power). *Designed 2026-12-22,
   built and open since 2026-12-25* (§17).

## §15 Your own Pokémon in the draft (roster mode)

_Planned 2026-12-22 for #6470 by fleet job 11242, after the owner unfroze it
that day ("unfrozen, go ahead. Plan it"). The owner answered §15.2 the same
day, every question as recommended, which is what the rest is written to.
Built (§15.7–§15.9), measured (§15.5) and open to players since 2026-12-24
(§15.10)._

**Owner** (v1's brief): *"a battle mode that uses or fights the Pokémon
you've gathered on adventures, e.g. a final-battle level that unlocks at 20+
Pokémon acquired."*

### §15.1 In one screen

- The run stays the run: 100 Poké in, 6 bouts, one more Pokémon after each.
- Wherever a run already asks you to pick a Pokémon (the starter, and the
  pick after each bout), the picker also has **Bring your own**. It lists
  your roster and says, for each one that cannot come, why.
- **One of yours a run**, at the pick you choose. Early in the card only a
  small one fits; from bout 4 any size does. So the choice is whether to
  open with your Pikachu or hold the seat for your Dragonite.
- It fights at the army's level with **the four moves you taught it**, in its
  own coat. What it holds, its IQ and its vitamins stay home.
- It is a **copy**. Your Pokémon loses nothing, earns nothing, and can be in
  a dungeon meanwhile.

### §15.2 Questions for the owner (all answered 2026-12-22)

**The owner said yes to all nine recommended answers:** RM-1 (a), a seat in
the run; RM-2 (a), one a run, at any pick; RM-3 (a), by size: under 340, then
under 470, then any; RM-4 (a), never a legendary or a mythical; RM-5 (a), its
four moves and its looks, at the army's level; RM-6 (a), it gains and risks
nothing; RM-7 (a), it cannot come when its species is on the card; RM-8 (a),
open to everyone who can enter; RM-9 (a), the same fee and prizes.

- **RM-1. A seat in the run, or a mode of its own?** (a) One more choice on
  the picks the army run already has. (b) v1's Grand Exhibition: a separate
  fight with 3 to 6 of your own. **Recommend (a).** The run's loop is
  building a team from what you meet (your 2026-10-29 rules), and (b) needs
  its own opponents, prizes and tuning.
- **RM-2. How many of your own a run?** (a) One, at any pick. (b) One, as
  the starter only. (c) Up to three. (d) No limit. **Recommend (a).** With no
  limit, a player's best six would be the best picks every run, and taking
  a Pokémon you just beat would stop mattering.
- **RM-3. Which sizes fit when?** (a) The sizes Marowak's recruits come in,
  by base stat total: under 340 as the starter, under 470 before bouts 2 and
  3, any size from bout 4. (b) Any size at any pick. **Recommend (a).** Level
  sync evens out levels, not species: at Lv 12 a Garchomp still has a
  Garchomp's stats, and bout 1 is one against one.
- **RM-4. Legendaries and mythicals?** (a) Never. (b) From bout 4, like any
  big one. (c) For the Final only. **Recommend (a).** Marowak never offers
  one, and the Final's own legends stay the event.
- **RM-5. What comes with it?** (a) Its four moves and its looks; the level
  becomes the army's, up or down. (b) Also its held item, IQ and vitamins,
  closer to the dojo's rule. (c) Only its species and looks, with Marowak's
  moves. **Recommend (a).** The moves are the part of a build you can see
  working, and in the arena the kit already does the held items' job.
- **RM-6. Does it gain or risk anything?** (a) Nothing: a copy fights. (b) A
  little XP for each bout won. **Recommend (a).** §5.3's rule 5 says only
  the payout leaves a run, and XP would make the arena a leveling spot.
- **RM-7. What if its species is already on the card?** (a) It cannot come
  this run, and the list says "One like it is already on this card". (b) Your
  own may face its double. **Recommend (a),** your 2026-10-29 rule that no
  species is on both sides. The cost: the line gives away that the species
  is coming.
- **RM-8. Is it unlocked?** (a) Open to everyone who can enter the arena.
  (b) At 20 different species on your roster, as v1 had it. **Recommend
  (a).** One seat needs no team of 20, and the size rule already rewards a
  bigger roster.
- **RM-9. Same fee and prizes?** (a) Yes. (b) A smaller purse with your own
  along. **Recommend (a).** The ceiling of 5,400 a run and the 30,000 a day
  still hold, and the bots measure the rest before players get it (§15.5).

### §15.3 How it works

Decided by this plan, given the recommended answers:

- **Who can come** is one pure function, `ownRefusal`, that the list and the
  receipt both ask. It gives the first reason that applies: `spent` (this run
  has its one), `legend` (`isLegendarySpecies`), `size` (RM-3), `army` (the
  army has that species), `card` (RM-7), `sprite` (no PMD sheet, so it would
  fight as the Substitute) or `moves` (no damaging move the arena's AI would
  ever choose, so it would stand there). Null means it can come.
- **The receipt stores a copy**, not a pointer: the roster id, the moves, the
  nickname, and what its looks are read from (`arrivedAs`, `look`,
  `spotSeed`), on the member as `from: 'own'`. Setting it free, evolving it or
  teaching it a move mid-run therefore cannot change a sealed bout, which a
  reload has to replay exactly (§1.5 R11). `colosseum.run.v3` keeps its key:
  the field is optional, so a run in progress still reads.
- **Moves** are the same four in every bout, as taught. They need no bank
  row, so a species the bank never fields can come too. A move the AI never
  picks stays, because the player can order it when they take control.
- **The sim, the bank and `simVersion` do not change.** An own member is an
  ordinary `ColosseumFighterSpec` with other moves.
- **The kit treats it like any member.** A TM piece can replace its weakest
  move and Link Cable can evolve it, for that bout's copy only.
- **After it joins,** its species is left out of the offers, as any member's
  is. The seat uses up the pick it is taken at: the army still grows by one a
  bout.
- **The switch** is `BALANCE.colosseum.ownPokemonOpen`. It was `false` until
  the launch (§15.10), so the parts before it could merge in any order.
- **A save edited by hand** can claim any four real moves. That is doc 38's
  trust limit, unchanged; the run's ceiling and the daily cap bound it.
- **The Daily Card** (#6469) should not take own Pokémon: a card everyone
  shares is only a comparison if everyone drafts from the same offers.

### §15.4 The screen

- **Bring your own** is a `libGameBtn` under the offers in the army picker
  (`data-testid="army-picker-own"`, so the offers' own test ids still count
  the offers). It is there while the run has its seat left, and it says how
  many of yours can come at this pick.
- It opens a dialog in `ui/dialog/own-pokemon-dialog/`: one `lib-game-menu`
  over `rosterPickerOrder` (party first, then by name, with typeahead), the
  way the town's item use lists a roster. A row shows the name
  (`pokemonName`), the species when it has a nickname, and its own level. One
  that cannot come is disabled and carries its reason in words.
- Choosing one closes the dialog and puts it in the offers as a fourth card,
  already picked: its own portrait (`portraitOf`), its moves with their
  previews, and the level it will fight at. **Confirm** is still the one
  button that spends the pick, so changing your mind costs nothing.
- Keyboard, pad and touch are the picker's and the menu's own. The dialog
  opens over the HUD's input claim, as How to play does.

### §15.5 What to measure first

The curve was tuned for Marowak's offers and level-up moves. Two bots join
the harness (§13.2), each otherwise `steady`:

| Bot | Its own Pokémon |
|---|---|
| `owner` | a seeded, ordinary roster of 12, with default moves at Lv 30; brings the strongest that fits, as the starter |
| `ownerMax` | the best case: the strongest species of the size, with four of the strongest moves it can learn, as the starter or held for bout 4, whichever its sims prefer |

Before launch, every existing target still holds for the bots that bring
nobody, and cashing out after bout 2 to start again earns less a minute than
playing on, for `owner` and `ownerMax` as for `steady` (§5.1 E1). The opener,
the Final and the net are reported, not capped: strong armies and profit are
fine (your 2026-10-27 brief). If the farm check misses, the size limits
(`ownSizeBelow`) are the knob.

**Measured 2026-12-24** on `simVersion c6614ebc`, bank `fded9ae3`, every
target passing:

```bash
COLOSSEUM_ORACLE_RUNS=0 pnpm sim:colosseum runs --shards 3 --check
```

2,000 runs a bot on the run seeds every bot shares, about 11 minutes. The
oracle was left out, as §13.2 says a check may: no target reads it.

| | `steady` | `owner` | `ownerMax` |
|---|---|---|---|
| Runs that brought one | — | 96.8% | 100% |
| **Wins the opener** | 70.3% | **76.3%** | **96.7%** |
| Wins bouts 2 / 3 / 4 / 5 it plays | 63.3 / 61.0 / 59.7 / 56.8% | 62.7 / 61.3 / 57.0 / 51.0% | 96.4 / 92.0 / 92.1 / 90.6% |
| Reaches the Final | 37.2% | 36.3% | 95.3% |
| **Wins the Final**, of all runs | 17.6% | **16.0%** | **76.9%** |
| **Mean net a run** (±1.96 SE) | 819 ±68 | **735 ±64** | **3,384 ±79** |
| Net a minute, playing on | 294.7 | 261.9 | 975.3 |
| Net a minute, cashing out after bout 2 | 43.1 (`restart2`) | **44.7** (`ownerR2`) | **103.0** (`ownerMaxR2`) |

**Measured again the same day** on the rebuilt bank `a3d31e2f` with §9.8's
gaps (+1, 0, +2, +6, +10, +4), the same command: every target passes.
`owner` reaches the Final in 36.4% of runs, wins it in 15.8% and nets 762;
`ownerMax` 98.8%, 74.9% and 3,382. A minute, playing on earns `owner` 269.1
and `ownerMax` 963.4, against 50.0 and 107.6 for cashing out after bout 2.
**And once more** on bank `3386d1b9` with §9.9's gaps (+1, +1, +4, +5, +13,
+5): every target passes. `owner` reaches the Final in 39.1% of runs, wins it
in 17.5% and nets 846; `ownerMax` 98.0%, 74.4% and 3,361. A minute, playing
on earns `owner` 296.0 and `ownerMax` 957.7, against 54.4 and 107.1.
**And on bank `9a3665d9`** with §9.10's gaps (+1, +1, +3, +5, +14, +6): every
target passes. `owner` reaches the Final in 34.6% of runs, wins it in 14.4%
and nets 685; `ownerMax` 98.9%, 79.8% and 3,545. A minute, playing on earns
`owner` 245.7 and `ownerMax` 1,002.3, against 44.7 and 107.1.
**And on bank `ddc181b6`** (2026-12-25) with §9.11's gaps (+1, 0, +3, +5, +14,
+6): every target passes. `owner` reaches the Final in 36.1% of runs, wins it
in 14.0% and nets 687; `ownerMax` 98.8%, 77.8% and 3,442. A minute, playing on
earns `owner` 245.4 and `ownerMax` 976.5, against 48.7 and 106.3.
**And on bank `27c74958`** (2026-12-25), #3625's own, rebuilt without the moves
of §9.12 and replaced by §9.13's, with gaps of +1, +1, +3, +5, +14, +5: every
target passes. `owner` reaches the Final in 34.5% of runs, wins it
in 13.6% and nets 655; `ownerMax` 99.0%, 80.2% and 3,518. A minute, playing on
earns `owner` 236.6 and `ownerMax` 994.4, against 41.6 and 106.6.
**And on bank `e5111062`** (2026-12-25), today's, with §9.13's gaps (+1, 0, +3,
+5, +12, +4): every target passes. `owner` reaches the Final in 36.2% of runs,
wins it in 14.0% and nets 673; `ownerMax` 96.7%, 71.1% and 3,207. A minute,
playing on earns `owner` 238.6 and `ownerMax` 920.4, against 50.0 and 106.4.
The table above and the notes below are the first measurement's.

- **The farm check passes, by about six times for `owner` and nine for
  `ownerMax`.** Two won bouts net 150 at most, so stopping there cannot keep
  up. The minutes assume 30 s of menus a bout and 20 s a run. With no menu
  time at all the order is the same (703 against 3,063, and 3,801 against
  19,540).
- **Nothing was tuned.** `ownSizeBelow` stays at 340 and 470, and
  `ownPokemonOpen` was off while this was measured.
- **No existing target missed, before or after.** The same command on the
  code before the bots passed all 13, and the bots that bring nobody play the
  same runs since: their numbers did not move.
- **An ordinary roster changes little.** It helps in the opener (+6pp). After
  that `owner` does no better than `steady`, whose starter is the biggest of
  Marowak's three.
- **The best case is a different game.** `ownerMax` opens with a Magnemite
  that knows Discharge, Steel Beam, Thunderbolt and Flash Cannon (87% of
  runs; a Hippopotas with Earthquake when Magnemite is on the card). It wins
  the Final about three times in four and reaches the daily cap in about 9
  runs, half an hour by the harness's clock. It is within the ceiling and the
  cap, and the owner's brief allows it, so it is reported and not limited.
- **Size is not what makes it strong; moves are.** Magnemite's total is 325.
  In a trial of 24 late bouts (bout 5 and the Final) it won as many with Discharge
  alone, which hits every foe in the pit. So a lower `small` limit would
  mostly trade it for the next small one with a move like that (Litwick, 275,
  with Heat Wave).

**How the bots choose** (`src/testing/colosseum/own-bots.ts`; every one joins
through `ownRefusal` and `chooseArmyOwn`):

- `owner`'s roster is 12 different species, drawn for each run by spawn
  weight from the dungeons up to level 30, legendaries aside. In the 3.2% of
  runs where none fits it takes Marowak's starter.
- `ownerMax` may use any damaging move its species can be given: by level
  (its earlier stages' too), by TM or as an egg move. For each size, bulk,
  attack and moves pick 36 species, and private sims on 24 cards rank three
  movesets of each. It takes the best one the card allows.
- Starter or bout 4 is settled by 80 trial runs of each on seeds of their
  own: 3,402 ±390 against 2,613 ±465, so it opens with it.
- The two that cash out are named `ownerR2` and `ownerMaxR2`. Bout 4 never
  comes for the second, so its other choice is a mid-sized one for bout 2.
  Its trials prefer the starter there too (140 against 129).

### §15.6 Delivery

| Ticket | What | Waits on |
|---|---|---|
| 1. Core (built, §15.7) | the rules, the receipt and the run service, switched off | the answers to §15.2 |
| 2. Screen (built, §15.9) | Bring your own in the picker, and the roster dialog | 1 |
| 3. Looks (built, §15.8) | its form, alternate colors and spots in the arena, 2D and 3D | 1 |
| 4. Measure (done, §15.5) | the two bots, and the size limits if they need it | 1 |
| 5. Launch (done, §15.10) | the switch, the start panel's words and the manual | 2, 3, 4 |

Tickets 2, 3 and 4 share no file, so they can run side by side.

### §15.7 As built: the core (2026-12-24)

- `lib/colosseum-own.ts` holds the rules: `ownRefusal`, `ownOffer` (the copy)
  and `isOwnCopy` (reading one back). The receipt's step is `chooseArmyOwn`,
  and it refuses a rule broken with the existing `pick`.
- `ColosseumRunService` has `ownOpen()`, `ownChoices()` and
  `chooseOwn(rosterId)`. `useTestOwn(true)` opens the feature for a session.
  The roster is read when one of the last two is called, never on entry.
- The rules are asked at the pick only. Reading a run back checks the copy's
  shape (one to four different moves the dex knows, bounded strings), so
  changing `ownPerRun` or `ownSizeBelow` never breaks a run in progress.
- A Daily Card has no seat for one: `ownChoices()` is empty there and
  `chooseOwn` is refused.
- "Its species" is the exact dex name, as everywhere in the run: an Alolan
  Vulpix may come when the card fields a plain one.
- The copy leaves out a move the dex does not know or one listed twice, which
  only an edited save holds. A Pokémon kept in a forme (Meloetta-Pirouette)
  fights in its base one: the copy has no field for it.
- `armyFighter` reads the bank's moves unless it is handed the copy, whose own
  moves it then shows, as `armyFighters` does.

### §15.8 As built: the looks (2026-12-24)

- `ColosseumFighterSpec.looks` (the roster id, `arrivedAs`, `look`,
  `spotSeed`) is filled by `armyFighters` from the member's copy. The sim puts
  it on the body (`ColosseumBody`) and no rule reads it, so `simVersion` and
  every event log are as they were.
- `ColosseumPresenter.stage` draws a body with looks in `spriteVariantFor`'s
  coat, and one sheet is loaded per species and coat. An own Pokémon in its
  usual colors shares the plain sheet. The 3D view copies the 2D sprites.
- Link Cable's evolution keeps the look and drops the form it arrived as,
  which names a form of the old species. The look is a number, so the evolved
  species wears its own alternate colors where it has them, and its usual ones
  where it does not. A reinforcement copied from an own Pokémon is a plain one.

### §15.9 As built: the screen (2026-12-24)

- `ColosseumRunService.ownSeat()` says whether the pick has a seat for one:
  the switch on, no Daily Card, and `ownPerRun` not reached. The button shows
  by it, and only then is the roster read, for the count on the button. A
  roster that cannot be read leaves the count off, and the dialog says so.
- In place, the offers scroll above the button, so it stays in sight on a
  recruit pick with many beaten foes. In the phone's sheet it scrolls with
  the rest.
- `OwnPokemonDialogComponent` reads `ownChoices()` itself and closes with the
  roster entry. The reasons' words are `OWN_REFUSAL_KEYS`, beside `OwnRefusal`.
  The list keeps its order and opens with the cursor on the first that can
  come; the cursor still reaches the others, so their reasons are read out.
- A Pokémon that has not been on a dungeon floor yet, a new starter included,
  is saved with no moves. The run service gives it its species' default moves
  at its own level, as the dungeon does, for the list and for the copy;
  otherwise the list called every one of them unable to attack.
- The fourth card is the picker's `own` input, apart from the offers: a new
  one arrives picked and takes the focus, and choosing another of yours
  replaces it. A card shows the nickname, with the species as a tag.
- Confirm goes through the HUD's `own(rosterId)` action to `chooseOwn`. When
  that is refused because the Pokémon can no longer come, its card goes.
- The card's face has its form, colors and spots; the fighter in the arena
  gets them too (§15.8).

### §15.10 As built: the launch (2026-12-24)

- `ownPokemonOpen` is `true`. The farm check passes on the bank and
  `simVersion` the game ships (§15.5, the last measurement), so the size
  limits stay at 340 and 470.
- The start panel (`story.colosseum.start.lede`) says that for one pick a run
  you may bring one of your own instead.
- The manual's "Building your army" has the rule: one a run, the sizes by
  bout, no legendaries, its own moves at the army's level, its held item at
  home, and a copy that gains and loses nothing. The sizes are read from
  `BALANCE` (`COLOSSEUM_OWN_SIZES`), and the wiki spec holds them to
  `ownSizeLimit`. "The Daily Card" says it takes none of yours.
- Closing it again is the one switch. A run that already took one plays on.

---

## §16 The Daily Card

_Status: **approved 2026-12-22** as recommended, with one change: on Q-D5 the
owner wants friends to see each other's results in a ranking, which is server
work of its own (#6469, Open items). For #6469: the owner unfroze it on
2026-12-22, design first, every product choice a question with a
recommendation. The code was read at pmd-online `1fb500b78`. The run core
(#7542) and the arena screen (#7543) are built, 2026-12-23; §16.6 is the
as-built note. §16.3 on is written to the recommended picks._

### §16.1 In one screen

**One army run a game day, the same for every player.** Marowak posts today's
card. Everybody who takes it meets the same six opponents, is offered the same
three starters, and fights bouts rolled from the same seeds. What differs is
what each player does: who they pick, where they stand them, when they take
control, and whether they bet on the Final.

It is the run of §1 in every rule: 6 bouts, 2 hearts, one more Pokémon after
each bout, Spoils, Kecleon's stall, seeds and orbs, hop-in, cash out and the
Final bet. The only new things are where the seeds come from, one attempt a
day, a record of the day, and a line to copy. Your own Pokémon (§15) stay out
of it: everybody drafts from the same offers (§15.3).

### §16.2 Questions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| **Q-D1** | **What is shared?** | **Everything seeded**: the card, the starters, the recruit offers, the Spoils, the stall and each bout's own seed, on the normal rules (6 bouts, 2 hearts, hop-in, items). The same picks, formation and orders then give the same result, so two players can compare decisions and not luck | The same card and offers, with each player's bout seeds rolled at Start, as a normal run's are. The same team can then win for one player and lose for another |
| **Q-D2** | **How many attempts?** | **One a game day**, enforced in the save. A reload resumes it, as any run | Unlimited, and the best one counts. With shared bout seeds that becomes trial and error: replay bout 3 until the pick that wins it is known |
| **Q-D3** | **Money?** | **As a normal run**: the 100 fee, the prizes, cash out and the Final bet. It counts in the 30,000 daily cap, and it is refused when the cap has closed the gate. It adds no faucet (§16.4) | Free, and it pays nothing, as doc 87's Daily Descent did at first (doc 87 §5.1). The purse is then only a score, and the cash-out and Final bet decisions lose their weight |
| **Q-D4** | **What is recorded?** | **Each bout's outcome, how the run ended and the Poké paid**, for the latest day played, and the **best day** (more bouts won, then more Poké) | Also a streak of days played. It rewards turning up, and one missed day takes it away |
| **Q-D5** | **Is it ranked?** | **No.** A record in your own save, and a line to copy to a friend or to Discord | A friends board on the pattern doc 87 §5.2 built for the seeded runs: signed-in players, attempts opened and reported to api-time. It is server work and a ticket of its own |
| **Q-D6** | **Where do you enter?** | **A second choice on the arena's start panel**, beside "Pay 100 P and enter" | Also a notice on the daily board, as the Daily Descent has. More players see it, on a board that already carries one pinned daily |
| **Q-D7** | **What if another run is open?** | **One run at a time.** Finish it or cash it out first, then take the Daily Card. The same holds the other way round | Two receipts side by side, so a normal run waits while you play the daily. Every screen then has to say which run it means, and every step has to pick one |
| **Q-D8** | **What is it called?** | **"Daily Card"**; es **"Cartel diario"**; ja **「デイリー対戦表」**. "Cartel" and 「対戦表」 are the arena's own words for a card in those packs, and "diario" and 「デイリー」 are how they name the Daily Descent | "Card of the Day"; es "Cartel del día"; ja 「本日の対戦表」. It reads oddly beside another day's date, which the best day and the copied line both show |

### §16.3 Behavior (decided)

Technical, not questions. Each follows from the code as it is.

**The seeds**

- **The run seed** is `hashString('colosseum-daily:' + dayKey)`, with
  `hashString` from `@singularity/pmd-contracts` and `dayKey` from
  `ServerClock.gameDay()` (it turns at 02:00 New York time). It is stored as
  every `runSeed` is, as an int32 (`| 0`).
- **The card and every offer** already come from `runSeed`, so they need no new
  code. An offer also leaves out what you already have (a species in the army,
  a unique kit piece), so it is the same for two players who have made the
  same picks so far, not for any two players.
- **The bout seeds** are `mixSeed(mixSeed(runSeed, DAILY_BOUT_SALT), bout)`,
  with a salt that no other stream in the receipt uses. This is the one
  exception to R10: a daily bout's seed is not drawn from crypto when Start is
  pressed. The hop-in bell and the consumables' stream derive from the bout
  seed, so they are shared as well.
- **A bout seed is still sealed** in `boutRecord` at Start, and a reload still
  replays it (R11). Sealing a daily bout derives the seed and does not take
  the caller's.

**The save**

- **The attempt is a marker on the existing receipt**, `colosseum.run.v3`:
  `daily: { dayKey, outcomes }`. A receipt without it is a normal run, so every
  open run reads as it did. `outcomes` is there because the receipt otherwise
  keeps only the last bout. The parser fails closed: a marker is a corrupt
  receipt when its `runSeed` is not its day's seed, when an open bout's seed is
  not the derived one, or when its outcomes are not the bouts played, a loss a
  heart.
- **The day's record is `colosseum.daily.v1`**, a new entry in
  `profile.settings`, a JSON string: `day` (the latest day played) and `best`, each
  `{ dayKey, code, outcomes, end?, paid? }`. `outcomes` is one of W, L or D per
  bout played. It is well under a setting's 4,096 characters
  (`SAVE_LIMITS.settingValueMax`).
- **Both commit in the same `mutateProfile`** as the fee, the payout and
  `colosseum.day.v1`. There is no schema bump and no new collection. It is not
  in `townRecords`, where the seeded runs keep theirs, because that is a second
  document and a crash between two writes could pay a run and leave its
  attempt unrecorded.
- **Start opens the day's row** (`day` with no outcomes yet), and a settled
  bout adds to it. A row for today is what says the attempt is spent. The
  marker alone could not, because the next normal run overwrites the receipt.
- **An unreadable `colosseum.daily.v1` reads as no record**, as
  `colosseum.day.v1` does. It holds no Poké, and a second attempt costs a
  second fee.

**The day**

- **A run open at the rollover finishes and counts for its own day**, the
  marker's. Its payout goes into the net of the day it ends on, as any run's
  does. The new day's card is open once it has ended (Q-D7).
- **The cap and the card turn at the same moment.** A player whose net has
  reached 30,000 has no Daily Card until the next one. Being refused does not
  spend the attempt.
- **A card called off by a new bank** (R12) returns the purse, the fee **and
  the day's attempt**: the day's row is removed, so the same day can be played
  again on the new bank's card. A run called off after its day has ended
  returns the Poké, and the attempt has nothing left to be used on. It never
  becomes the best day.

**The copied line**

- One line of plain text, in the player's language, for example
  `Daily Card 2026-12-22 · C661 · W W L W W W · Champion · 4,700 Poké`
  (a 1,600 purse doubled by the Final bet, and the Final's 1,500).
- `C661` is **the card code**: the first four characters of the bank's
  `simVersion`, in capitals. Two builds on the same day can deal different
  cards, because a bank ships with each combat change. Same date and same code
  means the same card; a different code means the results do not compare.
- The line is self-reported. It is worth what a screenshot is worth.

**Known limit: tomorrow's card can be computed today.** The seed comes from a
public day key, as in doc 87 §4.2's first step, so somebody who reads the code
can work out a future card and its bouts on the build they hold. The same goes
for a friend who has played today's card and tells you how it went. With no
ranking this costs other players nothing, and §16.4 says why it mints nothing.
This section first said that a board would need the server to hold the seed.
The owner kept the public seed for the friends ranking (§16.7.2, Q-F1).

### §16.4 Why the money adds no faucet

§5.3's invariants hold as they are, because the Daily Card is a run through
the same reducer:

1. **It pays what a normal run could.** The ceiling is the same 5,400 (5,300
   net of the fee), and it costs the same 100.
2. **It takes a share of the day's cap and adds none.** Its fee and payout
   move the same `colosseum.day.v1` net, and the same gate refuses it. The
   most the arena can mint in a day is unchanged: 30,000 net plus one run's
   best case.
3. **It is one run a day.** Normal runs are not limited in number, so a player
   who wants Poké already has a better way to earn it.
4. **Knowing the card helps, within that ceiling.** A player who has worked out
   the card, or heard how it went, can win a run they might have lost and bet
   on a Final they know. That is at most 5,300 net a day, inside the cap.

### §16.5 What each lane builds

The three #6469 lanes are briefed on the recommended picks. **This section is
the authority**: where a brief and §16 differ, §16 wins. It was first written as
§15, so a brief that names §15 for the Daily Card means this section.

| Lane | Builds |
|---|---|
| **Run core** | the seeds, the marker, `colosseum.daily.v1` and its pure reducer; start, settle, cash out and call off through the run service. Specs: two runs with the same inputs give the same results; one attempt a day, a normal run in between included; the rollover; the call-off; the cap; a tampered marker; every day key of the next year deals a card and three starters on the shipped bank |
| **Arena screen** | the second choice on the start panel (today's card open, played today with its result, or closed by the cap); the day's name on the run's HUD; the result with Copy result (ngx-ui's `libCopy`) and the best day. All text in en, es and ja |
| **Manual** | the Colosseum page's part on the Daily Card: the same card for everyone, one attempt, 02:00 New York time, the Poké, the card code |

**What the answers change for these lanes:** nothing. The owner took every
recommended pick, and the friends' ranking asked for on Q-D5 is server work
outside them (Open items).

### §16.6 As built: the arena screen (2026-12-23)

- **The start panel** hosts `ColosseumDailyCardComponent`, between the normal
  start's words and Marowak's line. The normal start keeps the footer, its
  test id and the first focus.
- **Open**, it says what the card is, its day, and "Pay 100 P for the Daily
  Card". Short of the fee, or with the cap closing the gate, a line says why
  in the button's place.
- **Played today**, it says the bouts in words, how the run ended and what it
  paid (the words the last run's line uses), the best day, and the line with
  Copy result. When today is the best day it says that instead of repeating it.
- **The line** is §16.3's, code second and "Poké" spelled out
  (`dailyShareLine`, `colosseum-hud.model.ts`). A run cashed out before bout 1
  has "No bouts fought" where the letters go. The letters are each language's
  own: W L D, V D E, 勝 負 分. The text box is described by the bouts in words,
  and the best day's letters carry the same words as their name.
- **Up and Down leave the text box**, so the arrow keys walk the panel as the
  d-pad does. Once the day's result makes the panel overflow, its scrollbar is
  a stop between Start and the rest, as on the next bout's panel: Left and
  Right walk past it.
- **The top bar** reads "Daily Card 2026-12-22 · Bout 3 of 6" during one, with
  the run's own day, which a run open over the rollover keeps.
- **At the rollover** the panel opens the new card by itself, and the gate
  with it: `gateOpen` reads a counter from another day as none, so a player
  the cap had turned away need not come back in.

### §16.7 The friends ranking

_Status: **approved 2026-12-22, built 2026-12-25** (§16.7.10 is the game's
as-built note; the server's half is #7614, Open items). The owner took the recommended
answer to all three questions in §16.7.2. Written by fleet job 11317 for #6469, on the owner's answer to Q-D5
(2026-12-22): "Yes, plus a friends ranking (needs server work)". The code was
read at pmd-online `1be1c4806` with #7542's branch, pmd-shared `51b8a84` and
api-time `7b3d8e65`._

#### §16.7.1 In one screen

**You and your friends, ranked on today's Daily Card.** Bouts won come first,
then Poké paid, which is the rule the best day already uses. The game sends
your result by itself when the run ends. A *Friends ranking* button on the
arena's start panel and on the day's result opens the list.

- **Friends only.** There is no public list.
- **Rank never pays.** No Poké, item, badge or cosmetic reads it.
- **Offline play still counts**, if the result is sent before the next game
  day ends. A guest plays the same card and is not ranked.
- **The server believes the result.** It checks who sent it, which day it is
  for, that it is that account's first for the day, and that the card's rules
  allow it. It cannot tell that the run was played (§16.7.4).

#### §16.7.2 Questions for the owner (all answered 2026-12-22)

**The owner said yes to all three recommended choices:** Q-F1, the public seed,
so the card works offline and for guests; Q-F2, who has played, with no results
until you finish; Q-F3, today and yesterday only.

| # | Question | Recommended | Alternative |
|---|---|---|---|
| **Q-F1** | **Where does the day's seed come from, now that there is a ranking?** §16.3 said a board would need the server to hold it | **Keep the public seed.** The card works offline and for guests, and it is the same for everybody. The cost: somebody who reads the code can work out tomorrow's card. Hiding it would not stop cheating here, because the same person could simply send a made-up result | The server holds the seed and opens each attempt, as the Daily Descent does. Tomorrow's card is then secret and one attempt a day holds on every device. But an offline or guest player gets a different card, a start waits on the server, and #7542's seed rule is rebuilt |
| **Q-F2** | **What do you see before you have finished today's card?** Everybody plays the same bouts, so a friend's result is a hint | **Who has played, without their results.** The results appear when your own run ends. Yesterday's ranking is always open | Everything, at once. A friend's score is then a target to beat, and "lost bout 3" is a warning |
| **Q-F3** | **Which days does it show?** | **Today and yesterday.** Each day is its own contest, and missing one costs nothing | Also a running total, such as days won this month. It rewards turning up every day, which is why Q-D4 left out a streak |

#### §16.7.3 What is ranked

- **The order** is `betterDaily`'s: more bouts won, then more Poké paid. Equal
  on both shares a rank, and the next rank skips (1, 1, 3), as on the seeded
  boards.
- **Every finished run counts**, however it ended: champion, cashed out, out of
  hearts. A run in play does not, nor does a card called off by a new bank,
  which gives the attempt back.
- **The first result of the day counts**, not the best. One attempt a day is
  enforced in the save, and an account has two save slots and any number of
  devices. The server keeps the first result it receives for the account and
  the day, and answers any later one with the stored one.
- **Only the same card is compared.** Two builds can deal different cards on
  one day, and §16.3 says a different card code means the results do not
  compare. So ranks are counted per code. The player's own code comes first,
  and the others follow under *Played a different card*, each with its own
  ranks. Before the player has a result, their code is their build's.

#### §16.7.4 What the server checks

The shape is the café Weekly Shift's (doc 45 §20.4): the result is the
client's word, a bound refuses the impossible, only friends see it, and it
pays nothing. The café's server half was never built, so there is no table to
reuse. This plan builds one that the café can join (§16.7.5).

| | What | How |
|---|---|---|
| Verifies | Who sent it | The signed-in session |
| Verifies | The day | By the server's clock: today's game day or the one before. That leaves time for a run finished after 02:00, or offline |
| Verifies | One result an account and day | A unique index. The first one stays |
| Verifies | The account may take part | The one standing check (§16.7.6) |
| Bounds | The result is one the rules allow | The table below |
| Believes | **That the run was played, and how it went** | Nothing checks it |

**The bound.** `colosseumDailyResultFits` in pmd-contracts, pure, over the
outcomes, the end and the Poké. The purse is the sum of the prizes for the
bouts won before the Final. The stall can only lower it, so the Poké has a
ceiling and not one exact value.

| End | Outcomes | Poké paid |
|---|---|---|
| `champion` | 6, the last a win, at most 1 loss | From 1,500 to twice the purse plus 1,500 |
| `cashOut` | 0 to 5, at most 1 loss | At most the purse |
| `finalDrawn` | 6, the last a draw, at most 1 loss | At most the purse |
| `finalLost` | 6, the last the only loss | At most the purse |
| `betLost` | 6, the last a loss, at most 2 losses, and a win before it | 0 |
| `hearts` | The last bout is the 2nd loss | At most half the purse, rounded down |

`calledOff` is never sent. The numbers (6 bouts, 2 hearts, the prizes) are
copied into pmd-contracts. A pmd-online spec holds them equal to
`BALANCE.colosseum` and drives the real reducer over every sequence of
outcomes, with and without the bet, so an honest result is never refused.
**Raising a prize therefore ships the server first.**

**What this leaves open, said plainly:** a made-up perfect run (6 wins, 5,400
Poké) passes, because a real one looks the same. The people who see it are the
sender's friends, and it earns nothing. That is the limit doc 87 §3 and doc 45
§20.4 already accept.

**Doc 100's rules, applied.** It takes from nobody, and no save figure becomes
Vault Poké. A flag refuses nothing, and a person's decision does (doc 100
§4.4). A refused result is logged and raises no flag.

**A replay on the server is possible later and is not planned.** The sim runs
without Phaser, and the day's seeds are known. It would need every pick,
formation and order recorded and sent, and the sim with its bank moved where
api-time can import it. Doc 100 §4.9 says when a replay becomes worth
building, and a friends-only list that pays nothing is not that case.

#### §16.7.5 The table and the routes, shared

**One table, `pmd_friend_board_result`**, for any friends board whose result is
sent once and believed:

| Column | For the Daily Card |
|---|---|
| `user_id` | The account |
| `board` | `colosseum-daily` |
| `key` | The game day key |
| `variant` | The card code. Ranks are counted within it |
| `score`, `tiebreak` | Bouts won, and Poké paid. The server works them out from the result and never takes them from the client |
| `detail` (jsonb) | The outcomes and the end |
| `received_at` | The server's time |

It is unique on (`user_id`, `board`, `key`), and that index also serves the
read, which asks for at most 101 accounts. A send deletes its own account's
rows older than 30 days, so it needs no cron. **It needs a migration**, which
an operator generates.

**Two routes, signed in:**

- `PUT /pmd/friend-boards/{board}/{key}` sends the caller's result. The answer
  is the stored result and whether it is the one just sent (`counted`). Sending
  again is harmless. Refusals: 400 `friend-board.impossible`, 409
  `friend-board.closed` (not today or yesterday), and the standing check's 403.
- `GET /pmd/friend-boards/{board}?key=` answers the ranked rows and `friends`,
  how many friends the caller has. A row carries the rank, `userId`, `you`, the
  chosen name or pseudonym, its portrait, the card code, the outcomes, the end
  and the Poké.

**The café's board, if it is built, is a row in `FRIEND_BOARDS`**: its period
(the week), its own result shape and ceiling, and a *best counts* rule beside
*first counts*. The table and both routes stay as they are. The seeded runs
keep `pmd_seeded_attempt`: their attempts are opened by the server and timed by
it, and one account can have many in a week.

#### §16.7.6 Who sees whom, and held accounts

- **The caller and their friends, decided before any result is read**
  (`friendIdsOf`, as `SeededBoardService` does it). Removing or blocking a
  friend takes each off the other's list at the next read. A deleted account is
  left off.
- **A banned or frozen account** is `accountHold`'s answer, the check every
  other door uses:
  - **Its rows are left off its friends' rankings** while the hold lasts
    (`accountsOnHold`), and they come back when it ends.
  - **Its results are refused** with 403 `online_banned` or `frozen`. The game
    says why in words (`accountHoldIn`), and keeps the result in the save. If
    the hold ends in time, the result is sent then.
  - **It can still play the card**, keep its best day, be paid and copy its
    line. That is its own save. It can also still read its friends' ranking,
    without its own row.
- **Resetting a save keeps the day's row.** The reset must not hand back a day,
  as with the daily claims (`account-reset.ts`).

#### §16.7.7 What the player sees

The dialog follows the seeded runs' friends board: a plain table, *Today* and
*Yesterday* as two `libGameBtn`s with `aria-pressed`, "(you)" in words, and
*Try again* when it cannot be read. The columns are rank, player, bouts won,
the bouts in order, Poké and how it ended. The bouts are letters, with the
words for a screen reader.

| State | What it says |
|---|---|
| Today's card not finished (Q-F2) | The names of the friends who have played, and "Finish today's card to see how they did." |
| **No friends yet** | Your own result if you have one, "Add friends to see how they did on the same card.", and a **Friends** button that opens `FRIENDS_DIALOG` |
| Friends, but none has played | Your own row, and "None of your friends has played this card yet." |
| Nobody has played, you included | "Nobody has played today's card yet." |
| A guest | "The ranking needs an account. Your result stays in this save." |
| Offline, or the server cannot answer | "The ranking cannot be read right now.", with *Try again* |
| A build with no server | The online-only notice every server dialog shows |
| Account banned or under review | The reason, over the friends' ranking |

**The day's result** gains one line on where it stands: on your friends'
ranking, waiting to be sent, not sent because you are a guest, not sent because
of a hold, too late to count, or "Your first result today is the one your
friends see." when another save slot or device was first.

**Sending** rides a landed save push (`SavePushedEvents`), as the lantern does.
That push has already proved the session, the connection and that this save is
this account's, so a guest's save is never sent as somebody else's. The answer
is kept on the day's row in `colosseum.daily.v1` as an optional `sent`, so
there is no schema bump. The record holds one day: a result still unsent when
the next card is started is never sent.

#### §16.7.8 Behavior (decided)

Technical calls of this plan, which the owner can overrule:

- Friends see results without a separate opt-in, as on the seeded runs' friends
  board.
- The first result counts, per account, across save slots and devices.
- Ranks are per card code, and other codes are shown apart.
- A result is accepted until the end of the next game day.
- A held account's result is refused and said, not stored in silence.
- Hiding today's results until you finish (Q-F2) is the game's to do. The
  server sends the whole list, because a player who peeks spoils only their
  own run.
- The bouts in order are shown, because two results with the same wins read
  differently.

#### §16.7.9 Tickets

Three, in order, filed on the owner's answers. The blocks below are the
tickets as filed; the board holds their ids.

| Ticket | Builds | After |
|---|---|---|
| friend-board-contracts | The board list, the Daily Card's result and its bound, both routes | #7543 |
| friend-board-api | The table (**migration required**) and the two routes | friend-board-contracts |
| friend-board-client | Sending, the dialog, the result's line, the manual | friend-board-api, #7543, #7544 |

```
FLEET_TICKET_BEGIN
pmd-contracts: the friend boards' routes, and the Colosseum Daily Card's result with its bound
key: friend-board-contracts
touches: libs/pmd-shared/pmd-contracts/src/friend-board.ts, libs/pmd-shared/pmd-contracts/src/core.ts, libs/pmd-shared/pmd-contracts/src/http/pmd-friend-boards/routes.ts, libs/pmd-shared/pmd-contracts/src/http/pmd.ts, libs/pmd-shared/pmd-contracts/src/http/index.ts, libs/pmd-shared/pmd-contracts/test/friend-board.spec.ts, libs/pmd-shared/pmd-contracts/test/http-routes.spec.ts, libs/contracts/src/http-routes.ts, libs/contracts/src/http/document.ts, libs/contracts/openapi/bundled.yaml
apps: singularity
depends_on: #7543
pmd-online doc 64 §16.7 is the authority (§16.7.3 to §16.7.5). A new friend-board.ts: FRIEND_BOARDS, one row today, 'colosseum-daily' { period: 'day', keep: 'first' }; COLOSSEUM_DAILY_RULES (6 bouts, 2 hearts, prizes 50, 200, 350, 550, 800, the Final's 1,500, the bet's multiple 2, the bust share 0.5); ColosseumDailyResultSchema { code (1 to 4 of 0-9A-Z), outcomes (W, L or D, at most 6), end (ArmyEndReason without calledOff), paid }; the pure colosseumDailyResultFits(result), which is §16.7.4's table, and colosseumDailyScore(result) → { score: bouts won, tiebreak: paid }; friendBoardKeysOpen(board, now) → today's and yesterday's game day keys; the row and response schemas (rows at most FRIEND_LIMITS.maxFriends + 1, and `friends`, the count); FRIEND_BOARD_ERRORS impossible 'friend-board.impossible' (400) and closed 'friend-board.closed' (409) with their statuses. Routes in http/pmd-friend-boards/routes.ts, on pmd-seeded's pattern: PUT /pmd/friend-boards/{board}/{key} (200 { counted, result }; 400, 401, 403 with the standing codes, 409, 429) and GET /pmd/friend-boards/{board}?key= (200, 400, 401, 429), then httpRoutes, the tag and the bundled document in libs/contracts. Do not build the café's row. Specs: every row of §16.7.4's table at its edges, the 5,400 ceiling, a loss too many, a result one Poké over; the open keys around 02:00 New York time and both DST changes. Acceptance: pmd-contracts build and node tests; the browser tsconfig accepts the file; libs/contracts tests, and its OpenAPI bundle regenerates.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
api-time: the friend boards' table and routes, for the Colosseum's Daily Card [MIGRATION REQUIRED]
key: friend-board-api
touches: apps/api-time/src/app-modules/pmd/friend-boards/**, apps/api-time/src/entities/pmd/pmd-friend-board-result.entity.ts, apps/api-time/src/entities/pmd/index.ts, apps/api-time/src/mikro-orm.config.ts, apps/api-time/src/app-modules/pmd/pmd.module.ts, apps/api-time/src/app-modules/pmd/account-standing/account-standing.service.ts, apps/api-time/src/app-modules/pmd/account-standing/account-standing.integration.spec.ts, apps/api-time/src/app-modules/pmd/account-reset.ts, apps/api-time/src/app/throttlers.ts, apps/api-time/src/app/cross-user/pmd.fixtures.ts
apps: api-time
depends_on: friend-board-contracts
MIGRATION REQUIRED: one new table. Change the entity and say so in the handoff; never write the migration (an operator generates it, one pending at a time). pmd-online doc 64 §16.7.4 to §16.7.6 is the authority. Entity PmdFriendBoardResult (pmd_friend_board_result): user, board, key, variant, score, tiebreak, detail jsonb, receivedAt; unique (user, board, key), and no other index. PUT: 400 on a key that is no game day, AccountStandingService.assertMayEarnAndTrade, friendBoardKeysOpen by the server's clock (409), colosseumDailyResultFits (400, logged, no flag), then insert ON CONFLICT DO NOTHING and read back, so two racing sends agree; the score and tiebreak are computed here, never read from the body; delete the caller's own rows older than 30 days in the same transaction. GET: friendIdsOf plus the caller, decided before any result is read, minus accountsOnHold and soft-deleted accounts; named by bylinesFor; ranked per variant by score, then tiebreak, ties sharing a rank (1, 1, 3); `friends` is the friend count before anybody is left off. The answer never hides a result: the game does that (Q-F2). Add the two routes to AccountStandingService's table of doors, the kept row to account-reset.ts's docblock, two throttle buckets with their reasons (about 20 sends an hour, 60 reads a minute), and the cross-user fixtures (A, no friend of B's, never sees B's row). Specs: the first result stays against a better later one; a race; yesterday accepted and the day before refused; an impossible result; a banned and a frozen account refused, left off a friend's list, and back after the hold; two card codes ranked apart; no friends. Acceptance: api-time lint, both typechecks, unit and integration tests.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
pmd-online: the Daily Card's friends ranking: sending the result, the dialog and the manual
key: friend-board-client
touches: apps/pmd-online/src/app/features/colosseum/lib/colosseum-daily.ts, apps/pmd-online/src/app/features/colosseum/lib/colosseum-daily.spec.ts, apps/pmd-online/src/app/features/colosseum/lib/colosseum-daily-board.ts, apps/pmd-online/src/app/features/colosseum/lib/colosseum-daily-board.spec.ts, apps/pmd-online/src/app/features/colosseum/services/colosseum-daily-board.service.ts, apps/pmd-online/src/app/features/colosseum/services/colosseum-daily-board.service.spec.ts, apps/pmd-online/src/app/features/colosseum/services/colosseum-daily-board-fetch.ts, apps/pmd-online/src/app/features/colosseum/services/colosseum-run.service.ts, apps/pmd-online/src/app/features/colosseum/services/colosseum-run.service.spec.ts, apps/pmd-online/src/app/features/colosseum/ui/dialog/colosseum-daily-board-dialog/**, apps/pmd-online/src/app/features/colosseum/ui/colosseum-phase-panel.component.ts, apps/pmd-online/src/app/features/colosseum/ui/colosseum-hud.component.ts, apps/pmd-online/src/app/features/colosseum/ui/colosseum-hud-run.component.spec.ts, apps/pmd-online/src/app/features/wiki/wiki.content.ts, apps/pmd-online/src/app/features/wiki/wiki.content.spec.ts, apps/pmd-online/src/app/shared/config/balance.config.ts, apps/pmd-online/public/i18n/en.json, apps/pmd-online/public/i18n/es.json, apps/pmd-online/public/i18n/ja.json, apps/pmd-online/i18n/translation-state.json, apps/pmd-online/src/app/i18n-keys.spec.ts, apps/pmd-online/docs/design/64-colosseum.md
apps: pmd-online
depends_on: friend-board-api, #7543, #7544
pmd-online doc 64 §16.7 is the authority, §16.7.7 for the screens. The record's `day` gains an optional `sent` (counted, another result was first, or too late), read tolerantly, no schema bump. ColosseumDailyBoardService sends a finished, unsent day on SavePushedEvents, as LanternWallService does, so a guest's or another account's save is never sent; a hold (accountHoldIn) or no answer leaves it unsent for the next push; writing `sent` does not mark the save dirty again. Its requests are a lazy chunk (colosseum-daily-board-fetch.ts, on seeded-attempt-fetch.ts's pattern, over pmdRoute), with the timeout in BALANCE. The dialog is marked onlineOnly and follows SeededBoardDialogComponent: Today and Yesterday, a plain table, ngx-ui only, every state of §16.7.7's table, the player's card code first and the others under their own heading; opening it with an unsent result asks for a save push first. Before today's own run has ended it shows names only (Q-F2). The start panel and the day's result open it, and the result says where the result stands. The Colosseum's manual page says who sees the ranking, that the first result of the day counts, and that rank pays nothing. Keys in en, es and ja, then pnpm run i18n:state. Specs: COLOSSEUM_DAILY_RULES equals BALANCE.colosseum, and colosseumDailyResultFits accepts every result the real reducer can end on (all outcome sequences, bet and no bet, stall spending from nothing to the whole purse); sending once, again after no answer, never for a guest; each state's words. Set this section's status to built. Acceptance: eslint on the changed files, typecheck, test:dir on every changed folder, the AOT run for src/app/features/colosseum, validate:story-keys, i18n:state -- --check, lint:spelling, lint:doc-followups.
FLEET_TICKET_END
```

#### §16.7.10 As built: the game's half (2026-12-25)

- **Sending** is `ColosseumDailyBoardService`, listening from boot
  (`provideColosseumDailyBoard`), because a result can outlive the visit it was
  won on. A finished Daily Card asks for its save push soon
  (`markDirty({ soon: true })`) and does not wait for the five-minute window.
- **An answer belongs to the session that asked.** When the account changes
  between the push and the send, nothing is sent. When it changes before the
  answer, nothing is written.
- **`friend-board.impossible` leaves the result unsent.** This build's rules
  allow every result its reducer can end on (`colosseum-daily-board.spec.ts`),
  so that refusal means a server a release behind. The result goes up again
  until its day closes.
- **"Too late to count" shows beside the next card.** A day stays open until
  the one after it ends, so a late result is never today's. The start panel
  names its day until a newer card is started.
- **"Until you finish" is the account's.** A result from another save slot or
  device is on the ranking, so today's results show in this save as well.
- **The player's own result** has a line above the table while the ranking has
  no row for it: waiting, too late or held.
- **A ban is also read from the online standing**, so it is said with nothing
  left to send. No route tells the game about a review except a refused send,
  so an account under review whose result went up before the review began
  finds its row missing with no reason given.
- **The rows are text**, with no portraits, as on the seeded runs' friends
  board.

#### §16.7.11 The ranking at its limits (2026-12-25)

The owner asked what happens at the extremes, "a hundred bouts" for one. A
card has 6 bouts at most (`BALANCE.colosseum.bouts`), so a hundred cannot
happen: a result with more than 6 is refused in the save, by the server and in
its answer. What can be large is the list, 100 friends and the player.

- **The player's own row is in view as a day opens.** When the top of the list
  does not show it, the list opens scrolled to it, in the middle. It is kept
  in view as the dialog grows to its height and as a phone is turned, until
  the player scrolls.
- **On a computer** it is the table, its headings over the rows as they scroll.
- **On a phone, and on a computer at the largest text size,** each result is a
  block: rank and player, then the rest, with the headings of the two numbers.
  Six columns there broke words letter by letter.
- **No text widens it.** The columns are shares of the table's width, and
  every cell wraps inside its own.
- **There is no Close in the footer.** The frame's X, B and Escape close it,
  as in the other dialogs, and the rows have the room.

Measured in a browser: 100 friends on one card and on 100 different cards, the
player's row 61st and first; the longest generated name (`Thoughtful
Masquerain #9999`) and the longest chosen one (12 characters, Latin and
Japanese, alone and with `#9999` after it, which is more than the game
allows); every way a run can end, 5,400 Poké among them; at 360x640, 390x844,
844x390 and 1280x720; text size 1 and 2; in en, es and ja. In all 72 cases no
text left its cell, no word broke except a name of 12 wide letters, nothing
scrolled sideways, and the player's row was in view. Arrow keys, Page Up and
Down, Home and End, the d-pad and triggers, a finger and a wheel scroll it.
A hundred letters put into the Bouts column left the table's width as it was.

---

## §17 Renown

_Planned 2026-12-22 for #6471 by fleet job 11247, after the owner unfroze it
that day ("unfrozen, go ahead. Plan it"). Built, and open to players since
2026-12-25 (§17.7 to §17.10). §17.2 holds the questions the owner answered,
all as recommended; the owner later changed the neck piece from a sash to a
medal (§17.10). §16 is the Daily Card (#6469)._

v1 §1.5's rule stands: Renown unlocks looks, **never power and never Poké**.

### §17.1 In one screen

- Every bout you win in the Colosseum earns **Renown**: 1 for bout 1, 2 for
  bout 2, up to 5 for bout 5, and 10 for the Final. A perfect run is 25.
- Renown only goes up. Losing, cashing out and running out of hearts take
  none of it away.
- It opens four looks, in order, each for good. Two change your arena and two
  are worn in town:

| Renown | Look | Where it shows |
|---|---|---|
| 10 | **Flag colors**: pick the color of the flags along the arena's rim | your arena |
| 40 | **Arena Medal**, a neck piece | worn, wherever your Pokémon is |
| 100 | **Your starter's fans**: a block of its species in the front seats | your arena |
| 250 | **Champion's Laurel**, a hat | worn, wherever your Pokémon is |

- The start panel says how much you have and what comes next. A **Renown**
  button beside it lists all four and holds the two arena choices.

### §17.2 Questions for the owner

- **RN-1. What earns it?** (a) Each bout won gives its own number, and the
  Final 10. (b) v1's rule: 1 a bout, and 5 more for winning the Final.
  **Recommend (a).** With a flat 1, replaying bout 1 and cashing out earns
  almost as fast as playing on (§17.3).
- **RN-2. Kept or spent?** (a) Kept: each look opens by itself at its number.
  (b) Spent at a counter, in any order. **Recommend (a).** There is nothing
  to save up for or regret, and the arena gets no second currency beside the
  purse.
- **RN-3. What does it open?** (a) The four looks above, at 10, 40, 100 and
  250: about 2, 5, 12 and 30 runs for an average player. (b) v1's list:
  banner colors, a crowd emote, your team name on the board, a wall plaque.
  (c) Also v1's special cards, such as a Legends Night. **Recommend (a).** It
  needs no new art order. The special cards change how hard a run is, so
  they are not cosmetics.
- **RN-4. Who else sees it?** (a) Only the two worn pieces, as others see any
  accessory. (b) Also your Renown number on your player card. **Recommend
  (a).** The number lives in your own save, where an edited save can say
  anything, and you dropped the Play Yard's titles on 2026-11-18.
- **RN-5. Which runs count?** (a) All of them at the same rate, a Daily Card
  run or one with your own Pokémon included. (b) Ordinary runs only.
  **Recommend (a).** It is one arena, and a look gives nobody an edge.
- **RN-6. What about runs already played?** (a) Everyone starts at 0. (b) A
  one-time 10 Renown for a save that has finished a run, which opens the flag
  colors at once. **Recommend (a).** The game kept only each player's latest
  run, so it cannot credit the rest fairly.
- **RN-7. What is it called?** (a) **Renown**; es **Renombre**; ja **名声**.
  (b) Fame; es Fama; ja 人気. **Recommend (a),** the word this design has
  used since v1.

### §17.3 How it works

Decided by this plan, given the recommended answers:

- **The record** is a new entry in `profile.settings`,
  `colosseum.renown.v1`: a JSON string `{ points, flags, fans }`, with the
  chosen flag color and whether the fans are seated. Which looks are open is
  worked out from `points` and never stored. No schema bump and no new
  collection.
- **It is earned at the settle**, in the same `mutateProfile` that settles
  the bout. `settleArmyBout` settles a bout once, so a reload, a double click
  or a second tab cannot earn it twice. A card called off keeps what its bouts
  earned.
- **The run's receipt does not change.** The gain is read off the settled
  bout (`last.bout` and `last.outcome`), so `colosseum.run.v3`, the sim, the
  bank and `simVersion` stay as they are.
- **An unreadable record is left alone.** The bout still settles and pays, no
  Renown is added, and the Renown dialog says it cannot be read. Writing over
  it would throw the player's points away.
- **The two worn pieces** are ordinary earned wardrobe pieces
  (`earnedBy: 'colosseum-medal'` and `'colosseum-laurel'`), drawn in code like
  the café's hats. The wardrobe is a second document, so a crash can fall
  between the two writes. Each visit to the arena therefore grants again
  whatever the points say is owed; `grantMilestone` writes nothing when the
  piece is already owned.
- **The flags** are the koi flags on the north rim, and four more on the
  pit's north wall once the look is open (§17.8). The gate banners and
  the start lines keep Red and Blue, because they say whose side is whose.
  The 3D view reads each prop's tint from the 2D scene, so it follows.
- **The fans** are the species, in the coat, of the first Pokémon in the
  run's army. Starters are small (§1.2), so they hide nobody. They take common
  seats in the north stand's front tier and never a legend's. Both views draw
  the one crowd plan.
- **The numbers** are `BALANCE.colosseum.renownPerBout` ([1, 2, 3, 4, 5, 10])
  and `renownSteps`. After launch a step may go down but not up: raising one
  would close a look somebody already has.
- **The switch** is `BALANCE.colosseum.renownOpen`, on since the launch
  (§17.10). While it is off nothing is earned, nothing shows, and the two
  pieces are not in the wardrobe.

**The pace**, worked out from `steady`'s win shares and the 2 hearts (§9.6),
not simulated:

| | Renown a run | Bouts a run | Renown a bout |
|---|---|---|---|
| Play on, (a) | 8.4 | 4.5 | 1.9 |
| Win bout 1, cash out, start again, (a) | 0.7 | 1 | 0.7 |
| Play on, a flat 1 and 5 for the Final | 3.6 | 4.5 | 0.8 |
| Win bout 1, cash out, start again, the same | 0.7 | 1 | 0.7 |

### §17.4 The screen

- **The start panel** gains one line, "Renown 37. Arena Medal at 40.", and a
  **Renown** button (`libGameBtn variant="secondary"`). With all four open it
  says only the number. Start stays the primary action and keeps the focus.
- **The result card** gains "+3 Renown" under the prize, and "New: Arena
  Medal" when the win opened a look. The Final says it too. The HUD's live
  region reads both.
- **The dialog** (`ui/dialog/renown-dialog/`, on `PmdDialogFrameComponent`)
  lists the four looks in order. An open one says so in words; a closed one
  says what it needs. Under Flag colors is one button per color, named in
  words, with `aria-pressed` on the chosen one. Under the fans is an on and
  off button. A worn piece says to put it on in the Wardrobe.
- A choice is saved as it is pressed and shows in the arena the next time the
  arena is built, at the next pit or the next visit.
- Keyboard, pad and touch are the lib's. The dialog opens over the HUD's
  input claim, as How to play does.

### §17.5 Delivery

| Ticket | What | Waits on |
|---|---|---|
| 1. Core | the record, earning it at the settle, and the choices, switched off | the answers to §17.2 |
| 2. Screen | the start panel's line, the result's line, the dialog, and every string | 1 |
| 3. Arena | the flag colors and the starter's fans, 2D and 3D | 1 |
| 4. Wardrobe | the Arena Medal and the Champion's Laurel | 1 |
| 5. Launch | the switch, the item manifest and the manual | 2, 3, 4 |

Tickets 2, 3 and 4 share no file, so they can run side by side.

### §17.6 Files shared with the tickets of §15 and §16

Seen from the plans: §15.6's five tickets (#7561 to #7565, taken in that
order) and the Daily Card's three lanes (#7542 run core, #7543 arena screen,
#7544 manual). Their own `touches` could not be read from this checkout, so
check them on the board before starting. A shared file means the two tickets
take turns; none of them needs the other's code.

| File | This plan | Also edited by |
|---|---|---|
| `services/colosseum-run.service.ts` and its spec | 1 | #7561, #7542 |
| `shared/config/balance.config.ts` | 1, 5 | #7561, #7564, #7565 |
| `ui/colosseum-phase-panel.component.ts` | 2 | #7543, #7565 |
| `ui/colosseum-hud.component.ts`, `ui/colosseum-hud-run.component.spec.ts` | 2 | #7562, #7543 |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json`, `src/app/i18n-keys.spec.ts` | 2 | #7562, #7543, #7565 |
| `scenes/colosseum.scene.ts` | 3 | #7562, #7563 |
| `features/wiki/wiki.content.ts` and its spec | 5 | #7544, #7565 |
| this document | 5 | #7565, and any lane that records what it built |

Not shared: ticket 4's wardrobe files, the crowd plan, and the new files.
This plan does not touch `colosseum-army.ts`, `colosseum-army-receipt.ts`,
the army picker, the presenter or the harness, where most of §15 and §16 is
built.

### §17.7 As built: the core (2026-12-24)

- `lib/colosseum-renown.ts` holds the pure rules, and
  `services/colosseum-renown.service.ts` the signals the screen and the arena
  read: `points`, `openLooks`, `nextLook`, `flags`, `fans`, `unreadable`, and
  `gain`, what the latest settled bout earned and the look it opened.
  `choose()` saves an arena choice.
- The flag colors are as painted, gold, green, violet and teal
  (`RENOWN_FLAG_COLORS`, with the tints in `RENOWN_FLAG_TINTS`). There is no
  red and no blue, which say whose side is whose in the pit.
- A choice shows only while its look is open, and with the switch off every
  signal says 0 and closed.

### §17.8 As built: the arena (2026-12-25)

- `scenes/colosseum-renown-looks.ts` holds the two rules: a flag's tint, and
  who the fans are. `ColosseumScene.placeProps` and `castCrowd` ask
  `ColosseumRenownService`, so a closed look or the switch being off leaves
  the arena as it was. The 3D view needed no edit.
- The fans are eight seats side by side in the north stand's front tier, as
  near its middle as they fit. Where a legend or an aisle breaks every row of
  eight, the block sits across an aisle. They take nothing from the
  bout's seed, so everybody else, the legends included, sits where they sat.
- A new run's starter re-seats the stands even when it meets the same
  opponent. A run that is over has no fans at the next casting.
- **Four more of the same flags stand on the pit's north wall** once the look
  is open, in the chosen color (`renownWallFlags`): one at the foot of the
  stair either side of the gong, and one on each end of the wall. The owner
  chose this on 2026-12-25, because the camera leaves the rim out of the
  picture: in 2D on a 16:9 screen the rim is 4 to 7 tiles above the top of the
  view, and in 3D only the Final's pit shows any of it. A player who has not
  opened the look has no flag on the wall.
- The wall flags are in full view between bouts, while placing, and through a
  bout in the small pit. While the Final is fought, the top bar covers their
  upper half.

Pictures (`previews/renown-arena/`): [the wall in the five colors, 2D over
3D](previews/renown-arena/flag-colors.png), gold flags and a Vibrava's fans in
the small pit in [2D](previews/renown-arena/small-pit-2d.png) and
[3D](previews/renown-arena/small-pit-3d.png), and [violet flags and a shiny
Quilava's fans in the Final's pit](previews/renown-arena/final-3d.png).

### §17.9 As built: the screen (2026-12-25)

- The start panel's line and Renown button sit between the Daily Card and
  Marowak's line. A record that cannot be read says so in the line's place.
- The Final's result is the Champion screen, so that is where its "+10
  Renown" and "New: Champion's Laurel" go, under the payout.
- The dialog opens with the focus on the flag color in use, or on Close while
  the flags are closed. The buttons of a closed look are drawn and disabled,
  so the player sees what is coming. A choice that could not be saved says so.
- The two worn pieces go by their wardrobe names (`story.wardrobe.arena-medal`,
  `story.wardrobe.champion-laurel`), and every string of the feature is in,
  the wardrobe's four rows included.
- Pictures: `docs/design/previews/colosseum-renown/`. The first three were
  taken again at the launch, with the medal, and the fifth shows it worn.

### §17.10 As built: the launch (2026-12-25)

- `BALANCE.colosseum.renownOpen` is `true`. Everyone starts at 0 (RN-6), and
  the next bout won earns the first Renown.
- **The neck piece is a medal, not a sash** (owner, 2026-12-25): gold on a
  violet ribbon, `arena-medal`, earned by `colosseum-medal`, in the same slot
  and at the same 40 Renown. Renown had never been live, so no save named the
  sash, and it was renamed with no alias.
- Both worn pieces are in `ACCESSORIES`, the wardrobe and the item manifest. The
  wardrobe says what a locked one needs.
- The manual's Colosseum section has a Renown topic: what earns it, that it is
  never lost or spent, the four looks with their numbers, and that it gives no
  power and no Poké. Its numbers are read from `BALANCE`, and the topic goes
  if the switch does.
- `e2e/tests/colosseum-solo.spec.ts` asserts that a won bout says its Renown.

---

## Open items

Checked against the code on 2026-12-12. The #3120 children are built
(§10); this is what the design still leaves undone.

- #6467 done **Giant's Belt does nothing in the army run** (§9.4): bouts are
  N v N, so no side is ever outnumbered two to one. Dropped from the army's
  offers on 2026-12-14.
- #6468 done **Marowak's "How does this work?" line at the arena** (§10.6,
  the manual's as-built note): built on the run's start step, 2026-12-14.
- #6469 done: **the Daily Card, a seeded daily army run** (§16; §14 call 3,
  v1 phase 7). The run core (#7542), the arena screen (#7543, §16.6) and the
  manual's part (#7544, §16.5) are built, 2026-12-23.
- #7613 done, #7615 done **Friends see each other's Daily Card results in a
  ranking** (the owner's change to Q-D5, 2026-12-22): the shared rules and
  routes, and the game's half (§16.7.10, 2026-12-25). The owner approved
  §16.7's three questions as recommended on 2026-12-22.
- #7614 **The ranking's server half in api-time**: the table (with its
  migration) and the two routes (§16.7.5). This repository cannot say whether
  it is live. Until it is, results wait in the save and the ranking says it
  cannot be read.
- #6470 done **Roster mode**: your own Pokémon in the draft (§15). Unfrozen and
  designed 2026-12-22; the owner approved every recommended answer in §15.2
  that day. Built, measured (§15.5) and open to players since 2026-12-24
  (§15.7–§15.10).
- #6471 done **Renown**, cosmetics only, never power (§14 call 5, v1
  §1.5). Unfrozen by the owner and designed 2026-12-22 (§17). Built and open
  to players since 2026-12-25, with a medal in place of the sash
  (§17.7–§17.10).
- none (dropped, #6472) **Watching a party member's run** (§8 M2). The owner
  said no on 2026-12-22: no player asked for it, and the Colosseum gets polish
  first.
- #7240 **The bank still has the odds from before Rough Skin and Iron Barbs
  went physical-only** (§11.6, 2026-12-25): five of its 110 rows are off, two
  of them by 11 to 12 points. It wants `pnpm sim:colosseum bank`, then the
  level check of §13.2 on the new bank. On 2026-12-31 the rows with a two-turn move
  were measured again (§11.7). Of the first 19 of the others, 2 no longer give
  their stored odds (by 1 and 3 points). A new bank calls off every open run
  whose card it does not deal, with the purse and the fee paid back.
- #7240 **The bank still
  has the odds from before Snore and Eruption hit all around** (2026-12-31): 12
  of its 105 rows play differently, one of them by 17 points
  ([measured](../audit/move-ranges-against-the-games.md)). On 2027-01-01
  `3-swarm-813d76f7` measured 19% for red, where the file says 74%.
- #6473 frozen **A co-op army** (§8 M3), for the same reason (owner,
  2026-12-22).
- none (noted, not planned, §8 M4) Versus: army against army, or an async
  ghost army that would need an api-time endpoint.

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
