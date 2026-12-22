# Marowak spectator betting

_Provenance: **written by an automated job as a proposal**, not by the owner — PR #147, 2026-09-17, opened by the job runner for automated job #734 / ticket #359. The betting and settlement plumbing shipped in the same PR; the doc's own 'important limitation' is that the lobby had no arena-entry consumer_

The party dialog's spar lobby has one pre-match pool for a **single-game 1v1**.
The lowest party peer ID opens it after the seats are ready. Opening freezes
seats and rules; Start locks the book before broadcasting `dojoStart`. Other
modes and best-of series retain their ordinary, unbettable flow.

This is a fixed-odds house pool, not a transfer between players: the casino's
`BALANCE.casino` stake bounds, increments, win/loss/push returns apply. Carried
Poké and a serialized receipt in `PmdProfile.settings['casino.spar.v1']` change
in one `SaveService.mutateProfile` transaction and mark sync dirty. Banked
money and dojo tickets never fund a wager. No schema migration is required.

## Authority and eligibility

The original pool host is authoritative. Only that host's matching arena,
identified by `DojoStartPayload.bettingPoolId`, may settle it, and only from
its reduced first-game match result. A different floor host cancels the pool;
there is no betting authority migration. Draws and forfeits refund.

The host and both fighters cannot wager, including when the host is watching.
The host validates the transport sender, connected membership, open phase,
unique bettor, pool ID, team and stake. Seats and rules cannot change while
bets are open or the match is running. A peer cannot use the lobby to start
someone else's open betting pool. Incoming pool states must come from the
original host, advance the revision, and retain the seats. Terminal pool IDs
are retired for the session, so stale messages cannot reopen them.

A spectator reserves their stake locally, then sends **one** wager intent.
There is no intent retry or transport acknowledgment dependency. Host pool
snapshots include the accepted wager IDs, teams and amounts. The local UI
shows reserved versus accepted. At lock, an absent wager is refunded. A
result only pays a receipt matching the host's accepted book exactly. This
keeps dropped intents, duplicate clicks, duplicate outcomes and delayed
storage commits from charging twice or losing an unaccepted stake.

Disconnecting a fighter, the host, or an accepted bettor cancels the pool.
Leaving the party refunds locally. A reload refunds the persisted unfinished
reservation before enabling bets. Missing messages/arena entry/results are
bounded by `BALANCE.casino.sparPoolLifetimeMs` (15 minutes); cancellation is
also available to the host. Failed writes preserve the receipt; reopening
with a fresh service recovers unfinished stakes. A corrupt receipt fails
closed. Terminal receipts and money commit atomically, preventing double pay.

## Trust limits

These are casual local-save bets. The existing combat protocol trusts
attacker damage and owner HP. The host can lie, friends can collude, alternate
identities can conceal a fighter, and players can edit or roll back saves.
Refund-on-disconnect can be exploited to avoid a loss. No backend means none
of these can be honestly prevented here. Eligibility prevents the obvious
same-peer conflict, and the bound arena rejects all gameplay intents from
unseated spectators (including attacks, items, revives and swaps); it does not claim anti-cheat or durable distributed
transactions. No host checks another device's actual balance. Payouts are
local, with no escrow transfers between peers.

## Existing arena-entry gap

In this checkout, `DojoSessionService.pendingStart` has **no consumer** and
`DungeonScene` calls `startFloor(floor)` without a sparring payload. The dojo
station's Spar tab was also placeholder copy (since 2026-11-18 it shows the
spar record and points to Play Together, doc 25 §6). Thus the existing party
spar lobby does not launch a playable PvP arena. This change supplies the
betting window there and the verified settlement seam in `FloorSyncService`;
it does not quietly substitute PvE results or build a second arena launcher.

The arena-entry follow-up must consume the identical `dojoStart` payload on
all participants and pass its ruleset, seats **and bettingPoolId** into
`FloorSyncService.startFloor(floor, payload)`. Until that launcher exists, a
pool can open and lock but will refund on cancellation/disconnect/timeout.
Service tests exercise the genuine host-reducer result boundary directly.
(Closed by #159, 2026-09-17: `SparArenaEntryService` consumes the pending
`dojoStart` on every participant, and `DungeonScene` passes the run's sparring
payload, `bettingPoolId` included, into `FloorSyncService.startFloor`.)

## Open items

- none (nothing left undone: the pool and its settlement shipped in #147, and the arena entry the doc waited on shipped in #159; the trust limits above are accepted by design, not unbuilt work)
