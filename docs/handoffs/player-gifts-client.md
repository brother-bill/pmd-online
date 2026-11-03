# Player gifts and the save revision handshake: the client (#2662)

Fleet job 3640, 2026-10-17. This is the player-side child of #2662. It covers
the gift notification, accept and decline, the town Gifts list, and adopting a
save an admin replaced. It is built on the contracts in pmd-contracts
`gifts.ts` and `save-schema.ts` (#1040). The api-time player routes (#2668)
and the revision handshake (#2669) **had not landed** when this was written,
so every call below is written against the contract. Until api-time ships
them, the mailbox reads `unavailable` (a 404 is not a 2xx), no gift is ever
offered, and saves carry `revision` 0 on both sides, as they do today.

## What changed

- `core/services/grant/gift.service.ts` (new), `GiftService`:
  - `refresh()` reads `GET /pmd/gifts` into `gifts()` (pending and declined
    gifts, oldest first). `state()` is one of `signed-out`, `loading`,
    `ready`, `offline` or `unavailable`.
  - `accept(id)` refuses before the network when the player is signed out,
    when the save has not settled (`SyncService.settled()`, the Trade Post's
    rule), or when the roster is at its cap. Otherwise it POSTs
    `/pmd/gifts/:id/accept`. The Pokémon then joins the roster with:
    - the register row's uuid as its id, `origin: 'gift'`, sealed
      (`registeredAt` = the row's `createdAt`), in storage;
    - the row's species, coat and gender;
    - the spec's level (XP = `pmdXpForLevel`), IQ, held item and stat
      boosts, and its moves through `arrivalMoves`.
  - `decline(id)` POSTs `/pmd/gifts/:id/decline` and keeps the gift in the
    list as `declined`.
  - `recoverAccepts()` replays every accept in the ledger (below).
  - `checkOnBoot()` raises the notice banner when a gift is waiting.
    `takeArrivals()` hands the hub each pending gift once a session.
  - A second press joins the first, per gift and action.
- `core/services/grant/gift-rules.ts` (new): the `GIFT_ERRORS` code →
  refusal table, the refusal → `story.gift.refusal.*` line, and the
  **accept ledger** (localStorage `pmd.gifts.accepting`). An accept is
  recorded before it is sent and cleared once the Pokémon is in the roster.
  A definite refusal also clears it. No answer, or a 5xx, keeps it. The next
  load replays it, and the server's idempotent accept returns the same row,
  which `addToRoster` will not add twice.
- `shared/components/dialog/gifts-dialog/` (new): one dialog in two modes.
  - `arrival`: the gifts offered on a hub entry.
  - `mailbox`: the Gifts list, read as the dialog opens.

  Each gift is a card. It shows the name, a shiny star, the gender, the
  level, the moves, the held item and the admin's note. It has Accept, plus
  Decline while the gift is pending. The outcome is shown under the card.
  First focus is on Close, so a stray press cannot take the final action.
- `HubWorldScene`:
  - The entry flow offers arrivals after the rescue thank-yous and before
    the owed-grant drain, then takes the banner down.
  - `interactWith` sends the mailbox (`SQUARE_MAILBOX_KEY`) to the Gifts
    list for a signed-in player. A signed-out player still hears the
    landmark's lines.
- `AppComponent` calls `GiftService.checkOnBoot()`.
- `SaveService.addToRoster` takes `heldItem` and `statBoosts`.
- `core/services/sync/save-revision.ts` (new) and `SyncService`, for the
  revision handshake:
  - Every PUT carries `basedOnRevision`, the revision this device last
    adopted. An older api-time strips it, because zod drops unknown keys.
  - Each accepted PUT's `revision` is recorded (localStorage
    `pmd.sync.revision`, keyed to the account).
  - A `409 save.superseded` is not retried. The client GETs and adopts the
    server copy, holding the push gate while it does.
  - At login or boot, a GET whose `revision` is ahead of the adopted one is
    adopted outright, before any clock or content comparison. The player
    gets no prompt, and the banner says what happened.
  - A null blob at a newer revision is a reset. `DatabaseService.recreate()`
    runs and the page reloads. The banner line is parked in localStorage so
    it can be shown after the reload. A fresh install only records the
    revision.
  - `PAGE_RELOAD` moved to `shared/lib/page/page-reload.ts`. The
    save-database recovery dialog, the audio settings and the dungeon scene
    import it from there.
- i18n: `story.gift.*` and `transfer.sync.adopted` / `startedOver`, in
  en/es/ja.

## Behaviour (decided)

- **A gift arrives in storage, never the party**, as a Trade Post withdrawal
  and a brobot arrival do. The success line names Kangaskhan Storage.
- **The arrival dialog opens on the first hub entry, not at the title.** The
  banner is the on-load notification and can be shown anywhere. The modal
  waits for the square, where the player is free to answer it. Each pending
  gift is offered once a session. If the player closes the dialog without
  answering, the gift stays pending and is offered on the next load.
- **The mailbox landmark is the Gifts list's door** for a signed-in player.
  For a signed-out player it says what it always said.
- **No confirm step before Accept.** The card says "Accepting is final"
  instead, and first focus is on Close.
- **Admin replacement is adopted silently, with a banner**, not offered as
  the restore/keep choice. This follows the contract's 409 rule: the server
  would refuse the push anyway.
- **A device that never recorded a revision** (every device, on its first
  boot of this build) uses the contract's "absent = 0", with one exception.
  If the `last-synced` stamp names the snapshot the server still holds,
  nobody replaced it since, so that revision becomes this device's base.
  Without the exception, a returning player's first boot would throw away
  whatever they played since their last push, whenever the server's revision
  had moved past 0.

## Check with api-time when #2668/#2669 land

- **What the revision counts.** The contract (`SaveRevisionSchema`) says it
  "advances on every stored PUT, and also when the server itself replaces
  the save". api-time's entity (#359) is `adminRevision`, documented as
  "bumped by every admin write". The client is correct under either. Under
  the contract's reading, though, a second device that is behind adopts the
  first device's save instead of being asked. That is what the 409 rule
  does anyway, but it is a change from today's prompt. Admin-only is the
  gentler of the two.
- **An admin fix must move `savedAt`.** If a fix rewrites the blob but keeps
  `savedAt`, a device with no recorded revision whose stamp still names that
  `savedAt` takes the fixed revision as its base. It would not adopt the fix.
- **Refusal bodies.** The client reads the code from `code` or `message`, as
  the acquisition routes do. For `alreadyAccepted` on decline, it drops the
  gift from the list.
- **The register row's `holder` after an accept** is not checked. The client
  only requires `status: 'active'`.

## Copy for the owner to review (en)

| Key | Text |
|---|---|
| `story.gift.title.arrival` / `arrivalMany` / `mailbox` | A gift has arrived! / Gifts have arrived! / Mailbox |
| `story.gift.intro.arrival` | The Guild has sent something for your team. |
| `story.gift.intro.mailbox` | Gifts the Guild sends your team wait here until you accept them. |
| `story.gift.empty` | The mailbox is empty. Gifts from the Guild will wait here when they arrive. |
| `story.gift.note` | A note came with it: “{{message}}” |
| `story.gift.accepted` | {{name}} joined your team! It's waiting at Kangaskhan Storage. |
| `story.gift.declined` | Declined for now. It will wait in the mailbox in the square, and you can accept it there any time. |
| `story.gift.finalNote` | Accepting is final. A declined gift stays in the mailbox until you accept it. |
| `story.gift.notice.arrived` | A gift has arrived for your team! It's waiting in the mailbox in the square. |
| `story.gift.refusal.rosterFull` | Your team is at its limit. Set a Pokémon free to make room, then accept the gift. |
| `story.gift.refusal.withdrawn` | The Guild took this gift back. It's no longer in the mailbox. |
| `transfer.sync.adopted` | The Guild's support team updated your save, so this device now uses the cloud copy. |
| `transfer.sync.startedOver` | The Guild's support team reset your save, so this device has started over. |

The rest are in `public/i18n/en.json` under `story.gift`. es and ja follow
the same lines and use the packs' existing names (Almacén de Kangaskhan,
ガルーラの そうこ, ゆうびんうけ).

## Not done

- The team box's origin filter lists `quiz … brobot, unfiled` and not
  `gift` (nor `vault` or `pond`). Adding it would let a player filter to the
  Guild's gifts.
- No e2e. The routes do not exist yet, and a fleet job cannot run
  Playwright. Once #2668 is on a dev api-time, e2e should confirm:
  1. A signed-in boot with a pending gift (a `page.route` stub of
     `GET /api/pmd/gifts`) shows the banner. `enterSquare` then opens the
     arrival dialog with focus on its title (`openGiftsDialog`; the footer
     Close went in #3392 step 2, and closing is the frame's X).
  2. Accept, with an accept stub that returns a register row, puts the
     Pokémon in Kangaskhan Storage as sealed with origin `gift`.
  3. Decline, then `openDistrictStation('poi:HubWorldScene:mailbox')`,
     lists the gift as Declined with Accept only.
  4. A PUT answered `409 save.superseded` adopts the GET's blob with no
     restore/keep prompt.

  These fit one serial journey in an existing signed-in cold boot
  (`rescue-thanks` or `home-friends`), not a new file.
