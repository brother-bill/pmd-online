# Play Yard casino

_Provenance: **written by an automated job as a proposal**, not by the owner — PR #139, 2026-09-17, opened by the job runner for automated job #695 / ticket #358. The code shipped in the same PR, so this doc describes what exists rather than what was proposed_

Meowth stands at `(664, 336)` on the east edge of the Guild Grounds' Play
Yard, beside the existing game tables. The north map carries the `casino`
anchor. The collision-fixture reach tests check all eight approaches from the
south road and separation from the other stations. He no longer stands in the
square.

## Tabs (2026-09-20)

The counter is ONE dialog with three tabs: **Blackjack**, **Coin toss** and
**Daily Dig**. Each game owns the whole body and is reached without closing
anything.

It was not always. Before this pass the casino dialog held blackjack plus a
button that *closed itself* to open a second dialog; that second dialog held
the paid coin toss and, under the same heading and the same art, a separate
FREE daily coin toss. The owner's complaint was that the result is "cluttered
and hard to reason about" — two different coins in one panel, and the game you
wanted reachable only by losing the one you were looking at.

So: the 50/50 wager is now the **only** coin toss in the game, and the daily is
the Daily Dig below. `CoinFlipDialogComponent` is gone; `CasinoTableComponent`
renders no heading of its own, because the tab is the heading.

The strip is `@angular/aria`'s `ngTabs`/`ngTabList`/`ngTab`/`ngTabPanel` — the
same widget the residents dialog and the register use — so the roles, the
roving tabindex, `aria-selected` and Left/Right are the library's and not a
`role="tablist"` attribute over a hand-rolled strip. Up/Down is handed back to
`DialogService.walkFocus` (`data-pmd-arrow-owner`) so a controller can leave
the strip. Panels do NOT set `preserveContent`: the Dig runs a clock, and a
hidden-but-alive panel would keep a ten-second round running in a tab nobody is
looking at.

## The Daily Dig — the ten-second whack-a-mole (2026-09-20)

The daily used to be a coin flip. The owner replaced it: "the daily coin toss
should be swapped for something else like daily whack a mole game that lasts 10
seconds." The Dig is that game, dressed as Diglett and Dugtrio popping out of
nine holes, and it is free — one round per UTC day.

**Rules.** Ten seconds, a 3x3 board. Diglett is 1 point, Dugtrio 3, and every
fifth hit in an unbroken streak adds a point up to +2. A whack at an empty hole
costs the streak and nothing else — a speed game that subtracts for a
mis-aimed keyboard press is punishing the input method. A mole that goes down
un-whacked also breaks the streak. Every number is in
`src/app/shared/config/daily-dig.config.ts`.

