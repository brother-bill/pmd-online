# 54 — Player trade: handing items to a partied player, exactly once

_Provenance: written 2026-10-04 by the planning run of ticket #1467,
from the owner's decision of 2026-10-04 recorded in
[doc 53 §13](53-crafting.md) ("materials should not be tradeable on the
market, but players can trade between each other in a session"). **Plan only.
No code has changed.** (Written as a plan. **Since built — 2026-10-12
note:** TR-1…TR-6 all landed on 2026-10-04/05 (#633, #635, #636, #637,
#639, #640), each with a *landed* note in §9, and the owner answered §10 on
2026-10-04.) Every claim below was read in the code at `98a5053f`.
Line numbers drift, so a child re-reads its lines before building on them.
The decisions here are the planning run's, and each one is marked
**Decided**. The questions in §10 are the owner's. The build ships the
recommended default for each until the owner answers, and every default is a
one-row change (a `TRADE_CATEGORY_RULES` cell, or a `BALANCE.trade` number)._

> **Owner, 2026-10-04 (doc 53 §13 Q1):** materials stay off the Post Vault
> market and Kecleon Imports, but "players can trade between each other in a
> session." A P2P offer/accept exchange with validated payloads, exactly-once
> delivery and no duplication on disconnect.

---

## §0 In one screen

- **Where:** the **party room only** (§1). The Zosma world relay
  (`apps/pmd-world`) carries no trade message. Two strangers in Zosma invite
  each other into a party (doc 50 §7a.2) and trade there. Trading is refused
  inside a dungeon run, a spar, a Play Yard table and a café shift — the same
  "busy" test the party invite already uses.
- **What:** ordinary bag stacks of the categories marked `yes` in §2:
  materials, food, berries, seeds, orbs, drinks, TMs and throwables. Never
  key items, the deposit box, Poké, sticky copies, Pokémon or Post Vault
  goods. Held items, tools, furniture (crafted-only included) and wardrobe
  pieces are **off** until the owner rules (§10).
- **How:** a request, then both players edit their own side of one shared
  table, then both press **Ready** on the same terms hash. Then a
  **two-step commit**: the requester **escrows** its side (out of the bag,
  into a local ledger row) and sends `give`. The partner commits in one
  journalled step — its side leaves its bag, the requester's side is
  credited — and answers `take`. The requester credits the partner's side
  and the trade is done (§3–§4).
- **Exactly once:** every decision is written to a new local collection,
  `pmdTrades`, **before** any item moves. Every credit goes through
  `ItemGrantService` with a deterministic grant id (`trade:<id>:<itemId>`),
  which already refuses a replay. So a resend, a duplicate message or a
  reload in the middle is a no-op rather than a second copy (§4).
- **Disconnects:** before both press Ready, nothing has moved and a drop
  cancels the trade. After it, the requester's escrow is resent every time
  the two are in a party together, until it resolves as `take` (done) or
  `void` (refund). The one unresolvable case — the partner never comes back
  — is a held escrow that the requester may take back after
  `BALANCE.trade.reclaimAfterDays` (§4.4, owner question Q5).
- **Trust:** peers are untrusted, and this is a **cooperative** feature, not
  an economy guarantee. A modified client can hand you items it does not own,
  and can take your side without giving its own (§5). Both are already
  possible against a client-authoritative save, and nothing a trade moves can
  reach the server-authoritative market. **No api-time change, now or for
  this feature.** Server-grade trades already exist: Post Vault parcels
  (doc 24).
- **UI:** a **Trade** button on each member row of the Play Together dialog.
  An incoming request opens as an `alertdialog`, like a party invite. The
  trade itself is a `PmdDialogFrame` dialog with two panels, an item picker
  from your bag and a live region. It works by keyboard, pad, touch and
  screen reader (§6).
- **Tickets:** TR-1 … TR-6 (§9). TR-1, the pure shared core, comes first.
  After it, the presentational dialog (TR-3) runs beside the ledger and
  session chain (TR-2 → TR-4).

---

## §1 Where trade happens

### 1.1 The party room — yes

The party room is a Trystero room that a player joins only by share code
(`party-session.service.ts:1015`). Every channel goes through
`admittedOnly` (`:1043-1044`), so a peer refused at the cap reaches no handler.
Every payload goes through a `parse*` validator before it touches state
(MP-1). The party has at most `BALANCE.partyMaxPlayers` members. Trade adds
**one** action, `trade` (5 bytes, inside Trystero's 12-byte cap), whose
messages are all **targeted** except the post-reload `give` resend (§3.4).

### 1.2 The world relay — no, by decision

**Decided: `apps/pmd-world` carries no trade message in this feature.** It
is a relay with nothing at rest that fans payloads it does not read to up to
50 strangers (`apps/pmd-world/README.md:1-18`, doc 50 §6). Three reasons:

1. **Strangers.** Doc 50 gives a stranger Quick Chat and emotes only
   (doc 50:70-73). An unsolicited trade request from a stranger adds a
   harassment and scam surface that the party's share code does not have.
   The path from stranger to partner already exists: the world roster's
   **Invite** (`world-roster-dialog.component.ts:86-93`), then trade inside
   the party.
2. **Shape.** A world payload must be a flat record of strings and numbers,
   at most 64 keys and 4,096 bytes per frame (`libs/pmd-shared/pmd-contracts/src/world.ts:52,
   189-222`). An offer is a list of rows, so it would need its own string
   encoding for one transport only.
3. **Cost.** A world action is a superproject change: a `WORLD_ACTIONS` row in
   `libs/pmd-shared/pmd-contracts/src/world.ts:159-167`, a rate bucket in
   `apps/pmd-world/src/limits.ts`, and a deploy of the relay. Staying on the
   party room keeps this feature inside the `pmd-online` submodule.

Nothing in the relay would stop a later phase from adding a targeted `trade`
row. The relay never reads payloads, so the exactly-once logic in §4 would
work unchanged. Whether strangers may trade is owner question Q6.

### 1.3 Which scenes

**Decided.** You can trade when **you** are not busy, and you are told
`busy` when your partner is. "Busy" is the party invite's existing test,
`PartyInviteService.isBusy()` (`party-invite.service.ts:170-180`): away in
the world roster, in a dungeon run, sparring, at a Play Yard table, or on a
café shift. TR-4 lifts that test into one shared function so the invite and
the trade cannot disagree. A cutscene (`inCutscene` presence,
`district.scene.ts:1656`) also counts as busy for a trade. The dialog is
modal, and a cutscene would open on top of it.

Inside a dungeon, the thrown gift (doc 06 §3.6) stays the way to hand a
teammate something. It moves items between run bags under the floor host's
claim ledger, and that is a different system. An escrow already pending
(§4) survives entering a dungeon. It resumes when both players are next in
the party and neither is busy.

---

## §2 What is tradeable

There is no `tradeable` flag on `ItemDef` today. The one trade-adjacent flag
is `vaultEligible`, which says outright that "it does NOT mean a bag copy can
be traded" (`item-registry.ts:232-245`).

**Decided:** a new `shared/lib/items/item-trade.ts` owns one table,
`TRADE_CATEGORY_RULES: Record<ItemCategoryId, 'yes' | 'owner' | 'never'>`,
and one predicate, `isTradeable(itemId)`. Because the type is a mapped
`Record`, a new category does not compile until someone picks its row. That
is how doc 53's `material` and `tool` get decided on purpose rather than by
accident (§11.1).

| Category | Rule | Why |
|---|---|---|
| `material` (doc 53 CR-1) | **yes** | the owner's words |
| `food`, `berry`, `seed`, `drink`, `orb`, `tm`, `throwable` | **yes** | ordinary consumable stacks, per the brief's default |
| `held` | **yes** (owner, Q1) | team gear, freely given; the Watering Can moves to `tool` in CR-1 (#625, merged) |
| `tool` (doc 53 CR-1) | **never** (owner, Q1) | never consumed, so one copy is permanent value |
| `furniture` | **yes** (owner, Q2) | Wares and crafted-only pieces alike: crafted-only means made, not bought |
| `key` | **never** | the brief; the Key and the Link Box (`:775, :802`) |
| `box` | **never** | the deposit box (`:825`) is a fixture, not goods |

On top of the table:

- `poke_money` is **never** tradeable: it is a currency pile
  (`POKE_MONEY_ITEM_ID` in `item-registry.ts`). Trading Poké itself is Q3.
- **Sticky copies are never offered.** They "cannot be given or sold"
  (`database.schema.ts:278-283`), and the picker counts `qty - stickyQty`,
  as the Sell tab does (`kecleon-shop-dialog.component.ts:1002-1013`).
- **Offers come from the bag only**, never from storage. You trade what you
  carry. Storage is one withdraw away.
- **Not items, so not here:** wardrobe pieces are an ownership set in
  `pmdTownRecords.wardrobe` (`wardrobe-records.ts:13-23`), not stacks. A
  hand-over would be a different write with an earned-vs-bought problem,
  since Wares pieces are also `unlock: 'earned'`
  (`accessories.config.ts:96, :109`). That is Q4. Pokémon, and anything in
  the Post Vault, are server-registered (doc 28), and the Vault's parcels
  (doc 24) already trade them with server escrow. P2P never touches them.

**The table is the rule for every hand-over between players** (doc 100 §4.8,
2026-12-22), not only for this dialog. A dungeon floor follows it: an item it
refuses that a player drops, places or throws stays on that player's own floor
(`TileState.hasItem.own`), the floor host orders no such drop, and each game
checks again before it lays one (`multiplayer/lib/party-goods.ts`). What a
beaten foe leaves is the floor's own (`spawned`), not a player's, so boxes and
Poké piles still reach the whole party. A rescue's thank-you and its SOS offer
use it too (`isRescueGiftItem`).

The receiver re-checks every incoming row with the same predicate, in
`parseTradeMessage`, against **its own** build's table. A peer on a newer
build offering a category this build calls `owner` or `never` gets the row
refused, and that peer's dialog shows it as rejected rather than letting the
trade complete one-sided.

---

## §3 Protocol

### 3.1 Identity

A Trystero peer id changes on every reload, and the party has no stable
player id (doc 10:362-365; `party-session.service.ts:822-824`). **Decided:**
none is added. The **trade id** is the correlation key. It is minted by the
requester: 128 random bits, base64url, 22 characters.

Each side also has a per-install random **trade secret** (128 bits, in
`localStorage` as `pmd.trade.secret`). Each side derives a **reply key** per
trade, `k = digest(secret + ':' + tradeId)`, truncated to 64 bits. TR-1
picks the digest and documents it. A side sends its `k` once, **targeted**,
in its `ready`. After that, a commit reply (`take`, `void`) is accepted only
if it carries the key the counterparty sent. The key is derived, not stored,
so a partner who reloads can still prove who it is for a trade it no longer
remembers. A third party who saw a broadcast `give` cannot forge a reply.
The counterparty itself is untrusted anyway (§5).

Two tabs of one browser share the secret, so they derive the **same** key
for a trade, and they also share one save and one `pmdTrades` ledger. A
"trade" between them would move items within a single bag, and the
partner's commit would find the requester's own escrow row under its id
(Sentry PMD-ONLINE-AV, 2026-12-08). So a `ready` whose `rk` equals my own
key calls the trade off (`cancel`) before anything moves
(`isSameInstall`). The requester always hears the partner's `ready` before
it escrows, so this check runs before any write. As a backstop for a tab on
an older build, the ledger refuses a commit over a requester row (the
partner answers `void`, the requester refunds) and an escrow over a partner
row, and leaves either row as it was.

### 3.2 Messages

One party action, `trade`. Every payload is `{ k: <kind>, id: <tradeId>, … }`
and goes through `parseTradeMessage` in `parse.ts`. The types live in
`features/multiplayer/lib/trade-protocol.ts`, as rhythm's do
(`rhythm-protocol.ts` + `parseRhythmMessage`). `protocol.ts` is not touched.

| `k` | From → to | Payload | Meaning |
|---|---|---|---|
| `ask` | requester → partner | `v: 1` | "Trade with me?" |
| `ans` | partner → requester | `r: 'accept' \| 'decline' \| 'busy'` | the partner's answer to `ask` |
| `offer` | either → other | `rev`, `rows: [itemId, qty][]` | my side, whole, at revision `rev` |
| `ready` | either → other | `h`, `rk` | I accept the terms with hash `h`; here is my reply key |
| `unready` | either → other | — | I withdrew my Ready |
| `cancel` | either → other | — | the trade is off (only before escrow) |
| `give` | requester → partner | `h` | my side is escrowed — commit |
| `take` | partner → requester | `h`, `rk` | I committed: my side left my bag, yours is credited |
| `void` | partner → requester | `rk` | I have not committed this trade, and I never will |
| `fin` | requester → partner | — | I credited your side; you may retire your row |

Bounds, enforced by the parser:
- `rows` has at most `BALANCE.trade.maxRows` entries (8), each with a unique
  item id;
- `qty` is an integer from 1 to `stackCapFor(item) × maxRows`;
- `rev` and the hashes are safe integers, and ids and keys are base64url
  strings of fixed length;
- an unknown item, or one that is not tradeable here, refuses the whole
  message.

`ask`, `offer` and an accepting `ans` also carry `room`: how many more items
the sender may take from other players today (§5.1). It is optional and only
for showing. A bad one is dropped, never the message.

**Terms** are `{ id, requester: rows, partner: rows }`. The rows are sorted
by item id. `h` is `hashString` (pmd-contracts) of the canonical JSON.
Either side changing its offer bumps its `rev`, and **both** Ready flags
clear. This is the standard "a changed offer un-readies everyone" rule, and
it is what stops a last-second swap.

### 3.3 The flow

```
requester (R)                         partner (P)
  ask ───────────────────────────────▶ prompt (alertdialog)
  ◀─────────────────────────────── ans: accept
  offer/rev ◀──────────────────────▶ offer/rev     (both edit; any change clears Ready)
  ready h,rkR ─────────────────────▶
  ◀──────────────────────────────── ready h,rkP    (both Ready on the same h)
  ── write pmdTrades row 'escrowing', remove R's rows from bag, mark 'escrowed'
  give h ──────────────────────────▶
                                      ── write row 'committing', remove P's rows,
                                         grant R's rows (trade:<id>:<item>), mark 'committed'
  ◀──────────────────────────────── take h,rkP
  ── grant P's rows, mark 'done'
  fin ─────────────────────────────▶ mark 'done'
```

A **gift** is the same flow with one side's rows empty. **Decided:** there
is no separate gift path.

Rules that make it safe:
- **Only the requester escrows first, and only after seeing both Readys on
  the same `h`.** Once a side has written its `escrowing` row, it can no
  longer cancel. Its only exits are `take`, `void` or a reclaim (§4.4).
- **The partner commits only from live negotiation state.** That means an
  in-memory trade with both Readys on `h` that it has not canceled. When it
  has no such state (it reloaded, canceled or timed out) and no row, it
  answers `give` with `void`. That `void` is true for ever: live state is
  never rebuilt for an id once lost, and a stray duplicate `ask` with an old
  id is refused by a per-session seen-id set.
- **A repeat is answered from the row.** `give` for a `committed` or `done`
  row → the same `take`. `take` for a `done` row → the same `fin`.
- **One live negotiation per player at a time.** A second `ask` gets `busy`.
  Escrows pending from earlier trades do not block a new trade, but at most
  `BALANCE.trade.maxPending` (3) may be outstanding.

### 3.4 Resending

Pre-escrow messages are not resent: a lost `offer` is superseded by the
next one, and a lost `ask` or `ready` times out in the UI
(`BALANCE.trade.askTimeoutMs`, `readyTimeoutMs`). The commit messages are
resent at `INTENT_RESEND_INTERVAL_MS` (2 s, `protocol.ts:787`), and only
while a counterparty could be present:

- `give` is **targeted** to the partner's peer id while it is still in the
  party. If that id has gone (either side reloaded), `give` is **broadcast**
  to the party on every peer join and then every
  `BALANCE.trade.orphanResendMs` (30 s). Only the holder of the trade's row,
  or of its live state, answers. `give` carries no secret.
- `take` and `void` are always targeted replies, to whoever sent the `give`.
- `fin` is sent once per `take` received. A lost `fin` costs only a longer
  tombstone on the partner.

This is deliberately not the spar lobby's ordered link (`SparLobbyLinks`,
`spar-lobby-link.ts`). Every trade message is idempotent and carries its
own trade id, so no ordering or epoch is needed. And the link's give-up after
10 tries is exactly what an escrow must not do.

---

## §4 Persistence and exactly-once

### 4.1 The ledger: `pmdTrades`, a new local-only collection

**Decided:** a **new collection at version 0**, not a field on
`pmdTownRecords`. The unlock ledger (`database.schema.ts:347-351`) set the
precedent: one row per trade rather than a read-modify-write array, and
**no version bump**. The bump would also race doc 53's CR-2, which takes
`pmdTownRecords` from v6 to v7. It is **local-only and not in the sync blob**,
like `pmdPendingGrants` and `pmdFurnitureTransfers`: an in-flight hand-over
is not durable player property, and pmd-contracts would need an api-time
redeploy to carry it.

| Field | |
|---|---|
| `id` | trade id (PK) |
| `role` | `'requester' \| 'partner'` |
| `phase` | `escrowing → escrowed → done \| refunded \| reclaimed` (requester); `committing → committed → done \| void` (partner; `void` = a removal refused, so it answers `void` for ever) |
| `h` | terms hash |
| `out`, `in` | the rows I give, the rows I get |
| `expectOut` | per item, my bag stack once my side has left: what lets a reload READ which removals landed |
| `peerKey` | the counterparty's `rk` (requester only; checks `take`/`void`) |
| `peerName`, `peerSpecies` | for the "unfinished trades" line; display only |
| `createdAt`, `settledAt` | |

### 4.2 The writes, and why each order

- **Escrow (requester).**
  1. Insert the row as `escrowing`, with `expectOut`.
  2. `removeFromBag` per row.
  3. Patch the row to `escrowed`.
  4. Send `give`.

  A removal that **refuses** (the stack was eaten or sold since Ready) puts
  back the rows already removed. The row becomes `refunded`, and the side
  sends `cancel`. On boot, an `escrowing` row is **rolled forward**: each
  removal whose stack is still above `expectOut` is finished, then the row
  becomes `escrowed`. Writing the row first is the decision. Rolling forward
  honors it.
- **Commit (partner).**
  1. Insert the row as `committing`.
  2. Remove its own rows. A refusal puts back what was removed, marks the
     row `void` and answers `void`. A `void` row answers every later `give`
     the same way.
  3. Grant the requester's rows through `ItemGrantService.grant({ id:
     'trade:<id>:<itemId>', source: 'generic', interactive: true })`.
  4. Patch to `committed`.
  5. Send `take`.

  On boot, a `committing` row is rolled forward the same way. The grants are
  already exactly-once by id (`item-grant.service.ts:33-39`), and a full bag
  takes the grant's own path — bag, then storage, then owed with the
  make-room panel — so nothing is dropped.
- **Settle (requester, on a `take` whose `rk` matches `peerKey`).** Grant
  the partner's rows by the same id scheme, mark the row `done`, send `fin`.
- **Refund (requester, on a `void` whose `rk` matches).** Re-add `out` via
  grants, `trade:<id>:refund:<itemId>`, and mark the row `refunded`.

### 4.3 What happens when someone drops

| When | What each side holds | Resolution |
|---|---|---|
| Before both Ready | nothing moved | the trade is canceled on both (peer leave, `cancel`, timeout) |
| Requester drops after Ready, before its `escrowing` row | nothing moved | the partner's `readyTimeoutMs` cancels it |
| Requester escrowed; `give` lost, partner still there | requester: escrow | resend; the partner commits on the first `give` that arrives |
| Requester escrowed; partner reloaded or left before committing | requester: escrow; partner: nothing | the next `give` the partner hears gets `void` → refund |
| Partner committed; `take` lost | both rows exist | `give` resend → the same `take` from the row → settle |
| Either reloads after its row exists | the row | boot rolls forward; the requester rebroadcasts `give` on the next party join |
| Partner committed and **never meets the requester again** | partner: whole; requester: escrow | held; see §4.4 |
| Duplicate, reordered or replayed message | — | answered from the row or ignored by id; grants refuse a replayed id |
| Third party forges `take` or `void` | — | refused: wrong `rk` |
| Two tabs of one browser trade with each other | one save, one ledger, one secret | the first `ready` heard carries the hearer's own `rk`: `cancel`, nothing moved (§3.1) |

No row in this table creates or destroys an item. TR-1 makes that a
property test: two simulated clients, seeded drop/duplicate/reorder/reload
schedules, and an invariant that the multiset of items across both bags plus
open escrows is the same before and after.

### 4.4 The unresolvable case: escrow with a partner who never returns

No two-party protocol without a third party can make that case both
"no duplication" and "no loss". One side has to be last to learn the
outcome (the two generals problem). This design makes the window as small as
it can be — milliseconds between `give` and `take`, with both clients present
and both having pressed Ready a moment earlier — and puts the whole risk on
the requester's escrow:

- An escrow shows as **"Waiting to hand over to ‹name› — it finishes next
  time you are both in a party"** in the Play Together dialog.
- **Decided default:** after `BALANCE.trade.reclaimAfterDays` (7), the
  requester may **Take them back**. This presumes the partner never
  committed. If the partner did, the requester's side now exists twice and
  the partner's side was lost. A reclaimed row stays as a tombstone and
  answers a late `take` by granting nothing. That outcome is logged
  (`mp-event-log`), not prevented.
- Partner tombstones (`committed`/`done`) are kept
  `BALANCE.trade.tombstoneDays` (90), longer than any escrow is resent.

The alternatives are "never reclaim" (the items are lost if the partner
never returns) and "presume commit" (the requester is credited with the
partner's side). That is Q5.

---

## §5 Trust: what a modified client can do

Peers are untrusted, and P2P trade is a cooperative feature. Plainly:

- **It can give you items it does not have.** It skips its own escrow and
  sends rows it never owned, and your client credits them. That is minting
  into **your** save, and a modified client can already mint into its own
  save, since the save is client-authoritative
  (`PmdService.putSave` validates shape, not value; doc 24:19-25). The receiver's `parse*` keeps
  the rows to known, tradeable ids within bounds, so it cannot hand you a key
  item, a Pokémon, a Vault good or 10⁹ of anything.
- **It can take your side without giving its own.** It answers `take` and
  never debits, or never escrows and still collects. You lose at most
  what you put on the table, and you saw exactly that on the screen before
  pressing Ready. It is the same as handing a friend a gift.
- **It cannot reach the economy.** Bag items never enter the Post Vault,
  which accepts only server-minted goods (doc 24 §2, doc 28:64-69). The
  market filter keeps materials off for good (doc 53 §1.4, §13). A traded
  item is exactly as unverified as it was before it moved.
- **It cannot spam you into a dialog storm.** One live trade per player.
  Muted players get a silent `decline`, through the invite's own mute rule
  (`party-invite.service.ts:142-180`). Incoming `ask`s are rate-limited
  (`BALANCE.trade.askMinGapMs`). Every payload is bounded by the parser.
- **A restored save can undo one side.** A player who takes the server's
  older save after a 409 (`sync.service.ts:256-261`) can roll back their bag
  to before a trade. That is true of every bag change today.

**api-time: not needed, now or for this feature.** A hand-off between two
clients needs no server, and adding one would buy no guarantee the save
model does not already give up. If the owner ever wants **economy-grade**
trades — ones a modified client cannot forge — the item has to be
server-minted first (doc 28's register). It then trades through the Vault's
parcels, which already have server escrow (doc 24:226, :284). That
is a decision about making materials verified, not about this protocol.

### 5.1 The daily limit on goods from other players

A player takes in at most `BALANCE.partyGoods.itemsPerDay` (50) items a game
day from others, by trade, throw, floor and rescue thank-you together (doc 100
§4.8). Each player's own game holds it, so it does not depend on the other's
build.

- **What counts.** Copies, when they arrive. A floor item counts when it left a
  teammate's bag; the floor's own loot, a beaten foe's drop, your own
  drop picked up again, a teammate's revive item used on you and Poké do not.
- **A trade past it** says so beside Ready on both tables, with the numbers
  and which side has to offer fewer, and neither Ready goes out
  (`TradeView.overLimit`). Rows an unfinished trade still owes you are taken
  off the room first. They are counted on the day they arrive, so a late
  hand-over can pass the limit: refusing it would lose one side's goods.
- **A floor stack or a throw past it** stays on the floor, whole, with a line
  saying why.
- **A thank-you past it** waits on the server, and a rescue whose SOS offered
  an item stays finished, until a day with room.

The day's count and the list of who gave what are `townRecords.daily.received`
(`shared/lib/records/received-goods.ts`): when, how, item, count and the name
the other player showed, `BALANCE.partyGoods.listMax` lines, the oldest dropped
first. `daily` is a free-form object, so this needed no database version bump.
The list is a hint for a reviewer, never proof: it sits in the player's own
save.

---

## §6 UI

### 6.1 Starting a trade

**Decided:** a **Trade** button on each member row of the Play Together
dialog (`party-dialog.component.ts:83-93`). The rows are display-only today.
This follows the world roster's precedent of per-row native buttons
(`world-roster-dialog.component.ts:73-93`). The button is disabled with a
reason when you are busy (§1.3) or already trading. An `[E]` prompt on a
player's ghost is **not** added: doc 50 §7a.2 decided that player prompts
would bury the stations (`district.scene.ts:1256`), and the walk-up player
card is doc 50's phase 2.

### 6.2 Being asked

`ask` opens a `TradeRequestDialogComponent` as `role: 'alertdialog'` with
`{ prompt: true }`, which turns on `ConfirmGrace`
(`dialog.service.ts:76`). Before its buttons it restates the request in
three lines: who wants to trade ("Teddiursa would like to trade with
you."), what happens next (Look opens a trade table with them, each side
chooses what to put on it, and nothing moves until both press Ready), and
the clock (no answer within `askTimeoutMs` counts as No thanks). It has
**Look** (accept) and **No thanks**, both `libGameBtn`, with
`cdkFocusInitial` on No thanks, exactly like the party invite
(`party-invite-dialog.component.ts:44`). It closes itself as `decline` after
`BALANCE.trade.askTimeoutMs`.

### 6.3 The trade dialog

`TradeDialogComponent` on `PmdDialogFrameComponent`. Never hand-drawn
chrome. Top to bottom (redrawn 2026-11-22; the protocol, the machine, the
ledger and `TradeDialogData` / `TradeDialogActions` did not change):

- **The summary** (`app-pmd-trade-summary`, shared with the Trade Post):
  four cells above both sides. **You give** (my offer), **You get** (their
  offer), **With** (the partner's name) and **Status**: "Waiting for
  ‹name› to answer…" while asking, then "Not ready", "‹name› is ready.
  Press Ready when you are", "You're ready, waiting for ‹name›", "Both
  ready, handing over", "Done", or the result line ("The trade was called
  off.", "‹name› said no thanks.", …). Each status has a tone glyph beside
  its words, never instead of them. It is also where focus is parked when
  Ready and Cancel go away mid-hand-over (`tabindex="-1"`,
  `data-lib-focus-target`).
- **Your side:** your bag as a shelf of item tiles with the detail pane
  beside it (`app-pmd-item-shelf`, the Kecleon counter's and storage's
  layout; `button[appPmdItemTile]` cells in an `appPmdIconGrid` sized by
  `appPmdItemTileFit`). A tile is the icon (a 📦 glyph when there is no
  art, never "?"), the name, the count as its badge and, under the name,
  "‹n› on the table". An untradeable or all-stuck stack is
  `tone="blocked"` with a 🔒 marker, a short note under the name, and the
  reason in its label; it is `aria-disabled`, never `disabled`, so it stays
  reachable.
- **The pane** shows the cursor's stack: its count, what is on the table,
  what can be offered (or why nothing can), its description, then
  `lib-game-stepper` (from 1 to `storage-quantity.ts`'s `pickerMax`: the
  loose copies, capped at what the receiving parser takes for one row;
  shown when there is more than one to choose from) and **Put on the
  table** (**Change the amount** once the stack is on it) and **Remove**.
  The table full (`maxRows` kinds) or my side locked is said in the pane,
  with no Put. Pressing a tile (click, tap, Enter, Space, the pad's A)
  moves focus onto the number, or onto the first move; Up/Down, PageUp/
  PageDown (and the triggers, through `appPmdPager`) and Home/End step it;
  Enter on the number puts it on the table; Left/Right walk the dialog;
  Escape or B comes back to the tile. A put or a remove also comes back to
  the tile. The old hand-made spinbutton and its card over the grid are
  gone.
- **Their side:** a read-only cursor list (`appPmdCursorList`) of the
  partner's rows, drawn as the same tiles with names (`li[appPmdItemTile]`:
  no hover, nothing to press). On a portrait screen (a 390x844 phone) the
  two sides stack, and the summary's cells go two by two (its container
  query, below 560px of pane).
- **Footer:** **Ready** (a toggle, `aria-pressed`, its name never changes)
  and **Cancel**. Ready's accessible description restates the trade in one
  sentence ("Pressing Ready agrees to give 4 Oran Berry and get 3 Apple
  from Teddiursa."). Each side's heading shows a Ready badge. Once both are
  Ready the summary says "Both ready, handing over" and Cancel disappears
  (§3.3). When the trade settles it shows the result and a **Done** button.
- **Live region** (`role="status"`, polite): "Teddiursa added 3 Oak Wood",
  "Teddiursa is ready", "Your offer changed — both of you need to press Ready
  again", "Trade complete". An offer change that clears your Ready is
  announced, not just repainted. The summary is not live: two regions
  saying one thing would say it twice.
- Keyboard, pad and touch go through the existing icon-grid, cursor-list,
  item-shelf and ngx-ui stepper seams. Pad confirm and cancel come from
  `LibGamepadService`, as every dialog's do. No new input path.
- **Screen space:** the dialog is a CDK pane, so explicit line-heights apply
  (CLAUDE.md, "Line boxes in screen space"). It has a `pmdDialogHeader`
  title.
- All text is under `story.trade.*` (and the summary's
  `story.tradeSummary.*`) in en, es and ja. When an incoming side does not
  fit, the make-room panel uses the grant service's existing `generic`
  source line.
- **Tests:** `trade-dialog.component.spec.ts` (the keyboard walk over the
  shelf, the stepper's bounds and keys, each phase's summary, Enter and
  Space on Ready, a blocked stack's reason). There is no e2e for the table:
  it needs two paired boots.

### 6.4 Unfinished trades

A line in the Play Together dialog lists `escrowed` rows. It reads "Waiting
to hand over 3 Oak Wood to Teddiursa", with **Take them back** after
`reclaimAfterDays`. It uses a `DialogService.confirm()` that says the risk in
one sentence.

---

## §7 Tuning: `BALANCE.trade`

All of these go in `balance.config.ts` (CLAUDE.md "Tuning numbers"):
`maxRows: 8`, `maxPending: 3`, `askTimeoutMs: 30_000`,
`readyTimeoutMs: 60_000`, `askMinGapMs: 5_000`, `orphanResendMs: 30_000`,
`reclaimAfterDays: 7`, `tombstoneDays: 90`. The commit resend reuses
`INTENT_RESEND_INTERVAL_MS`. That constant is wire-semantic and stays in
`protocol.ts`. The daily limit is `BALANCE.partyGoods` (§5.1).

---

## §8 Tests and verification

- **TR-1:**
  - `parse-trade.spec.ts` covers every kind, every bound, unknown and
    untradeable ids, and a mutated-field fuzz.
  - `item-trade.spec.ts` covers the category table and the `poke_money`
    rule.
  - `protocol-surface.spec.ts` pins the trade kinds, so growth is
    deliberate.
  - `trade-machine.spec.ts` turns every row of §4.3 into a case, plus the
    conservation property test over seeded drop, duplicate, reorder and
    reload schedules.
- **TR-2:** the ledger service spec covers roll-forward from each
  intermediate phase, refusal compensation and grant-id idempotency. Then
  `generate:save-schema-fixture`, and `database.migration-round-trip.spec.ts`
  stays green.
- **TR-4:** a session spec on two fake `PartySessionService`s joined by an
  in-memory wire (the `party-chat-roundtrip.spec.ts` shape). It covers the
  busy refusal, mute, the rate limit, resend after a peer id change, and a
  broadcast `give` answered only by the row holder.
- **TR-3 / TR-5:** component specs for focus order, `aria-pressed`, the
  live-region text, Ready clearing on an offer change, and the alertdialog.
  `i18n-keys.spec.ts` covers the keys.
- **No new Playwright e2e** (CLAUDE.md: "a browser test has to need a
  browser"). TR-6 adds a `--trade` scenario to the owner's two-client probe
  (`scripts/mp-two-clients.mjs`). Two real browsers trade, one is reloaded
  between `give` and `take`, and the probe prints both bags and both ledgers.
  Agents verify with unit specs. The probe is for the owner and CI.

---

## §9 Tickets

**TR-1 landed 2026-10-05.** What it decided that this plan left open, for
the tickets after it:

- **Digest (§3.1):** `deriveReplyKey` is the first 64 bits of SHA-256
  (Web Crypto) of `secret + ':' + tradeId`, base64url, 11 characters.
  Trade ids are 22 characters. `termsHash` hashes
  `{ id, requester, partner }` with rows sorted.
- **Table (§2):** built to the owner's §10 answers, not the conservative
  defaults: `held` and `furniture` are `yes`, `tool` is `never`. `owner`
  stays in the type with no row using it.
- **The `give` is the requester's Ready.** The partner commits on a `give`
  whose `h` equals its own Ready and its current terms, even if the
  requester's `ready` itself was lost. Any other `give` gets `void`, and
  the partner's machine goes terminal (`void`) so that id can never commit
  there afterwards — the conservation property test fails without that.
- **`readyTimeoutMs` runs from MY Ready.** If no hand-over has started
  60 s after I pressed Ready, my side cancels (`TradeView.readyDeadline`
  lets the dialog show it). A changed offer clears the clock with the Ready.
- **A Ready on nothing at all is refused** (both sides empty).
- **The ledger owns the write order inside a command.** `escrow` and
  `commit` are each one command (insert, remove, [grant,] patch) whose result
  comes back as an event; `grant` then `mark` is the order for settle,
  refund and reclaim.
- **Session duties left for TR-4:** the seen-id set, busy/mute/rate limit,
  `maxPending` (`mayOpenTrade`), routing `peer`/`sender`/`party`, and
  `orphanGiveReply` for an id with no machine and no row.

**TR-2 landed 2026-10-05** (`features/multiplayer/services/trade-ledger.service.ts`).
What it decided, for TR-4 and TR-5:

- **One more row fact, `outTaken`.** It is written once every removal has
  landed, before the partner's grants. Without it, a trade with the same
  item on both sides reads wrong after a crash between a grant and the
  `committed` mark: the grant lifts the stack back above `expectOut`, which
  reads as "never removed", and roll-forward would take the side twice. The
  spec pins that case.
- **`expectOut` is exact, never clamped.** A stack already short of its row
  gets a negative value, which no stack can reach. So that row is never
  mistaken for a landed removal, and never "put back" by a refusal.
- **A put-back goes straight to the bag** (`addToBag`), not through a grant:
  those copies left the bag a moment earlier. Removal is re-entrant. A row
  already at or below `expectOut` counts as taken, so a page that died half
  way through a put-back finishes the refusal on boot.
- **`recover()` grants silently** (`interactive: false`). An incoming side
  with no room stays owed for the next drain. Call it before the drain and
  before gameplay: a reload's reading of a stack assumes nothing else moved
  it. Live writes default to `interactive: true`.
- **The seam for TR-4:** `apply(command)` carries out the machine's
  `escrow` / `commit` / `grant` / `mark` commands and returns the event the
  machine expects. `settle` / `refund` / `reclaim` are the same writes keyed
  by trade id. `pending` is the open-escrow signal, filled by `recover()`
  or any write. Every write runs on one chain.
- **A cloud-save restore keeps the ledger** (`save-round-trip.spec.ts`). Its
  rows are promises to another player, not facts about the replaced save.
  Dropping an open escrow would strand the partner's side if they had
  already committed. A new game (`resetSave`) wipes it.

**TR-3 landed 2026-10-05** (`trade-dialog.component.ts`). What TR-5 adapts:

- **Data:** `TradeDialogData` is `{ view, bag, actions }`. The bag is a
  second signal of `{ itemId, qty, stickyQty }` stacks, because `TradeView`
  carries only the table and the dialog injects no save service.
  `TradeDialogActions` is `setOffer(rows)` (my whole side, replacing what was
  there), `toggleReady()`, `cancel()` and `done()`. The dialog never closes
  itself: `done()` and `cancel()` are TR-5's to turn into a close.
- **Stages:** Ready shows while the phase is `asking`/`asked`/`open` and is
  `aria-disabled` unless `canEdit` and something is on the table. Cancel
  follows `canCancel`. Done shows once nothing is moving and the phase is
  past negotiation, which includes the partner's `committed`, since its
  `fin` may never come.
- **The picker's ceiling** is the loose copies, capped at
  `stackCapFor(id) × maxRows`, which is the receiving parser's bound.
- **The live region** speaks `lastChange` and nothing else. It announces
  the partner's `done` only for the requester, because the partner already
  heard "Trade complete" at `committed`. `readyDeadline` is not shown yet.

**TR-4 landed 2026-10-05** (`features/multiplayer/services/trade-session.service.ts`,
`features/multiplayer/services/activity-busy.ts`). What it decided, for TR-5 and TR-6:

- **`start()` is the boot call, and TR-5 makes it.** It runs the ledger's
  `recover()` and rebuilds a machine per row; until it resolves, every
  incoming `trade` message is dropped (an early `give` would otherwise get
  `void` for a trade this side had committed). Call it before the grant
  drain, per TR-2.
- **The UI seam:** `live()` is one `TradeView` or null. An incoming `ask`
  that passes every refusal becomes live at phase `asked` and fires
  `onIncoming(view)`; answer with `accept()` / `decline()`. `offer(rows)`,
  `ready()`, `unready()`, `cancel()` act on the live trade; `reclaim(id)`
  on any open escrow; `dismiss()` closes the dialog (canceling a trade
  still negotiating, leaving a hand-over to finish in the background).
  `request(peerId)` answers `asked`, or why not: `not-started`, `absent`,
  `busy`, `trading`, `pending-full`.
- **Refusing an `ask`, in this order:** no presence for the sender (nobody
  to name: no answer, as the invite does); inside `askMinGapMs` of the
  same peer's last counted ask (dropped, **no answer**: a flood is owed
  nothing, and the requester's own ask times out); an id already seen
  (dropped); a muted team name (silent `decline`); busy, cutscene included,
  or already in a negotiation (`busy`).
- **Only the counterparty negotiates.** `ask`/`ans`/`offer`/`ready`/
  `unready`/`cancel`, and a `give` while still negotiating, count only from
  the counterparty's current peer id. `give`/`take`/`void`/`fin` otherwise
  come from anyone: a reload changes the id, and the reply key is the proof.
- **Every orphan answers a broadcast `give` with `void`, bystanders
  included** (TR-1's `orphanGiveReply`): a partner that reloaded before
  committing cannot tell itself from a stranger. The requester ignores every
  key but its partner's, so only the row holder's answer moves anything.
- **Event log:** one `sys` entry, kind `trade`, per ask (`out` / `prompt` /
  `busy` / `muted`), escrow and commit (`ok` / `refused`), settle, refund,
  reclaim and `take-after-reclaim` / `take-after-refund`. The trade id is
  kept as its first four characters; items and counts never.
- **`BALANCE.trade.tickMs` (1 s)** drives the timeouts and resends, and the
  timer runs only while a trade is negotiating or escrowed.
- **The invite counts cutscenes too** (§11.5, #6465, 2026-12-13):
  `injectActivityBusy()` takes `{ cutscene: true }`, and the trade and the
  invite both pass it.

**TR-5 landed 2026-10-05** (`features/multiplayer/services/trade-prompt.service.ts`,
`trade-request-dialog/**`, the Play Together rows). What it decided, for
TR-6:

- **`TradePromptService` is the one adapter.** `PhaserGameComponent` builds
  it, and its constructor makes the boot call, `start()`. It owns
  `onIncoming`, the request prompt and the table, and the party dialog
  reads `blocked()`, `request()`, `pending` and `reclaim()` from it.
- **The asker's table opens at once** on `asked`. It says "Waiting for
  ‹name›…" with Cancel, and a `declined`/`busy` answer ends there with Done.
  The partner's table opens after Look's `accept()` has landed, and only
  if the trade is `open` by then.
- **The prompt closes itself, and answers nothing,** once `live()` leaves
  `asked` without it: the asker canceled, or the machine's own
  `askTimeoutMs` ran first. The component's own timer, on the same number,
  declines.
- **Every table close is `dismiss()`, but only of its own trade.** A newer
  `ask` (the session lets one through once the old trade stopped moving)
  closes a finished table without ending the new trade. Cancel is
  `cancel()` and then a close. The table's view is a `linkedSignal` that
  keeps the last view of its trade, so it can show how the trade ended.
- **The bag is re-read on every phase change.** `SaveService.getBag()` is
  not a signal, and the hand-over is what moves stacks.
- **The Trade button is `aria-disabled`, not `disabled`** (the roster's
  rule: a pad's focus stays). One reason line under the list is each
  button's `aria-describedby`: busy, already trading, or `maxPending`
  escrows. A press that is refused anyway (`absent`, `not-started`) says
  why in a status line.
- **The unfinished-trades line** shows whether or not you are in a party.
  It lists `escrowing` rows too, but offers Take them back only on an
  `escrowed` row past `reclaimAfterDays` (`mayReclaim`). The confirm opens
  with focus on Keep waiting (`defaultTo: 'cancel'`).

**TR-6 landed 2026-10-05** (`__pmdTestApi` trade hooks,
`scripts/mp-two-clients.mjs --trade` / `--trade-reload` / `--trade-void`).
What it decided:

- **The hooks** are `tradeState()` (the live `TradeView`, every ledger row,
  the party members by name), `tradeAsk(name)` (the Trade button, through
  `TradePromptService.request`), `tradeOffer(rows)`, `tradeReady()` and
  `seedBag(rows)`, which SETS counts (`addToBag` only adds, and the probe
  needs known totals). Each one resolves after `TradeSessionService.idle()`.
  The trade services are resolved at the first call, never at install, so
  a debug build makes the boot call `start()` no earlier than prod does.
  The incoming prompt is answered by clicking its Look button.
- **One more hook, `tradeDropIncoming(kinds)`**, loses incoming trade
  messages of those kinds on that page until it is cleared or the page is
  reloaded. Without it, "reload B between `give` and `take`" is a
  millisecond window that a probe almost never hits. `--trade-reload`
  drops `take` on A: B commits, A stays escrowed, B reloads, and A's resent
  `give` is answered from B's row. `--trade-void` drops `give` on B: A
  escrows, B reloads holding nothing, answers `void`, and A refunds.
- **"Reload B before Ready" (`--trade-void`) means before B's half of the
  hand-over**, after both Readys. A reload before B's own Ready only
  cancels a trade in which nothing has moved, so A would have no escrow to
  refund.
- **Settled for B in `--trade-reload` is `committed` or `done`.** The
  reloaded B's `fin` may be lost (§3.4).

The job runner gives a ticket ONE predecessor, so the pure machine rides
with the protocol (TR-1) rather than being its own ticket. The dialog is
presentational, so it needs only TR-1 and runs beside the ledger and the
session.

| # | Ticket | Touches | Depends on |
|---|---|---|---|
| TR-1 | Trade core (pure): wire protocol, `parseTradeMessage`, tradeable rule, `BALANCE.trade`, the trade machine + conservation property test, the ledger row types | `features/multiplayer/lib/trade-protocol.ts` (new), `parse.ts`, `parse-trade.spec.ts` (new), `protocol-surface.spec.ts`, `shared/lib/items/item-trade.ts` (+spec, new), `features/multiplayer/lib/trade/**` (new), `balance.config.ts` | — |
| TR-2 | `pmdTrades` collection + `TradeLedgerService` (escrow, commit, settle, refund, reclaim, boot roll-forward) | `database.schema.ts`, `database.service.ts`, save-schema fixture, `features/multiplayer/services/trade-ledger.service*.ts` (new) | TR-1 |
| TR-3 | Trade dialog, presentational, driven by TR-1's view model + `story.trade.*` | `features/multiplayer/ui/dialog/trade-dialog/**` (new), `public/i18n/*.json` | TR-1 |
| TR-4 | `trade` party channel + `TradeSessionService` + the shared busy test + event-log entries | `party-session.service.ts`, `party-invite.service.ts`, `features/multiplayer/services/activity-busy*.ts` (new), `features/multiplayer/services/trade-session.service*.ts` (new), `mp-event-log*` | TR-2 |
| TR-5 | Wire it up: the Trade button, the request prompt, the unfinished-trades line, dialog ↔ session | `party-dialog/**`, `trade-request-dialog/**` (new), `trade-dialog/**`, `phaser-game.component.ts`, `public/i18n/*.json` | TR-4 (and TR-3, see below) |
| TR-6 | `--trade` two-client probe + `__pmdTestApi` trade hooks | `scripts/mp-two-clients.mjs`, `test-api.service.ts` | TR-5 |

TR-5 needs TR-3 as well. It shares TR-3's touches (`trade-dialog/**`, the
i18n packs), so it cannot run beside it. TR-3 is eligible as soon as TR-1
lands, two tickets before TR-5 is.

Incoming items are credited under the grant service's existing `generic`
source, so TR-2 adds no i18n row. A trade-specific make-room line is
optional polish for TR-5.

---

## §10 Questions for the owner — ANSWERED 2026-10-04

**Owner, 2026-10-04: "Handle all questions using best recommended."** Every
recommendation below is now the decision, and the build implements it (not
the earlier conservative default):

| Q | Decision |
|---|---|
| Q1 held items / tools | **Held items tradeable; tools NOT** (a tool is permanent value). |
| Q2 furniture | **All furniture tradeable**, crafted-only included — "made, not bought", not "not given". No `craftedOnly` flag needed for trade. |
| Q3 Poké | **Not tradeable** (a P2P transfer is mintable, §5). |
| Q4 wardrobe pieces | **Not tradeable.** |
| Q5 escrow with a partner who never returns | **Take back after 7 days.** |
| Q6 strangers in Zosma without a party | **No** — invite, then trade. |

Key items stay untradeable (unchanged). The questions as first asked follow.

### The questions as asked


The build ships the default for each one. Each answer is a one-row change.

- **Q1. Held items and tools: tradeable?** Default **no**. A held item is
  team gear. A tool (doc 53) is never consumed, so one copy is permanent
  value, and a friend could hand a new player the whole tool rack.
  Recommendation: yes for `held`, no for `tool`.
- **Q2. Furniture, including doc 53's crafted-only pieces?** Default **no**.
  The category cannot tell a Wares piece from a crafted-only one, so "yes for
  bought, no for crafted" needs a `craftedOnly` flag from CR-3.
  Recommendation: yes for all furniture. Crafted-only means "made, not
  bought", not "not given".
- **Q3. Poké?** Default **no**. Poké moves to the bank, to the market and to
  spar bets, and a P2P transfer is mintable (§5). Recommendation: no.
- **Q4. Wardrobe pieces?** Default **no**. They are an ownership set, not
  stacks, and the record cannot tell earned from bought.
  Recommendation: no.
- **Q5. An escrow whose partner never returns.** Default: **take back after
  7 days**, which risks a duplicate. The alternatives are "never" (risks a
  loss) and "presume the partner committed". Recommendation: take back after
  7 days.
- **Q6. Trade with strangers in Zosma, without a party?** Default **no**
  (§1.2). Recommendation: no. Invite, then trade.

---

## §11 Found here, not in the request

1. **Doc 53's CR-1 and TR-1 share a compile gate.** `TRADE_CATEGORY_RULES`
   is a `Record<ItemCategoryId, …>`. If TR-1 lands first, CR-1 does not
   compile until it adds `material: 'yes'` and `tool: 'owner'`, and that is
   intended. If CR-1 lands first, TR-1 adds them. Either way, nobody
   decides by default.
2. **Doc 24 says the local save is "never tradeable"** (24:13-17). The
   owner's 2026-10-04 decision carves P2P hand-offs out of that, and doc 24
   now carries a pointer here. The market rule itself is unchanged.
3. **There is no stable player identity in the party** (doc 10:362-365), so
   nothing can answer "is this the same person as before the reload?". This
   design does not need one (§3.1), but any future feature that does will
   find this gap.
4. **Doc 28 says Ed25519. The code uses ECDSA P-256**
   (`shared/lib/registry/attestation.ts:21-23`), and the public key is empty
   (`:34`), so every attestation check fails closed today. This is
   unrelated to trade, and noted because the sweep passed it.
5. **`PartyInviteService.isBusy()` does not count cutscenes**
   (`party-invite.service.ts:170-180`). A party invite can open over a
   cutscene. TR-4's shared busy test adds `inCutscene` for trade.
   **Landed 2026-12-13 (#6465):** the invite passes `{ cutscene: true }`
   too, so one that finds us in a cutscene is answered `busy`.
6. **The party dialog's member rows have no actions at all**
   (`party-dialog.component.ts:83-93`). TR-5 is their first. A later "visit
   home" or "view" belongs in the same row.

## §12 Furniture of the home (owner, 2026-12-25)

"You should be able to trade wallpaper, floors or any other type of bought
furniture." The packs' home owns wares (`PackHome.owned`), which are no items,
so they get rows of their own on the same table.

### §12.1 What can be given

- A row is `pack:<ware>` (`shared/lib/items/ware-trade.ts`), 1 to 99 of it.
  No item id can look like that. Terms, hash, resends and the daily limit on
  goods treat it as any row.
- Only what is **free**: a piece that stands neither in the home nor in the
  yard, and a wall or floor that is up in no room (`freeWares`). The walls and
  floors every home starts with are nobody's to give. How a piece was come by
  (bought, crafted, won) makes no difference.
- A standing piece the packs' list does not know holds back every ware of its
  file, and without the lists nothing is given or taken.
- Nothing is given while a room of the home is open for decorating.
- `pf: 1` on `ask` and on an accepting `ans` says that a game trades
  furniture. Without it from both sides none can be put on the table, and the
  shelf says whose game is too old. A game that knows no `pack:` rows would
  drop the whole offer.
- Ready is off while a piece on the other side is unknown to this game, or
  the home has no space for another kind (`TradeFurnitureStop`).

### §12.2 Exactly once

The furniture of one side moves in ONE write of the home's record, and that
write also puts the trade's id into `PackHome.trades` (`<id>:out`, `:in` or
`:back`; the last 40 are kept). So a move is done wholly or not at all, and a
second try of it does nothing. The order in the ledger:

- **Giving**: the items first, the furniture last. If the furniture is
  refused, the items are put back.
- **Receiving and refunds**: the items' grants first, the furniture last,
  then the ledger row. After a crash between the last two, `recover` finds the
  mark in the home and finishes the row.

`trade-furniture.service.spec.ts` stops the page before and after every one
of those writes and holds both homes to the same count.

A room left open in another tab does not bring a traded piece back:
`keepRoom` puts away what stands beyond what is owned (`withoutTraded`).

A piece traded away cannot be paid out again: the furniture conversion only
counts old item ids and keeps its counters with the giver, a prize is given
once per save, and the shop buys nothing back.

### §12.3 The Post Office

Trades stay in the party's trade window. The Post Office moves goods between
players who are not there together, so the server holds them meanwhile, and
the server knows items and Pokémon only. Furniture in a parcel would need:

- a list of the wares, with the same checks as the market's items, made from
  the packs' list;
- a parcel row kind for a ware, with its cap, held and returned as items are;
- the client taking the piece out of the home before it posts the parcel, with
  the same mark in `PackHome.trades`.

## Open items

Checked against the code on 2026-12-13. TR-1…TR-6 are built (the provenance
note), and the last open item, the invite counting a cutscene as busy
(#6465), landed that day (§11.5). Nothing in the design is left undone.

- none (nothing left undone: TR-1…TR-6 and #6465 are built, checked
  against the code on 2026-12-13)
- none (furniture in Post Office parcels, §12.3, is described for the owner to
  decide; nothing of it is built)
