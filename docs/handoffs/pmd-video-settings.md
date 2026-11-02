# Video settings and tiered 3D models (#3531)

Owner, 2026-11-02: "maybe we can have different textures/resolutions for
mobile so they load things quicker or desktop can have better details if
supported? maybe decent video settings in the game need to be added to
accommodate this." Masters are made at full quality, and the game scales
down.

Every number comes from the camp vertical slice on `pilot/camp-3d-tripo-models`,
`docs/art/camp-3d-tripo-pilot/README.md`, "Vertical slice: technique +
settings". The section existed when this job started (commit 396c3db2), so
the hold in the brief did not apply. The full write-up is doc 67 §9.1.

## What changed

- **The store.** `GraphicsSettingsService` (`core/services/graphics/`) holds
  the mode (Auto, Low, Medium, High, Ultra or Custom), the Custom row, the two
  caps and Auto's verdict. It is kept per device in localStorage
  `pmd:graphics` and never synced. `settings` and `limits` are the signals a
  3D view applies live.
- **The rules** (`shared/lib/graphics/graphics-settings.ts`, three-free):
  - presets, `withGraphicsControl` (the move to Custom) and the stored-row
    readers;
  - Auto's device read (`detectGraphicsDevice`: GPU string, `deviceMemory`,
    user agent, phone-sized screen) and its guess;
  - `GraphicsFrameProbe` (frames 20 to 80), `GraphicsFpsWatchdog` (10 s
    under 45 fps) and `GraphicsFrameCap` (the fps cap).
- **Auto in the view.** `GraphicsAutoRun` is fed the camp view's drawn
  frames. It guesses from the view's own context, probes once, then watches.
  A step down shows a status line with an OK button, once per device.
- **Settings → Video.** `VideoSettingsSectionComponent` sits in the Settings
  dialog after Language. It has the Quality radios, each with one line;
  "Reset to Auto"; and an Advanced disclosure with texture resolution,
  shadows, AO, bloom, foliage density, draw distance, render scale, the
  pixel ratio cap and the fps cap. All of it is native radios, checkboxes,
  `libGameRange` and `libGameBtn`, as the rest of the dialog is. Nothing new
  was needed in ngx-ui. The copy is `story.settings.video.*` (en).
- **Camp3dScene.** Its `quality` option and `setQuality` are gone. It now
  takes `graphics` and `limits`, and adds `setLimits`, `gpuRenderer` and
  `modelStats`. A new `modelTier` swaps every standing model live
  (`Camp3dProps.reloadModels`, then `PmdModelLibrary.releaseUnused`). The
  fps cap gates the RAF loop.
- **Tiered loading.** `shared/lib/graphics/model-tiers.ts` reads the CDN
  manifest `models/manifest.json` (`{ version: 1, models: { id: { tier: bytes } } }`)
  and lists the files to try, from the active tier DOWN, never up.
  `PmdModelLibrary`:
  - fetches a listed file with no HEAD, and HEAD-checks an unlisted one;
  - falls back a tier on a miss;
  - has `setTier`, `releaseUnused` and `stats`;
  - takes prefetched bytes;
  - wires KTX2Loader when given the renderer, with the Basis transcoder at
    `/basis/` (angular.json, ngsw lazy).
- **Prefetch.** While 2D offers the camp in 3D, `ModelPrefetchService` fetches
  the house's, the standing pieces' and the crop beds' files at the preset's
  tier (`camp3dPrefetchModelIds`, in `shared/lib/home/camp-model-ids.ts`).
  It fetches only files the manifest lists, holds at most 12 MB, and asks
  nothing while no tiered model is shipped (all of them today).
- **Pipeline.** `pnpm run models:tiers -- derive <master.glb> <id>`
  (`scripts/derive-model-tiers.ts`):
  - steps: weld, simplify to the tier's triangles, dedup and prune; resize
    to the tier's texture size with its unsharp mask; then KTX2, or
    `--textures webp` at the slice's qualities;
  - writes `manifest.json`, merged onto the staged copy or else the live one;
  - `upload [--live]` runs the asset pipeline's `upload.sh models`, a dry run
    unless `--live`;
  - the tools install into their own prefix, as the script's header says.
- **e2e.** There is no new test and no new boot. The camp walk in
  `home-3d.spec.ts` now opens Settings through the real hub menu, picks High
  and then Low, and asserts that the open camp's library tier goes `desktop`
  → `phone`. It then presses Reset to Auto.

