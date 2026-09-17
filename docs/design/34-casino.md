# Play Yard casino

Meowth stands at `(664, 336)` on the east edge of the Guild Grounds' Play
Yard, beside the existing game tables. The north map carries the `casino`
anchor. The collision-fixture reach tests check all eight approaches from the
south road and separation from the other stations. He no longer stands in the
square.

The casino opens house blackjack and Meowth's existing coin dialog. That dialog
now contains paid heads-or-tails and a separately labeled free daily toss. The
free toss retains its server-authoritative claim, reward ledger and daily limit.

All betting rules live in `BALANCE.casino`: 10–1000 carried Poké in steps of 10;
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


## Card presentation and asset audit

The table uses the existing shared dialog frame, PMD gold/panel colors, pixelated
`item/Money_Yellow.None.png` Poké art (the `poke_money` item registry entry), and
composed cream card faces with a geometric emblem/back. The committed `objects`,
`icon`, and `bg` sheet manifests contain no playing-card or casino-chip entries;
there is no full card-face/back atlas to reuse. Live CDN manifest/image requests
returned HTTP 403 in the fleet environment, so live image rendering was not verified.
No replacement bitmap assets were generated. The existing deck stores ranks, not
suit identities, so these are deliberately **rank-only** cards with decorative
emblems; blackjack never uses suits to decide a hand.

Opening cards alternate player/house with one deal animation per card. Later hits
and split cards animate individually; dealer settlement flips the existing hole
card before any dealer draws. Controls stay locked while presenting the committed
receipt. Closing during animation cannot cancel a bet; reopening displays the saved
state immediately. Reduced-motion preference removes both animations and their
presentation delays.

Turn text and a highlighted hand identify the active player; soft/hard/bust total
badges and per-hand Poké wagers remain visible. The house shows its upcard value
plus `?` until reveal; its hidden rank is absent from card text and accessible labels.
A stable live region announces progress/results. Native buttons, a native bet range,
and the rules disclosure (explicit tab stop) work with the shared keyboard/gamepad
navigation. Focus returns to an available action after a command when the player's
focus was on this table. E2E keyboard/gamepad and rendered visual checks remain CI
work for fleet jobs.
