# 24 — Pelipper's Trade Post: trading, parcels, and the market

_Provenance: **written by the owner** (PR #18, 2026-09-11). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09. Feature document under
[doc 19](19-town-features.md) — §4 (identity), §5 (authority), §6 (text) and
§8 (shared infrastructure) of that document bind this one. Binds also to
[doc 09](09-persistence-and-api.md) (the client-authoritative save) and to
[doc 21 §6](21-progression-web.md) (offline). The owner's ask: "trading
items/pokemon between players, a market economy (use backend to allow
players to list items and have a money market economy), trade."_

_Second pass, 2026-09-09 (owner decision): **the market is server-authoritative.**
Client-authoritative things — everything in the local save — are never
tradeable and never enter the market; only server-authoritative items,
Pokémon and Poké (the **Post Vault**, §2) can be listed, bought, sold or
parceled. The first pass's trust-at-deposit model is gone; §2.1 says why._

**The one sentence a reader needs before anything else:** the save is
client-authoritative and the server validates *shape*, not *value*
(`PmdService.putSave`, `apps/api-time/src/app-modules/pmd/pmd.service.ts:65-87`
copies the blob and trusts `savedAt`), so **nothing in the save is ever
allowed to touch the market**. The market trades only things the server
minted itself and has held since — and §5 lists every safeguard that keeps
that true.

---

> **2026-09-09 addendum — the Guild Register ([doc 28](28-guild-register.md)).**
> The owner decided that only *verified* (server-minted) Pokémon and items may
> enter the market. `PmdVaultPokemon` below is folded into doc 28's
> `PmdRegisteredPokemon` (a vault Pokémon is a register row with
> `holder: 'vault'`); the mint sources are starter / partner / raid / vault /
> event; every list route uses doc 28 §7's keyset paging helper. Read doc 28
> §2–§4 before §3 here.

> **2026-10-04 addendum — in-session player trade ([doc 54](54-player-trade.md)).**
> The owner decided (doc 53 §13) that players may hand bag items, materials
> first, to each other inside a live party session. That is a P2P hand-off
> between two client-authoritative saves. It never touches the Post Vault,
> the market or Imports, and everything this document says about what may
> enter the market is unchanged. "Never tradeable" below means never tradeable
> **through the Trade Post**.

## §1 Fiction: the Post

Doc 20 §4.2 gives Pelipper a disposition (postal regulation 7-C), a want (the
mail to be *correct*, more than he wants it to arrive), and a grudge (Team
Rascal's unlicensed mailbox). The Trade Post is his building, and its three
counters are his three moods:

| Counter | What it is | Pelipper's view of it |
|---|---|---|
| **The Market board** | Public listings from players' **Vaults**: an item or a Pokémon, a quantity, a price in vault Poké. Anyone signed in may buy | "A listing is a *declaration*. Fill it in properly." |
| **The Vault** | Your server-held goods: what you bought, won from the Post's own rewards, or were sent. Withdraw to your bag, storage, roster or bank — one way | "Regulation 7-C, subsection one: the Post holds what the Post has *counted*. Your satchel is your own affair." |
| **Kecleon Imports** | A server-run stall inside the Post selling vault goods for vault Poké, stock rotating on the day key | "He is *licensed* in here. I checked." |
| **Parcels** | Direct offers between two players — I give this, I ask for that — accepted or declined asynchronously | "Regulation 7-C, subsection four: a parcel is not *sent*. A parcel is *lodged*." |
| **Mail** (later) | Letters; the Rascal mailbox arc (doc 20 §4.3) runs through it | "That is not a stamp. That is a leaf." |

**Unlock** is doc 19 §3.1 row 6: `{ kind: 'rank', tier: 2 }`, with the slow
path `{ kind: 'cleared', dungeonId: 'tiny-woods', times: 3 }` — Pelipper
counts deliveries, and three trips through Tiny Woods count as three. The
unlock scene is `square.post` (§7). Before it, the Post is a forgotten place:
a shuttered counter and a walk-up line (`story.square.post.closed.1`).

**Sign-in** gates *actions*, never the door. A guest opens the Post, reads the
board, and sees one authored affordance on every write action — the
bulletin-board pattern (`bulletin-board-dialog.component.ts:390` `signedIn =
this.auth.isSignedIn`, template branch at `:182`). Doc 19 §4: "a guest
reaching the Trade Post can still read the market and post nothing."

**Offline face** (doc 19 §7): the board shows the last cached page with a
"cached at" line, or Pelipper's authored delay line if there is none;
**nothing is ever simulated offline** — no listing, no buy, no withdrawal, no
parcel — because every one of them is a server write against a server-held
row. A sale that evaporates is worse than no sale (the coin-flip rule from
ticket #153), and a vault that exists only on the server cannot be pretended
at. The Import stall's stock for the day is cached read-only.

---

## §2 The trust model: two inventories, one door, one direction

### 2.1 Why the first draft was wrong

The first pass of this document tried to let the local save *feed* the
market: list from your bag, deposit from your bank, and let the server
"trust the deposit, bound the damage, keep the receipts". Its own worked
exploit ended with "six Reviver Seeds entered the economy, and that is the
design working as intended." The owner's answer is the right one: a market
whose supply can be forged at all is a market whose prices mean nothing to
the honest player, and a bound is not a safeguard, it is a budget for
cheating. Everything that made that draft complicated — sync-first checks,
expected-delta reconciliation, a documented "Tier B" — existed to paper over
one fact: **the server cannot know what a client has.** So the server no
longer tries to. It knows what *it* has given out, and that is the only thing
it trades.

### 2.2 The two inventories

| | **Local save** | **Post Vault** |
|---|---|---|
| Where | RxDB (`core/services/database/`), snapshot-synced (`PUT /pmd/save`) | api-time rows: `pmd_vault_item`, `pmd_vault_pokemon`, `pmd_vault_wallet` (§3.1) |
| Authority | **client** — doc 09 §2, unchanged | **server** — every row created by a server code path, never by a client payload |
| Contains | bag, storage, roster, `money`, `bankMoney`, fishing catches (doc 27), dungeon loot, furniture from Kecleon's wares (doc 22), everything that exists today | market purchases, parcels received, the Post's own rewards (§2.3), Import stall purchases, vault Poké |
| Tradeable | **never** | **only this** |
| Reaches gameplay | directly | only by **withdrawal** (§2.4) |
| Offline | fully | read-only cache of what you last saw |

There is **no deposit route, and there never will be one.** Not for items,
not for Pokémon, not for Poké. `POST /pmd/vault/*` has no verb that takes a
payload describing goods; the only client-supplied facts on any market
write are ids, quantities of *vault* rows, and prices. This is what makes
§5's safeguards sufficient rather than merely hopeful: a client with a forged
save has a forged *game*, and the market cannot see it.

### 2.3 Supply: how goods enter the vault

Every vault row carries a `provenance` (§3.1) naming its mint event. The
sources, in order of how much the server can vouch for them:

| Source | Server knows because | Client claim inside it | Bound |
|---|---|---|---|
| **Transfer** — market buy, parcel accept, Import stall purchase | the server moved its own rows | none | conservation (§5) |
| **Daily coin flip** | `claimDaily` rolls server-side already (`pmd.service.ts:214-240`, `PmdDailyClaim` unique per `(user, dayKey, kind)`) | none — the client only asks | 1/day/kind |
| **Raid claim** | today `hasClaimedRaid` rides `storyFlags` on the client (`save.service.ts:297-306`); this document proposes a `PmdRaidClaim { user, weekKey }` row so the weekly prize gains a server-rolled **vault share** | the client claims it cleared the raid | 1/week; the vault share is a fixed small table |
| **Board completion** | `completeBoardMission` (`pmd.service.ts:130`) records `PmdBoardCompletion` unique per `(user, boardDate, missionId)` with the reward its own re-run of `generateDailyBoard` rolled for that mission (`rollBoardReward`, `libs/pmd-shared/pmd-contracts/src/board-rewards.ts`) | **yes** — the client asserts it completed the mission; the server checks only that the mission is on that day's (or yesterday's) board and within the synced unlock range | ≤ board size (8–12) per day; rewards are rolled on the seeded board, never sent by the client, so the worst case is one honest day's rewards, minted every day |
| **Rescue completion** | `completeRescue` (`pmd.service.ts:316`) needs a poster and a claimer and moves a job through `open → claimed → rescued` | **yes** — the rescuer asserts the same-seed run succeeded | two accounts per job; 30 RP-class reward; the job row is the audit trail |
| **Server events** (later) — "Wonder Mail" eggs, festival drops, server-minted Pokémon | the server created the row | none | authored |

The new server-side mint for board and rescue completions is a **Post
credit**: alongside the local gameplay reward the client already grants
itself, the server writes a *vault* reward line from the same roll
(`floor(mission.reward.money × MARKET_CONFIG.postCreditRate)`, the
mission's rolled money on the server's copy of the board, and for
difficulty ≥ 4 one vault item rolled server-side from a small
`POST_CREDIT_ITEMS` table). The board's own idempotency row is the cap. **The
two rows marked "yes" are the only places a client claim reaches the vault**,
and both are bounded by rows the server already keeps per day and per job.
They are stated here so nobody mistakes the vault for a proof system; it is
a *ledger* system with two bounded, audited honesty gaps.

**Verification upgrade path (corrected 2026-12-22; see
[doc 100](100-fair-play.md), #7153):** this paragraph used to propose that a
rescuer send its floor-state hash sequence, for the server to compare with
"the poster's recorded run". **No such run is recorded.** An SOS carries the
dungeon, the floor and the seed, and api-time stores nothing else about the
run. Doc 100 §5 says why the hash would not match even between two honest
players, and why a token made from the seed proves nothing for the board. Doc
100 §4 weighs what can replace both: matching each paid claim to the run
record the server already keeps for wild recruits, and changing the rescue
reward so that a false claim takes it from nobody. The owner approved that
plan on 2026-12-22. Until it is built, the audit in §5 item 12 is what
watches these two sources.

### 2.4 Withdrawal: the one-way door

Vault → local save is allowed at any time, and it is the **only** way vault
goods touch gameplay:

| Vault row | Withdraws to | Rule |
|---|---|---|
| `pmd_vault_item` | bag (`addToBag`) if it fits, else storage (`depositToStorage`), else the locked over-cap bin `normalizeStorageOverflow` maintains (`save.service.ts:436-479`) | never lost to a full bag |
| `pmd_vault_pokemon` | roster via `addToRoster(species, level, { id: vaultId, shiny, moves, toStorage: true })` with `origin: 'vault'` and `vaultId` kept on the entry | the server uuid becomes the roster id — today's `${slug}-${Date.now()}` (`save.service.ts:154`) is not collision-proof |
| `pmd_vault_wallet` (Poké) | `bankMoney` (`depositMoney`, `save.service.ts:745`) — Persian's counter, collapse-proof by construction | needs doc 21 **M-A** so the blob carries `bankMoney` (`save-schema.ts:10-20` has none) |

After withdrawal the thing is client-authoritative and **can never return**.
A withdrawn Pokémon keeps `vaultId` purely as history — it is not a ticket
back in. The client applies a withdrawal through the two-phase
claim → apply → ack flow (§4), so a network failure never loses goods and a
retried apply never duplicates them.

**Balance implication, stated once.** Because withdrawal is the only bridge,
*the vault's supply caps are the gameplay injection caps.* Nothing a rich
account does on the market can put more Reviver Seeds into the game than the
Post's own mint sources produced; the market only redistributes them. That is
the property the first draft could not offer and the reason the vault is
worth its cost.

### 2.5 Poké

The **vault wallet** is server-minted only: market sales, Import stall
buybacks, and the reward lines in §2.3. Local `money` and `bankMoney` never
enter it, so the market has its own currency supply that the client cannot
inflate. Prices are in vault Poké. **Fees stay** — a 5% listing fee and a 5%
sale tax, both destroyed — because a server-minted currency still needs a
sink: without one, every Post credit ever minted stays in circulation
forever, prices drift up with the player-days, and the Import stall's
reference prices (§3.4) stop meaning anything. The Import stall is the other
sink: vault Poké spent there leaves the economy.

---

## §3 Server model

All entities extend `TimestampedEntity` and carry `@ManyToOne(() => User)`;
every new one is registered in the explicit `entities` array in
`src/mikro-orm.config.ts` (the `./entities/pmd` barrel at `:48`). **Migrations
are maintainer-run** (the platform rule: "Migrations — never hand-write
one"); an agent changes entities and says so in the handoff.

### 3.1 Entities

```ts
// pmd_vault_item — one row per (user, itemId)
PmdVaultItem { user; itemId: string; qty: number; @Unique(['user', 'itemId']) }

// pmd_vault_pokemon — identity is server-owned
PmdVaultPokemon {   // folded into doc 28 §4 `PmdRegisteredPokemon` (holder: 'vault') — kept here for the field list
  id: uuid;                       // becomes the roster id on withdrawal
  user; species: string; dexNo: number; level: number; shiny: boolean;
  moves: string[]; heldItem?: string; gender?: 'M' | 'F';
  provenance: Provenance;         // jsonb, see below
  status: 'held' | 'listed' | 'parcelled' | 'withdrawn';
}

// pmd_vault_wallet — one per user
PmdVaultWallet { user @Unique; poke: number }

// Provenance — on every vault row and every ledger row
Provenance {
  mint: { source: 'coin-flip' | 'board' | 'rescue' | 'raid' | 'import' | 'event';
          sourceId: string; dayKey: string; mintedFor: userId };
  chain: Array<{ kind: 'buy' | 'parcel' | 'import'; from: userId; to: userId; at: Date; ref: number }>;
}

// pmd_market_listing — an active listing IS the escrow
PmdMarketListing {
  id; seller: User;
  kind: 'item' | 'pokemon';
  itemId?: string; qty?: number;              // kind = item (moved out of pmd_vault_item at list time)
  pokemon?: PmdVaultPokemon;                  // kind = pokemon (status → 'listed')
  priceEach: number;                          // vault Poké, per unit
  status: 'active' | 'sold' | 'cancelled' | 'expired';
  expiresAt: Date; buyer?: User; soldAt?: Date;
  idempotencyKey: string;  @Unique(['seller', 'idempotencyKey'])
}
@Index(['status', 'kind', 'itemId'])  @Index(['seller', 'status'])

// pmd_parcel — direct trade between two vaults
PmdParcel {
  from: User; to: User;
  offer: jsonb;  // { items: [{itemId, qty}], pokemonIds: uuid[], poke }
  ask: jsonb;    // same shape
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
  expiresAt; settledAt?;
  idempotencyKey; @Unique(['from', 'idempotencyKey'])
}

// pmd_import_stock — the Kecleon Import stall, one row per (dayKey, itemId)
PmdImportStock { dayKey: string; itemId: string; price: number; qtyLeft: number; @Unique(['dayKey','itemId']) }

// pmd_vault_ledger — append-only, never updated, never deleted
PmdVaultLedger {
  user; kind: 'mint' | 'list' | 'fee' | 'buy' | 'sell' | 'cancel' | 'expire'
             | 'parcel-lodge' | 'parcel-settle' | 'import-buy' | 'import-sell'
             | 'withdraw-claim' | 'withdraw-ack';
  listingId?; parcelId?; itemId?; pokemonId?; qty?; poke: number; balanceAfter: number;
  provenance: Provenance;
  idempotencyKey?: string;  @Unique(['user', 'idempotencyKey'])
}

// pmd_withdrawal — a two-phase handoff to the local save
PmdWithdrawal {
  user; kind: 'item' | 'pokemon' | 'poke';
  payload: jsonb;   // { itemId, qty } | PmdVaultPokemon snapshot | { poke }
  status: 'claimed' | 'acked';
  claimedAt: Date; ackedAt?: Date;
}

// pmd_market_standing — sanctions, one per user, absent = fine
PmdMarketStanding { user @Unique; frozen: boolean; reason?; frozenAt?; flags: string[] }

// pmd_raid_claim — proposed (§2.3): the raid prize's vault share
PmdRaidClaim { user; weekKey: string; @Unique(['user', 'weekKey']) }

// pmd_friend — doc 19 §4
PmdFriend { user; friend: User; status: 'pending' | 'accepted'; @Unique(['user','friend']) }
```

There is no post box and no deposit ledger kind. Goods a player receives
land **in their vault**, not in a queue to be collected; the only handoff the
client performs is withdrawal (§3.5).

### 3.2 State machines

```
Vault item:   held ──list──▶ (qty moves onto the listing) ──sold──▶ buyer's vault
                                                            ──cancel/expire──▶ back to seller's vault
Vault pokemon: held ──list──▶ listed ──sold──▶ held (buyer)     ──cancel/expire──▶ held (seller)
               held ──parcel──▶ parcelled ──accept──▶ held (other) ──decline/cancel/expire──▶ held
               held ──withdraw──▶ withdrawn  (terminal; row kept for provenance)

Listing:  active ──buy──▶ sold        (goods → buyer vault; proceeds − tax → seller wallet)
          active ──cancel──▶ cancelled (goods → seller vault; fee kept)
          active ──expiry──▶ expired   (goods → seller vault; fee kept)

Parcel:   pending ──accept──▶ accepted  (offer and ask swap vaults atomically)
          pending ──decline──▶ declined (offer released to sender's vault)
          pending ──cancel──▶ cancelled / ──expiry──▶ expired (same)

Withdrawal: claimed ──ack──▶ acked
            claimed ──(no ack in 10 min)──▶ re-claimable   // the client crashed mid-apply
```

A parcel escrows **the offer at lodge time** (moved out of the sender's
vault) and **the ask at accept time** (moved out of the receiver's vault);
both moves are vault-row arithmetic inside one transaction, so a parcel can
never be accepted against goods the receiver no longer holds.

### 3.3 The buy transaction

Modeled on `claimDaily` (`pmd.service.ts:214-240`): one write path, a
unique constraint as the last line of defense, and the loser of a race
reading the winner's row back.

```ts
async buy(user, listingId, idempotencyKey) {
  return this.em.transactional(async em => {
    const prior = await em.findOne(PmdVaultLedger, { user, idempotencyKey });
    if (prior) return replay(prior);                        // retried request → stored outcome
    const listing = await em.findOne(PmdMarketListing, { id: listingId },
                                     { lockMode: LockMode.PESSIMISTIC_WRITE });   // SELECT … FOR UPDATE
    if (!listing || listing.status !== 'active') throw new ConflictException('listing-gone');
    if (listing.seller.id === user.id) throw new BadRequestException('own-listing');
    const wallet = await em.findOne(PmdVaultWallet, { user },
                                    { lockMode: LockMode.PESSIMISTIC_WRITE });
    const total = listing.priceEach * (listing.qty ?? 1);
    if (!wallet || wallet.poke < total) throw new BadRequestException('insufficient-wallet');

    const tax = Math.floor(total * MARKET_CONFIG.saleTaxRate);
    wallet.poke -= total;                                   // buyer pays
    const sellerWallet = await lockOrCreate(em, PmdVaultWallet, listing.seller);
    sellerWallet.poke += total - tax;                       // seller receives net
    listing.status = 'sold'; listing.buyer = user; listing.soldAt = now;
    moveGoodsToVault(em, listing, user, { kind: 'buy', from: listing.seller.id, to: user.id, ref: listing.id });

    ledger(em, user,          'buy',  { listingId, poke: -total,       balanceAfter: wallet.poke, idempotencyKey });
    ledger(em, listing.seller,'sell', { listingId, poke:  total - tax, balanceAfter: sellerWallet.poke });
    ledger(em, listing.seller,'fee',  { listingId, poke: -tax,         balanceAfter: sellerWallet.poke });
  });
}
```

`LockMode.PESSIMISTIC_WRITE` is already used in this codebase
(`src/app-modules/plaid/transaction-duplicate.service.ts:717`, `:856`) and
`em.transactional` is the house pattern. Two concurrent buyers serialize on
the listing row; the second sees `status !== 'active'` and gets
`409 listing-gone`. `moveGoodsToVault` upserts the buyer's `pmd_vault_item`
row under the same lock discipline (lock-or-create, `@Unique(['user',
'itemId'])` catching the race exactly as `PmdDailyClaim` does) or flips the
`PmdVaultPokemon` owner and appends to its `provenance.chain`.

**Conservation invariant**, asserted in the integration spec (§9): for any
sequence of operations, `Σ wallets + Σ active-listing value at list price +
Σ pending-parcel poke + Σ fees destroyed + Σ Import stall takings` equals
`Σ mints` — and for goods, `Σ vault qty + Σ listed qty + Σ parcelled qty +
Σ withdrawn qty` per item equals `Σ minted qty`. There is no "deposits" term
because there are no deposits.

### 3.4 The Kecleon Import stall

A server-run counter that both supplies and sinks. Stock per game day key
(`gameDayKey`, the 02:00 America/New_York day every other day key here uses),
seeded server-side (`hash(dayKey + 'import')`, `PmdImportStock` rows created
lazily on the first read of the day): 6–10 vault-eligible items from
`TRADE_RULES` (§4.1) at `refBuy × MARKET_CONFIG.importMarkup` (1.5) with a
per-day `qtyLeft`, plus a buyback at `refSell × MARKET_CONFIG.importBuyback`
(0.5) for anything vault-eligible. The stall's prices are the **reference
prices** the whole market is bounded against (§5 item 7), so they are set by
data, not by players. Import purchases mint with `source: 'import'` — this is
a mint the server chose to make, priced in currency the server minted; it
is how a new account with vault Poké from Post credits gets its first vault
goods without waiting for another player.

### 3.5 Withdrawal, expiry, sweeps

- **Withdrawal** is two-phase: `POST /pmd/vault/withdraw` moves the goods out
  of the vault (item qty decremented, Pokémon `status: 'withdrawn'`, Poké
  debited) and writes a `PmdWithdrawal { status: 'claimed' }` with the
  payload; the client applies it locally (§6.2), calls `markDirty()`, then
  `ack`s. A crash before ack leaves the row re-claimable after 10 minutes —
  the goods are still out of the vault and still in the payload, so nothing
  is duplicated or lost. The client keeps `townRecords.collectedIds`
  (doc 19 §8) and skips a payload it already applied.
- **Expiry**: lazy on read plus a daily healing sweep — the pairing
  `feedback_event_driven_over_polling` asks for. `GET /pmd/market` filters
  `expiresAt > now` and, for any expired-but-`active` row it touches, runs the
  expiry transition inline (goods → seller vault, ledger `expire`). A
  once-daily job in the worker process (the worker owns crons: `ScheduleModule`
  lives only in `src/app-modules/worker/worker.module.ts:26-29`) sweeps rows
  nobody read. The same sweep expires parcels and rolls the Import stall.

---

## §4 Routes and contracts

All under `@Controller('pmd')`. Reads marked **public** use the `@Public()`
escape doc 21 §4.2 introduces for `board`/`raid`/`day` (it does not exist in
api-time today; M-F adds it, or T6a does and says so); everything else sits
behind the class-level `JwtAuthGuard`. **The pmd controller applies no
throttler at all today** — `ThrottlerModule.forRoot` in
`src/app/app.module.ts:31-56` declares `sync-daily`, `billing-operations` and
`billing-hourly`, and only billing uses them. Two named throttlers are added
and applied with `UserThrottlerGuard`
(`src/app-modules/auth/user-throttler.guard.ts`, keys by `user-<id>`, falls
back to IP for guests):

| Throttler | ttl | limit | Applied to |
|---|---|---|---|
| `market-read` | 60 s | 120 | every `GET` below |
| `market-write` | 60 s | 20 | every `POST` below |

| Method + path | DTO in → out | Notes |
|---|---|---|
| `GET /pmd/market?cursor&kind&itemId&sort&species` | `MarketQuerySchema` → `MarketPageSchema { items[], nextCursor, hasMore }` | **public**; cursor = `(expiresAt, id)` keyset; lazy expiry (§3.5); 50/page |
| `GET /pmd/market/mine` | → `MarketPageSchema` | own listings, all statuses |
| `POST /pmd/market/listings` | `CreateListingSchema { kind, itemId?, qty?, pokemonId?, priceEach, idempotencyKey }` → `ListingSchema` | goods must be **in the caller's vault**; moves them onto the listing; price bounds (§5 item 7), stall size, `TRADE_RULES`; fee from the vault wallet |
| `POST /pmd/market/listings/:id/buy` | `{ idempotencyKey }` → `ListingSchema` | §3.3 |
| `POST /pmd/market/listings/:id/cancel` | → `ListingSchema` | seller only; goods back to vault; fee kept |
| `GET /pmd/vault` | → `VaultSchema { items[], pokemon[], wallet, frozen }` | |
| `POST /pmd/vault/withdraw` | `WithdrawSchema { kind, itemId?, qty?, pokemonId?, poke?, idempotencyKey }` → `WithdrawalSchema` | §3.5; **the only vault → save route; there is no save → vault route** |
| `POST /pmd/vault/withdrawals/:id/ack` | → `{ ok }` | idempotent |
| `GET /pmd/vault/withdrawals` | → `{ rows[] }` | `claimed` rows, for crash recovery |
| `GET /pmd/import` | → `ImportStockSchema { dayKey, rows[] }` | **public** read; today's stall |
| `POST /pmd/import/buy` · `POST /pmd/import/sell` | `{ itemId, qty, idempotencyKey }` → `VaultSchema` | §3.4; vault wallet ⇄ vault items |
| `GET /pmd/parcels` | → `ParcelsSchema { inbox[], outbox[] }` | |
| `POST /pmd/parcels` | `CreateParcelSchema { toUserId, offer, ask, idempotencyKey }` → `ParcelSchema` | offer escrowed from the sender's vault |
| `POST /pmd/parcels/:id/accept` | `{ idempotencyKey }` → `ParcelSchema` | ask escrowed from the receiver's vault; both swap atomically |
| `POST /pmd/parcels/:id/decline` · `/cancel` | → `ParcelSchema` | receiver / sender respectively |
| `GET /pmd/market/ledger/mine?cursor` | → `LedgerPageSchema` | the player's own provenance history |
| The audit (a maintainer tool) | → `AuditSchema` | admin only: §5 item 12 |
| A player's standing (a maintainer tool) | `{ frozen, reason }` | admin only |
| `GET /pmd/players/me` · `GET /pmd/players/:id` | → `PlayerCardSchema` | doc 19 §4; projection over `PmdSave.blob`; **public** by id |
| `GET /pmd/friends` · `POST /pmd/friends { friendCode }` · `POST /pmd/friends/:id/accept` | → `FriendsSchema` | doc 19 §4 |

**No SSE at launch.** The dialog polls `GET /pmd/market` every 15 s while
open and stops on close. When a live ticker is wanted, `SseService`
is the reusable piece. When this was written, the web server in front of
the game had **no SSE route**, so a stream would buffer and die at the
default read timeout. The game is served differently since 2026-10-17, with
`/api/*` routed to api-time by path (corrected 2026-11-21). Nobody has
checked whether a stream survives that path, so it is still a separate
ticket with a server half.

### 4.1 Contracts: what the server will mint or sell at all

The server has no item registry — `ITEM_REGISTRY`
(`shared/config/item-registry.ts:194`) is client-only. It needs three facts
per item: that it exists, its reference price, and whether it is
**vault-eligible**. Generate a table into the shared lib:
`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`, produced by
`scripts/generate-market-items.ts` from `ITEM_REGISTRY` plus
the furniture registry (doc 22 §5), with a `validate:market-items` script
that regenerates to a temp file and fails CI on drift — the shape of
`validate-dungeon-registry.ts`.

```ts
export interface TradeRule { id: string; category: string; refBuy: number; refSell: number;
                             vaultEligible: boolean; band: 'common' | 'uncommon' | 'rare' | 'unique' }
export const TRADE_RULES: Readonly<Record<string, TradeRule>>;
```

| `ItemCategoryId` (+ furniture) | Vault-eligible | Why |
|---|---|---|
| `food`, `berry`, `seed`, `drink`, `orb`, `throwable` | yes | consumables; the economy's bread |
| `held` | yes | the interesting trades |
| `tm` | yes | purple Kecleon's "a TM is a *decision*" gets a market |
| `furniture` (doc 22) | yes | the reason the market exists once homes do |
| `poke_money` | **no** | Poké is the wallet, not an item |
| `megaStone: true` | **no** | progression-bound (doc: pmd-mega) |
| `evolutionItem: true` | **no** | consumed at the Spring; a market makes evolution a purchase |
| mission/quest items, rescue thank-you items | **no** | they carry obligations |
| `retired: true` | **no** | sold and found nowhere (owner, 2026-12-12; Heat Wave's TM, doc 06 §3.10). Its row stays, so a held copy keeps its prices |

`ItemDef` gains `vaultEligible?: false` (default true for the yes rows; the
generator derives `vaultEligible = !(untradeable ?? false) && !megaStone &&
!evolutionItem && id !== POKE_MONEY_ITEM_ID`). "Vault-eligible" governs
what the server will **mint, sell at the Import stall, or accept on a
listing**; since nothing enters the vault from the client, it is a whitelist
of what the server itself creates.

Also in the lib: **`libs/pmd-shared/pmd-contracts/src/market.ts`** (`MARKET_CONFIG`) — fees, markup,
buyback, price factors, caps, stall sizes, expiry — shared, because the
client shows every fee before the server charges it and the two must agree.

---

## §5 The safeguards, as a checklist

Each item names the mechanism, what it protects, and why it is there. The
first six are structural; the rest are bounds and eyes.

1. **The server rolls every mint.** No route accepts a payload describing
   goods to create. Coin flip: server RNG (`pmd.service.ts:207-208`,
   "a client that flips its own coin always wins"). Post credits: from the
   mission's rolled reward on the server's copy of the board. Import: server stock.
   *Protects:* the supply.
2. **No save → vault route exists.** Enforced by absence, and by a spec that
   walks every `pmd` route and asserts none can increase a vault balance
   from client-described goods (§9). *Protects:* the whole model — this is
   the item that makes the rest sufficient.
3. **Idempotency keys on every write**, stored on the ledger row with
   `@Unique(['user', 'idempotencyKey'])`; a replay returns the stored
   outcome (§3.3 `prior`). *Protects:* retries from double-charging or
   double-minting.
4. **Unique constraints as the last line**, and the `claimDaily` race
   re-read (`pmd.service.ts:233`, `UniqueConstraintViolationException` →
   re-read the winner). `PmdVaultItem (user, itemId)`, `PmdDailyClaim (user,
   dayKey, kind)`, `PmdBoardCompletion (user, boardDate, missionId)`,
   `PmdRaidClaim (user, weekKey)`, `PmdImportStock (dayKey, itemId)`.
   *Protects:* concurrent mints from the same event.
5. **`em.transactional` + `PESSIMISTIC_WRITE`** on the listing, both wallets
   and both vault rows for buys, parcel accepts and Import trades
   (`transaction-duplicate.service.ts:717`, `:856` precedent). *Protects:*
   two buyers, or a buy racing a cancel, from double-spending one row.
6. **Append-only `pmd_vault_ledger` with provenance on every row**, and a
   `provenance.chain` on every vault good, so any item or Pokémon can be
   traced to its mint event and every hand it passed through. Nothing is ever
   updated or deleted; freezes and reversals are new rows. *Protects:*
   auditability — every other safeguard is only as good as the record it
   leaves.
7. **Price bounds** relative to the Import stall's reference:
   `refSell × 0.5 ≤ priceEach ≤ refBuy × 3` (`MARKET_CONFIG.minPriceFactor`,
   `maxPriceFactor`). The floor makes moving goods to an alt cost as much as
   selling to the stall; the ceiling stops the market being a wire transfer
   for vault Poké. *Protects:* the price signal.
8. **Mint caps per day key, per source, per user**: coin flip 1/day, raid
   1/week, Post credits ≤ that day's board size, Import stall `qtyLeft` per
   item per day, `dailyImportBuysForTier(tier)` (`MARKET_CONFIG.dailyImportBuyByTier`,
   counting Import buys, not units). All keyed on the
   **server** clock like `claimDaily`. *Protects:* the two client-claimed
   sources from being farmed faster than an honest day allows.
9. **Stall size and fees.** Concurrent active listings by rank tier
   (`stallSlotsForTier(tier)` over `MARKET_CONFIG.stallSlotsByTier`:
   3 / 4 / 5 / 6 / 7 / 8 / 8 / 9 / 9 / 10); 5% listing fee up front
   (`listingFeeFor`, of price × qty, rounded down), non-refundable; 5% sale
   tax (`saleTaxFor`, of the whole sale, rounded down); Import markup and buyback
   spread. *Protects:* the currency from inflating (§2.5) and the board from
   being spammed.
10. **Expiry** 7 d listings / 3 d parcels, lazy on read + daily worker sweep
    (§3.5). *Protects:* the board from dead rows and vaults from goods stuck
    in escrow forever.
11. **Throttles** `market-read` 120/min, `market-write` 20/min via
    `UserThrottlerGuard`, applied to every route in §4; guests throttle by
    IP. *Protects:* the API from being a benchmark.
12. **Anomaly audit**, a maintainer tool (admin only):
    per user — Post credits minted vs board size per day, wallet delta vs
    ledger sum (must be zero), transfers to the same counterparty above
    `MARKET_CONFIG.washTradeFlagCount` in a window, buys and sells that loop
    through mutual friend codes, and Pokémon whose `provenance.chain` cycles.
    Flags are written to `PmdMarketStanding.flags`, **never auto-frozen**.
    *Protects:* the operator's ability to see, which is the honest ceiling on
    the two bounded gaps in §2.3.
13. **Self-trade and wash-trade detection** — `own-listing` is refused at
    buy; the rest is item 12's flags, because a friend buying your listing is
    also what a market is *for*. *Protects:* the audit from noise.
14. **Soft, reversible freeze** (`PmdMarketStanding.frozen`): a frozen
    account can browse, hold and withdraw but not list, buy, lodge or use
    the Import stall; the operator flips it from the admin route; nothing is
    deleted. *Protects:* the honest players from an identified abuser without
    making the operator a judge who cannot undo.
15. **Server-side schema validation of every payload** via `createZodDto`
    wrappers over the contracts schemas (`dto/index.ts` pattern) — ids from
    `TRADE_RULES`, quantities positive integers, prices integers within
    bounds. *Protects:* the entity layer from anything the routes did not
    mean.
16. **Two-phase withdrawal** with `townRecords.collectedIds` (§3.5, §6.2).
    *Protects:* the player from losing goods to a network failure, and from
    duplicating them on a retry.
17. **Sign-in required for every write; guests read-only** (doc 19 §4,
    bulletin-board pattern). *Protects:* every ledger row from having no
    owner.
18. **No free text anywhere.** Listings carry item id, quantity and price;
    names come from player cards (synced team names); parcels carry ids.
    (doc 19 §6). *Protects:* the market from being a chat.

**What this does not protect against, stated plainly.** (a) A client that
edits its local save has a forged *game* — unlimited Reviver Seeds in its own
bag — and this document does nothing about that, because it does not need to:
those seeds cannot be listed, parceled or sold, and the market never sees
them. That is doc 09's accepted stance, now with a wall around it. (b) Two
friends can hand vault goods back and forth; caps and fees make it pointless
and item 12 makes it visible, and since nothing in either vault came from a
client, the worst case is redistribution of honestly minted goods. (c) The
two client-claimed mint sources (§2.3) can be farmed up to one honest day's
worth per day per account; the audit sees rate, not truth, until the
verification path in §2.3 lands.

---

### 5.1 Listing and request limits (owner addendum, 2026-09-09)

> "There should be a limit to how many items can be listed on the market. We
> need to be careful of hackers and users spamming our servers. Being
> idempotent is crucial."

Every number lives in `MARKET_CONFIG` (`libs/pmd-shared/pmd-contracts`), shared with the
client so the UI can refuse before the server has to.

| Limit | Value | Enforced where |
|---|---|---|
| **Active listings per player** (the stall) | by rank tier: Normal 3 · Bronze 4 · Silver 5 · Gold 6 · Diamond 7 · Super–Ultra 8 · Hyper–Master 9 · Guildmaster 10 (`stallSlotsByTier`) | server on create (`409 stall-full`); client hides *List* when full |
| **New listings per day key** | 20 (`listingsPerDay`) — canceling and relisting counts | server; the ledger's `list` rows for the day key are the count |
| **Parcels sent per day key** | 10 (`parcelsPerDay`); pending parcels per player 5 | server |
| **Quantity per listing** | 1 stack ≤ 99 for items; exactly 1 for a Pokémon | zod on the DTO |
| **Price** | integer, `[max(1, floor(refSell×0.5)), min(999,999, ceil(refBuy×3))]` (`priceBoundsFor`); a Pokémon `[1, 999,999]` | zod + reference check |
| **Duplicate listing** | same item, qty and price as an *active* listing of yours within 60 s | replayed as the original (idempotent), not created |
| **Vault size** | 500 item rows / 1,000 Pokémon rows (the roster cap, doc 28 §6) | server on mint/transfer; withdrawal is the remedy |
| **Page size / cursor** | `limit ≤ 100`, cursor ≤ 512 chars, opaque and signed-free but validated (`400` on garbage) | zod |
| **Body size** | 8 KB on every market route (`bodyParser` limit per route) | Nest |
| **Per-user throttles** | `market-read` 120/min · `market-write` 20/min **and** 200/day · `registry-write` 30/h | `UserThrottlerGuard` named throttlers, Valkey-backed (`app.module.ts:31-56`) |
| **Per-IP throttle** (unauthenticated + authenticated) | 300 req/min on `/pmd/market/*` | the default `ThrottlerGuard` keyed by IP, so a credential-stuffing loop is cut before auth |
| **Server-wide breakers** | open listings > 50,000 or market writes > 2,000/min → `503 market-paused` with a keyed client line; admin flag `pmd.market.paused` flips it by hand | service + feature flag |

**Idempotency, made precise.** Every market and registry write carries an
`Idempotency-Key` header (client-generated UUID, stored with the request in
`pmdTownRecords.pendingWrites` until acked). The server stores
`(user, key) → { route, requestHash, status, response }` on the ledger row
with a 24 h TTL: a repeat with the same key and hash **replays the stored
response** (200, not 409); the same key with a different hash is `422
idempotency-mismatch`; a missing key on a write is `400`. Retries after a
timeout are therefore always safe, which is what lets the client retry
blindly on reconnect (doc 21 §6's "never lost, never duplicated"). The
uniqueness rows (§5 item 4) remain the last line for the case where two
different keys race for one listing.

**Spam shape, and the answer to each:** a script listing junk at absurd
prices (price bounds + 20/day + stall slots); listing/cancel churn to fill
the feed (relist counts against the day; feeds sort by `createdAt desc` with
a per-seller cap of 3 rows per page); parcel spam (10/day, 5 pending, and a
recipient can block a sender by friend code — `pmd_block`, local mute's server
twin); read hammering (per-IP + per-user read throttles, `limit ≤ 100`,
responses cached 5 s at the edge for `@Public()` reads); account farming
(every write needs a signed-in user created by Google sign-in — that is the
rate limit on accounts, and the register's per-nature/per-week uniqueness
means a farm of accounts mints only what one honest account mints each).

## §6 Client

### 6.1 Services

- **`SaveService`** gains `applyVaultWithdrawal(payload)` — item → bag /
  storage / over-cap bin, Pokémon → `addToRoster(species, level, { id,
  shiny, moves, toStorage: true })` with `origin: 'vault'` (the roster schema
  gains optional `origin` and `vaultId`, identity migration; doc 27 adds the
  same `origin` field for `'pond'`), Poké → `depositMoney` into `bankMoney`
  — and `addToRoster(..., { id })` as the id override. **`removeFromRoster`
  is no longer needed for trading** (nothing leaves the roster to the
  market); doc 27's release path may still want it, and that is its call.
  There is no `reserveItems`/`releaseItems` — nothing in the bag is ever
  reserved for the market.
- **`MarketService`** (`features/town/services/`) is `RescueService`'s shape:
  a `request()` that returns `null` without a token
  (`rescue.service.ts:89-96`), never throws, caches the last market page and
  the day's Import stock for the offline face, and generates a UUID
  idempotency key per attempted write. It never calls `pushSnapshot()`:
  the market does not read the save.
- **`PlayerCardService`** caches cards by id for the session.

### 6.2 The withdrawal flow

```
open Vault tab ─▶ GET /pmd/vault ─▶ player picks Withdraw on a row:
   POST /pmd/vault/withdraw ─▶ VaultWithdrawalService.deliver:
       applyVaultWithdrawal (claims the id in townRecords.collectedIds, then
       writes the goods) ─▶ markDirty() ─▶ POST /pmd/vault/withdrawals/:id/ack
on Post open AND at app boot (after the save's own reconciliation settles,
and never while a restore offer is unanswered):
   GET /pmd/vault/withdrawals ─▶ deliver each `claimed` row the same way
```

The ack goes only after the apply has committed. A row the save already
holds (applied, ack lost) comes back from `applyVaultWithdrawal` as
`duplicate` and is acked without being applied again; a good this build
cannot place (`unsupported-item`, gated Poké) is NOT acked and stays on the
recovery list for a build that can. An ack whose answer never arrives is
retried under the same idempotency key (`MARKET.ackAttempts`); one pass
delivers at most `MARKET.recoveryPerPass` rows, because every ack spends the
same `writePerMinute` budget as the player's trades.

Items that do not fit the bag go to storage; storage overflow goes to the
locked over-cap bin (`normalizeStorageOverflow`, `save.service.ts:436-479`) —
a withdrawal is never lost to a full bag. Poké withdrawal is disabled with a
keyed line until M-A has landed (`bankMoney` must survive sync).

### 6.3 The Trade Post dialog

_Rewritten 2026-11-22 (#4601) to describe what shipped. The redesign's audit,
its findings and the before/after screenshots are
`records/review/trade-post-redesign/README.md`;
the keyboard journey is `e2e/tests/trade-post.spec.ts`._

`TradePostDialogComponent` (`features/town/ui/dialog/trade-post-dialog/`) is
the shell: the Kecleon shop's chrome (`PmdDialogFrameComponent`,
`size="full"`), one `app-pmd-tab-strip` with five counters, and the state
they share (`TradePostStore`). Each counter is its own component
(`*-counter/`) that loads and acts for itself, and what it keeps between
visits to its tab (the page, the query, a half-filled form) is its
`*CounterState`, provided by the shell, so a tab switch drops nothing.
Q and E (LB and RB on a pad) are the previous and next counter from
anywhere in the dialog but a text field.

**The header, on every counter.** The title, a **How the Post works**
button, and the **wallet line**: "Post wallet: 1840 Poké · not carried, not
banked", a `role="status"` line read once as the Post opens and again after
every write, so the Market, whose own read never touches the vault, still
shows what a purchase spends. Until the Post has answered it says "not known
yet", never a balance it does not have. How the Post works is ngx-ui's
`lib-game-popover` with the three rules the first-visit scene reads aloud
(only goods the Post holds trade, your bag cannot; where goods come from;
withdrawing is one way), so a player who skipped the scene still meets them.
A frozen account gets Pelipper's line under the wallet, once.

**Under the tabs.** The counter's subtitle (what it is for, which also
describes the tab panel) and the **step header**, `app-pmd-trade-summary`:
what you give, what you get, with whom, and where it stands (Review, Bought,
Not sold, step 2 of 3). A counter fills it as a trade takes shape and the
confirmation then says the same thing in one sentence.

**Every counter is the shop's shelf.** `app-pmd-item-shelf` around an
`appPmdIconGrid` of item tiles (an item's icon, name, stack badge and price;
a Pokémon's portrait and "Name Lv n"), with the detail pane beside it (under
it on a tall, narrow screen) for the cursor's good, and the shelf's rail as
the one pager, hidden while everything fits on one page. Arrows, the d-pad
and Tab move the cursor; Enter, Space, A or a tap opens the pane with focus
on its first control; Escape or B goes back to the tile. Every shelf windows
its rows, so the frame never scrolls. A closed row (sold, expired, taken
back) is a dimmed tile with a marker and its state in words.

| Counter | What shipped |
|---|---|
| **Market** | Kind (Everything / Items / Pokémon) and sort (Newest / Price low to high / Price high to low / Expiring soon) as `aria-pressed` toggles in one `libRovingToolbar`; a labeled search under it, on every kind, run on Enter (a whole item name filters by item, anything else by species), with its hint under the field. A tile per listing; the pane says the seller, the total, the dates it was listed and expires, what the good is, and, when the wallet is short, what it holds. **Buy for n Poké** opens a confirmation that restates the trade: "Buy Oran Berry ×10 from Team Lanturn for 600 Poké from your Post wallet? That leaves 1240 Poké in the wallet, and Oran Berry ×10 lands in your Vault." A sold or expired listing keeps a disabled Buy with the reason above it. Keyset pages are one pager with the grid's windows: "Page 3" while the Post has another page, "Page 3 / 3" at its end. An empty Market stands Pelipper over the line and two buttons, Go to Kecleon Imports and Go to Your stall |
| **Your stall** | A slots meter ("2 of 3 stall slots in use", `role="meter"`), and what to do when it is full. **Your listings** and **List something new** are two shelves behind `aria-pressed` toggles, one at a time. A listing tile says its status and its expiry date ("For sale · ends 11/29/2026"); the pane's Take down confirms what goes back to the Vault and that the fee is not refunded. List something new is a tile per Vault good, and its pane is the form, one step a line: How many (`lib-game-stepper`, bounded by the stack and `maxListingQty`), the Asking price each (an editable stepper bounded by `priceBoundsFor`, which corrects a typed price out loud), **Use Kecleon's price**, the listing fee (`listingFeeFor`) and what a sale pays after the sale tax (`saleTaxFor`), all live, then **List for nP**. Enter walks How many → price → List. The confirmation restates the listing, the fee, the tax, the proceeds and the expiry date |
| **Vault** | The wallet is its own coin tile, then items and Pokémon; the pane says what the good is, How many (`lib-game-stepper`: one stack up to `maxListingQty`, or Poké up to `maxPrice`, typed digits corrected out loud), where it lands (the bag, else Kangaskhan storage; the team's storage; the bank), and Withdraw one / ×n / all. The confirmation restates the amount and the destination and that nothing goes back in |
| **Kecleon Imports** | Buy from the brothers / Sell to the brothers as `aria-pressed` toggles, one shelf at a time; stock tiles with the asking price and the stock left (sold out in words), sell tiles for vault items only with the buyback; the pane puts both prices side by side, How many (`lib-game-stepper` bounded by `qtyLeft` or the stack, `maxListingQty` and, buying, what the Post wallet covers) and the total. Both confirmations restate the total, the sell one the payout |
| **Parcels** | Inbox / Sent / Send a parcel as `aria-pressed` toggles. A tile per parcel is named for the other team (its team name from the friends list, else "Player n"), with its status and expiry date in words; the pane shows offer and ask side by side (`app-pmd-trade-summary`, from the player's side) with Accept and Decline, or Take back, each confirming both sides and who with (accepting an ask says what leaves the vault). Sending is three steps: a vault good with How many; **who**, a tile per friend (team name and leader portrait, from the friends list) or "Someone else" with a typed Player ID, with the player's own Player ID shown; then a review sentence and a confirmed Send. The Sent shelf then holds the parcel, named for the friend, with the good in its label and its pane |

**Guests.** The Market and Kecleon Imports stay browsable, because their
reads are public, with no write controls; the wallet line says there is none
until you sign in. Your stall, the Vault and Parcels show one authored
sign-in state with the one Sign in button, in place of the counter.

**Not shipped, and still open.**

- The client sends gifts only: Send a parcel builds an offer and an empty
  ask. The contract carries both sides and the Inbox shows an ask a parcel
  arrives with, but nothing here composes one.
- A Pokémon on a parcel side is counted ("1 Pokémon"), not named: the
  contract carries register uuids only, and naming one is an api-time and
  contract change.
- The Market's filter has no item category, and its seller is a team name
  (or "A quiet trader"), not a seller card.
- The Vault does not say a good's provenance in words, and the "no deposit"
  line ("Your satchel has not been seen") was not added; How the Post works
  says the same rule plainly.
- There is no two-player parcel test: the journey is one player against a
  stubbed Post.

### 6.4 Errors, in register

Every server error code maps to one `story.square.post.error.<code>` key —
`listing-gone`, `own-listing`, `insufficient-wallet`, `not-in-vault`,
`cap-reached`, `price-out-of-bounds`, `not-eligible`, `stall-full`,
`frozen`, `offline` — spoken by Pelipper. "Subsection nine. The listing you
are reaching for was fulfilled while you were reaching." is a better error
than a toast.

---

## §7 Story integration

- **`square.post` scene** (E-tier, hub): Pelipper arrives to reopen the
  counter, discovers the regulations binder has been used to prop a table,
  reads regulation 7-C aloud in full, and — the one line that matters —
  admits he kept the Post shut because "a letter I could not deliver is worse
  than a letter I never received. I have one. I have had it for some time."
  The player is handed the first Post ledger page for the Charter (doc 19
  §2.1). Beat `square.post`; keys `story.square.post.open.1-9`.
- **Ambient chatter** (doc 20 §5): green Kecleon on the market — "Eighty.
  Someone *listed* Orans at sixty. Sixty! That isn't a *price*, that's an
  *opinion*." Purple Kecleon: "Berry populism, now with a ledger." Persian on
  fees: "Five percent. He calls it a *regulation*. I call it the only sensible
  thing in that building." Chansey wants a 4-B per listing.
- **Rascal mailbox arc** (doc 20 §4.3, doc 13 §6 Act 5): the unlicensed
  mailbox *is* the parcel system with Pelipper's regulations stripped off —
  the arc reuses `PmdParcel` with `source: 'mailbox'` and adds letters. No
  new transport.
- **Board notice** on open: `story.square.post.notice.1` — "The Post is
  open. Regulation 7-C applies. It has always applied. — P."
- Keys added: `story.square.post.{closed,open,notice,error,hint,standing}.*`
  in en/es/ja; the Charter hint line while forgotten: "Pelipper says the
  Post is 'between postmasters'. He is the postmaster."

---

## §8 Accessibility (WCAG 2.2 AA)

_Rewritten 2026-11-22 (#4601) to describe what shipped._

- **Listings are a grid of tiles, not a table.** Every counter's goods are an
  icon grid (`role="grid"`, doc 29 §6c) with a detail pane, and each tile's
  accessible name says the whole row: "Oran Berry ×10, 600 Poké, from Team
  Lanturn". Kind, sort and every counter's modes are `libGameBtn` toggles with
  `aria-pressed` in one `libRovingToolbar` (one tab stop), and a new sort
  order is said in the Post's live region ("Sorted: Price low to high.")
  (1.3.1, 4.1.3).
- **State is text, not color.** A tile's status (For sale, Sold, Taken down,
  Expired, Waiting) is in its name and on the tile, a closed tile also
  carries a marker, and a sold or expired listing keeps its Buy, disabled,
  with the reason above it in the pane (1.4.1, 3.3.1).
- **Numbers are steppers that say what they did.** How many, the Asking
  price and the Poké to withdraw are ngx-ui's `lib-game-stepper`
  (`role="spinbutton"`: Up/Down, PageUp/PageDown by a big step, Home/End,
  LT/RT on a pad). The bounds travel in `aria-valuemin`/`aria-valuemax` and
  the value text ("151 Poké each, from 15 to 300"), with the same hint
  visible under the field. A typed price outside the band is corrected and
  the correction is said in the stepper's own live line ("The highest ask
  the Post accepts is 300P. Set to 300P."), never clamped silently (3.3.3).
- **The fee is on the form, before the confirmation.** The listing fee and
  what a sale pays after tax are live lines under the price, and they
  describe the List button (`aria-describedby`).
- **Every write confirms, and the confirmation restates the trade.** All of
  them go through `DialogService.confirm()` with `defaultTo: 'cancel'`, so a
  press that reaches a prompt unread lands on Not now: Buy (the good, the
  seller, the price, the wallet after it, the Vault), List (the good, each
  and total, the fee, the tax, the proceeds, the expiry date), Take down,
  Withdraw (the amount and where it lands), the brothers' buy and sell (the
  total, the payout), and a parcel's Send, Accept, Decline and Take back
  (both sides and who with) (2.4.6).
- **Keyboard, pad and touch reach everything.** Arrows walk a shelf, Enter
  or Space opens the pane on its first control, Escape goes back to the
  tile, Q/E (LB/RB) change counter from anywhere but a text field, and a mouse passing over a
  tile moves nothing, so the pointer can reach the pane's buttons. The
  keyboard path through the wallet line, a Market buy, a stall listing and a
  parcel to a friend is `e2e/tests/trade-post.spec.ts` (2.1.1).
- **Polling never steals focus.** The 15 s poll refreshes the open counter
  quietly and never clears a notice the player is reading. New rows are not
  announced as a count ("3 new listings"); that is still open (2.4.3).
- **Nothing is timed.** Listing and parcel expiries are days, shown as
  dates on the tile and in the pane (2.2.1).

---

## §9 Tests

**Server (`apps/api-time`, unit + `test:integration` — the market touches DI
and entities, so integration is required by the Definition of Done):**

- **No save → vault route**: a spec enumerates every `pmd` route handler and
  asserts that no request body schema can name goods that end up as a vault
  increase for the caller (the only increases are transfer, mint from a
  server event, and Import buy against vault Poké).
- Two `em` contexts buy the same listing concurrently: exactly one `sold`,
  one `409 listing-gone`, wallets and vault rows balance.
- **Conservation invariants** (§3.3), Poké and per-item, after a randomized
  sequence of mints / lists / buys / cancels / expiries / parcels / Import
  trades / withdrawals.
- **Provenance chain**: every vault row after the random sequence traces to
  exactly one mint ledger row; every transfer appended one chain entry.
- Mint caps: a second coin-flip claim in a day, a Post credit for a mission
  not on the day's board, a raid claim twice in a week, an Import buy past
  `qtyLeft` — each refused with the stored outcome.
- Idempotency: every write replayed with the same key returns the first
  outcome and writes nothing.
- Price bounds; stall size; `TRADE_RULES` refusals; Pokémon level cap,
  cast/boss-recruit refusals apply only to server-minted Pokémon (there are
  no client Pokémon to refuse).
- Withdrawal: claim → ack idempotent; a stale `claimed` row re-claims after
  10 minutes; ack twice is a no-op; a withdrawn Pokémon row is terminal.
- Lazy expiry on read moves goods back to the vault exactly once; the sweep
  is idempotent against it; the Import stall rolls once per day key.
- Throttles: 21st write in a minute → `429`; guests throttle by IP.
- Frozen standing refuses list/buy/lodge/import and permits browse and
  withdraw; audit flags are written, never auto-freeze.

**Contracts (`libs/pmd-shared/pmd-contracts`):** every schema round-trips; the
generated `TRADE_RULES` validator fails on a planted drift; `MARKET_CONFIG`
fee arithmetic matches the server's.

**Client (`apps/pmd-online`, vitest):** `applyVaultWithdrawal` applies each
payload kind, overflows to storage and the locked bin, and skips ids already
in `collectedIds`; `addToRoster({ id })` uses the server uuid; `MarketService`
returns `null` for guests, never throws offline, never calls
`pushSnapshot()`; the dialog's fee breakdown equals `MARKET_CONFIG`; the
List flow's picker cannot see the bag.

**e2e:** deploy-time only (automated jobs skip Playwright): guest browse, sign-in
affordance, Import buy → list → buy across two accounts → withdraw, offline
cached page.

## Definition of done

- [ ] Entities (§3.1) registered in `mikro-orm.config.ts`; migration generated by the operator; both api-time tsconfigs green; integration suite green
- [ ] Routes (§4) with named throttlers; `@Public()` on the public reads; player card + friends; the maintainer audit and standing tools admin-only
  > Owner decision (2026-09-28): the player card + friends part of this box is **parked** — not now, stability first (doc 19 §4).
- [x] `libs/pmd-shared/pmd-contracts/src/market.ts` (`MARKET_CONFIG`; the ticket said `market.config.ts`) and `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` + `validate:market-items`; `ItemDef.vaultEligible` — all shipped
- [ ] Post credits minted server-side on board completion, rescue completion, coin flip and (new) raid claim; Import stall seeded per day key
- [ ] **No route moves goods from the save into the vault** — spec-enforced (§9 first item)
- [ ] Buy / parcel / Import transactions under `PESSIMISTIC_WRITE`; idempotency keys on every write; provenance on every vault and ledger row
- [ ] Price bounds, stall size, fees, mint caps, expiry (lazy + sweep), throttles, freeze, audit flags
- [~] Client: `applyVaultWithdrawal`, `addToRoster({id})`, roster `origin`/`vaultId`, `MarketService` — **shipped** (`features/town/services/market.service.ts`; roster `origin` is the `'quiz' | 'partner' | 'wild' | 'boss' | 'raid' | 'pond' | 'vault' | 'unfiled'` enum in contracts). **`PlayerCardService` is NOT built**
- [ ] Trade Post dialog with five tabs (Market / My Stall / Vault / Imports / Parcels), guest and frozen faces, cached offline page
- [x] Two-phase withdrawal with `collectedIds` — client acks after apply and recovers `claimed` rows on Post entry and at boot (`features/town/services/vault-withdrawal.service.ts`)
- [ ] `square.post` scene, chatter, notice, error keys in en/es/ja; `validate:story-keys` green
- [ ] WCAG 2.2 AA per §8; keyboard + gamepad + touch parity
- [ ] Depends on doc 21 **M-A** only for Poké withdrawal to `bankMoney` — stated in T6b; listing, buying and item/Pokémon withdrawal do not

## Ticket decomposition

### T6a — Trade Post, server (api-time + contracts)

**App:** `api-time` (+ `libs/pmd-shared/pmd-contracts`). **Role:** software-engineer.
**Touches:** `apps/api-time/src/app-modules/pmd/**`, `apps/api-time/src/entities/pmd/**`,
`apps/api-time/src/mikro-orm.config.ts`, `apps/api-time/src/app/app.module.ts`,
`libs/pmd-shared/pmd-contracts/**`. **Depends on:** nothing hard; M-F for `@Public()`
(add it here and say so if M-F has not landed).

Build §3.1 entities including `PmdRaidClaim` (change entities only —
**migration required, operator flow**; say so in the handoff), §3.3 buy,
parcels, §3.4 Import stall, §3.5 withdrawal + expiry + worker sweep, §2.3
Post-credit mints inside `completeBoardMission`, `completeRescue`,
`claimDaily` and the new raid claim, §4 routes and throttlers, §4.1
generated `TRADE_RULES` + validator + `MARKET_CONFIG`, every §5 item, the
admin audit and standing routes. No SSE; polling only.

Acceptance: every §9 server and contracts test green, **including the
no-save→vault-route spec and both conservation invariants**;
`pnpm exec tsc --noEmit -p apps/api-time/tsconfig.app.json` **and**
`tsconfig.spec.json`; `pnpm --filter @singularity/api-time run test` and
`test:integration`; lint; `libs/pmd-shared/pmd-contracts` rebuilt and its `dist/`
committed; no file under `src/migrations/**`; report `git status --porcelain`.
Skip Playwright (automated job).

### T6b — Trade Post, client (pmd-online)

**App:** `pmd-online`. **Role:** software-engineer.
**Touches:** `src/app/features/town/services/**`,
`src/app/core/services/save/save.service.ts`,
`src/app/core/services/database/**`,
`src/app/features/town/ui/dialog/trade-post-dialog/**`,
`src/app/shared/config/item-registry.ts`,
`src/app/shared/config/rank.config.ts`,
`src/app/shared/config/town/town-features.ts`,
`scripts/generate-market-items.ts`,
`apps/pmd-online/public/i18n/**`. **Depends on:** T6a, T0 (charter); M-A
only for the Poké-withdrawal action (ship it gated with a keyed line).

Build §6 services and dialog (five tabs; the List and Compose pickers read
the Vault, never the bag), §6.2 withdrawal, roster `origin`/`vaultId`
(identity migration), §6.4 error keys, §7 scene + chatter + notice,
`HUB_STATION_DIALOGS` entry for `post` (test-api), the forgotten-place prop
and closed line, §8.

Acceptance: §9 client tests; `pnpm exec eslint .`,
`pnpm exec tsc --noEmit -p tsconfig.app.json`, `pnpm run test`,
`pnpm run validate:story-keys`, `pnpm run validate:market-items` green; skip
Playwright (automated job); every string an i18n key in en/es/ja; report
`git status --porcelain` in the handoff.

## Open items

- none (marked "later" in §1, with no design) Mail: letters at the Post,
  and the Rascal mailbox arc that runs through it (doc 20 §4.3).
- none (marked "later" in §2.3, with no design) Server events as a vault
  source: Wonder Mail eggs, festival drops, server-minted Pokémon.
- #7153 §2.3's verification upgrade, both halves. The floor-state proof it
  named cannot work, because no poster's run is recorded.
  [Doc 100](100-fair-play.md) §5 says why, and its §7 is the plan that replaces
  it, approved by the owner on 2026-12-22.
- none (owner parked it 2026-09-28, stability first; doc 19 §4 owns it)
  `PlayerCardService` and the player card and friends half of the routes
  row (Definition of done). A player card has since shipped
  (`features/town/ui/player-card/`).
- none (bookkeeping; the server half is api-time's and not checked out
  here) The Definition of done's other unticked rows: entities, routes,
  Post credits, transactions, safeguards, the five-tab dialog, `square.post`
  and WCAG. The Post Vault, market, parcels and raid claims are live (the
  app's CLAUDE.md), and the dialog was rewritten as shipped in #4601
  (§6.3); nobody re-ticked the rows.
