# Trade Post redesign: the "what is confusing" audit (baseline, 2026-11-22)

This is the one baseline every Trade Post redesign PR points at. For each step
of the trade flow it says what the player sees, what is unclear, and what
happens next. It covers the Post on the Landing (five counters) and the
party trade. Every finding cites the code it comes from. No app code changed
with this audit.

The screenshots that go with it are taken by
[`scripts/capture-trade-post.cjs`](../../../scripts/capture-trade-post.cjs).
That script launches Chromium, and a fleet job cannot run a browser, so
neither the `before-*` nor the `after-*` images are in this folder yet. The
operator takes and commits them ([Capturing the screenshots](#capturing-the-screenshots)).

**The redesign has shipped** (#1702 to #1736, closed out by #4601). What it
changed against each finding is [What changed against each
finding](#what-changed-against-each-finding), the screenshots side by side
are [Before and after](#before-and-after), and what is still open is [What
stays](#what-stays). Doc 24 §6.3 and §8 now describe what shipped. The
findings below are left as the audit wrote them: their line numbers cite
`trade-post-dialog.component.ts` as it stood at f9453e312, before the shell
split it into one component a counter.

## Files cited

Paths are relative to `apps/pmd-online/` unless they start with `libs/`.

| Short name | File |
|---|---|
| `trade-post-dialog.component.ts` | `src/app/features/town/ui/dialog/trade-post-dialog/trade-post-dialog.component.ts` |
| `landing.scene.ts` | `src/app/features/town/scenes/district/landing.scene.ts` |
| `post-intro-cutscene.ts` | `src/app/features/town/scenes/district/post-intro-cutscene.ts` |
| `market.service.ts` | `src/app/features/town/services/market.service.ts` |
| `en.json` | `public/i18n/en.json` |
| `market.ts` | `libs/pmd-shared/pmd-contracts/src/market.ts` |
| `pseudonym.ts` | `libs/pmd-shared/pmd-contracts/src/pseudonym.ts` |
| `item-registry.ts` | `src/app/shared/config/item-registry.ts` |
| `balance.config.ts` | `src/app/shared/config/balance.config.ts` |
| `landing-stations.ts` | `src/app/features/town/scenes/district/landing-stations.ts` |
| `kecleon-shop-dialog.component.ts` | `src/app/features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts` |
| `party-dialog.component.ts` | `src/app/features/multiplayer/ui/dialog/party-dialog/party-dialog.component.ts` |
| `trade-request-dialog.component.ts` | `src/app/features/multiplayer/ui/dialog/trade-request-dialog/trade-request-dialog.component.ts` |
| `trade-dialog.component.ts` | `src/app/features/multiplayer/ui/dialog/trade-dialog/trade-dialog.component.ts` |
| `trade-machine.ts` | `src/app/features/multiplayer/lib/trade/trade-machine.ts` |
| doc 24 | `docs/design/24-trading-and-market.md` |
| doc 54 | `docs/design/54-player-trade.md` |

## The two trade systems, in one paragraph

The game has two trade systems, and they hold opposite inventories. The
**Trade Post** handles only goods the server registered: the "vault". Your
bag can never go in, and a withdrawal can never come back
(`trade-post-dialog.component.ts:124-141`, doc 24 §2). The **party trade**
handles only your **bag** (`trade-dialog.component.ts:98-103`, `TradeRow` is
`[itemId, qty]`) and never touches the vault. Neither screen mentions the
other. A player who just withdrew a Reviver Seed to hand it to a friend is
using the systems correctly. A player who wants to sell a bag item at the
Post cannot, and they find that out only from an empty row (finding S-3).

---

## 1. Opening the Post at the Landing counter

**What the player sees.** The Post is Pelipper's counter on the Landing
(the `post` station, `landing-stations.ts:42-52`, opened by
`landing.scene.ts:457-459`).

- **First visit:** a story scene. The camera pans to the counter, a narrator
  line plays, then four Pelipper lines (`post-intro-cutscene.ts:47-55`,
  `en.json:2902-2906`). Lines 3 to 5 are the whole design: "registered goods
  only", "Whatever is in your pack stays in your pack", "it lands in your
  vault", "It never goes back in". After the last line the beat
  `square.post-intro` is marked and the dialog opens
  (`landing.scene.ts:653-660`).
- **Every later visit:** one story box, "Back again? Vault's where you left
  it. Seven-C still applies." (`landing.scene.ts:648-652`, `en.json:2909`),
  and then the dialog.

**What is unclear.**

- **O-1. The rules are told once, in a cutscene.** The vault/bag rule and the
  one-way door are read aloud on the first visit only
  (`landing.scene.ts:653-655`). A player who skipped through, or comes back a
  week later, meets the dialog with no rules on any tab (see S-3).
- **O-2. The return line says nothing useful, and it costs a press every visit.** "Seven-C"
  is a name for a rule the player heard once. The box has to be advanced
  before the counter opens, on every visit (`landing.scene.ts:648-652`), and
  it never says what is waiting (a sold listing, a parcel, a delivery).
- **O-3. Nothing says what is new.** The dialog always opens on the Market
  tab (`trade-post-dialog.component.ts:988`). A sold listing or a waiting
  parcel shows only once the player opens Sell or Parcels. No tab carries a
  badge or a count.
- **O-4. A guest gets a line, not a door.** A guest sees "Sign in from the
  main menu" above every tab (`trade-post-dialog.component.ts:179-182`), and
  each tab still renders its own controls below it. Each one handles the
  guest its own way: the Market hides Buy (`:249`), Vault and Imports dim
  theirs (`:460`, `:504`), and the Sell form's List button checks only
  `frozen()` (`:435`). There is no one sign-in button.

**What happens next.** The dialog opens on Market. Results of every action
land in one polite live region at the foot of the frame
(`trade-post-dialog.component.ts:652-663`). The region is cleared on every
tab switch (`:1157-1162`). The dialog polls its tab every 15 s while open
(`:1137-1139`, `MARKET.pollIntervalMs` in `balance.config.ts:5685`).

---

## 2. Market: browse, filter, sort, page, buy

**What the player sees.** A "Show" drop-down (Everything / Items / Pokémon),
then a table with six columns: Goods, Seller, Price, Status, Listed, Action
(`trade-post-dialog.component.ts:187-273`, `:979-985`). Under it, a pager:
Previous, "Page N", Next (`:281-309`).

**What is unclear.**

- **M-1. A 6-column table in a 520 px frame.** The frame is
  `width: 520px` (`trade-post-dialog.component.ts:668-670`). The table has
  five data columns plus Action (`:214-235`, `colspan="6"` at `:269`), at an
  11 px font (`:745-749`). A Pokémon name with a level, a team name and a
  date all compete for about 80 px each. On a 390x844 phone the pane is
  zoomed down, so it gets smaller still.
- **M-2. Status is said twice.** Every row has a Status cell (`:245`). A row
  that is not for sale prints the same status a second time in the Action
  column, where the Buy button would be (`:262-264`). A row that IS for sale
  spends a column saying "For sale" beside its Buy button.
- **M-3. The wallet is not on the Market tab.** Buying spends "your vault
  wallet" (`en.json`, `story.market.buy.confirm.body`). The wallet balance
  appears in exactly one place: as the first row of the Vault tab, and only
  when it is above zero (`trade-post-dialog.component.ts:1053-1066`). The
  Market template (`:187-309`) never reads `wallet()`. A player cannot tell
  whether they can afford a row before they press Buy. "Not enough Poké"
  comes back only as a refusal after the confirmation
  (`story.market.refusal.insufficient-wallet`).
- **M-4. The filter is a native `<select>`.** `trade-post-dialog.component.ts:191`.
  Every other control in the dialog is an ngx-ui button or a cursor list. The
  select opens the browser's own popup, which ignores the game font, the
  focus ring and the pad (CLAUDE.md, "Use `@singularity/ngx-ui` first").
- **M-5. Search appears only after a kind is picked.** The search field is
  inside `@if (kind())` (`:197-208`). On "Everything" (the default) there is
  no search at all, and nothing says why.
- **M-6. Search matches whole names only, and applies only on Enter.** The
  hint says "Matches a whole item or species name, not a part of one"
  (`en.json:3367`). Items resolve only on an exact name or id
  (`resolveItemId`, `:117-122`). Species are sent as typed (`:1269`). Typing
  updates a signal and nothing else (`:1428-1430`). The query runs only on
  Enter (`(keydown.enter)` at `:205`; on a phone, the keyboard's Search or
  Go key). There is no Search button, and nothing on screen says to press
  Enter. "Oran" returns an empty Market.
- **M-7. Two of five columns sort, and nothing shows which.** Price and
  Listed are dotted-underline ghost buttons. Goods, Seller and Status are
  plain headers (`:979-985`, `:763-771`). The contract also offers an
  "expiring" sort (`market.ts:368`) that has no header.
- **M-8. The pager cannot say how many pages there are.** It reads "Page N"
  (`:294-296`). That is a correct consequence of keyset paging (comment at
  `:274-280`), but nothing says how many listings match, and a filter change
  silently sends the player back to page 1 (`rewind`, `:1417-1421`).
- **M-9. No listing shows its expiry.** `Listing.expiresAt` is on the wire
  (`market.ts:353`) and is never read: the only date on a row is "Listed"
  (`listedOn`, `:1458-1461`). The vault answer carries `serverTime` "so the
  client can date 'expires in N days' honestly" (`market.ts:333`), and the
  dialog drops it (`applyVault`, `:1252-1262`).
- **M-10. A row says nothing about the seller beyond a name.** The seller
  cell is a team name or "A quiet trader" (`:1306-1308`). Doc 24 §6.3
  promised a seller card.

**Buy.** Buy opens a confirmation: "Reviver Seed ×1: 750P, paid out of your
vault wallet. It goes straight into your vault." with Buy / Not now, and
Not now is the default (`trade-post-dialog.component.ts:1490-1501`).

- **M-11. The confirmation says where the good goes, not how to get it out.**
  The success line says "Withdraw it whenever you like" (`:1510`,
  `en.json:3441`). It does not say that withdrawing happens on the Vault tab,
  or that a withdrawn good can never come back to the Post.

**What happens next.** The good is in the vault. The table reloads quietly
(`:1511`). To use the good, the player goes to the Vault tab (step 4).

---

## 3. Sell (your stall)

**What the player sees.** A note, "2 of 3 stall slots in use", then "Your
listings" (a windowed list, each row "Goods · price · status" with a Take
down button), then a heading "List from your vault" over a second windowed
list of vault rows, each with a **Choose** button
(`trade-post-dialog.component.ts:310-391`). Choosing a row opens a form under
both lists: "How many" (only for a stack of more than one), "Asking price",
a hint, Kecleon's reference price, and **List** (`:392-440`).

**What is unclear.**

- **S-1. "Sell" here is not the "Sell" on Imports.** The tab is labeled
  "Sell" (`en.json:3386`, key `story.market.tabs.stall`) and its job is to
  *list* goods at the player's stall for other players to buy. The Imports
  tab has its own heading, "Sell to the brothers" (`en.json:3509`), and a
  **Sell** button (`story.market.action.sell`, `trade-post-dialog.component.ts:553`)
  that sells to Kecleon immediately. One word means two different things one
  tab apart. The Sell tab's own buttons say "Choose" and "List", never "Sell".
  The square's Kecleon Shop has a third **Sell** tab, for the bag and bag
  money (`kecleon-shop-dialog.component.ts:731-734`).
- **S-2. "Choose" is a selection, and the only cue is a gold border.**
  `aria-pressed` plus a gold row border (`:367`, `:374`, `:859-861`). The
  form that appears below can sit off-screen under two windowed lists. The
  panel has a fixed `70dvh` height and `scroll="none"` on this tab
  (`:163`, `:696-701`, `:1048-1050`), so the form takes its height from the
  two lists.
- **S-3. The vault/bag one-way door is explained only in this tab's empty
  row.** "Nothing in your vault can be listed yet. Only goods held at the
  Post trade here, not your bag. Goods land in the vault when you buy from
  Kecleon Imports or the Market, accept a parcel, or earn Post credit…"
  (`en.json:3428`, rendered at `trade-post-dialog.component.ts:384-387`).
  The moment the vault holds one row, that sentence disappears. No tab
  explains the rule at all, except the guest's hint
  (`story.market.guest.hint`, `:181`) and, at the moment of no return, the
  withdrawal confirmation (`en.json:3476`).
- **S-4. The list price is clamped silently.** The price field accepts any
  number (`setPrice`, `:1432-1434`). On List, the price is clamped into the
  band with no word to the player ("Clamp rather than reject", `:1516-1518`).
  A player who types 99999 for an Oran Berry is asked to confirm 150P, and
  has to notice that the number changed. Doc 24 §8 says the opposite: "an
  out-of-bounds value is announced and corrected, never silently clamped".
- **S-5. The fee appears only in the confirmation.** The 5 % listing fee
  (`market.ts:27-29`, `listingFeeFor` at `:156-158`) is computed at
  `trade-post-dialog.component.ts:1520` and named for the first time in the
  confirmation body (`en.json:3454`). The form shows no fee and no "you
  receive". The 5 % sale tax (`saleTaxFor`, `market.ts:161-163`) is never
  shown anywhere in the app.
- **S-6. The hint calls the hard band "sensible".** "A sensible ask is
  between 7P and 150P" (`en.json:3450`). The band is the server's hard limit
  (`priceBoundsFor`, `market.ts:180-191`), not advice.
- **S-7. The default price is Kecleon's import price, labeled as a
  reference.** A new form starts at `referencePrice` (`:1469`), which is
  Kecleon's import ask, the reference times 1.5 (`importAskFor`,
  `market.ts:166-168`). For an Oran Berry that is 75P. The square's Kecleon
  Shop sells the same berry for 50 (`item-registry.ts:801`).
- **S-8. A listing row does not show its expiry.** Same as M-9: the row reads
  "750P · For sale" (`:325-327`), and `expiresAt` is never read.
- **S-9. Daily limits are invisible.** 20 new listings a day
  (`market.ts:56`) are a refusal after the fact
  (`story.market.refusal.cap-reached`), not a count on screen.

**What happens next.** Take down asks first and returns the good to the
vault (`:1547-1565`). A sale credits the vault wallet. Nothing on this tab
says how much a sale paid after tax.

---

## 4. Vault: withdraw (including the wallet row)

**What the player sees.** One windowed list. The first row is the wallet
("1840 Poké"), when there is one, followed by every vault item and Pokémon.
Every row reads "Ready to withdraw" and has a **Withdraw** button
(`trade-post-dialog.component.ts:441-478`). Withdraw confirms "Reviver Seed
×2 comes out of the Post for good. Once it is yours, it cannot go back in."
(`:1591-1599`, `en.json:3476`).

**What is unclear.**

- **V-1. Every Vault row says "Ready to withdraw".** The detail line is the
  same constant on every row (`:456`, `en.json:3492`), so it carries no
  information. The key for the state that WOULD differ,
  `story.market.vault.locked` ("Committed: listed or parceled",
  `en.json:3491`), is never rendered: a row on a listing or in a parcel is
  not in the vault answer at all (`:1034-1038`). So a player who just listed
  their only Reviver Seed sees it disappear from the Vault with no trace.
- **V-2. Provenance is never shown.** Each vault row carries `provenance`
  (`market.ts`, `VaultItemSchema`) and doc 24 §6.3 promised "bought from
  <card>", "Post credit, 12 Sep board". `vaultPicks` keeps only id and qty
  (`:1088-1106`).
- **V-3. The wallet is a row, and it vanishes at zero.** The wallet is pushed
  into the list only when `wallet() > 0` (`:1055-1061`). A player with 0 Poké
  sees no balance anywhere in the Post. The row says "Ready to withdraw" like
  a good, and Withdraw takes the whole wallet in one press, up to
  `MARKET_CONFIG.maxPrice` (`:1583-1589`). There is no amount to choose.
- **V-4. Withdraw takes the whole stack.** Up to 99 of an item at once
  (`:1575`). There is no "how many", unlike the Sell form's.
- **V-5. Where the good lands is told only after the fact.** Bag, or storage
  when the bag is full ("Kangaskhan is holding it"), or the bank for Poké
  (`deliveryLine`, `:1612-1627`). Poké may be refused while the bank is
  "gated" (`story.market.withdraw.gated`), and nothing before the press says
  so.
- **V-6. The Vault tab has no deposit and does not say so.** Doc 24 §6.3
  promised one in-register line: "Your satchel has not been seen." It was
  never added.

**What happens next.** The good is in the save, acked to the server, and
gone from the Post for good. A delivery an earlier visit claimed but never
acked is finished when the Post next opens and announced as
"Pelipper hands over a delivery that never reached you last time"
(`:1643-1657`).

---

## 5. Kecleon Imports: buy and sell

**What the player sees.** A flavor note about the brothers
(`trade-post-dialog.component.ts:480`), then today's stock: "Oran Berry ·
They ask 75P · they pay 7P · 12 left", with an **Import** button
(`:481-527`). Under it, "Sell to the brothers", every vault ITEM with a
**Sell** button (`:528-561`).

**What is unclear.**

- **I-1. The sell confirmation has no payout, and it sells the whole stack.**
  "Hand Oran Berry ×12 over the counter?" (`:1682-1690`, `en.json:3512`).
  The confirmation names no price. The call sends the whole stack up to 99
  (`:1692-1695`). There is no "how many".
- **I-2. Buying is one at a time.** Import always buys `qty: 1`
  (`:1672`), so ten berries are ten confirmations.
- **I-3. The sell list shows no prices.** "they pay" is printed only on the
  stock rows above, and only for items in today's stock (`:494`). A vault
  item that is not in stock has no price on screen at all (`:538-539`).
- **I-4. "Import" is the buy verb.** The button says Import
  (`en.json:3380`); its accessible name says "Import X for N Poké" (`:509-513`).
  Nothing on the tab says what importing means for the player (the good
  lands in the vault, and not in the bag).
- **I-5. The sell list's empty line is wrong when the vault holds only
  Pokémon.** The sell list is filtered to items (`sellablePicks`,
  `:1109-1111`), but its empty row says "Your vault is empty. Nothing here to
  trade." (`:557`, `en.json:3426`).
- **I-6. The daily buy cap is invisible.** 10 to 30 a day by rank
  (`market.ts:63`), shown only as the `cap-reached` refusal.
- **I-7. Two Kecleon counters, two price sheets.** The square's Kecleon Shop
  sells an Oran Berry for 50 and buys it for 15 (`item-registry.ts:801`).
  Kecleon Imports asks 75 and pays 7 (`importAskFor` / `importBidFor`,
  `market.ts:166-173`). Same shopkeepers, different wallets, different
  prices, and neither screen says why.

**What happens next.** A buy lands in the vault, and a sale credits the vault
wallet. The notice says "Sold. Oran Berry ×12 is off your hands."
(`:1697-1701`) with no amount.

---

## 6. Parcels: inbox, outbox, compose, accept, decline, take back

**What the player sees.** One plain list of every parcel, incoming and
outgoing mixed, each "Sitrus Berry ×3 · from player 328 · Waiting" with
Accept / Decline (incoming) or Take it back (outgoing)
(`trade-post-dialog.component.ts:562-605`). Under it, "Send a parcel": every
vault row with a Choose button (`:606-623`). Choosing one shows a numeric
"Player ID" field and **Send** (`:624-648`).

**What is unclear.**

- **P-1. A recipient is a numeric Player ID that no screen in the game
  shows.** The field is `type="number"` (`:629-636`). The hint says "The
  Post's number for the team you're sending to" (`en.json:3543`). No surface
  prints a player's account id: player cards show a team name and a
  pseudonym (`PlayerCardSchema` in `libs/pmd-shared/pmd-contracts/src/home.ts:359-365`).
  The pseudonym's "#4821" is NOT the id. It is a discriminator hashed from a
  digest (`pseudonym.ts:658-671`), so a player who types the number they CAN
  see sends to a stranger, or gets "that player ID doesn't exist"
  (`story.market.refusal.parcel-gone`). The Friends list the game already has
  is not offered here, though doc 24 §6.3 promised "friend code or friends
  list".
- **P-2. An outgoing parcel row shows its empty ask: "nothing".** For an
  outgoing parcel the row label is its ASK (`parcelLabel`, `:1329-1332`).
  Compose always sends an empty ask (`:1738`), and an empty side is labeled
  "nothing" (`:1348`, `en.json:3546`). So every parcel the player has sent
  reads "nothing · to player 328 · Waiting". The goods they sent are never
  shown.
- **P-3. An incoming parcel hides its ask.** For an incoming parcel the label
  is the OFFER only (`:1330`). A parcel that asks for 200 Poké in return
  shows the berries and an Accept button. Doc 24 §6.3 promised "offer and ask
  side by side".
- **P-4. Accept and Decline have no confirmation.** `acceptParcel` and
  `declineParcel` call the server straight away (`:1747-1765`), and so does
  Take it back (`:1767-1775`). Every other write on the Post confirms first.
  Accept can spend vault goods or Poké on the ask (P-3), with one press.
- **P-5. The parcel lists are not windowed.** Both are plain `<ul>`s
  (`:563`, `:607`) with no cursor list, and the tab keeps the frame's body
  scroll (`:1040-1050`). With 5 pending outgoing (`market.ts:60`) plus an
  inbox, plus a compose list of the whole vault, the tab is one long scroll
  of buttons with no rail and no pad cursor.
- **P-6. Inbox and outbox are one list.** Incoming and outgoing rows are
  concatenated (`:1225-1240`) under no heading. Settled parcels (accepted,
  declined, expired) stay mixed in with the pending ones.
- **P-7. No parcel shows its expiry.** `Parcel.expiresAt` (`market.ts:441`)
  is never read.
- **P-8. A Pokémon in a parcel is a count, not a name.** "1 Pokémon"
  (`sideLabel`, `:1338-1346`). The contract carries only ids, but the
  player's own outgoing Pokémon is in their vault answer and could be named.
- **P-9. Compose is a gift of one whole stack.** The offer is the whole
  chosen stack, up to 99 (`:1731`). There is no quantity, no second good,
  and no ask (`:1720-1738`). The confirmation reads "Send Reviver Seed ×2 to
  player 328?" (`en.json`, `story.market.parcels.confirm.body`).
- **P-10. The Choose cue is the same gold border as Sell's** (`:609`,
  `:615`), and the recipient form sits at the bottom of the scroll.

**What happens next.** An accepted parcel lands in the vault ("The goods are
in your vault", `story.market.parcels.accepted`). A declined or taken-back
parcel returns to the sender's vault. The sender gets no notice outside the
Post.

---

## 7. The party trade (Party → Trade → request → table → Ready → Done)

### 7.1 Party → Trade

**What the player sees.** In the Play Together dialog, each member row has a
**Trade** button (`party-dialog.component.ts:129-141`). When trading is not
possible, every button is dimmed with one shared reason under the list
(`:147-151`).

- **T-1. Nothing says what a party trade moves.** The button does not say
  "your bag". The Post is vault-only and this is bag-only (see "The two
  trade systems", above), and neither screen says so.

### 7.2 The request

**What the player sees.** The partner gets "Trade request: Bea would like to
trade with you." with **Look** and **No thanks**, No thanks focused
(`trade-request-dialog.component.ts:34-45`). It declines itself after 30 s
(`:82`, `BALANCE.trade.askTimeoutMs`).

- **T-2. "Look" is the accept.** The button that opens the trade is named
  Look (`en.json:9707`). The hint says "Nothing moves until you both press
  Ready", which is reassuring but is the only clue that Look commits to
  nothing.
- **T-3. The asker waits on a line, not a countdown.** "Waiting for Bea to
  answer…" (`phaseText`, `trade-dialog.component.ts:959-962`) with no time
  left.

### 7.3 The table

**What the player sees.** A full-size frame with two sides: "Your side" (the
bag as an icon grid, then "Your offer" as a list) and "Bea's side" (a
read-only list), each with a Ready / Not ready badge
(`trade-dialog.component.ts:128-333`).

- **T-4. The bag grid has no names.** Each cell is an icon, a quantity and,
  if blocked, a lock (`:153-180`). The name is in the `aria-label` (`:161`,
  `cellLabel` at `:935-944`) and in the info line under the grid, but only
  for the focused cell (`infoText`, `:878-885`). A sighted mouse player has
  to hover each icon to read it. A placeholder "?" replaces a missing icon
  (`:171`), so an item with no art is a "?" and a number.
- **T-5. The quantity panel covers the grid.** Picking a stack opens the
  panel `position: absolute; left: 0; right: 0; bottom: 0; z-index: 2` over
  the grid (`.panel`, `:566-580`, by design: the comment at `:193-195`).
  While it is up, the player cannot see what else they have, or what they
  already put on the table, without closing it.
- **T-6. There is no give/get summary before Ready.** Ready is a toggle in
  the footer (`:345-353`). The two sides are in two columns, or stacked on
  a portrait screen (`:395-399`), so the partner's offer is below the fold on
  a phone. When the partner is already Ready, pressing Ready hands the items
  over at once: the requester's machine escrows as soon as both Readys match
  (`trade-machine.ts:456-477`). Nothing says "You give 3 Oran Berry, you get
  1 Reviver Seed" before it happens.
- **T-7. A change clears Ready, and it is said only in the live region.**
  "Your offer changed. Both of you need to press Ready again."
  (`story.trade.live.readyCleared`). The badge flips back to "Not ready", and
  the footer text says nothing (`stateText` is null while `open`,
  `:947-951`, `:965-966`).

### 7.4 Ready → Done

**What the player sees.** "Handing over…" while the items move, then "Trade
complete." and a **Done** button (`trade-dialog.component.ts:335-371`,
`:957-967`).

- **T-8. The result names no items.** "Trade complete." Neither the footer
  nor the live region says what arrived.

### 7.5 Unfinished trades

**What the player sees.** In the Play Together dialog, a section "Unfinished
trades": "Waiting to hand over 3 Oran Berry to Bea. It finishes next time
you're both in a party." (`party-dialog.component.ts:201-226`,
`en.json:9712`). After 7 days a **Take them back** button appears
(`:212`, `mayReclaim` at `:562`, `BALANCE.trade.reclaimAfterDays`), behind a
confirmation that says the risk (`:579-589`).

- **T-9. The escrow is visible only in the Play Together dialog.** The items
  have left the bag. The bag, the storage dialog and the trade table do not
  mention them.
- **T-10. Take them back appears after 7 days with no date.** Until then the
  row has no button and no "you can take these back on …" line
  (`:212-221`).

---

## 8. What doc 24 §6.3 and §8 promised and never shipped

| Promise (doc 24) | Today |
|---|---|
| §6.3 Market: filter by **category** and species | Kind only: Everything / Items / Pokémon (`trade-post-dialog.component.ts:87-91`). Species and item are exact-name search, behind the kind (M-5, M-6) |
| §6.3 Market: sort by **expiring** | Not offered, though the contract has it (`market.ts:368`) |
| §6.3 Market row: **sprite**, name, qty, price, **seller card** | Text only; the seller is a team name (`:241-247`, `:1306-1308`) |
| §6.3 Buy confirm with "it will be in your Vault" | Shipped (`en.json`, `story.market.buy.confirm.body`) |
| §6.3 My Stall: **live fee breakdown** in the List flow | The fee is in the confirmation only (S-5) |
| §6.3 Vault: goods **by kind with provenance in words** | One flat list, every row "Ready to withdraw" (V-1, V-2) |
| §6.3 Vault: **the wallet balance** and a Withdraw-Poké action | A wallet ROW, hidden at zero, that withdraws everything (V-3) |
| §6.3 Vault: the "no deposit" line ("Your satchel has not been seen") | Never added (V-6) |
| §6.3 Imports: the reference prices every listing is measured against | Shown on the stock rows and as the Sell form's default price (S-7) |
| §6.3 Parcels: **offer and ask side by side** | One side per row, the wrong one for outgoing (P-2, P-3) |
| §6.3 Compose: **friend code or friends list**, build offer AND ask | A numeric Player ID; a one-stack gift with an empty ask (P-1, P-9) |
| §6.3 Guests: "every write button is replaced by the one sign-in affordance" | A sign-in line on top; write buttons mostly remain (O-4) |
| §6.4 Errors keyed `story.square.post.error.<code>`, spoken by Pelipper | Shipped as `story.market.refusal.*`, in the footer line, not in Pelipper's voice |
| §8 Listings as a `role="list"`, sort controls in a toolbar with `aria-pressed` and a live announcement of the new order | A `<table>` with sortable header buttons (`:210-273`); the new order is not announced |
| §8 Sold rows keep a **disabled Buy with a reason** | The Buy button is replaced by the status text (M-2) |
| §8 An out-of-bounds price is **announced and corrected, never silently clamped** | Silently clamped (S-4) |
| §8 The confirmation reads **the fee breakdown** in one sentence | The fee, yes; the sale tax and the proceeds, no (S-5) |
| §8 The picker is **the storage dialog's** | Choose buttons on a cursor list; no quantity picker anywhere but the Sell form's number field |
| §8 Polling never steals focus; **new rows are announced as a count** ("3 new listings") | A quiet poll replaces the rows (`:1137-1139`, `:1179`) and announces nothing |
| §8 **Parcel and listing expiries are days, shown as dates** | Never shown (M-9, P-7) |

---

## Before and after

Each pair is the same step, the audit's state on the left and the redesign's
on the right, at 2560x1440 and at a 390x844 touch phone. The links resolve
once the operator commits the images ([Capturing the
screenshots](#capturing-the-screenshots)). The `after-*` rows with no
`before-*` partner are steps the old Post did not have.

| Step | Before | After | Findings answered |
|---|---|---|---|
| The Market | [2560](before-market-2560x1440.png) · [390](before-market-390x844.png) | [2560](after-market-2560x1440.png) · [390](after-market-390x844.png) | O-1, M-1, M-2, M-3, M-4, M-7, M-9 |
| A search | [2560](before-market-search-2560x1440.png) · [390](before-market-search-390x844.png) | [2560](after-market-search-2560x1440.png) · [390](after-market-search-390x844.png) | M-5, M-6 |
| Buy's confirmation | [2560](before-market-buy-confirm-2560x1440.png) · [390](before-market-buy-confirm-390x844.png) | [2560](after-market-buy-confirm-2560x1440.png) · [390](after-market-buy-confirm-390x844.png) | M-3, M-11 |
| Your stall | [2560](before-sell-2560x1440.png) · [390](before-sell-390x844.png) | [2560](after-stall-2560x1440.png) · [390](after-stall-390x844.png) | S-1, S-8 |
| The listing form | [2560](before-sell-price-2560x1440.png) · [390](before-sell-price-390x844.png) | [2560](after-stall-new-2560x1440.png) · [390](after-stall-new-390x844.png) | S-2, S-5, S-6, S-7 |
| A price over the band | (none: clamped silently) | [2560](after-stall-price-corrected-2560x1440.png) · [390](after-stall-price-corrected-390x844.png) | S-4 |
| List's confirmation | [2560](before-sell-list-confirm-2560x1440.png) · [390](before-sell-list-confirm-390x844.png) | [2560](after-stall-list-confirm-2560x1440.png) · [390](after-stall-list-confirm-390x844.png) | S-4, S-5 |
| The Vault | [2560](before-vault-2560x1440.png) · [390](before-vault-390x844.png) | [2560](after-vault-2560x1440.png) · [390](after-vault-390x844.png) | V-1, V-3 |
| A withdrawal | (none: no amount to choose) | [2560](after-vault-withdraw-2560x1440.png) · [390](after-vault-withdraw-390x844.png) | V-4, V-5 |
| Kecleon Imports | [2560](before-imports-2560x1440.png) · [390](before-imports-390x844.png) | [2560](after-imports-2560x1440.png) · [390](after-imports-390x844.png) | S-1, I-2, I-4 |
| Selling to the brothers | (on the same tab) | [2560](after-imports-sell-2560x1440.png) · [390](after-imports-sell-390x844.png) | I-1, I-3, I-5 |
| The sell confirmation | [2560](before-imports-sell-confirm-2560x1440.png) · [390](before-imports-sell-confirm-390x844.png) | [2560](after-imports-sell-confirm-2560x1440.png) · [390](after-imports-sell-confirm-390x844.png) | I-1 |
| Parcels: the Inbox | [2560](before-parcels-2560x1440.png) · [390](before-parcels-390x844.png) | [2560](after-parcels-2560x1440.png) · [390](after-parcels-390x844.png) | P-3, P-5, P-6, P-7 |
| Parcels: Sent | (one mixed list) | [2560](after-parcels-sent-2560x1440.png) · [390](after-parcels-sent-390x844.png) | P-2, P-6 |
| Sending: who | [2560](before-parcels-compose-2560x1440.png) · [390](before-parcels-compose-390x844.png) | [2560](after-parcels-friend-2560x1440.png) · [390](after-parcels-friend-390x844.png) | P-1, P-10 |
| Sending: the review | (none) | [2560](after-parcels-review-2560x1440.png) · [390](after-parcels-review-390x844.png) | P-4, P-9 |

The e2e journey, `e2e/tests/trade-post.spec.ts`, attaches its own
`after-market-*` and `after-parcels-sent-*` at the same two sizes to the
Playwright report, so a `ci`-labeled run's `playwright-report-pmd-online`
artifact carries them too. Its 390x844 is the test page's window resized,
not a touch context, so the committed images are the script's.

---

## What changed against each finding

**Fixed** means the finding's sentence is no longer true of the shipped
Post; **partly** says which half still is; **stays** is in [What
stays](#what-stays).

### Opening the Post

- **O-1** Fixed. **How the Post works** sits in the header of every counter
  (ngx-ui's `lib-game-popover`) with the scene's three rules: only goods the
  Post holds trade, where goods come from, and that withdrawing is one way.
- **O-2** Stays. The Landing's return line is the scene's, and the redesign
  was the dialog's.
- **O-3** Stays. No tab carries a badge or a count yet.
- **O-4** Fixed. A guest browses the Market and Kecleon Imports with no write
  controls, and the other three counters show one sign-in state with the one
  Sign in button in place of the counter.

### Market

- **M-1** Fixed. The table is the Kecleon shop's shelf of tiles, with a
  detail pane beside it (under it on a phone held upright).
- **M-2** Fixed. A tile says its state once: in its name, as a dimmed tile
  with a marker, and in the pane, where a closed listing keeps its Buy,
  disabled, with the reason above it.
- **M-3** Fixed. The wallet line is in the header on every counter; the pane
  says when the wallet is short; the confirmation says what is left after
  the buy.
- **M-4** Fixed. Kind is three `aria-pressed` toggles in the toolbar.
- **M-5** Fixed. The search is there on every kind, Everything included.
- **M-6** Partly. The hint now says "Press Enter to search", and a whole
  item name filters under Everything. A part of a name still matches
  nothing, and there is still no Search button.
- **M-7** Fixed. Four sort toggles, Expiring soon among them, and the new
  order is said in the live region.
- **M-8** Partly. One pager says "Page 3" while the Post has another page
  and "Page 3 / 3" at its end. Keyset paging still offers no total.
- **M-9** Fixed. The pane gives the listed and the expiry dates.
- **M-10** Stays. The seller is a team name, or "A quiet trader".
- **M-11** Partly. The confirmation says the good lands in the Vault, and
  How the Post works says withdrawing is one way. The success line still
  says "Withdraw it whenever you like" without naming the Vault counter.

### Your stall

- **S-1** Fixed. The counter is **Your stall** and its buttons say List and
  Take down; selling to Kecleon is **Kecleon Imports → Sell to the
  brothers**. "Sell" no longer names two things.
- **S-2** Fixed. Choosing a good is a tile press that opens its pane, the
  form, beside the shelf with focus on How many. Your listings and List
  something new are two shelves, one at a time.
- **S-3** Fixed. How the Post works states the rule on every counter, and
  the empty shelf still says it.
- **S-4** Fixed. The price is an editable `lib-game-stepper` that corrects a
  typed price and says so ("The highest ask the Post accepts is 300P. Set
  to 300P.").
- **S-5** Fixed. The fee and what a sale pays after the sale tax are live
  lines on the form, they describe List, and the confirmation reads all of
  it in one sentence with the expiry date.
- **S-6** Fixed. "The Post accepts 15P to 300P each": a limit, said as one.
- **S-7** Partly. The form still starts at Kecleon Imports' asking price,
  now named as that ("Use Kecleon's price (150 P)", "Kecleon 150 P" on the
  tile). The square's Kecleon Shop price is still a different number (I-7).
- **S-8** Fixed. A listing tile says its status and the day it ends.
- **S-9** Stays. The 20 listings a day are still a refusal after the fact.

### Vault

- **V-1** Partly. Every row's line says what it is ("12 in your vault."),
  not "Ready to withdraw". A good on a listing or in a parcel still leaves
  the Vault with no trace there.
- **V-2** Stays. Provenance is not said in words.
- **V-3** Fixed. The wallet is in the header at any balance, and its Vault
  tile withdraws an amount the player chooses. The tile itself still shows
  only above zero.
- **V-4** Fixed. How many, and Withdraw one / ×n / all.
- **V-5** Fixed. The pane says where the good lands before the press, and
  the confirmation restates it.
- **V-6** Stays. No "no deposit" line on the Vault; How the Post works says
  the bag never goes in.

### Kecleon Imports

- **I-1** Fixed. The sell confirmation names the payout, and How many
  chooses the amount.
- **I-2** Fixed. Buy takes How many, bounded by the stock, the stack and
  what the wallet covers.
- **I-3** Fixed. Sell tiles carry the brothers' price, and an item they do
  not buy says so.
- **I-4** Fixed. **Buy from the brothers**, and the subtitle says the goods
  land in the vault.
- **I-5** Fixed. The sell shelf's empty line is its own, and says the
  brothers never buy Pokémon or the bag.
- **I-6** Stays. The daily buy cap is a refusal after the fact.
- **I-7** Stays. Two Kecleon counters, two price sheets, and no word on why.

### Parcels

- **P-1** Fixed. Step 2 is a tile per friend from the friends list, with
  "Someone else" for a typed Player ID, and the player's own Player ID is
  shown there for a friend to use.
- **P-2** Fixed. A Sent tile is named for the team it went to, and its label
  and pane give the goods sent.
- **P-3** Fixed. The pane shows offer and ask side by side, from the
  player's side, and Accept's confirmation says what leaves the vault.
- **P-4** Fixed. Accept, Decline and Take back each confirm both sides and
  who with.
- **P-5** Fixed. Every Parcels shelf windows its tiles, with the rail and a
  pad cursor.
- **P-6** Fixed. Inbox, Sent and Send a parcel are three toggles, one shelf
  at a time.
- **P-7** Fixed. Each tile gives the expiry date.
- **P-8** Stays. A Pokémon on a parcel side is a count.
- **P-9** Partly. How many chooses the amount and the review restates the
  parcel before Send, but a parcel is still one good, sent as a gift.
- **P-10** Fixed. Sending is three steps, the step header says which.

### The party trade

The party trade is doc 54's, and #1689 rebuilt its table: the bag on the
item shelf with names on the tiles, a stepper in the pane instead of a card
over the grid, and the give/get summary above both sides (T-4, T-5, T-6),
and the request now restates who, what Look leads to and the timeout (T-2).
T-1, T-3 and T-7 to T-10 were not part of this redesign.

---

## What stays

- **Pokémon in parcels are unnamed.** A parcel side carries register uuids
  only (`ParcelSideSchema` in `libs/pmd-shared/pmd-contracts/src/market.ts`), so a
  parcel's Pokémon is "1 Pokémon" on both ends (P-8). Naming them is a
  contract change and an api-time change (the parcel routes would have to
  return the register rows), not a client one.
- **There is no two-player trade e2e.** `e2e/tests/trade-post.spec.ts` is
  one signed-in player against a stubbed Post: every body is parsed through
  the contract schemas, but no second player accepts the parcel, and
  nothing is claimed about api-time's own rules. The party trade has no
  e2e at all; its table is unit-tested (`trade-dialog.component.spec.ts`).
- **The client sends gifts only.** The contract carries both sides of a
  parcel and the Inbox shows an ask, but Send a parcel builds an empty ask
  (P-9).
- **Open findings:** O-2, O-3, M-10, S-9, V-2, V-6, I-6 and I-7, and the
  halves of M-6, M-8, M-11, S-7 and V-1 above. The 15 s poll still says
  nothing about new rows (doc 24 §8).

---

## Capturing the screenshots

`scripts/capture-trade-post.cjs` boots the e2e build signed in by stub, the
way `e2e/tests/home-friends.spec.ts` does: the last-user hint in
localStorage, a `current-user` stub, a 503 for every other `/api` path, and
stubs for `/api/pmd/market`, `/api/pmd/vault`, `/api/pmd/import` (the wire
path is singular), `/api/pmd/parcels` and `/api/pmd/friends`, each body
parsed through its `@singularity/pmd-contracts` schema first. The fixture is
a vault with four item stacks, two Pokémon and 1840 Poké, a 15-row market
(two pages), three of the player's own listings, four Kecleon stock rows,
and four parcels: an incoming one with an ask, an incoming accepted one, an
outgoing gift, and an outgoing declined one.

It stands in the square, opens the Post with
`__pmdTestApi.openHubStation('post')` (so the first-visit scene and the
return line are not in the shots; see step 1), and shoots each state of its
walk at 2560x1440 and at 390x844 (a touch context), into this folder, as
`<prefix>-<state>-<size>.png`. Nothing is written: every confirmation is
shot and then dismissed with Not now.

There are two walks, because the redesign replaced every control the first
one presses. `--prefix before` runs the audit's walk, which needs a build
from before the shell ticket (#1702); `--prefix after` runs the redesign's,
on `main`. `--walk before|after` picks one for any other prefix.

**The before walk's states** (only on a build of f9453e312):

| State | What it shows | Findings |
|---|---|---|
| `market` | Market, page 1 | M-1, M-2, M-3, M-7 |
| `market-search` | Show: Items, "Oran" typed and Enter pressed: an empty page | M-5, M-6 |
| `market-buy-confirm` | The Buy confirmation | M-3, M-11 |
| `sell` | Sell: stall slots, your listings, the vault picker | S-1, S-3, S-8 |
| `sell-price` | A row chosen: the price form | S-2, S-5, S-6, S-7 |
| `sell-list-confirm` | 99999 typed, List pressed: the clamped price and the fee | S-4, S-5 |
| `vault` | Vault: the wallet row and "Ready to withdraw" everywhere | V-1, V-3 |
| `imports` | Imports: stock and "Sell to the brothers" | I-3, I-4 |
| `imports-sell-confirm` | The sell confirmation | I-1 |
| `parcels` | Parcels: one mixed list | P-2, P-3, P-5, P-6 |
| `parcels-compose` | A row chosen: the Player ID field | P-1, P-9 |

**The after walk's states** (on `main`):

| State | What it shows |
|---|---|
| `market` | The wallet header, the Market shelf and the first listing's pane |
| `market-search` | "Oran Berry" searched under Everything |
| `market-buy-confirm` | The second listing's Buy: the step header and the confirmation |
| `stall` | Your stall: the slots meter and Your listings |
| `stall-new` | List something new, the first Vault good's form: How many, the price, the fee and the proceeds |
| `stall-price-corrected` | 99999 typed and Enter pressed: the corrected price, said |
| `stall-list-confirm` | List's confirmation |
| `vault` | The Vault shelf, the wallet tile first |
| `vault-withdraw` | A stack's pane: How many, where it lands, Withdraw one / ×n / all |
| `imports` | Buy from the brothers: today's stock |
| `imports-sell` | Sell to the brothers, a stack's pane with both prices |
| `imports-sell-confirm` | The sell confirmation, with the payout |
| `parcels` | The Inbox, the parcel with an ask: both sides in the pane |
| `parcels-sent` | Sent |
| `parcels-friend` | Send a parcel, step 2: the friend tile, Someone else, your Player ID |
| `parcels-review` | Step 3: the review sentence and Send |

The party trade needs two clients in one party and is not in this script.
Its table is `trade-dialog.component.ts`, and `scripts/mp-two-clients.mjs`
puts two real clients side by side for a manual shot.

**The commands (the operator, outside a fleet job).** From
`apps/pmd-online/`:

```bash
# once per checkout, from the superproject root: the two libraries the script requires
(cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture --filter=@singularity/pmd-contracts)

# after: on main (or the branch that closes #4601)
pnpm run e2e:build
pnpm run e2e:serve &          # http://localhost:4201
node scripts/capture-trade-post.cjs --prefix after
kill %1

# before (once): the audit's walk on the audit's build, written outside the checkout
git switch --detach f9453e312
pnpm run e2e:build
pnpm run e2e:serve &
node scripts/capture-trade-post.cjs --prefix before --out /tmp/trade-post-before
kill %1
git switch -                  # back to the branch, then copy /tmp/trade-post-before/*.png here
```

Then commit the `after-*.png` (and, the first time, the `before-*.png`)
beside this README. `--base <url>` serves from another address (default
`http://localhost:4201`) and `--out <dir>` writes elsewhere (default this
folder). The script reads the live CDN, so a CDN outage shows as missing
art, not as a failure.
