# 46 — Traveling Pokémon: brobot ⇄ PMD

_Provenance: **two kinds of decision, marked as such.** The transfer rules in
§1 are the **owner's**, copied from the singularity charter
`guidelines/brobot/migration-plan.md` §3–§4 (owner's session, 2026-09-23) —
this document restates them and does not re-open them. Everything marked
**UI decision (agent)** was decided by automated job #1208 (ticket P1,
2026-09-24) while building the client half, and is a proposal the owner may
revisit. The ticket asked for this document as number 43; 43 was already
`43-item-manifest-and-releases.md`, so it is 46._

The server half is api-time's (ticket A1: `/api/auth/twitch/link`,
`current-user.links.twitch`, `/api/pmd/transfer/brobot`) and brobot's (B3);
the contracts are `libs/pmd-shared/pmd-contracts/src/transfer.ts`. This document is what
pmd-online does with them.

## 1. The rules (owner decisions, charter §4)

| Rule | What the client does about it |
|---|---|
| A brobot Pokémon is identified forever by its brobot uuid, and is copied into PMD **once** — a register row with `origin: 'brobot'` | The roster entry's `id` **is** that register row's uuid, from the Bring response. A second Bring of the same Pokémon is the same row, so `addToRoster` with an existing id is a no-op. |
| Usable in **one game at a time**; brobot's `activeGame` is the single source of truth | The client never decides where a Pokémon is. It asks, and changes the local roster only after a 200 (§3). A save push that still lists a Pokémon brobot now holds has that entry dropped (§6). |
| Both directions, any number of times; idempotent on `(uuid, direction, nonce)` | Every write sends an `Idempotency-Key`, minted per attempt and **reused** while the last answer was unknown (offline, timeout, 5xx) — the Trade Post's rule. |
| **Level cap 100 in PMD**; XP = the curve floor of that level | The level and XP come from the response's register mirror. The pane explains the cap (§2). |
| **Levels carry, never regress** — send-back takes `max(brobot, pmd)` | brobot is handed the level the register *mirrors*, which is whatever this device last pushed, so Send back pushes the save first (§3). |
| Shiny / gender / species immutable | Copied from the response; never edited. |
| Moves by `@pkmn` id; one PMD does not implement becomes PMD's fallback for that species; brobot's moveset kept verbatim server-side | `arrivalMoves` (§3.1). |
| Only the owner moves it (api-time user → linked Twitch id) | The link flow (§4). |

## 2. The pane — the Team Register's Traveling Pokémon tab

**Moved to Chansey's (owner, 2026-12-06).** The counter is the fourth tab of
Chansey's Team & Guild Register, after its three registration filters. It is
a page of its own rather than a filter: it replaces the box, and the box's
filter disclosure, Select and pager hide on it. Minecraft travel is asked
about the first time the tab opens, not when the register opens, and leaving
the tab reads the roster again, since a Pokémon may have arrived or left.
Kangaskhan's counter keeps items only. The link banner points players to
Chansey's desk.

Until then the charter put the counter at Kangaskhan's: "the storage dialog gets a third
pane, Traveling Pokémon". It was the third tab of the storage dialog's tab strip,
after Bag and Storage, inside the same `PmdDialogFrame` (size `full`,
`scroll="none"`); the kind filter and the item preview hid on it, because
they are about items.

**UI decision (agent): a list, not an icon grid.** The other two tabs are
icon grids of items; this is a list of Pokémon with ONE action each, which is
doc 29 §7a's cursor-list shape — `appPmdCursorList` with `pageSize="auto"`
and a rail. It is its own component (`TravellingPokemonPaneComponent`) so the
item dialog keeps its item logic.

A row: portrait (the team dialog's `PortraitLoaderService` pattern — species
art, then the Substitute `0000` set, then a "?"), the species with ★ for shiny
and ♂/♀, the level, a state chip (**here** / **in brobot**), and the action.

- **Level:** `Lv 42`, or `Lv 100 (Lv 150 in brobot)` when `levelCapped`. A
  line above the list states the rule once: levels above 100 are capped here,
  and a Pokémon going back keeps the higher of its two.
- **Words, not color:** the chip is a word; shiny and gender are glyphs for
  sight and words in the info line and the button's name.
