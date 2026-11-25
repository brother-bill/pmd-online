# pmd-online: the Zosma café's client state (#4189, doc 75 §6.1)

client-cafe-state, the first client ticket of doc 75. The café's world state
on the client, and a typed sender for each client op. **No UI** (that is
client-cafe-ui), and nothing is switched on: `BALANCE.worldCafe` is `false`.

## What changed

| File | Change |
|---|---|
| `shared/lib/multiplayer/world-room.ts` | `cafe` signal and `onCafe`: the latest `t: 'cafe'` server frame, kept only while standing in `CAFE_ROOM` with the flag on. Forgotten on a room change and on close, kept across a reconnect (the relay sends a fresh one on re-entry). `sendCafe(frame)`: flag, welcomed, in `CAFE_ROOM` and parsed by `WorldCafeClientFrameSchema`, else false |
| `core/services/party/party-session.service.ts` | `worldCafe` signal, `onWorldCafe` listener and `sendWorldCafe(frame)`, dropped with the world room. A party-only session has no café |
| **new** `shared/lib/kitchen/zosma-cafe.ts` | Pure reads: role (visitor, cook, head chef), waitlist place, offer deadline, menu (recipe ids only; a menu longer than a service's reads as none, §5.1), my order, `can*` for each op, `cafeSettingsProblem`, and `cafeServedEvents` (each order that turns served, once) |
| **new** `core/services/restaurant/zosma-cafe.service.ts` | `ZosmaCafeService`: those reads as signals, plus `crewCode` and `idlePromptUntil`. One sender per op, each gated on the café's rule and then the contract. The `active` heartbeat, and `onServed` |
| `shared/config/balance.config.ts` | `worldCafe: false` |
| `src/testing/fake-world-socket.ts` | `fakeCafeState()` |
| Specs | `world-room.spec.ts` (8 café cases), `party-session-world.spec.ts` (forward, party-only), `world-contract.spec.ts` (5 café pins), new `zosma-cafe.spec.ts` (18) and `zosma-cafe.service.spec.ts` (14) |
| `docs/design/75-zosma-cafe.md` | Three "canceled" became "canceled" (the lint's spelling check failed on main) |

## Behavior (decided)

- **The contract that shipped is what the client follows, not doc 75's §2.8
  sketch.** `libs/pmd-shared/pmd-contracts/src/world.ts` (#1629) sends the WHOLE café
  state in every frame (no `d` deltas). Its ops are `volunteer`, `withdraw`,
  `accept`, `decline`, `active`, `settings`, `crew {request|leave|accept|remove}`,
  `order`, `cancel`, `orderState`, `report`. Its numbers are `CAFE_LIMITS` and
  `CAFE_TIMING_MS`, not `WORLD_CAFE`. So there is no reducer: the latest
  frame is the café, and `cafeServedEvents` compares two frames.
- **The heartbeat's pace comes from the contract, `CAFE_TIMING_MS.activityMinInterval`.**
  There is no `BALANCE.cafeActivityMinIntervalMs`, because a number the relay
  enforces has one home. `active` goes out on `keydown` or `pointerdown` on
  `window` (capture, passive), only as head chef, at most once per interval,
  and never on a timer. `stillCooking()` answers the idle prompt at once. A
  pad press reaches the heartbeat through `noteActivity()`: Phaser's pad
  input is `gamepad-poll`, which client-cafe-ui should call it from.
- **The flag gates receiving too.** With `worldCafe` off, a café frame that
  arrives anyway is dropped, so no café UI could appear against a relay the
  client is not allowed to talk to.
- **A settings name must be non-empty.** `CafeNameSchema` is `min(1)`, so the
  "default name" (`checkCafeName` → `''`) cannot be sent. The UI has to send a
  name, for example the theme's translated default.
- **Served events need a previous frame.** A fresh entry into the room fires
  nothing, because a snapshot shows history, not news. An order that is
  served and dropped between two frames is never seen, so the relay must keep
  a served order listed for at least one frame.

## Left for other tickets (doc 75 §6.1 rows not done here)

- Applying the head chef's preset on taking the role, and
  `restaurant-records.ts`'s `zosmaMenu` / `zosmaTheme`. Both belong with the
  settings UI that edits them (client-cafe-ui).
- `joinParty(crewCode)` after the "You'll leave your party" confirm, and
  leaving the crew party. That flow is a dialog. `crewCode` is exposed for it.
- `__pmdTestApi.cafeState()`. Only an e2e needs it, and that e2e is
  client-cafe-ui's.
- Crew-member eligibility (the Charter row and Spinda's tutorial) is a
  button's visibility, so it is the UI's.

## Contract gaps found (for the contract or relay ticket)

- **The server frame has no `asks` list.** A head chef cannot see who asked
  to cook, though `crew accept` takes a `peer`. Doc 75 §2.8 had `asks`.
- **`orderState` cannot move an order back to `placed`.** Doc 75 §2.5
  decided that the crew may put a `cooking` order back.
- **`CAFE_LIMITS.menuMax` is 6, while a service's menu is 3 to 5** (§5.1). The
  client holds to `BALANCE.restaurantLobby` and reads a longer menu as none.
- The contract comment says `nameMaxChars` counts UTF-16 units, but zod 4's
  `max` counts code points, the same as `checkCafeName`, so the two agree.
  The comment is wrong; the behavior is fine.

## Verification

- `pnpm run typecheck`: all five projects, exit 0.
- `pnpm run lint` (eslint cache wiped first, so a cold, uncached run): 0
  errors, the 143 warnings already there. Spelling passes after the doc 75
  fix, and the rule tests pass (111). A bare `pnpm exec eslint .` runs out of
  heap at 2 GiB and at 4 GiB on this box. The lint script's 6 GiB is what it
  needs.
- `pnpm run test`: exit 0, 1410 test files passed.
- E2E skipped: a fleet job cannot run Playwright.
