# 81. Admin gifts of Poké money and plain items

<!-- doc-followups-baseline: 1 -->

**Design, docs only** (automated job 7708, 2026-12-02). The owner asked for
"a way to give gold to players too if needed (poke money)", and there is none
in the admin console today. This document plans the money gift, and plain
item gifts (items not held by a Pokémon) beside it, across the four places a
gift lives: the contracts, api-time, the admin console (client-time) and this
game. The build is split into child tickets, listed in §9.

## 1. What exists today

- **A gift is a Pokémon, optionally holding an item, or a message alone**
  (`gifts.ts` in `@singularity/pmd-contracts`, parents #2662 and #3380).
  `PlayerGift.pokemon` is a `GiftPokemonSpec` or null; null is a
  message-only gift, which the server accepts only with a `message`.
- **api-time** keeps one `pmd_gift` row per gift (`PmdGift`: `spec` jsonb,
  `message`, `replyMode`, `reason`, `status`, `registerId`, the stamps).
  `PmdGiftsService` decides every state change under the row lock: `accept`
  is a conditional update `… WHERE status IN ('pending', 'declined')` and,
  for a Pokémon, mints the register row in the same transaction. A replay
  answers with the same row and `alreadyAccepted: true`. Each admin write
  records a `gift.create` or `gift.withdraw` `PmdAdminAction` with the
  operator's reason.
- **The game** (`core/services/grant/gift.service.ts`) waits for
  `SyncService.settled()`, writes the accept to a slot-scoped localStorage
  ledger (`gift-rules.ts`, `pmd.gifts.accepting`) before sending it, places
  the Pokémon under the register row's uuid (`addToRoster` refuses that id
  twice), then clears the ledger. A tab that dies in between replays the
  accept on the next load.
- **The gift catalog's items are held items only** (`GIFT_CATALOG.items`).
- **Money has no cap.** The save schema's `money` is a non-negative integer
  with no maximum (`save-schema.ts`), and the anti-cheat rules say so
  (`wealth-above-rank-ceiling.ts`: "There is no money cap"). Every credit
  path (`earnMoney`, `claimStoryReward`, `creditPlotRefund`) adds the full
  amount.
- **Two anti-cheat signals read money**: `wealth_jump` (money plus bank
  gained between consecutive saves beyond a time allowance) and
  `wealth_above_rank_ceiling` (money plus bank above the rank tier's
  ceiling). **The unlock ledger does not read money**: `unlock-ledger.ts`
  leaves bag, storage and money movements out of it on purpose. Item gifts
  could reach `item_over_cap` and `item_unknown`. §6 covers how each signal
  handles a gift.

## 2. The shape: one gift, one thing

A gift carries **exactly one thing**: a Pokémon, an amount of Poké, a list
of plain items, or nothing (a message alone). A `message` stays optional
beside any of them, and required when the gift carries nothing.

`PlayerGift` gains two fields beside `pokemon`, both defaulting to null on
the wire so a mailbox from a server that predates them still parses:

```ts
money: z.number().int().min(GIFT_LIMITS.moneyMin).max(GIFT_LIMITS.moneyMax).nullable().default(null),
items: z.array(GiftItemSchema).min(1).max(GIFT_LIMITS.itemKindsMax).nullable().default(null),
// GiftItemSchema = { itemId: string, qty: int 1..GIFT_LIMITS.itemQtyMax }
```

No `kind` field: the kind is whichever of the three is non-null, so the
three can never disagree with a fourth field. The server refuses a create
with more than one of them. The admin contract (`PmdAdminGrantGiftRequest`,
`PmdAdminGift`) mirrors the two fields.

**Behavior (decided).** One thing per gift, not a bundle. A bundle (a
Pokémon with 5,000 Poké) would need a partial-accept story for a full roster
or a full bag, and an operator who wants both sends two gifts.

## 3. Limits

| Limit | Value | Why |
|---|---|---|
| `GIFT_LIMITS.moneyMin` | 1 | The owner's brief. |
| `GIFT_LIMITS.moneyMax` | 1,000,000 per gift | About thirteen full sets of home deeds (77,500 for all four tiers, paid from the Persian Bank), ten times `wealth_jump`'s base. A typo of an extra zero or two is still refused. Far below `Number.MAX_SAFE_INTEGER`, so no sum of gifts can break the save's integer. |
| `GIFT_LIMITS.itemKindsMax` | 5 item rows per gift | Fits one card. |
| `GIFT_LIMITS.itemQtyMax` | 99 per row | The bag's stack size. |

**At the money cap: there is none.** The full amount is always added to
carried money (`profile.money`). Nothing is truncated, so there is nothing
to tell the player beyond "5,000 Poké added". If a money cap is ever
introduced, the credit must put the excess in the Persian Bank
(`bankMoney`) and say so in the arrival line; that is a rule for whoever
adds the cap, not code to write now.

