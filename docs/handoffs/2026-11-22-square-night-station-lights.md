# pmd-online: the square at night lights its stations (owner playtest 2026-11-22)

Owner: "The kecleon shop is not lit up in any way which makes them feel
unwelcoming. either a lamp post or some other more elegant lighting system for
their shop would be nice. chansey also misses lights on their door which would
be nice." This lights both, audits every other station, and fixes what the audit
found. It also makes every pool fade in with the dusk and out with the dawn, and
gives dawn a mood of its own.

It all goes through v5's light map, the square every player gets. That means
`SquareV5Night`, `LampLightLayer`'s schedule and `SquareGuildLight`. Nothing new
draws darkness.

## Screenshots

These are offline renders, not in-game captures, because a fleet job cannot run
a browser. They use the live CDN art (`square-v5.json`, `base.png`, the objects,
the windows and the lamp sheet). They use the game's own light-map math with the
committed numbers. Pokémon sprites are not drawn. Each strip shows day 12:00,
dusk 18:30, night 00:00, dawn 05:45 and night before this change.

- Kecleon shop: `2026-11-22-square-night-kecleon.png`
- Chansey's door: `2026-11-22-square-night-chansey.png`

## The audit (live contract, full night, keeper's body)

| Station | Before | After | What lights it |
|---|---|---|---|
| shop, tmshop (Kecleon) | 0.31 (bare ambient) | 0.71 | two lanterns on the stall's fence posts, over the counter's ends, plus a spill on the path in front |
| team (Chansey) | 0.48 | 0.74 | a sconce each side of the door, plus a doorstep spill |
| bank (Persian), party | 0.48, 0.39 | 0.74, 0.72 | the same door sconces and spill, because it is the same door at the same dark |
| appraisal (Xatu) | 0.46 | 0.73 | two lanterns on the dome counter's fence posts, a spill, and the lantern the dome already paints (it was dark all night) |
| wareshop (Sudowoodo) | 0.31 | 0.67 | a lantern under the awning on its left post, plus a spill on the road |
| board | 0.31 | 0.54 | a lantern off the board's right post |
| guild (Ampharos) | 0.31 | 0.76 | Ampharos's tail as a light in the map. The shipped square drew it as an emissive bloom, which v5's light map does not draw |
| visitor | 0.31 | 0.53 | the two north plaza lamps reach 80 px instead of 54 (`SQUARE_V5_LAMP_REACH`) |
| storage | 0.58 | 0.58 | already lit by the storage's mouth |
| gate, plot | — | — | no keeper: the gate posts' lamps light the road, and the plot sign is drawn over the map |

Luma is relative to the day art; the night ambient is 0.31.
`square-v5-station-lights.spec.ts` holds the table. Every keeper must be at 0.5
or more, and Kecleon and Chansey at 0.7 or more. The spec lights the live
contract's night from a snapshot (`src/testing/square-v5-night.fixture.ts`).

## What changed

