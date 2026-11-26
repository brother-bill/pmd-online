# Spinda's café: a shorter day, light that follows it, kitchen movement without the diagonal lag

Owner request 2026-11-26. Code: `src/app/features/restaurant`, plus
`BALANCE.restaurant` and one optional field on the shared `LightMapLayer`.

## 1. The day is 30 s shorter

The day timer is the machine's service clock: `DayDef.serviceSeconds`, or
the blueprint's `service.seconds` when a day has none. A day ends when the
clock runs out and the room is empty.

| day | before (s) | after (s) |
|---|---|---|
| 1 | 210 | 180 |
| 2 | 210 | 180 |
| 3–9 | 240 (blueprint) | 210 (blueprint) |
| 10 | 270 | 240 |
| one-day service (lobby quick start, Zosma café) | 240 | 210 |
| Spinda's tutorial shift | 60 | 60 (unchanged) |

Scaled because takings scale with how long the doors are open:

- Every blueprint's `stars` and `starDishes` ladder × 6/7 (doors open 180 s
  of 210 instead of 210 of 240), rounded to 5 Poké / whole dishes. The Diner
  and the Open Kitchen go from 300/700/1200 to 255/600/1030, and their dishes
  from 6/12/18 to 5/10/15.
- Days 1 and 2 lose 5/6 of their doors-open time, not 6/7, so `payScale` goes
  0.6 → 0.58 and 0.85 → 0.83. Day 10 keeps its ladder, which leaves it 2%
  easier. That is accepted.
- The mid-day modifiers still fit: day 6's rush at 90 s for 60 s, day 8's
  restock at 120 s, and day 10's rush and restock at 150 s all land before
  last orders.
- No dish cooking time changed.

`kitchen-day-one.spec.ts` (a solo crew bot clears day 1 on every layout)
passes unchanged. Both kitchen goldens were re-pinned, with their reasons
written above the pins. The four-chef Diner is still 3★ (1055 ≥ 1030), and
every day of the run golden is still 2★.

## 2. Light that follows the day

`scenes/room/cafe-daylight.ts`. The day's progress (0 at the doors opening,
1 at the clock's end) maps onto the town's lighting minutes:

| progress | town minute | phase |
|---|---|---|
| 0 | 420 | morning |
| 0.2 | 600 | day |
| 0.55 | 960 | evening |
| 0.8 | 1140 | dusk |
| 1 | 1260 | night |

The map is linear between these points and is read through `lightingAtMinute`,
the frame the square and the camps use. The night is a `LightMapLayer`
(the square v5 model). Its ambient is `lightMapAmbient`, taken 60% of the way
back to white indoors, so the darkest luma is about 0.72. The two brass
sconces are lamps on `LampSchedule` with the lamps' own tuning, so they come
on one after the other in the evening. Each stove glows warm.

- Readability: the map draws at `DISTRICT_DEPTHS.above + 0.5`. That is above
  the room and every body, and under the planning overlay, the FX, the
  station rings, doneness arcs, chips and prompts, and the patience meters
  and bubbles. The HUD and tickets are DOM. The station tags are the light
  text the map does cover, and they keep 7:1 or better against their stroke
  in the darkest frame. `cafe-daylight.spec.ts` pins the contrast and the
  depth order.
- Settings: "Always daytime" keeps the day. Reduced motion holds the lamps
  steady and snaps a jump in the hour. There is no 2D low-spec setting.
  The map redraws only when its ambient or a lamp's level changes, and a
  renderer that cannot make a render texture falls back to the layer's
  `flat` mode.
- The lobby has no service, so the room stays as it is by day (the light
  map is hidden).
- `__pmdTestApi.restaurantLight(progress | null | 'follow')` reads the light,
  or pins it for a still.
- Stills: `docs/handoffs/cafe-day-light/cafe-light-{morning,day,evening,night}.png`,
  taken on day 1 of a Solo run by the café e2e (`PMD_E2E_STILLS_DIR=<dir>`
  writes them).

## 3. Kitchen movement

Before: `releaseDiagonal` held the MOVE diagonal for 120 ms whenever one key
of a diagonal went up. That made every turn out of a diagonal (and every
"nudge up while walking right") walk on for 120 ms.

Now:

- The move is the keys, sent the frame it is read. Nothing waits for a second
  key.
- Only the facing forgives a release. `steerFacing` keeps facing the diagonal
  for `diagonalFacingWindowMs` (70) after one half goes up, timed on the key
  events' own timestamps (Phaser's `Key.timeDown`/`timeUp`), so the frame rate
  does not change the verdict.
- The facing rides on the wire as the optional `mv.f`. A stop carries it too:
  `mv` is superseded, so a turn and the stop right after it can share a tick.
- The stick snaps to 8 ways with 12° of hysteresis (`stickDirFor`).
- `facingTarget` already reads the machine's `face`, which is now the stored
  facing.

Measured by the café e2e with real keys (CDP key events) and a virtual pad
behind `navigator.getGamepads`, headless Chromium with software GL at about
30 fps:

| | before | after |
|---|---|---|
| keydown → chef drawn moving | 2–4 frames (64–111 ms) | 2–3 frames (30–112 ms) |
| stick push → moving | 2 frames | 2–3 frames |
| let go of one key of a diagonal → turn | 5–11 frames (181–315 ms) | 1–3 frames (9–177 ms) |
| keyups 32 / 32 ms apart | diagonal kept | diagonal kept |
| keyups 56–73 ms apart | (64 / 62: kept) | kept |
| keyups 75–96 ms apart (asked 30 / 60) | — | follows the held key |
| keyups 121–124 ms apart | (140 / 153: diagonal kept, frame-quantized) | follows the held key |
| stick back to center via 108° for 10 frames | flicked to the cardinal | diagonal kept |
| stick spring return (3 frames) | diagonal kept | diagonal kept |

The keyup gaps are the ones the browser stamped, not the ones asked for.
Over CDP on a busy box an asked 30 ms can land as 32 or as 76 ms. The spec
therefore asserts against the measured gap, and skips a gap within 10 ms of
the window. Keydown to motion is bounded by the machine's 50 ms tick and is
unchanged. No input-side wait existed there.

## Behavior (decided)

- Shortened every day and the one-day services by the same 30 s, and scaled
  the star ladders rather than the arrival curve, so a day keeps its feel.
- The facing window is 70 ms, inside the 50–100 band, because it is judged on
  event timestamps: 30 and 60 ms apart keep the diagonal, 120 ms does not.
- `mv.f` is a wire addition. An older peer ignores it and falls back to
  facing `d`, then resyncs on the hash. Mixed-version parties are already
  unsupported across a deploy.
- Indoor share is 60%: the night reads clearly as night, and the sprites and
  tags stay readable.

## Checks run

`pnpm run lint`, `pnpm run typecheck`, `pnpm run test:dir
src/app/features/restaurant` (85 files, 1138 tests),
`test:dir src/app/shared/lib/lighting src/app/features/town/scenes/zone`
(the shared `LightMapLayer` change), the café e2e
`e2e/tests/restaurant.spec.ts`, and `pnpm run lint:spelling`.
`eslint --no-cache` was not run. The shared type changes are additive
optional fields.
