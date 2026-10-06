# Town lighting: soft building shadows, and every door lit at night (2026-10-06)

Owner playtest, hub square at evening: every building had a "weird grey sharp
octagonal shadow", and no light came out of the Dance Stadium.

Captures (before | after) are the `2026-10-06-town-lighting-*.jpg` files next to
this one. They come from `scripts/capture-town-lighting.cjs`, which boots the
e2e build, pins the hour with `window.__pmdLighting.setHour(h)` and frames each
map with `__pmdTestApi.cameraFly`. It is not a Playwright spec. Header of the
script has the commands. The hours are 16:00, 17:30, 19:00, 19:30, 21:00 and
23:00 on the square, 16:00/17:30/19:30/23:00 on the Guild Grounds, and the
Stadium's door close up at 19:30 and 23:00. `…-shadow-closeup.jpg` puts the teal
house and Kangaskhan Storage side by side at 16:00 and 17:30.

## What was wrong

1. **The shadow was drawn on the buildings, not the ground.** Every
   `buildingShadows` trapezoid in `square-lighting.ts` (and the two in
   `guild-grounds-lighting.ts`) sat on the building's own lower wall, across its
   door. `TownLighting` filled that trapezoid, the same trapezoid moved along
   the clock's vector, and a quad for each edge between them. The result was one
   flat 0.28 block of `0x343044`, six to eight sides, over the wall and spilling
   east. The vector is longest at 16:00 (32,12 → 34px) and shrinks to (8,3) at
   19:00 and zero at 21:00. There was no cap. Between 10:00 and 16:00 even a tiny
   vector filled the whole footprint, so the grey sat on each house's door all
   afternoon.
2. **The Dance Stadium is not on the square.** It is the `ClubMarquee` on the
   Guild Grounds' west lawn (station `stadium`, 76,512). The owner's list spans
   both maps: Xatu, Kangaskhan Storage and Kecleon are on the square, and "the
   Pelipper guild building" and "the Voltorb building on the north side" are the
   Guild Grounds' tree house (the post-office entrance) and Voltorb's stone dome.
   The marquee's rig was gated on the windows' `emissiveStrength`, so at 17:30
   it was off (0.08) while the town had already gone dusky. Its doorway was
   painted near-black (`0x0d0722`), so even at night the light came only from the
   cones and a flat ellipse on the grass, and no light came out of the door.
3. **Buildings left dark.** None of these were seeded in the title film's
   `BUILDINGS` list, or they were dropped when it was ported:
   - Xatu's red dome on the square: it had windows but no ground pool.
   - The Kecleon stall on the square: the film gave it a pool, the port dropped it.
   - Voltorb's dome on the Guild Grounds: no openings and no pool. Fully dark.
   - Kecleon's stall on the Guild Grounds: no pool.

## What changed

