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
a fair coin returns twice the stake on a correct call; blackjack uses a fresh
single deck and stands on soft 17. Ordinary wins return 2×, naturals 2.5×, ties
1×, and losses 0× (all include the original stake). No split, double or insurance.
Aces count as 1 or 11. Hitting 21 automatically stands.

`CasinoService` writes through `SaveService.mutateProfile`, the same serialized
mutation path as the bank and shops. The current round/receipt is JSON in the
profile's existing scalar extension map (`settings['casino.round.v1']`), so it
is in the **same document as carried money**, included in profile save/sync, and
requires no schema migration. This is a transaction record, not a user preference.
Do not move it to town records or split the debit and receipt into separate writes.

The initial write debits the stake and records the full shuffled deck and hands.
A natural or coin outcome settles in that same write. Subsequent blackjack
commands carry the round id and revision; settlement writes both the result and
credit. A duplicate/stale command is refused without changing money. Closing,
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
