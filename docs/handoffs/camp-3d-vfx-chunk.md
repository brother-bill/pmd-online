# Camp 3D effects chunk: the fire's particles behind a lazy import

This makes room in the camp chunk for #4858's water, fire, smoke and chimney
work. Nothing looks different.

## What changed

- **`view-3d/camp/camp-3d-vfx.ts`** (new lazy entry, moved from
  `camp-3d-fire.ts` with git's rename): the flame, ember and smoke
  `THREE.Points`, their shaders, `FIRE_COLOURS` and `campFireParticles(seed,
  clock)`. The scene asks for it through `Camp3dScene.loadVfx()`, a
  protected method like `loadWildFlowers`. Specs stub it, and the scene spec
  hands in the module itself, so no lazy load is left in flight.
- **`view-3d/camp/camp-3d-fire-host.ts`** (new, stays in the camp chunk):
  `CampFire`, which holds the `PointLight`, the glow sprite, the flicker and
  the time-of-day factor; `campFireAlive`; the `CampFireParticles` /
  `CampFireVfxChunk` interfaces; and `CampLazyFireVfx`, the one-shot loader
  (the `CampLazyWildFlowers` pattern). The fire owns the particles' time
  and point-size uniforms and hands them over in `addParticles(chunk)`.
- **`Camp3dProps`** takes a `vfx` loader option and asks for the chunk the
  first time a setting lights a fire that is standing (from
  `applyFireGraphics`, or a fire built under a lit setting). When the chunk
  lands, every standing and pending fire is dressed. A fire built after that
  is dressed at once. Without a loader, fires burn with light and glow
  only. Ready handles: `props.fireVfxSettled()` and `scene.vfxSettled()`.
- **`camp-3d-lights.ts`** imports `campFireAlive` from the host, so the
  dev-tools model viewer no longer pulls in the fire's shaders.
- **`config/camp-3d-vfx.config.ts`** (`CAMP_3D_VFX`): `fire` moved out of
  `CAMP_3D` unchanged, plus `drawBudget` (Full: 3 main, 0 shadow, 0 AO;
  Light: none). The scene spec holds it exactly, on top of
  `CAMP_3D.drawBudget`, counting the fire's points. Every
  `CAMP_3D.fire` reader now reads `CAMP_3D_VFX.fire`.
- **Chunk budget**: 177,818 B gzip, down from 178,569 B on this checkout's
  `main` (−751 B). That is still the 175 KB step, so `maxGzipBytes` stays
  `175 * 1024`, with a new history line. `main` had grown from the brief's
  176,889 B through #4870 and #4824. `camp-3d-chunk.spec.ts` now asserts
  that `camp-3d-vfx.ts` is not an input, that the particle shader words
  (`uSpread`, `uRise`, `vLife`) are not in the output, that those words are
  in `camp-3d-vfx.ts` (so the check cannot pass vacuously), and that the
  host is in the chunk.

## Behavior (decided)

- Light and glow show at once, and the particles appear when the chunk
  lands, as the wild flowers do. Low and the software row never fetch it. A
  camp with no fire never fetches it either.
- When the chunk lands it adds no light, so no lit program is rebuilt. The
  scene spec checks this: a lit material's `version` and the point-light
  count are the same before and after.
- A chunk that fails to load is asked for again by the next setting that
  lights a fire.

## Verification

- `pnpm run lint`: green (cold cache).
- `pnpm run test:dir src/app/features/home/view-3d/camp`: 43 files, 1,030
  tests green. `pnpm run test:dir src/app/features/home/config`: 5 files,
  63 tests green.
- `pnpm run test:dir src` (the whole unit suite under vitest JIT): 1,659
  files, 29,507 tests green.
- **`pnpm run typecheck`, `pnpm run test` (`ng test`) and the e2e build all
  fail, and none of it comes from this change.** They fail with TS2345 in
  `registry.service.ts`, `brobot-transfer.service.ts`,
  `minecraft-transfer.service.ts` and `pmd-route.spec.ts`. The superproject
  checkout (`f35f3dbe0`, #1782) includes #1781, which makes a route's
  declared `Idempotency-Key` header part of `callRoute`'s required input.
  pmd-online's `origin/main` (`689f0be30`, this branch's base) still passes
  the headers as a separate fourth argument. Run directly, the
  `tsconfig.spec.json` and `tsconfig.editor.json` projects report only those
  files, and the e2e and scripts projects pass.
- **e2e `tests/camp-3d-default.spec.ts`: NOT RUN.**
  `node ../../scripts/fleet-e2e-bundle.mjs pmd-online` fails in
  `pnpm run e2e:build` on the same TS2345 errors, so there was no bundle to
  serve.

## Follow-up proposed

- Move the six `{ headers }` fourth arguments into each `callRoute` input
  (`headers: { 'Idempotency-Key': ... }`), and fix `pmd-route.spec.ts` the
  same way. That brings pmd-online back in line with #1781. After it lands,
  re-run `pnpm run test` and `camp-3d-default.spec.ts` on this branch.
