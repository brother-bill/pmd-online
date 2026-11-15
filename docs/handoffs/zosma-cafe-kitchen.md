# pmd-online: the Zosma café's kitchen (#4189, doc 75 §6.4)

client-kitchen, the fourth client ticket of doc 75, on top of
client-cafe-state, client-cafe-ui and client-dishes. The café's crew cooks
the visitors' orders in the shipped shift sim, over the crew's own P2P room.
Nothing is switched on: `BALANCE.worldCafe` is still `false`, and with it off
there is no café state, so no crew code, no café card and nothing to drive.

## What changed

| File | Change |
|---|---|
| `shared/lib/kitchen/kitchen-protocol.ts` | `KitchenHostInput` gains `guest { o, dish, sp }` and `guestGone { o }` |
| `shared/lib/kitchen/kitchen-parse.ts` | Both parsed field by field (`o` on the contract's order-id pattern, `dish` a known dish, `sp` an id); a snapshot's `guests`, a customer's and an order's `guest` tag |
| `shared/lib/kitchen/kitchen-machine.ts` | `guest` → a one-member `Arrival` through `arrive()` (so it queues), a timed dish asks the middle band with no RNG draw, never storms off, scores nothing (no pay, tip, combo, dish count or species tally). `guestGone` walks a guest not yet fed out as nobody's loss. `state.guests` records each guest's stage (`in` → `plated` → `ate`, or `gone`), absent until the first guest so a guest-free service hashes as before |
| `shared/config/balance.config.ts` | `restaurant.guestsMax` (32), `worldCafeKitchen` (`stepMs`, `markMinIntervalMs`, `markRetryMs`, `guestSpecies`) |
| **new** `shared/lib/kitchen/zosma-cafe-kitchen.ts` | Pure: `cafeGuestInputs` (what the kitchen host injects), `cafeGuestMarks` (the next relay move each guest's order is owed), `cafeMarker` (which crew member sends them), `CafeMarkBook` (pacing under the relay's café budget), `crewRoomStep` (following the crew's room) |
| **new** `core/services/restaurant/cafe-kitchen-driver.ts` | `CafeKitchenDriver`: the wiring above for one client, shared by the app and the sync rig |
| **new** `core/services/restaurant/zosma-cafe-kitchen.service.ts` | `ZosmaCafeKitchenService`: `joinCrew()` (after "You'll leave your party"), following the crew's room between services, the café card at the chef's table, and the driver on a 100 ms step |
| `core/services/restaurant/restaurant-session.ts` | `host()` drops a `guest` / `guestGone` the next frame already carries |
| `core/services/restaurant/restaurant-session.service.ts` | `partyKitchen` (the running service is the party's, not Solo's) and `seat()` |
| `core/services/restaurant/restaurant-lobby.service.ts` | `setCafeCard(card, maySit)`: under the card the draft's layout, menu and run are the café's (`DEFAULT_BLUEPRINT_ID`, the café's menu, no run); `startTogether` deals one service; the table's `maySit` reads the crew rule live |
| `shared/lib/multiplayer/seq-table.ts` | `TableHostOptions.maySit`, checked on every `sit` |
| `core/services/party/party-session.service.ts` | `worldPeerSpecies(id)`, the visitor's leader for the guest's sprite |
| `shared/components/dialog/zosma-cafe/zosma-cafe-dialog.component.ts` | Crew members: "Go to the crew's kitchen", or "You're in the crew's kitchen" |
| `shared/components/restaurant-lobby/restaurant-lobby-dialog.component.ts` | Under the café card: "Today's menu is the café's", and the layout, menu and Continue controls read-only (`cardEditable`) |
| `core/scenes/restaurant/restaurant.scene.ts` | Builds `ZosmaCafeKitchenService` beside the café's other services |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | `story.zosma.cafe.kitchen.*`, `story.zosma.cafe.said.kitchenJoined`, `story.restaurant.lobby.cafeCard` (8 keys, all literal) |
| `src/testing/restaurant-sync.harness.ts` | `FakeCafeRelay` (the relay's crew-only, forward-only `orderState`, cancels), `cafeKitchen` (the app's driver on each rig client), `guestInputs`, `widOf` |
| `src/testing/fake-zosma-cafe.ts` | `crewCode` |
| Specs | `restaurant-sync.spec.ts` (3 new cases, below), `kitchen-machine.spec.ts` (6), `kitchen-parse.spec.ts` (2), `kitchen-protocol-surface.spec.ts` (the two kinds pinned), new `zosma-cafe-kitchen.spec.ts` (13), new `zosma-cafe-kitchen.service.spec.ts` (6), new `restaurant-lobby.service.spec.ts` (3), `table-sim.spec.ts` (`maySit`), `zosma-cafe-dialog.component.spec.ts` (2) |

### The sync spec's new cases (all under 20% intent and 10% frame loss)

- **A head-chef handover mid-shift moves neither the sim nor its order
  states.** The head chef is also the lowest id, so the kitchen host. With
  two guests cooking, the café passes to a visitor and the old head chef
  stays in the party as a visitor. One host the whole shift, no
  `hostChanged` in any frame, the same guest records before and after, every
  order injected once and served. Every move after the handover came from a
  cook, and the relay took every move it was sent.
- **A cook leaving mid-shift.** The cook is the kitchen host, and their tab
  closes. The next-lowest hosts on and injects no guest twice (one `guest`
  per order across both hosts' frames). An order placed after the drop is
  served too.
- **An order the relay cancels disappears from the sim.** The moment the
  guest is in the host's sim the order is dropped. Every client ends with it
  `gone`, no customer or ticket for it, one `guestGone` in the frames, and
  nothing marked past `cooking`.

Each ends with every client on the same hash, equal to the replay of the
host's frames, and no desyncs. Two planted faults were caught: a marker that
ignores the crew failed the handover case, and a host that re-injects known
guests failed the handover and cook-leaving cases.

## Behavior (decided)

- **The sim's host stays `electHost()`'s lowest seated id, not the
  longest-seated crew member.** The brief said longest-seated, and doc 75
  §3.3 / §5.2 recommend keeping H1. The brief defers to doc 75, so H1 it is.
  It already meets the brief's goal: the head chef is not an input to the
  election, so a handover never moves the sim. A crew member leaving uses
  the sim's shipped host migration unchanged (§1.5).
- **Order moves come from one crew member the clients agree on, not
  necessarily the sim host.** `cafeMarker` is the lowest-id seated chef
  still present whose party presence `wid` is on the café's crew. The relay
  takes `orderState` from crew only, and doc 75 §2.3 makes the outgoing
  head chef a visitor. If the head chef hosted the sim, marks from the host
  would be refused from the handover on. Their chef finishes the service
  (§3.4), so the sim stays and the marks move.
- **What each stage means to a visitor:** `cooking` once their guest walks
  into the sim, `ready` once their dish is on their table, `served` once
  they have eaten it, or when the service closes while they eat. Moves go
  one step at a time (placed → cooking → ready → served), so the visitor
  always sees all three and every move is one `cafeCanMarkOrder` allows.
- **Paced under the relay's café budget.** The budget is 2 frames a second,
  burst 6, and a frame past it is a strike. So at most one move every
  600 ms (`markMinIntervalMs`), and a move not shown back resends after 3 s.
  A spec holds any 3 consecutive moves to a second or more.
- **An order left `cooking` when a service ends is injected again next
  service.** The relay cannot move an order back to `placed`, a contract gap
  client-cafe-state found. So the host injects any `placed` or `cooking`
  order the current service has not seen. Guests come in during `service`
  only, not `lastOrders`, and only for a dish today's crates cook. A guest
  is refused (a no-op on every client) at a door so full that a customer
  would be turned away, and offered again on a later step.
- **A guest scores nothing**, not even the served count the relaxed assist's
  stars read. That goes further than doc 75's `mult: 0`, because a parse-
  valid `mult` is 1–100 and the serve also moved the combo. The guest is a
  tag on the customer and ticket (`guest`), so `restaurant-balance.spec.ts`
  and the goldens are untouched.
- **The crew's room is followed between services only** (`crewRoomStep`).
  The shipped relay mints a fresh code for each head chef's tenure, so a
  handover changes the crew's code. A client in a running shift stays in its
  room until the shift ends, then follows the new code without asking (the
  player already agreed to cook with this crew). A client no longer on the
  crew leaves the room once its shift ends. A player who leaves the room on
  their own is not followed back.
- **Only a party kitchen in the crew's room takes guests.** A Solo shift in
  the crew's room never does, so two kitchens never cook one order.
- **The café's card** (doc 75 §3.6, S1): the café's own room
  (`DEFAULT_BLUEPRINT_ID`, `open`), the café's menu, one service, no run.
  The palette and assists stay the dealer's. It is set only while the café
  has a cookable menu (3–5 dishes). The chef's table seats only party peers
  whose `wid` is on the crew. Anyone else can watch.

## Left for other tickets

- **The guest's bubble naming the visitor** (`customer-bubbles.ts`, doc 75
  §3.5). The guest is in the state with its order id, and
  `ZosmaCafePromptsService.aliasOf` names a world peer, but the customer
  layer has no café read yet.
- **The e2e journey** (`zosma-party.spec.ts`: one player takes the café, the
  other orders and is served). A fleet job cannot run Playwright.
- **Contract gaps, unchanged:** `orderState` still cannot move an order back
  to `placed`, so an unfed order stays `cooking` between services, as above.

## Verification

- `pnpm run lint`: exit 0, 0 errors, the 143 warnings already on main. It
  was this worktree's first (cold) run, so no cached verdicts.
- `pnpm run typecheck`: all five projects, exit 0.
- `pnpm run i18n:state -- --check`: reconciled.
- `pnpm run test:dir` over `shared/lib/kitchen`, `src/testing/restaurant-sync.spec.ts`,
  the café dialogs, the new service specs and `table-sim.spec.ts`: green.
- `pnpm run test`: exit 0, 1425 files, 25561 tests passed (17 skipped), the
  combat and kitchen goldens included.
- E2E skipped: a fleet job cannot run Playwright.
