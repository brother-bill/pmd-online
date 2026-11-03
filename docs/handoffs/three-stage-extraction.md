# ThreeStage and PmdActorBillboards, extracted from Home3dScene (#3303 step 1)

This is a child of #3303 (the base camp 3D pilot). It is a refactor and
changes no behaviour.

## What changed

- **`ThreeStage`** (`src/app/shared/lib/three/three-stage.ts`) now owns the
  renderer lifecycle that `Home3dScene` used to carry:
  - the `WebGLRenderer`, behind a protected `createRenderer()` seam
    (`createStageRenderer`: antialias off, alpha off, sRGB output);
  - the RAF loop. dt is clamped to 0.1 s, the next frame is asked for only
    after this one drew, and a throw goes to `onFrameError` and stops the loop;
  - `bench(ms)` → `ThreeStageBench` (`{frames, fps, bufferPx, drawCalls}`).
    Several windows can be open at once, and dispose settles each with null;
  - `resize(deviceW, deviceH, dpr)`. The caller passes the density caps
    (`maxDevicePixelRatio: Record<Q, number>`), and `setQuality` re-sizes at
    the new cap;
  - the `webglcontextlost` listener (preventDefault, then the callback),
    `frameCount()`, and `dispose()` (`renderer.dispose`,
    `renderLists.dispose`, `forceContextLoss`, `scene.clear`);
  - the free-the-GPU-on-throw path in its own constructor.
- **`Home3dScene` composes it.** Every public method keeps its signature.
  `bench` now returns `ThreeStageBench`, which has the same shape as the
  old `Home3dBench`; that type had no importers and is gone. Its
  `createRenderer` seam is still there, and the headless specs still
  override it. The stage takes it as the `createRenderer` option.
- **`PmdActorBillboards`** (`src/app/shared/lib/three/pmd-actor-billboards.ts`)
  replaces `Home3dActorBillboards`, moved out of `home-3d-scene.ts`. It is
  generic over `A extends PmdBillboardActor` (`id`, `species`, `variant`),
  and the keyed loads, `retryMs` (default `HOME_3D.actorRetryMs`),
  attach-once and dispose behave as before. The home and the camp both
  use it.

## Behaviour (decided)

- **Camp's import changed.** `features/camp-3d/camp-3d-scene.ts` imported
  `Home3dActorBillboards` from the home scene. The brief's `touches` did not
  list camp-3d, but the class moved, so the import is now `PmdActorBillboards`
  (one import line, plus two comments). The alternative was a re-export
  alias in `home-3d-scene.ts`, and I chose not to leave that behind.
- **The context listener is added inside the stage's constructor.** If the
  home's own build throws after that, `stage.dispose()` takes the listener
  off again. The constructor-throw spec in `home-3d-scene.spec.ts` asserted
  that no listener was ever added. It now asserts that every listener
  added was removed, which is the same outcome from outside.
- **Two specs read the private `scene`.** `home-3d-scene.spec.ts`'s
  billboard-mesh test and `home-3d-lot.spec.ts`'s `named()` now read
  `stage.scene`.
- **The billboard specs moved.** The `Home3dActorBillboards` describe
  blocks moved from `home-3d-scene.spec.ts` to `pmd-actor-billboards.spec.ts`,
  with generic actors. That file adds coverage for a coat or species
  change, attach-once over the view's own actor type, a sync after
  dispose, and the default retry delay.
- **Disposal order.** `Home3dScene.dispose` frees the room, cursor,
  sprites and textures, and then calls `stage.dispose()` (RAF, benches,
  listener, renderer). Before, the RAF cancel and the bench settles came
  first. All of it runs synchronously, so nothing can observe the
  difference.

## Docs

The app `CLAUDE.md` helper list ("There is no `ThreeStage`" is now the
`ThreeStage` entry), doc 67 §3.1, its B3D table row and §13 item 1, and the
design README row.

## Follow-ups (out of scope here)

- Move `Camp3dScene` onto `ThreeStage`. It needs an antialias-on renderer
  (an option on the stage), its own shadow map and tone mapping set up after
  construction, `post.setSize` in resize, and `peakHeapBytes` in its bench
  (a per-frame bench hook, or a wider bench result).
- Move `LakesideScene` (`features/fishing-3d`) onto `ThreeStage`.

## Verification

- `pnpm run test:dir` over `src/app/shared/lib/three`, `features/home-3d`,
  `features/camp-3d` and `features/fishing-3d`: 61 files, 711 tests, all
  green. That includes the draw-call budget, the unchanged bench specs,
  `home-3d-chunk.spec.ts` (under 155 KB gzip) and `lakeside-chunk.spec.ts`.
- `pnpm run lint`, `pnpm exec eslint . --no-cache` (with a 6 GiB heap,
  which the script itself uses; a bare run ran out of memory) and
  `pnpm run typecheck`: clean.
- Full `pnpm run test`: 1203 files, 21,623 passed and 15 skipped, none failed. The `ng test` process went on running for 8+ minutes after it printed the result, with two idle esbuild children, and was killed. No exit code was recorded.