**Payout.** The bands are SHARES of the board rather than fixed scores, because
the board is drawn: a day is 12-20 moles worth 12-33 points (measured over
3,000 seeds), so any fixed threshold is free on a busy day and unreachable on a
thin one. Gold (0.75 of the board's flat value) takes the whole pot, silver
(0.45) the Poké without the item, bronze (0.1) half the Poké. `tierTargets()`
turns each share into the whole number of points the tab advertises *before*
the round — a promise that can be kept on every board, since the targets are
measured against the streak-free score and the streak bonus sits on top.

**Which pot.** The day's prize is still `coinPrizeForDayKey` in
`@singularity/pmd-contracts`, served by `GET /pmd/daily` as `coinPrize` and
computed identically on this side when the server is unreachable. The wire
field keeps the coin name: renaming it is an api-time deploy, not a client
edit.

**Rules in a machine, presentation in a component.**
`shared/lib/minigames/whack-a-mole.ts` is a pure time-stepped state machine —
a sibling of `rhythm-machine.ts` and `fishing-machine.ts`, fed absolute round
positions and containing no wall clock. (_2026-09-28: `fishing-machine.ts`
was retired in `cc4b24a1`, 2026-09-25, "make pond 3d-only"; the sibling today
is `features/fishing/lib/fishing-machine-3d.ts`, whose `tick(nowMs)` /
`press(nowMs)` take the time from the caller in the same way. The rhythm one
is `features/rhythm/lib/rhythm-machine.ts`._) `digSchedule(seed)` draws the whole
board up front (seeded from the day key, so everyone plays the same moles and
reopening the tab cannot reroll a thin round into a generous one), and
`DailyDigComponent` owns only the `requestAnimationFrame` clock, the board and
the save writes. That split is why a ten-second game has unit tests that run in
microseconds.

**The daily is now client-authoritative, and that is a real change.** The coin
flip was resolved by `POST /pmd/daily/claim`: a one-shot reward whose outcome a
client decides is a reward a client always wins, so the server rolled it and
the save mirrored the row. A skill round cannot be traded that way — the server
cannot see which moles were hit — so scoring, pricing, the play-once bound and
the pay-once bound are all in the save now
(`shared/lib/records/daily-records.ts`, `TownRecordsService.recordDailyDig`).
`DailyCycleService.claimCoinFlip` is gone; the route and its contract are
untouched and still deployed, and nothing on this side calls them. What the
server still decides is *which day it is*, which is what makes the day roll
over at 00:00 UTC for everyone regardless of a device's clock.

One thing the daily gained in the trade: it works offline. The coin toss could
not, and said so in an authored line.

**Accessibility.** A hard ten-second limit engages WCAG 2.2 SC 2.2.1 (Timing
Adjustable) and the game relies on its **Essential exception** — reacting
inside a mole's window is the activity, so a round with the clock extended or
the moles slowed is not the same game scored more kindly. (The Real-time
exception does not apply: nothing here is synchronized with another player.)
What the exception does not excuse is handled outright: the clock never starts
by itself (an explicit Start, then an announced 3-2-1), the round is free, and
losing costs nothing but the day.

The board is an `@angular/aria` `role="grid"` with a roving cursor, so arrows
move and Enter/Space whacks, and the D-pad drives the same path through
`DialogService`'s arrow forwarding with nothing registered by the dialog. Keys
**1-9** whack a hole outright, so a keyboard round is about the moles and not
about travel; mole lifetimes (900-1300ms) are sized for that path rather than
for a mouse. Holes are 64 authored px inside a pane whose `zoom` never drops
below `MIN_UI_MAGNIFICATION` (1.3), so 2.5.8's 24px floor holds at every
magnification. A mole is a portrait plus a text label, never a color; the
hit/miss tint sits on top of a label that already says what happened. Nothing
flashes — one 180ms fade on one hole, and a hole cannot change more than about
three times a second by construction. `prefers-reduced-motion` drops the rise
animation.

**What a reset costs.** The stored daily record changed shape outright rather
than gaining a migration (there are no users, and the owner asked for the
schemas to be right rather than compatible): `pmdTownRecords.daily` now holds
`digDay/digScore/digTier/digItemId/digMoney/digAt/digPaid` where it held
`coinFlip*`. Nothing reads the old fields, so an existing save simply looks
like it has not played today. The cost of the change is one day's daily.

All betting rules live in `BALANCE.casino`: 10–50,000 carried Poké in steps of 10
(the ceiling was 1,000 until 2026-09-29, see §Stakes and arrival below);
a fair coin returns twice the stake on a correct call. Blackjack uses the following
house rules, checked against [Bicycle's blackjack rules](https://bicyclecards.com/how-to-play/blackjack)
and the [Washington State Gambling Commission's blackjack description](https://wsgc.wa.gov/sites/default/files/2024-03/Blackjack%20Game%20and%20Special%20bets%20-%20Description_WA-specific_v1.0.1.pdf).
Casino rules vary; this is the Play Yard's declared table, not every casino variant.

| Rule | Play Yard |
| --- | --- |
| Natural blackjack | Original two-card 21 pays **3:2 profit** (2.5× stake returned). Two naturals push. Dealer blackjack is checked before player actions, so added wagers cannot lose to an unseen natural. |
| Dealer | Stands on **all 17s**, including soft 17. Draws below 17 only if at least one player hand has not busted. |
| Double down | Any first two cards, including after splitting non-aces. Pays one additional matching stake, draws exactly one card, then stands. The opening bet limit does not cap the resulting doubled stake. |
| Split | Equal blackjack values (including mixed ten-value ranks), once into **two hands**. Costs a matching stake. Play the first hand before dealing the second hand's next card. Each hand settles separately against the same dealer. |
| Split aces | Exactly **one additional card per ace**, then both stand. No resplitting. |
| Split 21 | An ordinary win, **never** a 3:2 natural. A hit reaching 21 automatically stands too. |
| Insurance / even money | **Not offered.** These optional side bets need an extra decision and settlement phase; this table concentrates on the main-hand game. |
| Surrender | **Not offered.** A deliberate no-surrender house rule keeps every paid hand in play. |
| Shoe / reshuffle | **One 52-card deck**, freshly shuffled before **every round**, never mid-round. This retains the existing deterministic receipt format; there is no persistent shoe or cut-card penetration. |
| Settlement | Ordinary win returns 2×, push 1×, loss 0×. Returns include the stake. Split results show each hand's return plus the total round return; the round label compares the return with all stakes paid. |

Aces count as 1 or 11; the table labels a total soft only while at least one ace
still counts as 11. Unavailable double/split actions remain visible but disabled;
added stakes require carried money, never bank savings.

`CasinoService` writes through `SaveService.mutateProfile`, the same serialized
mutation path as the bank and shops. The current round/receipt is JSON in the
profile's existing scalar extension map (`settings['casino.round.v1']`), so it
is in the **same document as carried money**, included in profile save/sync, and
requires no schema migration. This is a transaction record, not a user preference.
Do not move it to town records or split the debit and receipt into separate writes.

The initial write debits the stake and records the full shuffled deck and hands.
A natural or coin outcome settles in that same write. Subsequent blackjack
commands carry the round id and revision; extra split/double debits, state changes,
and any settlement credit share one write. Each hand keeps its own stake and
result. Legacy receipts without a hands array resume through a single-hand adapter;
the original bet and active-player mirror remain compatible. A duplicate/stale command is refused without changing money. Closing,
reloading or a failed write cannot grant a refund or duplicate a payout. An
unfinished hand resumes on the next visit and blocks another wager. Only the
latest receipt is needed because ids increase monotonically.

Every shuffle selection uses `randInt`; the coin uses one `chance` draw. Random
values are prepared outside the pure profile mutator. Replaying a blackjack
command draws from its persisted deck, so it never rerolls on reload. Gambling
only changes carried money; the bank balance is never debited or credited.

The dialogs use the shared frame and native buttons/range controls supported by
DialogService's keyboard/gamepad navigation. Results are live text, the dealer's
hole card stays hidden during play, and rules/results distinguish gross returns
from profit. English, Spanish and Japanese copy is keyed under `story.casino`.


## Stakes and arrival (owner decision, 2026-09-29)

The owner: "coin toss and blackjack should allow you to bet a lot more
pokedollars, also blackjack immediately begins when talking to meowth which
stops you from going to other tabs." The calls below were delegated to the
operator and made that day.

**Limits.** `maxBet` 1,000 → **50,000**; `minBet` stays 10 and the stake grain
(`betStep`) stays 10 at every size. The slider's top is `betCap(money)` — the
table limit or the carried Poké, whichever is less — so it never offers a stake
the purse cannot cover, and a stake a loss leaves uncovered comes down to the
new cap when the receipt lands. Payout ratios are unchanged. The bank is still
never touched.

**Quick stakes.** Under the slider: **100 / 1,000 / 10,000 / Max / ½ / ×2**
(`BALANCE.casino.quickBets` holds the three presets). A big stake is one press
instead of thousands of 10-Poké slider steps, which is why the grain did not
have to scale. ½ halves down to the grain and never under 10; ×2 doubles onto
the cap. A preset over the purse stays in the focus walk as `aria-disabled`,
and pressing it — or ×2 at the cap — changes nothing and says why in a polite
status line ("You carry 3,000 Poké, not enough to stake 10,000", or the table
limit at 50,000). With under 10 Poké carried the row, the slider and the bet
commands are disabled and the same line says so. Every quick button is a
native button (keyboard, the pad's dialog walk, touch), at least 24px, with an
accessible name that begins with its visible label.

**Spar pools keep 1,000.** The dojo's spectator pool shared `maxBet` and
validates PEER wagers with it (`isSparWager`), so raising it there is a wire
change between game versions; it now reads `BALANCE.casino.sparMaxBet`
(1,000) and was not part of the request.

**Arriving deals nothing.** No code path ever bought a hand on open; what the
owner saw was the felt. Opening Meowth's counter now lands focus on the tab
strip with an EMPTY blackjack table and a "No hand in play" line, and a hand
starts only on the player's own **Bet & deal**. Before this, the last receipt
was laid out as cards on arrival, which reads as a hand already dealt. A hand
that settled on an earlier visit is now a single "Your last hand" result line;
a hand dealt this visit stays on the felt once it settles, as before. With no
hand in progress, every tab switches freely.

**A paid hand in progress keeps today's rule.** One left unfinished on an
earlier visit is still owed its play (no surrender, above): it resumes on the
Blackjack tab, and the Coin toss tab refuses a second wager until it is played
out. Switching tabs mid-hand is allowed and loses nothing, because the hand is
in the save. Each paid tab now has its own table instance, so the tab coming
back re-reads it. They used to share one, which carried a receipt, a busy
flag and a deal animation across the switch.

## Card presentation and asset audit

The table uses the existing shared dialog frame, PMD gold/panel colors, pixelated
`item/Money_Yellow.None.png` Poké art (the `poke_money` item registry entry), and
composed cream card faces with a geometric emblem/back. The committed `objects`,
`icon`, and `bg` sheet manifests contain no playing-card or casino-chip entries;
there is no full card-face/back atlas to reuse. Live CDN manifest/image requests
returned HTTP 403 in the job environment, so live image rendering was not verified.
No replacement bitmap assets were generated. The existing deck stores ranks, not
suit identities, so these are deliberately **rank-only** cards with decorative
emblems; blackjack never uses suits to decide a hand.

Opening cards alternate player/house with one deal animation per card. Later hits
and split cards animate individually; dealer settlement flips the existing hole
card before any dealer draws. Controls stay locked while presenting the committed
receipt. Closing during animation cannot cancel a bet; reopening displays the saved
state immediately — for blackjack, a hand that SETTLED on an earlier visit is
one "Your last hand" result line rather than cards on the felt (§Stakes and
arrival). Reduced-motion preference removes both animations and their
presentation delays.

Turn text and a highlighted hand identify the active player; soft/hard/bust total
badges and per-hand Poké wagers remain visible. The house shows its upcard value
plus `?` until reveal; its hidden rank is absent from card text and accessible labels.
A stable live region announces progress/results. Native buttons, a native bet range,
and the rules disclosure (explicit tab stop) work with the shared keyboard/gamepad
navigation. Focus returns to an available action after a command when the player's
focus was on this table. E2E keyboard/gamepad and rendered visual checks remain CI
work for automated jobs.

## Open items

- none (nothing left undone: the counter, its three tabs, the Daily Dig and the 2026-09-29 stakes all shipped; insurance and surrender are declined house rules, and the last paragraph's e2e and visual checks record what job #695 could not run, not planned work)
