# 3D room: daylight from the window, night light from the lamps (#4819)

A sibling ticket of #4819. Doc 79 §11 has the full account and the numbers;
this note is the handoff.

## What shipped

- `home3dWindowLight(shell)` (`home-3d-diorama.ts`): the window's opening,
  the light's direction and where the opening lands on the floor. The shaft,
  the sun patch and the room's key all read it. `home3dKeyFrom` /
  `home3dKeyShadowFrame` aim the key that way indoors; the yard keeps
  `keyPosition`.
- `home-3d-window-caster`: the left wall with its window cut out, plus the
  cross bars, shadow-only (no color, no depth), shown only while the key
  casts a shadow map. On Medium and up the key reaches the floor by the left
  wall only through the window.
- `HOME_3D.lighting.hour` with `home3dWindowHour` / `home3dWindowKeyColour`:
  the key goes from sun through the sunset to moon, falls to 0.7 at dusk
  and 0.35 by night, and the fill falls to 0.88 and 0.85. The shaft and its
  patch follow (`Home3dDiorama.setDaylight(day, sunset)`). The old night rim
  (`lighting.moon`) is gone.
- `Home3dLamps` is untouched. The lamps were already `1 - day` strong
  (point lights on `full`, the floor glow on `light`), and the camp's
  lamps and their spec are as they were.
- Probe: `pinnedTownLight('dusk')` (the town's 19:00 keyframe) for the room,
  plus `PROBE_ROOM_TIMES` and `PROBE_ROOM_EXTRA` in `probe-3d-look.cjs`.

## Behavior (decided)

- **The sun comes in from the lens's side of the window** (`shaft` z went
  from +0.3 to −0.3). With the key from behind the window, the cards (lit
  against the lens by `cardPhase`) and the back wall would have taken none of
  it. The patch moved about 0.25 units toward the back wall.
- **`keyIntensity` 2.2 → 2.5**, so the floor takes the same key light from
  the lower window angle.
- **The painted patch stays at full on every preset**, over the key's real
  light where the shadow map casts. A trial at 0.4 under the map made the
  patch no brighter than the open floor (the key is about a third of the
  floor's light).
- **The night levels** (fill 0.85, moon 0.35) were chosen from captures. A
  first try at 0.68 and 0.3 left the night floor at L 77, darker than the
  camp's night. Now the room falls 29% to 32% from day to night (the camp's
  ground falls 33%).
- `home3dCellLight` no longer exists. Its successor, `home3dFloorLight`, is
  an aoMap that takes down only indirect light, so it cannot fight the window
  and was left alone.

## Verified

- `pnpm run test:dir src/app/features/home/view-3d`: 89 files, 2096 tests passed.
- `pnpm run lint`: 0 errors. `pnpm run typecheck`: passed.
  `pnpm run test`: 1681 files passed.
- Fleet e2e guard: `e2e/tests/home-3d.spec.ts`, 17 passed (4.7 min).
- Bench (SwiftShader, 640×360): Low 41.8 → 41.0 fps (22 draws), Medium
  25.1 → 25.2 fps (25 → 27 draws). Low stays above Auto's 38 fps.
  Medium was under it before as well.
- Room chunk 174,791 B gzip, under the 176,128 B cap.
- Captures: `docs/review/3d-look/window/`, High and Low at day, dusk and
  night (before on the left). The High set is for the PR body.

## Not done

- No Medium or Ultra captures; Medium was benched only. The dome style and
  the yard were not re-captured (the yard's light did not change).