## 4. Accepting once only

A Pokémon gift is idempotent on the device because its roster entry carries
the register row's uuid. Money has no id to refuse twice, and there are
three ways it could be paid twice:

1. **A retry or replay on the same save** (a double press, a lost answer, a
   tab that died).
2. **The other save slot** (`save-slots.ts`: two separate saves on one
   account), replaying an accept the first slot made.
3. **Another device** pressing Accept on the same gift, which the server
   answers `alreadyAccepted: true`.

The answer has two parts.

**An accept key, so the server says whose accept it was.** The accept
ledger entry gains an `acceptKey`, a uuid minted (`mintId()`) when the entry
is first written and kept across replays. `POST /pmd/gifts/:id/accept` takes
an optional body `{ acceptKey }`. The first accept stores it on the row
(`pmd_gift.accept_key`, written by the same conditional update that moves
the status). `AcceptGiftResponse` gains `acceptedHere: boolean`:

- true for the request that moved the gift, and for a replay carrying the
  stored key;
- false for a replay under another key, or under none, once a key is stored.

The ledger is slot-scoped already, so another slot or another device always
holds a different key, or none, and is told `acceptedHere: false`. The
client credits money **only when `acceptedHere` is true**. Pokémon and
message gifts ignore the field (their placement is already idempotent), and
the server answers true for them.

**A receipt in the save, written with the money.** The credit is one
`mutateProfile` commit adding the amount to `money` and setting
`storyFlags['gift.money.<giftId>']` (47 characters, under
`SAVE_LIMITS.recordKeyMax`). A second credit of that gift on that save finds
the receipt and adds nothing: the `claimStoryReward` pattern. It runs under
`withSaveMutation` with the accept's account and save generation, so a
sign-out or a restore during the request credits nothing and leaves the
ledger entry for that account's next load. Then the ledger entry is
cleared, `sync.markDirty()` pushes the save, and the receipt syncs with the
money.

**Which slot receives it (decided): the slot that was active when the player
pressed Accept.** Its ledger holds the key, and only its replay is
`acceptedHere`.

**An old build cannot lose a money gift.** A client that predates this
parses a money gift as a message-only one (`pokemon: null`) and would
accept it, crediting nothing. So api-time refuses to accept a money or item
gift sent with no `acceptKey`: 409 `gift.update-required`, a new
`GIFT_ERRORS` code. The old build reads it as `failed` and the gift stays in
the mailbox until the game updates. New builds always send a key.

**What remains.** If a device's accept succeeds and that device never loads
the game again before crediting, the gift is accepted with no money
credited, as an accepted Pokémon gift can be with no roster entry. The
operator sees `acceptedAt` on the gift. A replacement is a new gift; there
is no automatic recovery across devices.

## 5. Plain items

Plain items arrive through `ItemGrantService`, the exactly-once item path
every forced reward already uses: `grant({ id: 'gift:<giftId>:<itemId>',
itemId, qty, source: 'gift', interactive: true })` for each row. Its pending
ledger makes each row land once per save; a row that does not fit opens the
make-room panel or stays owed, so nothing is lost or dropped without the
player seeing it. The accept key (§4) decides whether this save grants at
all.

The giftable items are a new generated list beside the held items,
`GIFT_CATALOG.plainItems`: the item registry's ids, excluding key items,
deeds, and anything the game must not hand out twice (story items, ribbons).
`giftSpecProblems` gains an item check, and `item_unknown` then cannot fire
on a gifted id.

**Behavior (decided): items are follow-up children, not part of the money
change.** They need a catalog generator change and the bag/storage path,
neither of which money touches. They reuse the same columns pattern, the
same accept key and the same composer kind control, so they are planned
here and built after money lands (§9, children 7–10).

## 6. Anti-cheat

The signal facts gain the account's accepted gifts of money:
`giftedMoney: { acceptedAtMs: number; amount: number }[]`, read from
`pmd_gift` (`status = 'accepted' AND money IS NOT NULL`) in the same query
round as the vault wallet.

- **`wealth_above_rank_ceiling`** compares `wealth − Σ amount` (floored at
  0) against the ceiling, and its detail carries `giftedMoney` so the
  operator sees why a rich save did not fire.
- **`wealth_jump`** subtracts, from each pair's gain, the gifts whose
  `acceptedAtMs` falls in `(older.savedAtMs, newer.savedAtMs]`. Save stamps
  are the client's clock and `acceptedAt` the server's, so a few seconds of
  skew can put a gift in the wrong pair. The ceiling rule then still
  excludes it, and a gift big enough to fire `wealth_jump` alone sits right
  at its boundary only if the device clock is off by the time between two
  saves.