- **Blocked rows** (`canMove: false` — listed at the Post, register closed,
  away under another account) keep their button, `aria-disabled` rather than
  `disabled`: the roving tabindex puts focus on that button, and a disabled
  button cannot hold it. Pressing it says why; the reason is also in the info
  line under the list and in the button's accessible name.

**States, in the order the pane checks them:** loading; signed out (a
sentence: sign in from the main menu — the Trade Post's guest line); offline
(transfers need a connection, everything else works — plus Retry);
unavailable (api-time answered but brobot did not — plus Retry); unlinked
(what traveling Pokémon are, the cap rule, and **Link Twitch account**);
linked (the list, or "no Pokémon in brobot yet").

The list is fetched when the tab opens and never polled. Nothing else in the
game reads it (the offline rule, README).

## 3. Bring and Send back

Both confirm first through `DialogService.confirm` with `defaultTo: 'cancel'`
(it moves a Pokémon between games), and both change the local save only after
the server's 200.

**Bring** — `POST /pmd/transfer/brobot/:brobotId/bring`.
1. Refused **before** the request if the roster is at its cap (doc 28 §4),
   with the remedy named — unless an entry under the register id is already
   here (a replay costs no room).
2. On the 200, `addToRoster` with the response's register row: `id` = its
   uuid, `origin: 'brobot'`, `registered: true` + `registeredAt` = the row's
   `createdAt`, level and XP from the mirror (else the capped level and
   `pmdXpForLevel`), IQ from the mirror, shiny, gender, moves through
   `arrivalMoves`.
3. **UI decision (agent): it arrives in storage**, not the party — exactly as
   a Trade Post withdrawal does. The player puts it in the party at the team
   desk; a transfer never rearranges a party behind their back.

**Send back** — `POST /pmd/transfer/brobot/:brobotId/send-back`.
1. **Refused before the request** if the entry is in a party slot
   (`partySlot >= 0`), with "move it to storage at the team desk first" — the
   ticket's rule.
2. `SyncService.pushSnapshot()` first, best effort: the server hands brobot
   the mirrored level, and the levels earned since the last checkpoint should
   go with it. A push that cannot land (offline, an unanswered restore
   prompt) leaves the last one standing; brobot keeps the higher level either
   way.
3. On the 200, `removeFromRoster([id])` — not a release: nothing is queued
   for the register, whose row stays `active` for the next Bring.

A 5xx or no answer keeps the idempotency key, so the retry replays. A keyed
4xx (`TRANSFER_ERRORS`, with `transfer_blocked` carrying its `reason`) becomes
its own line under `transfer.refusal.*`.

### 3.1 `arrivalMoves`

brobot stores `@pkmn` ids (`thunderbolt`); a roster stores names
(`Thunderbolt`). Each id is resolved through the dex and held to
`isMoveImplemented` (the no-mislabel rule every moveset obeys). A move that
fails either test gives its slot to the next unused move of the species'
default moveset at that level (`getDefaultMoveset` — the same set a wild
recruit would get). The slot count is kept; an empty moveset gets the whole
default; the result is never empty. It is idempotent on names, so a returning
Pokémon's PMD moves survive a second Bring.

## 4. Linking Twitch

The flow is api-time's (charter §3). pmd-online holds a Bearer token and a
page cannot navigate with a header, so it calls
`GET /api/auth/twitch/link?origin=<location.origin>&returnUrl=/?title=0` with
`Accept: application/json`, gets `{ url }`, and navigates **this window**
there. `/api` is proxied on the game's own origin, so the nonce cookie the
callback checks is set on the right host.

**UI decision (agent): the return path is `/?title=0`.** The game has one
route; "back to the hub" is the same URL. `title=0` skips the 19-second intro
film (doc 40) for a player who is mid-session and just came back from a
consent screen — they land on the menu, one Continue from the hub. Returning
straight INTO the hub would need a new boot path and was out of scope.

The callback appends `?twitchLink=<outcome>` (`linked`, `denied`, or a
`TRANSFER_ERRORS` code). The banner (§5) reads it once as it mounts, shows
its line, and removes the parameter with `history.replaceState` so a reload
does not announce it again.

Two entry points start the same flow:
- the unlinked pane's **Link Twitch account**;
- **Options** (the hub menu's settings dialog): a Twitch section with
  "Twitch: linked as `<login>`" / "not linked" / "sign in to link an account"
  / "can't check right now" (a session whose profile has not answered), and a
  native button — **Link Twitch account**, or **Link again** once linked —
  that the dialog's own walk reaches from keyboard and pad like every other
  control there.

`PmdAuthService` keeps `links.twitch` from `current-user` as `twitchLink`
(login + display name only; the Twitch id is api-time's business). The login
is shown on that settings row and nowhere else — the same rule as the email.

**UI decision (agent): no Unlink button.** api-time has `DELETE
/auth/twitch/link`, refused while any Pokémon is away in PMD; the ticket did
not ask for it and a player who unlinks with nothing away loses nothing by
doing it from a later build.

## 5. The banner

`TransferNoticeBannerComponent` — screen space, a sibling of the canvas in
`phaser-game.component.html`, in the rejoin banner's idiom one row below it.
`role="status"`, dismissed by the player rather than on a timer (a line that
vanishes on a timer is one a slow reader never finishes). It carries a key and
params (`TransferNoticeService`), resolved at render time. Two things raise it:
the link outcome (§4) and the save sync (§6).

## 6. Never in both games — the drop on sync

A `PUT /api/pmd/save` answers `awayInBrobot: string[]` when the blob it was
sent still listed Pokémon whose register row brobot now holds — sent back
from another device, or from this one before a restore brought the old roster
back. The server has already stored the blob without them. `SyncService`:

1. reads the PUT body once (the echo and the report both live in it);
2. calls `SaveService.dropAwayInBrobot(ids)`, which removes those entries —
   party members included — and, if the leader slot was vacated, promotes the
   hero (or failing that the lowest party slot left), so a save is never
   leaderless. The cast anchors are refused as `removeFromRoster` refuses
   them: a hero cannot have come from brobot;
3. raises ONE banner line for the batch (`transfer.sync.droppedOne` naming
   the species, or `droppedMany` with the count);
4. stamps the sync record with the blob **as the server stored it** —
   without the dropped entries — so the next boot has nothing to push.

The same answer can carry `registeredToAnotherAccount`, a count of roster
entries the server left out because another account holds their register row
(owner, 2026-12-19). Nothing is dropped here: `SyncService` only says so,
`transfer.sync.registeredElsewhereOne` / `registeredElsewhereMany` with a
Contact support button that opens the issue report, once a session for each
count. It never replaces another line on the banner; it waits for the next
push that finds the banner free. A push marked `rosterRows` has no such
count, and the line then comes from the roster's rows (doc 96 §12).

## 7. Copy

All new text is under `transfer.*` in en/es/ja — not story text, so it is not
under `story.*`. `validate:story-keys` now scans `transfer.*` too (a missing
key renders as itself, which is the failure that script exists for). The one
key outside the namespace is `story.register.origin.brobot` ("From brobot"),
because the team dialog builds origin labels from that table.

## 8. Tests

- `brobot-transfer.service.spec.ts` — the list states, Bring's roster entry
  and its pre-flight cap refusal, Send back's party refusal and removal, the
  idempotency-key reuse, the link start and the outcome read-back, the keyed
  refusal map. Real `SaveService` over the in-memory collections; api-time
  faked behind HttpClient (`answerPmdApiAsSent`), and `fetch` for the link
  start, which the generated client has no operation for.
- `save.away-in-brobot.spec.ts` — the drop rule.
- `sync.away-in-brobot.spec.ts` — the PUT answer drives it, one notice per
  batch, and the stamp.
- `arrival-moves.spec.ts`, and the Team Register's cases for its Traveling
  Pokémon tab (`team-management-dialog.component.spec.ts`).

No Playwright: automated jobs do not run it, and nothing here is a seam a unit
spec cannot reach except the real Twitch redirect, which needs a real Twitch.

## 9. Open items

- none (nothing left undone: an as-built record of the client half, built by
  job #1208 and moved to Chansey's on 2026-12-06; the server halves are
  api-time's ticket A1 and brobot's B3, and the two things it chose not to
  build, an Unlink button and a return straight into the hub, are decisions,
  not pending work)