| File | Change |
|---|---|
| **new** `features/town/scenes/hub-world/square-v5-station-lights.ts` | The lantern table, the spills, the lamp reach rows, the flame, depth and light helpers, and `v5GuildGlowLight`. Each row names the contract object it hangs on and holds only while that object is where the row expects it |
| `features/town/scenes/hub-world/hub-world.scene.ts` | `hangSquareV5Lanterns`: each cut is a frame added to the texture that holds the lamp sheet (the atlas or the sheet), so one batched sprite per lantern. Lanterns are scheduled after the contract's lamps, and spills and the guild glow go to `SquareV5Night` |
| `features/town/scenes/hub-world/square-v5-night.ts` | Lays the lanterns, spills, guild glow and lamp reach into the map, at each light's level times `nightLightPresence`. Lit panes show at `nightGlowPresence`. The report gains `lanterns`, `presence` and `guildGlow` |
| `features/town/scenes/hub-world/square-lighting.ts` | `SquareGuildLight.light()` |
| `shared/lib/lighting/light-map.ts` | `nightLightPresence`, `nightGlowPresence`, `presentLights`, and `lightMapKey` keys a light's position when it has one (so a carried light redraws) |
| `shared/lib/lighting/lamp-light-layer.ts` | Optional `presence()` that scales the drawn glows (the schedule's levels are untouched) |
| `shared/config/balance.config.ts` | `lightMap.presence`, `lanternColour` / `lanternStrength`, `spillColour` / `spillStrength`, `guildGlow`; the dawn keyframe's tint |
| `i18n/translation-state.json` | Separate commit: the Sudowoodo Wares heading's 23 keys (e3c9d3506) were never recorded, so `i18n-keys.spec.ts` was red on main |

## Behavior (decided)

- **Lanterns, not lamp posts, and no new art.** Every hung lantern is the square's
  own lantern, cut off the shipped lamp post sheet
  (`objects/lamp-w-hedge-s-208-393.png`, which the Guild Grounds' lamps use too).
  `bracket` is the arm plus the lantern, hung from a post's side. `sconce` is the
  hook plus the lantern, flat on a wall. The dome's lantern is already painted, so
  it is only lit. The lantern art's flame is painted lit, so by day the lanterns
  look like the street lamps do (lit glass, no glow).
- **Kecleon's lanterns hang from the stall's side fences, over the counter's two
  ends**, either side of the brothers. That is the "lanterns on the stall's own
  posts" option. The stall has no awning to hang them from.
- **Chansey's door has one sconce on each side**, flush with the arch's outline.
  Persian's and the party post's doors get the same pair, because the audit
  found them in the same dark and the brief says to light the stations players
  use.
- **Spills are as bright as their brightest lantern**, wider and fainter (0.62),
  in the windows' warm color, so the counter a player walks up to is lit.
- **Fade with the sky.** Every pool in the map is laid on at its level times
  `nightLightPresence(dusk)`: 0 below dusk 0.3, 1 from 0.95, a smoothstep between.
  The first lamps (dusk 0.45) catch at 14% of their pool, and the pools thin out
  at dawn before the lamps go out. A flame's own glow and a lit pane show at 45%
  or more in any twilight. Reduced motion changes none of this, since it is
  light, not motion.
- **Dawn is the blue hour.** The dawn keyframe (05:00) was night's own tint
  (`0x8588b8`), so dawn read as night with the lights going out. It is now
  `0x8a98c8`, a touch lighter and cooler, so the small hours pale toward it and
  dawn rises cool into the (still cool) morning while dusk falls warm through
  violet. The keyframe count and minutes are unchanged, so the hub clock, the
  café and the camp read the same rows. This applies to every outdoor map,
  because the town has one sky.
- **Ampharos's glow follows him** through `SquareGuildLight` (keeper or a staged
  story Ampharos). The light map redraws when he moves, on its usual 100 ms
  flicker throttle.
- **Cost:** 12 small sprites and 20 more stamps per map redraw (13 lanterns, 6 spills, the guild glow). The map
  redraws only when a level, radius or position moves, as before.
- The shipped-square fallback and v4 are unchanged (the legacy table already
  pools Kecleon's carpet and each door).

## Art the operator may want (optional, nothing is a placeholder)

None is required. If a lantern made for the stall is wanted later: a
`kecleon-stall-lantern-pair.png` (two short wooden poles at the counter's ends,
each about 6x22 px, with the square's lantern hung from the top, lit glass) and
a `door-sconce.png` (an 8x12 wall lantern on a flat iron plate, lit glass, both
facings). Both would match the square's palette and replace the cuts.

## Verification

- `pnpm run lint`: exit 0 (143 warnings, all pre-existing).
- `pnpm run typecheck`: exit 0.
- `pnpm run test:dir src`: 1591 files. Before the i18n state commit, 1 failed
  (`i18n-keys.spec.ts`, already red on main) and 27,310 passed. After it,
  `i18n-keys.spec.ts` passes 28/28.
- Repair pass (after the runner refused to publish on `pnpm run typecheck`,
  exit 2): rebased onto `origin/main`. The i18n state commit dropped as already
  upstream. The spec cast a partial contract to `SquareV5Contract`
  (TS2352), so `v5LampLights` and `v5WindowLights` now take only the fields
  they read (`Pick<SquareV5Contract, 'lamps'>` / `'windows'`) and the cast is
  gone. After it: `pnpm run typecheck` exit 0, `pnpm run lint` exit 0,
  `eslint . --no-cache --quiet` exit 0 (with a 6 GiB heap; the default one ran
  out). `test:dir` over lighting, the hub world, `shared/config` and the i18n
  keys: 2530 passed, 2 failed, both in `ui-colours.config.spec.ts`. They come
  from main's #1709: `zosma-row.component.ts` spells `--pmd-info` and
  `--pmd-warn` hex values. That is not this job's code.
- Not run: `pnpm run test` (the Angular AOT suite) and the e2e suite (a fleet job
  cannot run Playwright). `e2e/tests/square-v5.spec.ts`'s night test runs on a
  fixture with none of the anchor objects, so it hangs no lanterns, and at 22:00
  the presence is 1.
- **The operator checks on screen at 2560x1440 and 390x844**, in the square at
  dusk, night and dawn (`__pmdLighting.setHour`): the Kecleon stall, the three
  counter doors, Xatu's counter, Sudowoodo's stall, the board and Ampharos.
  `__pmdTestApi.squareV5().night.lanterns` lists each lantern and its level.