- **The unlock ledger** reads no money (§1), so nothing changes there. A
  spec pins that a money gift's credit records no unlock event.
- **Items** (children 7–10): gifted ids come from the catalog, so
  `item_unknown` cannot fire. `item_over_cap` counts stacks the grant path
  already holds to the caps, so it cannot fire either.

## 7. The audit log and the admin console

- `gift.create` records `after.money` (or `after.items`) and, as a
  message-only grant does, the team name at the time: the summary reads
  "Sent 5,000 Poké to <team>" (`actionSummaryOf`). Withdraw is unchanged.
  `PmdAdminActionKind` gains nothing: it is still a gift.
- **The composer** (`pmd-gift-composer.component.ts`) gains a third radio,
  **Poké money**, beside Pokémon and Message, in the existing
  `fieldset#pmd-gift-kind`. Picking it shows one number field ("Amount
  (Poké)", `inputmode="numeric"`, the catalog's
  `limits.moneyMin`/`moneyMax`). Its error renders beside the field,
  joined through `aria-describedby` and `aria-invalid` the way the other
  fields' errors are (`gift-draft.ts`'s `errors`), and the message is
  optional as it is for a Pokémon. Everything stays native inputs in the
  existing fieldset, so the radios and the field work by keyboard as the
  rest of the form does (WCAG 2.2 AA: 1.3.1, 3.3.1, 3.3.3, 4.1.2). Items
  add a fourth radio later.
- The player's gift list (`pmd-player-gifts.component.ts`) shows a money
  gift as "5,000 Poké". The player page's money and bank stay read-only.
- The route, its permission (`pmd:gifts:grant`), the audit interceptor and
  its cross-user spec case are unchanged: the money gift is a body of the
  existing `POST /admin/pmd/players/:userId/gifts`. Its specs gain money
  cases, a cross-user case among them (an operator's money gift to user A is
  never listed or acceptable for user B).

## 8. In the game

- The gifts dialog shows a money gift as a card with the amount ("5,000
  Poké"), the note if any, and Accept and Decline, as a Pokémon gift's. On
  accept, the card says "5,000 Poké added to your money." The main menu's
  prompt counts it as a gift, not a message (`menuPromptKind`).
- The message runs to 1,000 characters (`GIFT_LIMITS.messageMax`; 200 until
  2026-12-21, owner). It keeps its line breaks and, past a third of the
  screen (a quarter beside a Pokémon, money or items), scrolls inside the
  card, so Accept and Decline stay on screen. The limit binds what an admin
  sends; a reader takes a message of any length (`PlayerGiftSchema`), because
  a build that enforced its own maximum refused the whole mailbox.
- The arrival banner and the square's arrival dialog take it like any gift.
- A refusal says what it always says, plus `update-required` ("Update the
  game to accept this gift"), which only a new build that somehow meets a
  newer kind ever shows.
- Strings are `story.gift.*` keys in en, es and ja, with
  `pnpm run i18n:state`.

## 9. The children

| # | Child | Repo | After |
|---|---|---|---|
| 1 | Money and item gift wire: `PlayerGift.money`/`items`, limits, accept key, `acceptedHere`, `gift.update-required` | pmd-shared (`pmd-contracts`) | none |
| 2 | Admin contract: `PmdAdminGrantGiftRequest`, `PmdAdminGift` and the catalog gain money and items; bundle regenerated | singularity (`libs/contracts`) | 1 |
| 3 | api-time money gifts: entity columns `money` and `accept_key` (operator migration), create/accept/list, audit summary | api-time | 2 |
| 4 | api-time anti-cheat: wealth signals exclude accepted money gifts | api-time | 3 |
| 5 | Admin composer: the Poké money kind | client-time | 2 |
| 6 | Game: accept and credit a money gift once, the card and strings | pmd-online | 1 |
| 7 | Plain-item catalog and item check | pmd-shared | 1 |
| 8 | api-time item gifts: `items` column (operator migration), create/accept/list, catalog | api-time | 3, 7 |
| 9 | Admin composer: the Items kind | client-time | 5, 8 |
| 10 | Game: accept item gifts through `ItemGrantService` | pmd-online | 6, 7 |

Children 3 and 5 can run side by side once 2 lands, and 6 once 1 lands:
their files do not overlap. 4 waits for 3 because both edit the facts query
the gift columns feed.

## 10. Open items

- none (nothing left undone: all ten children of §9 are built. Checked on
  2026-12-20: `PlayerGift.money` and `items` in pmd-contracts, the admin
  contract, api-time's `money` and `items` columns and the wealth signals'
  `giftedMoney`, client-time's Poké money and Items kinds, and the game's
  `creditMoney` and `grantItems` in `gift.service.ts`.)