## Behaviour (decided)

- **Tier names stay `phone` / `desktop` / `high`.** The brief said
  "desktop-high". The slice's files, the existing `ModelTier` and
  `modelFilePath` already say `high`, so renaming would only fork the CDN
  paths.
- **KTX2 is the default texture format, and WebP is a flag.** The brief asks
  for KTX2. The slice measured WebP, and its qualities are kept for
  `--textures webp`. KTX2 uses gltf-transform's defaults: ETC1S for colour
  and UASTC for normal maps. I invented no encoder numbers.
- **Shadows have four steps (Off/Low/Medium/High = 0/1024/2048/4096), not
  the brief's three.** The presets use four map sizes, and every preset has
  to be a point the controls can show.
- **Render scale runs 50–150 %, not 50–100 %.** Ultra's row is 1.5. The pixel
  ratio cap (1/1.5/2, default 2 = the slice's `min(dpr, 2)`) and the fps cap
  (30/60/unlimited) are limits BESIDE the preset. Changing a cap never makes
  the quality Custom, since neither is a column of the slice's table.
- **Auto runs both the slice's probe and the brief's watch.** The slice's
  probe is one step at <38 or >58 fps, on frames 20–80 of the first 3D camp.
  The brief's watch is a step down after 10 s under 45 fps, told once. The
  watch sleeps under a 30 fps cap, because that rate is the player's choice.
  The verdict is kept per device. Choosing Auto, or Reset to Auto, forgets
  it.
- **The screen-size input is the app's phone query** (`UI_PHONE_LAYOUT_QUERY`).
  A phone-sized screen guesses as a phone. There is no new threshold.
- **Reset to Auto also resets both caps, and is never disabled.** At Auto it
  still re-measures. A disabled button would also drop keyboard focus.
- **Only the camp reads the new store.** The home, Colosseum and lake views
  keep `ThreeQualitySettingService`. A first visit carries the old pinned
  choice over (`pmd:3d-quality` light → Low, full → High).
- **The pipeline's tools are not workspace dependencies.** sharp is native,
  and only this operator script needs the tools. They are loaded from
  `~/.cache/pmd-model-tools` (`PMD_MODEL_TOOLS`).
- **The e2e is in the full suite, not `@smoke`.** The smoke tier is fixed at
  twelve, and a new one must replace one (owner, 2026-10-22).
- **The pure rules live in `shared/lib/graphics/`**, not `shared/lib/three/`.
  `lakeside-chunk.spec.ts` forbids main-chunk code from importing the lazy
  three lib, even a pure file.
- **The loader chunk budget went 20 → 45 KB gzip** (measured 41,092 B with
  KTX2Loader and its zstd decoder). It is lazy and fetched only for a
  shipped model.

## Not done / owed

- **No model is shipped, so nothing exercises a real tier file yet.** Every
  `MODEL_REGISTRY` row is a placeholder. Shipping one means three things:
  derive its tiers, upload them, and set the row to `status: 'shipped',
  tiered: true` with its credit row.
- **`upload.sh models` is outside this repo** (`~/pokemon-assets/pipeline`).
  It has to accept a `models` staging folder, and I could not check that
  here.
- **The KTX2 encode path is unverified.** The tools and KTX-Software are not
  installed on the fleet box. The WebP path is the slice's own code.
- **The e2e did not run here.** Fleet jobs cannot launch Playwright
  (`config/fleet-e2e-guard.mjs`). The nightly run is its first run.
- **es/ja translations of `story.settings.video.*`** are not written. They
  fall back to English and count as missing in `i18n:state --report`.

## Verification (fleet box, 2026-11-02)

- `pnpm run typecheck`: clean.
- `pnpm exec eslint . --no-cache` (shared exported types changed): clean.
  `eslint-rules` tests: 69 pass.
- `pnpm run test` (ng test, AOT): 1206 files, 21,662 passed and 15
  skipped, 0 failed. **On this box `ng test` never exits after its summary.**
  The same happens at the base commit ec91ac27: a kitchen-only
  `--include` ran green and still hung there. So it is the box, not this
  change. `pnpm run test:dir src` (plain vitest, the same 1206 files) passes
  and exits 0 in 86 s.
- `pnpm run test:dir scripts`: 59 pass, including `derive-model-tiers.spec.ts`.
- `pnpm run i18n:state -- --check` passes after `pnpm run i18n:state` (44
  new en keys recorded).
- The e2e was not run (fleet guard). See "Not done / owed".
