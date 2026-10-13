# The base's road sign takes the town lighting (2026-10-13)

Owner, 2026-10-13: "The road sign in the base section in the hub world doesn't
respect night time/evening either with its lighting."

Captures are the `2026-10-13-base-sign-lighting-*.jpg` files next to this one,
**before | after** in each. They come from the e2e build (`debugHooks`), with the
hour pinned by `window.__pmdLighting.setHour(h)` and the frame set by
`__pmdTestApi.cameraFly` at zoom 5. It is the same method as
`scripts/capture-town-lighting.cjs`, on the forest camp a fresh save gets
(sign point 340,344; wares point 148,204) and on the square's west road.

## What changed

- **Base signpost** (`PlotScene.createSignpost`). It was a plain `add.image`
  and was never registered with the lighting, so it drew at full daylight at
  23:00 (`…-base-sign-23.jpg`). It is now registered as `kind: 'surface'`, which
  gives it a dusk twin like the stall pieces beside it. It also draws at 1:1 now.
  Before, it was `setDisplaySize(24, 24)` on a 40² frame, a 0.6 scale that
  NEAREST drew with dropped rows. The art hangs from the frame's top (rows 0–30;
  see the dump below), so the origin is row 28 of 40 (`PLOT_SIGN_FEET_ROW`),
  where the posts meet their painted shadow. That row stands on the map's `sign`
  point, so the bigger sign grows upward from where it stood. The depth is
  unchanged (`DISTRICT_DEPTHS.prop`, the old literal 8).
- **The square's west-road station sign** (`HubWorldScene.decorateStation`,
  60,300). It was an actor, so it took the tint only and read yellow beside the
  fence and stump at night. It is now a surface. The forgotten 0.55 alpha
  carries into the dusk twin (`town-lighting.ts` sets the twin's alpha to
  `sprite.alpha × duskMix`).
- **The square's forgotten-road marker**, the 16px grey `Sign.None` at a road's
  mouth (`hub-world.scene.ts`, `forgottenSignOffsetX`). It had the same problem
  in the same frame and is now a surface too. A surface keeps the sprite's own
  tint as its base, so the grey is still there under the grade.
- Noon is unchanged for both square signs. Crops of the two signs at 12:00 are
  pixel-identical before and after; the only differing pixels in the frame are
  the animated river. At noon the base sign is only larger.

`Sign.None.png` has no lettering. It is wood grain, so the "never pass signs with
readable text" rule in `district-lighting.ts` does not apply. The sheet, `#` =
light wood and `o` = outline/shade:

```
 4 ..........##oooooooooooooooo##..........
 8 .........o###############oo###o.........
16 ........o###########ooo###oo###o........
24 ............o##o########o##o............
28 ...........#oooooo##oooooooo#...........   <- feet row
30 ...............##.....###...............   (last painted row)
```

## Not changed: the Wares Kecleon

The ticket said the stall keeper is not registered. He is.
`PMDAnimationDriver.initSprites` registers every body it builds through
`registerOutdoorPokemon` (the scene's lighting controller already exists, since
it is created before `onDistrictCreate`). The captures show it: bright
yellow-green at noon, dark green at 23:00, graded like the player
(`…-base-wares-12.jpg` / `…-base-wares-23.jpg`). A second `registerLightingArt`
on his sprite would throw `Lighting target already registered`, so nothing was
added.

## Tests

- `plot-lighting.spec.ts`: "grades the road sign as a surface, unscaled,
  standing on its posts". Without this change it fails twice: there is no
  registration, and the display size is 24×24.
- lint, typecheck and the full `pnpm run test` suite are green (825 files,
  12,308 tests).

## Left alone

- The forgotten-road marker still draws `Sign.None` at `setDisplaySize(16, 16)`,
  which is a 0.4 scale, also non-integer. Making it 1:1 would make it a 40px
  sign, which is a size decision for a separate ticket rather than a lighting
  fix.
- The plot signpost keeps its flat prop depth, so the walker still draws over
  it from the north, as before. Y-sorting it is a separate change.