- **Shadows** (`shared/lib/lighting/soft-shadow.ts`, `lighting-textures.ts`
  `acquireShadowTexture`, `town-lighting.ts`):
  - Each footprint is now ONE image of a baked, feathered texture held in the
    lighting texture cache. It has one canvas per footprint, sized once, and is
    redrawn only when the capped vector moves a whole pixel (about a dozen times
    an afternoon).
  - Each pixel is darkest at the wall and falls to nothing at the tip
    (`falloffPower` 1.2). Two box blurs give the penumbra (`penumbraPx` 3).
  - The footprint itself is cut out after the blur. The building art is never
    greyed, and the contact line stays crisp.
  - The vector is capped at `BALANCE.lighting.shadows.maxLength` (12px × the
    footprint's `height`).
  - Alpha is `sqrt(1 - duskMix) × (1 - night)`: full by day, 0.71 at 17:30, and
    zero from 19:00 on.
  - Opacity is 0.38, up from 0.28. Feathered and faded, 0.28 was invisible.
- **Footprints are each building's own silhouette**, from its widest row down
  to where it meets the ground, traced off `5327.png` / `north-v3.png`. The
  shadow therefore lands on the ground to the east-south-east of the building.
- **Actor shadows** (`projectedShadow`, used only by the plot house today) use
  the same bake. The footprint is the feet's 12×5 ellipse, shared by every actor
  of that size, and it is not cut out because it is drawn below its sprite.
- **Square** (`square-lighting.ts`): there is now one `SQUARE_BUILDINGS` table.
  Each row has a door, openings, a pool, a footprint and the stations it hosts.
  `SQUARE_WINDOW_SEEDS` (same 23 seeds, same order) and `SQUARE_LIGHTING` are
  derived from it. Xatu's dome and the Kecleon stall gained their pools.
- **Guild Grounds** (`guild-grounds-lighting.ts`):
  - Voltorb's dome: its arched door and the two gaps in its stonework are lit
    openings now, and there is a pool on its threshold stone.
  - Kecleon's stall: a pool on its carpet.
  - Both footprints re-traced.
- **Stadium** (`club-marquee.ts`, `guild-grounds.scene.ts`):
  - `clubLightStrength` turns the rig on as the dusk grade starts and reaches
    full at half of it (`BALANCE.lighting.club.fullAtDusk`). At 17:30 it is the
    only lit front in town.
  - The doorway is lit from inside with the bulb's constant warm colour.
  - Two soft warm halos use the shared glow texture: one on the threshold
    (under bodies) and one behind the board.
  - The halos breathe only with the town's `lightModulation`: a few percent, and
    1 under reduced motion. The hue-cycling rig and its WCAG 2.3.1 budget are
    unchanged. The new layers are constant colour, the same rule the threshold
    already followed.
  - `facadeFrame` now goes through `TownLightingService.profile()`. Always-daytime
    and reduced motion reach the café and the marquee, which they did not before.

## Building by building (before → after)

Square:
- **Teal (Chimecho's Assembly):** at 16:00–17:30 a grey octagon covered its
  door and the hedge to its east. Now there is a soft band beside its east wall,
  gone by 19:00. Its windows and pool are unchanged.
- **Green (Persian's bank):** the same octagon, now the same soft band. Windows
  and pool unchanged.
- **Orange NE (Chansey):** the same octagon, now the same soft band. Windows and
  pool unchanged.
- **Kangaskhan Storage:** before, a large grey block across the portal and the
  path east of it. Now there is a soft band at the foot of its east side.
  Windows and its big door are unchanged.
- **Xatu's red dome:** the octagon is gone. At night it now has a pool on its
  doorstep; before, only its arcade and door glowed.
- **Orange SE house:** the octagon is now a soft band. Windows and pool
  unchanged.
- **Kecleon stall:** no shadow before or after (it is an open counter). At night
  its carpet now glows between the brothers; before it was dark.

Guild Grounds:
- **Tree house (guild / post office):** before, a long grey slab (height 2)
  ran along its base and east. Now there is a soft shadow at its east foot.
  Windows and pool unchanged.
- **Voltorb's dome:** before, a grey slab covered its door by day and the dome
  was completely dark at night. Now there is a soft band by day, and at night
  the door and both stone gaps glow, with a pool on the threshold.
- **Kecleon's stall:** before, dark. Now its carpet is lit at night.
- **The Stadium:** before, dark at 17:30, with a black doorway and a flat,
  hard-edged hue ellipse at night. Now it comes up with the dusk grade after 16:00 and is at full by 17:30, with a warm doorway,
  a soft halo on the threshold and a glow behind THE STADIUM board, and the rig
  is unchanged.

## Audit: what is still dark, and why

- **Square:** the gate, the bulletin board, Ampharos's post and the plot
  signpost. They are open-air, listed in `OPEN_AIR_SQUARE_STATIONS`. Ampharos
  carries his own emissive bloom.
- **Guild Grounds:**
  - Blaziken's tutor counter, Sableye's swap counter, and the two counters at
    the top (Nosepass/Kricketune, Shuckle). They are open counters with no roof
    or painted opening.
  - The stump tables.
  - The café, which lights itself by business state (`RestaurantFacade`,
    unchanged).
- **The Landing** (`landing-lighting.ts`): no buildings at all. The art is palms,
  rock, a pier and the sea. Pelipper's post is the camp signpost. Its four
  footprints are palm trunks, which now take the soft bake too, and its pools
  are the sea cradles.
- **Plot maps** (`plot-lighting.ts`): landscapes, as before. The house sheets
  light themselves.

## Guards

- `square-lighting.spec.ts` › "square buildings at night" fails when:
  - a square station is in no building and not listed as open-air;
  - a building's pool is more than 32px from its door, or is missing from the
    profile;
  - a building has no lit openings and no `noOpenings` reason;
  - a footprint does not reach its door;
  - a shadow bake darkens the building it is cast from.
- `town-lighting.spec.ts`:
  - The cap holds at every 5 minutes of the day, for heights 1 and 2.
  - The fade is monotone through the evening and zero once `duskMix` or `night`
    reaches 1.
  - The bake is darkest at the wall, near nothing at the tip, has no hard step
    across the edge, and leaves the footprint clear.
  - The renderer draws no polygons at all.
- `club-marquee.spec.ts`: the club opens before any window; the doorway glow is
  the bulb colour; the halos sit at ground / under-board depth, are dark by day
  and swing under 6% with the shared modulation.
- `guild-grounds-lighting.spec.ts`: Voltorb's dome has an opening and a
  threshold pool; no static pool is near the club or café markers.

## Behaviour (decided)

- **Fade curve.** `sqrt(1 - duskMix)` rather than linear. Linear left the 17:30
  shadow at 0.5 × an already feathered 0.28, which could not be seen at all.
- **The club's hours.** It opens with the dusk grade, earlier than the windows.
  A club lit by day would fight its daytime sign, and the earlier-sitting
  marquee decision was "dark by day, static bulbs".
- **Kecleon's stalls.** Pools only: there is no pane or door in the painting
  to light.

## Verification

- `pnpm run lint`, plus `eslint . --no-cache` (exported types in
  `shared/lib/lighting` changed): clean. `pnpm run typecheck`: clean.
- `pnpm run test`: 10928 passed, 1 failed. The failure is
  `mp-event-log-connectivity.spec.ts` › "carries no URL, address, peer id or
  share code" (`captureDegradation` called twice). It passes on its own, both
  with and without this branch's changes, in a directory-scoped run of
  `src/app/core/services/party` (551/551). It is a full-run interaction in the
  party telemetry (#710), unrelated to lighting.
- Playwright was not run, per the brief.
