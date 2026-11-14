# 47 — Phaser 4: what upgrading would cost, and whether to

_Provenance: **written by a fleet job as a proposal**, not by the owner —
architect job #1244 (epic 29, ticket #768), 2026-09-24, from the owner's ask
the same day ("launch an investigative epic for upgrading the Phaser 3 engine
to Phaser 4 for the pmd-online game. It supposedly makes debugging easier in
the long run"). **Investigation only: nothing under `src/` changes in main.**
The measurement branch in §4 was local and is not published (owner's call,
2026-09-24); this document is its record. The calls that are the owner's are
in §10 with a recommendation each; a recommendation is not an approval._

_Status (2026-09-28): **the upgrade shipped on 2026-09-25** — main runs
`phaser: 4.2.1` (exact pin, `package.json`). The provenance above describes
this document as first written and is kept as history; what landed is §14.
P4-0 merged 2026-09-24 (`fb468162`, PR #374; the rule is
`eslint-rules/no-global-phaser.mjs`), P4-1 on 2026-09-25 (`9842fb4d`),
P4-2…P4-6 together on 2026-09-25 (`65dc2174` … `40ebb281`, PR #380, fleet
job #1313), P4-7 on 2026-09-27 (`b2d99113`, PR #442)._

All code references were read on pmd-online main @ `f95f664c` (2026-09-24;
singularity @ `ee1533f5`). Phaser references are to tag
[`v4.2.1`](https://github.com/phaserjs/phaser/tree/v4.2.1) unless marked
**v3** (= the installed `node_modules/phaser` 3.90.0).

Links: [doc 44](../../design/44-fishing-3d.md) (the three.js lake) ·
`docs/archive/handoffs/2026-09-17-hub-motion-and-water.md` (hub jitter) ·
`docs/archive/handoffs/2026-09-15-districts-and-west.md` (#108, the clock) ·
Phaser [migration guide](https://github.com/phaserjs/phaser/blob/master/changelog/v4/4.0/MIGRATION-GUIDE.md) ·
[4.0.0 changelog](https://github.com/phaserjs/phaser/blob/master/changelog/v4/4.0/CHANGELOG-v4.0.0.md) ·
[4.1.0](https://github.com/phaserjs/phaser/blob/master/changelog/v4/4.1/CHANGELOG-v4.1.0.md) ·
[4.2.0](https://github.com/phaserjs/phaser/blob/master/changelog/v4/4.2/CHANGELOG-v4.2.0.md) ·
[4.2.1](https://github.com/phaserjs/phaser/blob/master/changelog/v4/4.2.1/CHANGELOG-v4.2.1.md)

---

## Owner summary (one page)

**Recommendation: go after X** — where X is three things that can start on
v3 today: explicit `Phaser` imports (P4-0), a visual-parity reference
(P4-1), and a renderer-seam spike that proves our crisp world text survives
on v4 (P4-2). Then bump.

**The single biggest reason not to go now:** R22's device-pixel canvas — the
thing that makes world text legible since this morning — is built on four
v3 renderer hooks (`preRenderCamera`, `postRenderCamera`, `pushScissor`,
`pipelines.MULTI_PIPELINE`) that **v4 deleted outright**, and because the
patch reaches them through a structural cast, `tsc` reports nothing. The
compiler says the upgrade costs 10 errors; the renderer says it costs a
rewrite of our most delicate file.

**The single biggest reason to go at all:** Phaser 3 is frozen. 3.90.0
(2025-05-23) is the last v3 release; npm `latest` is 4.2.1 (2026-07-09).
Every v3 engine bug we meet from here on is ours to patch locally — we
already carry two such patches, and v4 upstreamed one of them verbatim.

**Measured on the local branch (§4):**

| | Result |
|---|---|
| `tsc --noEmit -p tsconfig.app.json` | 0 → **10 errors in 6 files** (+1 in a spec): 7 are types-only, 3 are real removals |
| Silent runtime breaks `tsc` cannot see | **6** (§2.7): device-pixel canvas, text snapping, the global `Phaser` (11 files, 36 sites — every scene), TileSprite `displayTexture`, RenderTexture `render()`, camera rounding |
| Bundle (Phaser chunk, lazy) | 331 KB → 370 KB gzip (**+39 KB, +11.8%**); initial bundle unchanged (59.21 kB) |
| Unit suite, incl. all four goldens | 7,188 / 7,188 on both — **identical**; but every spec runs on a Phaser mock, so this proves determinism is independent of Phaser, not that the game runs |

**The debugging claim is mostly not true for us** (§3). Phaser 4's genuinely
new debugging aids — a per-frame render-graph dump, managed WebGL state,
`isDestroyed` — help people who write renderer code. Our bugs are logic,
timing and determinism bugs, which v4 does not touch; the WebGL inspector
people credit to v4 (Spector.js) has been in Phaser since 3.60. The honest
case for v4 is maintenance, not debugging.

**Decisions for the owner** (expanded in §10):

| # | Question | Recommendation |
|---|---|---|
| **D1** | Go now, go after X, or do not go? | **Go after P4-0, P4-1, P4-2** |
| **D2** | File P4-0 (explicit `Phaser` imports + lint ban) now, on v3, whatever D1 says? | **Yes** — it is a latent landmine for any bundler change |
| **D3** | What counts as "looks the same"? | **Named probes stay crisp and jitter-free**, not pixel-identical frames |
| **D4** | Keep `type: AUTO` (Canvas fallback) or go WebGL-only? | **Keep AUTO** through the migration; revisit after |
| **D5** | Pin `4.2.1` exactly or `^4.2.1`? | **Exact pin**, deliberate bumps |
| **D6** | Adopt v4-only features (TilemapGPULayer, filters, SpriteGPULayer) in this epic? | **No** — parity first; each feature its own ticket afterwards |

---

## §1 What Phaser 4 actually changes

Release line: 4.0.0 "Caladan" 2026-04-10 → 4.1.0 2026-04-30 (the ESM build
gained a default export) → 4.2.0 2026-06-19 → **4.2.1 2026-07-09** (ESM-build
namespace fix; a tween `startDelay` fix). A 4.3 changelog stub exists on
`master`, unreleased.

### §1.1 The renderer — the only rewrite

v3's WebGL **pipelines are gone**, replaced by **render nodes**
(`src/renderer/webgl/renderNodes/`): single-purpose units (`Camera`,
`FillCamera`, `ListCompositor`, `BatchHandlerQuad`, …) coordinated by a
`RenderNodeManager`, with the GL state owned by a `WebGLGlobalWrapper` and
a `DrawingContext` per target. Consequences that reach us:

- `WebGLRenderer` no longer has `preRenderCamera`, `postRenderCamera`,
  `pushScissor` or `pipelines` (compare its v4.2.1 method list: `resize`,
  `onResize`, `snapshot*`, `captureFrame`, … — none of the four). The
  camera pass is `renderNodes/Camera.js#run(drawingContext, children,
  camera, parentTransformMatrix, …)`; scissor is
  `DrawingContext#setScissorBox`; background/fade/flash rects are the
  `FillCamera` node.
- FX and masks are one **filter** system. **`BitmapMask` is removed** in
  WebGL (`filters.internal.addMask(obj)` replaces it; `GeometryMask`
  survives in Canvas only).
- **Camera matrices rewritten.** `camera.matrix` now includes scroll;
  position moved to `matrixExternal`; `matrixCombined` is their product.
  `Camera#preRender` no longer does `Math.floor(sx)` when `roundPixels` is
  on, and no longer rounds `worldView` (v4 `src/cameras/2d/Camera.js:522`,
  vs **v3** `Camera.js:489`).
- **`roundPixels` defaults to `false`** and, when on, rounds only
  axis-aligned *unscaled* objects; per-object `vertexRoundMode`
  (`off | safe | safeAuto | full | fullAuto`) replaces the old behavior.
  `TransformMatrix#setQuad` lost its `roundPixels` parameter.
- `DynamicTexture` / `RenderTexture` **buffer** draw commands until
  `render()` (default `renderMode` is `RENDER`, v4
  `rendertexture/RenderTexture.js:140,326`).
- `TileSprite` rewritten on its own shader; its `displayTexture` is created
  **only for Canvas** (v4 `tilesprite/TileSprite.js:201` —
  `isCanvas ? … : null`).
- `setTintFill` → `setTint().setTintMode(FILL)`; `Geom.Point` → `Vector2`;
  `Math.TAU` changed value; `Struct.Set/Map` → native; `Mesh`/`Plane`
  removed; `Create.GenerateTexture` and **`TextureManager#generate` removed**.
- Still WebGL1: the context is `getContext('webgl')` (v4
  `WebGLRenderer.js:709`), so SwiftShader (e2e, title-capture) is unaffected.
  The Canvas renderer stays but is **deprecated**.

### §1.2 Everything else — measured, not assumed

Code-only diff of the v3.90.0 and v4.2.1 sources (comments and whitespace
stripped) for every module we touch:

| Module | Changed code lines | What changed |
|---|---|---|
| `input/keyboard/KeyboardManager.js` | 2 | nothing behavioral — `captures`, `preventDefault`, window listeners identical |
| `input/keyboard/KeyboardPlugin.js` | 0 | — |
| `input/gamepad/GamepadPlugin.js` | 16 | **the null guards in `stopListeners`/`disconnectAll` that our `patchPhaserGamepadPlugin` adds** |
| `core/TimeStep.js` | 15 | only the fps-limit path (`stepLimitFPS`, new `setFPSLimit`); `smoothDelta`, `_min`, `panicMax`, `blur`, `sleep`, `wake` untouched |
| `tweens/TweenManager.js` | 4 | a parameter rename; still `Date.now()` for its clock (`:239`) |
| `time/Clock.js` | 0 | — |
| `scene/ScenePlugin.js`, `SceneManager.js` | 0, 0 | — |
| `scene/Systems.js`, `core/Game.js` | 6, 8 | the Facebook plugin removed |
| `animations/AnimationManager.js`, `AnimationState.js` | 0, 0 | — |
| `math/random-data-generator/RandomDataGenerator.js` | 0 | — |
| `events/EventEmitter.js` | 0 | — |
| `physics/arcade/World.js`, `Body.js` | 68, 2 | internal `Set` → native `Set`; API unchanged |
| `scale/ScaleManager.js` | 6 | refresh on orientation |
| `loader/LoaderPlugin.js` | 32 | PCT atlas file type added |
| `textures/TextureManager.js` | 109 | `generate` removed; `addFlatColor`, PCT added |
| `gameobjects/text/Text.js` | 17 | pipelines → render nodes; `setResolution` now updates the frame's UVs |
| `gameobjects/particles/ParticleEmitter.js` | 19 | `tintFill` → `tintMode`, render nodes |
| `gameobjects/graphics/Graphics.js` | 51 | `generateTexture`, `fillGradientStyle` still there |
| `cameras/2d/Camera.js`, `BaseCamera.js` | 116, 41 | §1.1 |
| `tilemaps/Tilemap.js`, `TilemapLayer.js` | 30, 285 | render nodes; `gpu` layers |
| `gameobjects/nineslice/NineSlice.js` | 165 | render nodes |
| `gameobjects/rendertexture/RenderTexture.js`, `textures/DynamicTexture.js` | 73, 828 | §1.1 |

So: **scene, loader, tween, animation, input and clock APIs are the same
engine.** The upgrade is a renderer upgrade with a handful of removals.

### §1.3 Plugins, types, bundle, browsers

- **Plugin model:** unchanged for us — we register no Phaser plugins (no
  `plugins` key in `phaser-game.component.ts:73-104`). Removed: the
  Facebook Instant Games plugin, Camera3D, Layer3D, the bundled Spine
  plugins, the `phaser-ie9.js` entry.
- **Types:** still one hand-generated `types/phaser.d.ts` with a **global**
  `declare namespace Phaser` (line 40). Tighter in places
  (`anims.get` → `Animation | undefined`), wrong in one
  (`make.image` config typed `GameObjectConfig`, which lacks `key`, while
  `ImageCreator` still reads `key`). No better than v3.
- **Module format:** v3 ships no `exports` map, so esbuild takes the
  `browser` field — the **UMD** `dist/phaser.js` — and the build warns
  `Module 'phaser' … is not ESM`. v4 ships `exports.import →
  dist/phaser.esm.js`; the warning goes away. Two point releases (4.1.0,
  4.2.1) fixed bugs in exactly that ESM build.
- **Bundle:** +11.8% gzip on the Phaser chunk (§4.3). Phaser's ESM build is
  one module exporting one default object, so nothing tree-shakes.
- **Browsers:** v4 removed its legacy polyfills and IE9 entry; our floor is
  already Angular 21's evergreen set. No change for players.

---

## §2 Our six areas — inventory and verdict

Verdicts: **breaks** (throws or renders wrong) · **changes behavior** (runs,
but the thing we tuned is different) · **deprecated** · **unchanged** ·
**improves**. "tsc" says whether the compiler notices.

### §2.1 Device-pixel canvas and world text (R22)

| Where | Phaser surface | Verdict | tsc |
|---|---|---|---|
| `shared/lib/canvas-text/device-pixel-canvas.ts:189-330` | wraps `renderer.preRenderCamera` / `postRenderCamera` (`:280`, `:306`) to scale `camera.matrix.matrix[0..5]`; wraps `renderer.pushScissor` (`:274`); patches `renderer.pipelines.MULTI_PIPELINE.drawFillRect` (`:261-271`); writes `camera.renderRoundPixels` (`:294`) | **breaks** — all four hooks are gone (§1.1); and v4's `camera.matrix` now carries scroll, so scaling m[4..5] would scale the scroll too | **no** — reached through `WebGLRendererLike` (`:138-150`) and `as unknown as` |
| same file `:227-229`, `:213-216` | swaps Phaser's `scale 'resize'` listener for its own; `renderer.resize()`; writes the canvas backing store | **unchanged** — `onResize` and `resize` still exist | — |
| `shared/lib/canvas-text/canvas-text.ts:245-262` (`snapTextToDevicePixels`) | wraps each text's `renderWebGL` to force `camera.renderRoundPixels` | **changes behavior** — rounding is now decided per vertex by `vertexRoundMode`, and skips scaled objects; world text is drawn scaled (`1/resolution`), so the forced flag may no longer round anything | no |
| `canvas-text.ts:83`, `:102`, `:111` (`worldTextRaster`, `textureScreenScale*`) | pure math | **unchanged** | — |
| `canvas-text.ts:193`, `speech-bubble.ts:332` | `Text#setResolution` | **improves** — v4 also updates the frame's UVs | — |
| `shared/lib/canvas-text/world-text-probe.ts:106` | `text.pipeline._tempMatrix3.quad` | **breaks** (debug probe) | **yes** (TS2339) |
| `speech-bubble.ts:436-441` | `add.nineslice`, writes `width/height` | probably unchanged (render-node port) — P4-1 probe | — |

**What replaces the seam.** The v4 `Camera` render node accepts a
`parentTransformMatrix` and composes it with `camera.matrixExternal`; its
drawing context owns the scissor; `FillCamera` owns the rects. A device-pixel
scale therefore belongs in *one* place — a parent transform on the camera
pass, or a custom `Camera` node registered through `RenderConfig#renderNodes`
— instead of four wrapped methods. That is plausibly *simpler* than today's
patch, but it is unproven; P4-2 proves it or kills the plan.

### §2.2 Gamepad plugin patch and keyboard scoping

| Where | Phaser surface | Verdict |
|---|---|---|
| `shared/lib/input/patch-phaser-gamepad.ts:65,68,77` | replaces `GamepadPlugin.prototype.stopListeners` / `disconnectAll` with null-guarded copies | **improves** — v4 ships those guards (4.0.0 "Input Fixes"; the 16-line diff in §1.2). The patch becomes redundant; retire it (P4-5) |
| `shared/lib/input/scope-phaser-keyboard.ts:97,115` | writes `KeyboardManager.preventDefault`, reads `captures`; capture-phase window listeners | **unchanged** — the manager's listener code is identical |

### §2.3 Game clock, fixed-step physics and the lerp camera

| Where | Phaser surface | Verdict |
|---|---|---|
| `shared/lib/time/game-clock.ts:121-146` (#108) | `game.loop`: overrides `blur`, sets `panicMax = 0`, `_min = 1000`, `minFps = 1`, `resetDelta()` | **unchanged** — `smoothDelta` and every field it leans on are byte-identical; only `stepLimitFPS` changed, and we set no `fps.limit` |
| `core/scenes/district/district-physics.ts:13-28` | `physics.disableUpdate()`, `world.fixedStep = false`, `world.update/step`, `isPaused` | **unchanged** (World's diff is its internal `Set`) |
| `district-plumbing.ts:262-291` (`followWithFixedZoom`) | `startFollow(sprite, true, 0.1, 0.1)`, integer zoom, `roundPixels = true` | **changes behavior** — v4 no longer floors the lerped scroll |
| `shared/lib/rendering/camera-pixel-grid.ts:170-195` | wraps `camera.preRender`; toggles `roundPixels`, snaps scroll, writes `renderRoundPixels` | **changes behavior** — written against v3's `Math.floor(sx)`; the thing it compensates for no longer happens |
| `shared/lib/rendering/camera-jitter-model.ts:8,16` | models v3 `Camera.js:489` and `TransformMatrix.js:926` | **changes behavior** — must be re-derived from v4's `preRender` and vertex rounding |

The hub-jitter evidence (`docs/archive/handoffs/2026-09-17-hub-motion-and-water.md`:
twelve 317ms steps → a 48px snap through a wall, fixed by
`stepDistrictPhysics`; "15 stationary frames out of 24" at 144Hz with a
fixed 60Hz step) is about *physics stepping*, which v4 leaves alone. The
camera-rounding half has to be re-measured (P4-3). v4 may well remove a
source of jitter we patched around; it may equally re-open one.

### §2.4 Dungeon renderer, animation driver, sprite manager, particles

| Where | Phaser surface | Verdict |
|---|---|---|
| DTEF renderer (`shared/lib/dungeon/dungeon-renderer/`: `simple-dungeon-renderer.ts`, `dungeon-tileset.ts`) | per-tile `add.image`/`add.sprite` in a container; `anims.create/remove`; `textures.get().getFrameNames()` — no Tilemap | **unchanged** |
| `dungeon-tile-selector.ts` | none (pure bitmask logic) | **unchanged** |
| `dungeon-data-manager.ts:47` | `new Phaser.Math.RandomDataGenerator` (cosmetic tile variants) | generator **unchanged** (0-line diff) — but it is one of the global-`Phaser` sites (§2.7) |
| `dungeon-player/pmd-animation-driver.ts` + `pokemon-sprite-manager.ts:571-617` | `generateFrameNames`, `anims.create/get/exists`, `play`, `timeScale`, `animationcomplete` | **unchanged**; 2 type errors from `anims.get` returning `undefined` (`dungeon-player.ts:1066-1067`) |
| `pokemon-sprite-manager.ts:98,190,768-774` | refcounts in a WeakMap on `scene.textures`; `textures.remove/exists/getFrame`, cache removes | **unchanged** |
| `dungeon-player/pokemon-accessory-rig.ts:14` | `scene.textures.generate(key, { data, palette })` | **breaks** — `TextureManager#generate` is removed; found only by the branch's tsc. Rebuild with `textures.createCanvas` (the pattern `district-painted-water.ts:75-99` already uses) |
| `dungeon/particle/particle-loader.service.ts` ("particle manifests") | sprite-sheet animations, not Phaser particles | **unchanged** |
| `club.scene.ts:943-954,1937-1948` | the only `add.particles` (3.60+ config shape) | **unchanged** API (internals `tintFill` → `tintMode`) |

### §2.5 Keyboard listeners, BaseScene, tweens, Arcade, Scale

| Where | Phaser surface | Verdict |
|---|---|---|
| 17 `keyboard.on('keydown-…')` in 7 files (dungeon ×4, club ×4, restaurant work input ×3, hub ×2, district ×2, tutorial layer, restaurant input) + the scene-registry ENTER rule (`shared/config/scene-registry.ts:38-53,213-219`) | `KeyboardPlugin` | **unchanged** (0-line diff) |
| `core/scenes/base/base.scene.ts` | `events.on(Phaser.Scenes.Events.SHUTDOWN/DESTROY)` (`:49-50`), `scene.transition/add/get/restart` | API **unchanged** — but `:49,50,111,112,230` are global-`Phaser` sites, so **every scene throws in `init`** unless P4-0 lands (§2.7) |
| 57 `tweens.add` in 24 files, 1 `addCounter`, 27 `delayedCall`, 5 `addEvent`; no Timeline | `TweenManager`, `Clock` | **unchanged**; 4.2.1's `startDelay` fix is a fix |
| Arcade in districts (`walker-body.ts:134-135`, `HubWorldPlayer.ts:100-103`, `district-plumbing.ts:237-256`) | bodies, static groups, colliders | **unchanged** |
| `phaser-game.component.ts:77-81,181-189` vs `shared/config/ui-scale.config.ts` | `scale: FIT 1920×1080`, `setGameSize` | **unchanged**; the two never share state (`base-ui-overlay.component.ts:99` runs its own `ResizeObserver`) |
| `title.scene.ts:247` | `face.createBitmapMask()` for the logo shine | **breaks** — BitmapMask removed; `shine.filters.internal.addMask(face)` | 
| `shared/lib/dungeon/visibility/darkness-layer.ts:55,113-176` | `add.renderTexture`, `clear/fill/erase` | **breaks silently** — the draws are buffered until `rt.render()`; the fog would stop updating. Its `make.image({ key })` (`:251`) is a v4 typing bug, not a runtime one |
| `shared/lib/dungeon/weather/weather-overlay.ts:62-65,172-176` | TileSprite + the v3 assumption that the art lives on `displayTexture` | **breaks** — `displayTexture` is `null` in WebGL |
| `setBlendMode` (ADD in title, club ×7, placed-props, club-marquee; string modes in the weather overlay) | the four native WebGL modes | **unchanged** — we use only NORMAL/ADD/MULTIPLY/SCREEN |
| `setTint` ×17, `add.graphics` ×48, `Graphics#generateTexture` (`club.scene.ts:963`) | | **unchanged** |
| `district-map.ts` / `district-descriptor.ts:171-177` | `make.tilemap`, `createLayer` | **unchanged** API (`TilemapLayer` render port) — P4-1 probe |
| `restaurant-facade.ts:517-520` | `Graphics#fillPoints([{x,y}…])` | types-only — typed `Vector2[]` now; 4 errors |

### §2.6 The e2e harness and the capture tools

| Where | Phaser surface | Verdict |
|---|---|---|
| `test-api.service.ts:1311-1380` (`resetGame`, parked loop `:1375`) | `game.loop.sleep()` / `wake()` | **unchanged** (`TimeStep.js:781,800`) |
| `test-api.service.ts:393-409` (`cameraFly`) | private `cam._follow`, `tweens.addCounter` | **unchanged** (`_follow` still read in `preRender`) |
| `test-api.service.ts:442-447`, `:856-878`, `:2828` | `renderRoundPixels`; `loop.actualFps/rawDelta/delta/inFocus`; `sys.isActive/isPaused` | **unchanged** |
| `test-api.service.ts:163-174`, `:2675-2732` | TileSprite `texture.key` is a UUID, art on `displayTexture` | **breaks** (with the weather overlay) |
| `test-api.service.ts:2209-2245` (`tuneCamera`) | `fixedStep`, `roundPixels`, lerp, `followDungeonLeader` | runs; **changes behavior** with §2.3 |
| `scripts/title-capture/virtual-clock.js`, `lib.mjs:79-93,302` | headless Chromium + SwiftShader, CDP `Page.captureScreenshot`, a frozen `Date.now`/`performance.now`/RAF | **unchanged** — TweenManager still reads `Date.now()`, TimeStep still RAF + `performance.now()`; still WebGL1 |
| `src/testing/phaser.setup.ts`, `phaser.mock.ts` (167 l), `phaser-scene.fake.ts` (567 l); 87 spec files `vi.mock('phaser')` | the mock stands in for all of Phaser | **unchanged** — which is also why unit specs cannot vouch for v4 (§5) |

### §2.7 The breaks the compiler cannot see

`tsc` found 10 problems. These six it did not, and each one takes the game
down or visibly wrong:

1. **The global `Phaser`.** The v3 bundle is the UMD build, whose entry sets
   `global.Phaser = Phaser` (**v3** `src/phaser.js:89`; in our bundle,
   `t.g.Phaser=h`). v4's ESM entry (`src/phaser-esm.js`) sets no global —
   and the d.ts still declares one, so type-checking is silent. An AST
   census (value positions only, files with no value import of
   `phaser`) finds **11 files, 36 runtime sites**:
   `base.scene.ts:49,50,111,112,230` ·
   `dungeon.scene.ts:837,872,875,3266,7503,8122` ·
   `hub-world.scene.ts:1669,1672,1676,1677,1679,1680` ·
   `restaurant.scene.ts:719,1515,1532,1641,1683` ·
   `district.scene.ts:85,86,354,1211` · `HubWorldPlayer.ts:154,161` ·
   `dungeon-player.ts:415,1225` · `guild-induction-cutscene.ts:80,146` ·
   `vignette-bell-cutscene.ts:60,140` · `placed-props.ts:286` ·
   `dungeon-data-manager.ts:47`. Another 69 files use the global
   namespace in type positions only, which is harmless. The branch's v4
   build proves it: no chunk assigns the global, and the scene chunk still
   calls `this.events.on(Phaser.Scenes.Events.SHUTDOWN, …)` —
   `district.scene.ts:85-86` even does so at module load. **This is
   fixable on v3 today and is filed below as P4-0; this job does not fix
   it.**
   _(Landed 2026-09-25, fleet job #1310: the 36 sites import `phaser`, and
   `pmd/no-global-phaser` in `eslint-rules/` — which reported exactly these
   36 on the unfixed tree and none of the type-only files — fails the next.)_ (The first rough grep counted 44 files; that figure included the
   type-only files.)
2. **Device-pixel canvas** (§2.1) — structural cast.
3. **World-text snapping** (§2.1) — the flag it forces no longer decides.
4. **Camera rounding** (§2.3) — `camera-pixel-grid` and the jitter model.
5. **RenderTexture `render()`** (§2.5) — the dungeon darkness.
6. **TileSprite `displayTexture`** (§2.5, §2.6) — weather + test API.

---

## §3 The debugging claim

**Claim:** "Phaser 4 makes debugging easier in the long run."

What v4 actually adds for debugging:

| v4 feature | Where | New in v4? | Useful to us? |
|---|---|---|---|
| Render-graph dump: `renderer.renderNodes.setDebug(true)` then `debugToString()` — one frame's tree of render nodes | `RenderNodeManager.js` (`setDebug`, `debugToString` `:557`) | **yes** | only for renderer work — it would have helped R22 |
| GL state owned by `WebGLGlobalWrapper`; one render node per task | renderer | **yes** | fewer "one pipeline broke another's state" bugs — a class we have not had |
| Built-in WebGL context restoration | `WebGLRenderer#setContextHandlers`, `dispatchContextRestored` | **yes** | a robustness win (black canvas after a phone suspends the GPU), more than a debugging one |
| `GameObject#isDestroyed` | game objects | **yes** | small — `particle-loader.service.ts:40-51` works around `preDestroy` nulling `anims`; this would make that check honest |
| Spector.js frame capture (`captureFrame`, `startCapture`, `log`) | `WebGLRenderer.js` | **no — `@since 3.60.0`**, and only in Phaser's DEBUG build | we have never shipped the DEBUG build |
| Phaser Debug Tool extension ([2024](https://phaser.io/news/2024/10/phaser-debug-tool)) | browser extension | **no** — version-agnostic; it looks for `window.Phaser`… | …which v4's ESM build removes. Under v4 it would need us to expose the global in dev builds |
| Better stack traces / error messages | — | **nothing in the 4.0–4.2.1 changelogs** | — |
| TypeScript types | `types/phaser.d.ts` | same generator, same global namespace | no gain |

What we debug with today, and what v4 does to each:

| Our tool | What it debugs | Under v4 |
|---|---|---|
| F3 menu (dev + e2e builds), `?debug` hotkeys/generators | game state, content | unchanged |
| `__pmdTestApi` (`dungeonState`, `turnPacing`, `frameStats`, `tuneCamera`, `spriteLoadStats`) | engine, pacing, camera, sprite cost | unchanged except the TileSprite reads |
| Determinism goldens (combat, kitchen, kitchen-run, dungeon-generation) | multiplayer sync | unchanged — they never touch Phaser (§5) |
| `world-text-probe.ts` | text raster math | **breaks** — reads a v3 pipeline field |
| `camera-jitter-model.ts` + its spec | camera jitter | **must be re-derived** from v4 source |
| `game-clock.spec.ts` (re-implements v3 `smoothDelta`/`step`) | the #108 slow-motion bug | unchanged — the vendor code is identical |

**Verdict:** partly real, small for us, and it does not pay for the upgrade
by itself. The genuine v4 gains are for renderer work: the render-graph dump
and managed GL state. The bugs this codebase actually spends days on —
determinism, turn pacing, timing, input focus, layout — live in our code, and
v4 changes none of them. Two of our own debugging instruments break or need
re-deriving on the way. The upgrade does help debugging in one indirect way:
every local patch of engine internals we can delete (the gamepad patch now;
possibly the camera floor workaround) is one fewer layer that might be the
thing lying to you. That is a maintenance argument, and it is the real one.

---

## §4 The measurement branch

### §4.1 What it is

A **local** branch of pmd-online, never pushed, never a PR:

| | |
|---|---|
| Branch | `spike/phaser-4-measure` |
| Base | pmd-online `f95f664c` (main, 2026-09-24) |
| Commit | `4e72c3e8` — `package.json` `"phaser": "4.2.1"`, plus `// @ts-nocheck` at the top of the 7 files that fail to type-check, so the build and the specs could run at all |
| Phaser | 4.2.1 from the npm tarball; dependency `eventemitter3` 5.0.4 (the same version 3.90.0 uses) |
| Not changed | the monorepo's `pnpm-lock.yaml` — it belongs to singularity, not to this repo, so the spike installed next to it instead of through `pnpm add` |

### §4.2 Recreate it (≈ 5 minutes)

From a singularity checkout at `ee1533f5` with `pnpm install` done:

```bash
cd apps/pmd-online
git switch -c spike/phaser-4-measure f95f664c

# Phaser 4.2.1 beside 3.90.0 in the workspace store; point this app at it
( cd /tmp && rm -rf p4pkg && mkdir p4pkg && cd p4pkg && npm pack phaser@4.2.1 && tar xzf phaser-4.2.1.tgz )
S=../../node_modules/.pnpm
mkdir -p $S/phaser@4.2.1/node_modules
cp -r /tmp/p4pkg/package $S/phaser@4.2.1/node_modules/phaser
ln -sfn "$(readlink -f $S/phaser@3.90.0/node_modules/eventemitter3)" $S/phaser@4.2.1/node_modules/eventemitter3
sed -i 's/"phaser": "\^3.90.0"/"phaser": "4.2.1"/' package.json
ln -sfn ../../../node_modules/.pnpm/phaser@4.2.1/node_modules/phaser node_modules/phaser

# the census
pnpm exec tsc --noEmit -p tsconfig.app.json     # 10 errors
pnpm exec tsc --noEmit -p tsconfig.spec.json    # +1 (a spec)

# to build and test at all: ts-nocheck the 7 files §4.3 names, then
pnpm exec ng build --configuration production --output-path /tmp/p4-dist-v4
node p4-sizes.mjs /tmp/p4-dist-v4                # the script below
pnpm run test

# put it back
git switch -
ln -sfn ../../../node_modules/.pnpm/phaser@3.90.0/node_modules/phaser node_modules/phaser
rm -rf $S/phaser@4.2.1
```

The baseline is the same `ng build` and `node p4-sizes.mjs` on main.
`p4-sizes.mjs` (kept outside the repo):

```js
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
const dir = path.join(process.argv[2], 'browser');
const rows = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => {
  const b = fs.readFileSync(path.join(dir, f)), s = b.toString('utf8');
  return { f, raw: b.length, gz: zlib.gzipSync(b, { level: 9 }).length,
    br: zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    phaser: /Phaser v\d|RenderNodeManager/.test(s), setsGlobal: /\.Phaser=/.test(s) };
});
const sum = k => rows.reduce((a, r) => a + r[k], 0);
console.log({ files: rows.length, raw: sum('raw'), gz: sum('gz'), br: sum('br') },
  rows.filter(r => r.phaser).sort((a, b) => b.raw - a.raw)[0]);
```

### §4.3 The error census

`tsc --noEmit -p tsconfig.app.json`: 0 errors on v3, **10 on v4.2.1**, in 6
files. `tsconfig.spec.json` adds 1.

| Area | File:line | Code | What | Kind |
|---|---|---|---|---|
| Geometry types | `core/scenes/district/restaurant-facade.ts:517-520` (×4) | TS2740 | `fillPoints([{x,y}])` now typed `Vector2[]` | types only |
| Animation types | `shared/lib/dungeon/dungeon-player/dungeon-player.ts:1066` | TS2322 | `anims.get()` → `Animation \| undefined` | types only |
| Animation types | `dungeon-player.ts:1067` | TS18048 | same | types only |
| Loader/factory types | `shared/lib/dungeon/visibility/darkness-layer.ts:251` | TS2353 | `make.image({ key })` — v4's d.ts omits `key` | types only (upstream typing bug) |
| Masks → filters | `core/scenes/title/title.scene.ts:247` | TS2339 | `createBitmapMask` removed | **removal** |
| Textures | `shared/lib/dungeon/dungeon-player/pokemon-accessory-rig.ts:14` | TS2339 | `textures.generate` removed | **removal** |
| Renderer internals | `shared/lib/canvas-text/world-text-probe.ts:106` | TS2339 | `text.pipeline` gone | **removal** (debug probe) |
| Spec types | `shared/lib/dungeon/dungeon-player/animation-on-demand.spec.ts:130` | TS18048 | `anims.get()` may be `undefined` | types only |

By area: **renderer internals 1 · masks 1 · textures 1 · types-only 8**
(geometry 4, animation 3, factory 1). Input, clock, scenes, tweens, loader,
physics, scale: **0**. Add the six silent breaks of §2.7 for the real bill.

### §4.4 Bundle delta

Production build (`ng build --configuration production`), all 90 emitted JS
files; gzip level 9, brotli quality 11:

| | v3.90.0 | v4.2.1 | Δ |
|---|---|---|---|
| **Phaser chunk** raw | 1,209,377 B | 1,388,786 B | **+179,409 (+14.8%)** |
| Phaser chunk gzip | 330,908 B | 370,036 B | **+39,128 (+11.8%)** |
| Phaser chunk brotli | 264,947 B | 296,447 B | **+31,500 (+11.9%)** |
| All JS raw | 12,047,604 B | 12,226,388 B | +178,784 (+1.5%) |
| All JS gzip | 2,650,462 B | 2,689,386 B | +38,924 (+1.5%) |
| All JS brotli | 2,078,738 B | 2,109,867 B | +31,129 (+1.5%) |
| Initial bundle (the builder's table) | 59.21 kB | 59.21 kB | 0 |
| Chunks assigning a global `Phaser` | 1 | **0** | §2.7 |
| Build warning `Module 'phaser' … is not ESM` | yes | no | §1.3 |

Phaser is a lazy chunk behind the app's dynamic import (`main.ts`), so the
cost is ~31 KB brotli on the first load of the game, not on the password
gate. The CDN's own numbers agree: `phaser.min.js` 315 KB → 353 KB gzip.

### §4.5 What the branch could not measure

It never booted in a browser (the ticket forbids Playwright, and a boot
would stop at the first `Phaser.Scenes.Events` anyway until P4-0). Frame
time, crispness and jitter under v4 are therefore **unmeasured**; they are
P4-1/P4-2's first job.

---

## §5 Determinism

**The combat and kitchen goldens are not at risk, and the branch proves it.**

- `combat-replay.golden.spec.ts` touches Phaser only through `EventBus`
  (`src/app/shared/events/event-bus.ts:1,5` extends `Events.EventEmitter`),
  and runs on the shared mock (`vi.mock('phaser', …)` at `:7-9`). The
  resolver draws from `shared/lib/dungeon/rng.ts` (mulberry32, no imports).
- `kitchen-golden.spec.ts`, `kitchen-run.golden.spec.ts` and
  `dungeon-generation.golden.spec.ts` import nothing from Phaser, directly
  or transitively.
- Gameplay uses no Phaser RNG (`Phaser.Math.RND` appears nowhere); the one
  `RandomDataGenerator` picks cosmetic tile variants and is byte-identical
  in v4.
- Tweens and timers pace animations, never outcomes: the turn engine awaits
  animations with its own `setTimeout` bound (`turn-engine.ts:2641`), and
  `TweenManager`, `Clock` and `TimeStep#smoothDelta` are unchanged anyway.
- **Run:** 506 spec files / 7,188 tests pass on v3 **and** on v4.2.1 —
  identical, all four goldens included.

The caveat is the same fact from the other side: `src/testing/phaser.setup.ts`
mocks Phaser for **every** spec, so the green suite says determinism does not
depend on Phaser. It says nothing about whether the game runs on v4.

Mixed versions in one party are safe for the same reason: nothing on the
Trystero wire or in a save carries a Phaser object (`multiplayer/protocol.ts:50`:
"Everything here must stay JSON-serializable and free of Angular/Phaser"), so a v3 client and a v4 client agree on every
frame the host orders.

---

## §6 Pixel parity — the real risk

Everything R22 bought this morning — the canvas backing store on device
pixels, world text rastered per device pixel and cornered on one — rests on
three v3 behaviors v4 changed on purpose: where the camera matrix is
applied, when a quad is rounded, and whether the camera floors its scroll.
None of that is visible to `tsc`, to the unit suite or to the determinism
goldens. It is visible only to eyes and to a screenshot.

So the plan starts by making it visible: a reference set of frames taken on
v3 (P4-1) — title (the masked shine), the square's world text at DPR 1, 1.5
and 2, a speech bubble (NineSlice), the dungeon at the leader zoom with the
darkness layer, a district walk (lerp camera), the Club (ADD blends, the
one particle emitter), a weather overlay (TileSprite), a Pokémon wearing an
accessory. The capture tool exists (`scripts/title-capture/`, virtual clock,
SwiftShader); this is a scene list and a diff, not a new harness, and it is
a script, not an e2e spec (a browser test has to need a browser — this one
needs a human's eyes on the diff).

**P4-1 landed (2026-09-25, fleet job #1311).** The frames are in
[`docs/reference/phaser3/`](../../reference/phaser3/README.md) (24 PNGs:
12 frames at DPR 1 and 2, 1280×720 CSS). That README has the exact
re-run and diff commands, the pixelmatch settings, the budgets and the
measured v3-against-v3 noise. The tool was `scripts/phaser-parity/`, on the
title-capture harness (deleted 2026-11-14, the upgrade being complete; git
history has it). The frame list is the ticket's plus most of the
list above: title (mask shine mid-sweep), main menu, the square at camera
zoom 4/2/1 with a teammate's name label, a chat bubble and a hat, a
district mid-walk under the lerp camera, the café, the Stadium, a dungeon
floor with darkness + fog and with rain, the Lakeside 3D tab, and the shop
at UI size 200 %. DPR 1.5 is a flag (`--dpr 1.5`), not committed.

What it took to make a frame the SAME frame twice, which P4-2 should keep
in mind when it reads a red diff:
- Freeze the page clock at a fixed instant. Scenes get the raw frame
  timestamp, and the Stadium's cones sweep on it.
- Hold game time while a Phaser load is in flight. Don't hold it while a
  file is only queued: a file added to a running loader waits for
  `LoaderPlugin#update`, which is a game step.
- Count frames from the arrival fade's end.
- Make `<audio>` report no position.

That took 20 of 24 frames to zero pixels of difference between two runs of
one build. It added three gated test hooks: `stagePeer`, `cameraEffects`
and `loadersBusy`/`loadersIdle`. `worldTextPixelGrid`'s numbers are
recorded per frame, and `diff.mjs` compares them. That probe is v3-shaped
(§2.1), so it is part of what P4-2 ports.

**A finding from it:** on v3 the title logo's shine (a BitmapMask on a
Container child) and its gold face gradient never draw. That holds on a
plain real-clock run too, not only under the capture. The reference
therefore has neither. When P4-4's `filters.internal.addMask` port turns
the shine on, the `title` frames will go red, and that is expected. Why v3
drops them is unexplained and not investigated here.

---

## §7 Migration plan

### §7.1 Tickets (to file if D1 is "go after X")

Sizes: S ≤ a day of agent work, M a few, L more. All paths under
`apps/pmd-online/`. P4-0 and P4-1 land in main on v3; P4-2…P4-5 land on a
long-lived `phaser-4` integration branch; P4-6 merges it.

**Order:** (P4-0 ∥ P4-1) → P4-2 → P4-3 → (P4-4 ∥ P4-5) → P4-6 → P4-7.
Renderer first, yes — it is the only part that can kill the plan, so it is
the first thing built on v4.

| Id | Title | Pri | Size | Depends on | Touches |
|---|---|---|---|---|---|
| **P4-0** | **Explicit `Phaser` imports and a lint ban on the global (on v3, now)** — the 36 runtime sites in 11 files of §2.7 get a value import; a lint rule (e.g. `no-restricted-globals` for `Phaser`, or a `no-restricted-syntax` selector on value-position identifiers) fails the next one while leaving the 69 type-only files alone — the ticket proves the rule catches all 36 and none of the type uses. Independent of D1 (D2) — **landed 2026-09-24** (`fb468162`, PR #374; `eslint-rules/no-global-phaser.mjs`) | P1 | S | — | the 11 files listed in §2.7; `eslint.config.*` (the one rule) |
| **P4-1** | Visual-parity reference frames on v3 (§6) — **landed 2026-09-25** (`docs/reference/phaser3/`) | P1 | M | — | `scripts/title-capture/**` (a scene-list mode) or `scripts/phaser-parity/**`; `docs/archive/design/47-phaser-4-upgrade.md` (results) |
| **P4-2** | Renderer seam on v4: rebuild `device-pixel-canvas` as a parent transform / custom `Camera` render node (§2.1); port `world-text-probe`. **Go/no-go gate:** the P4-1 text frames match — **landed 2026-09-25** (`65dc2174`, PR #380; §14) | P1 | L | P4-0, P4-1 | `src/app/shared/lib/canvas-text/device-pixel-canvas*.ts`, `world-text-probe.ts`, `phaser-game.component.ts` (the install line only), `package.json` (on the branch) |
| **P4-3** | Pixel snapping on v4: `canvas-text` snapping via `vertexRoundMode`, `camera-pixel-grid`, `camera-jitter-model` re-derived from v4 `Camera#preRender`; re-measure the 2026-09-17 hub numbers — **landed 2026-09-25** (`e63f2655`, PR #380; §14) | P1 | M | P4-2 | `src/app/shared/lib/canvas-text/canvas-text*.ts`, `speech-bubble*.ts`, `src/app/shared/lib/rendering/**`, `core/scenes/district/district-plumbing.ts` (`followWithFixedZoom` only) |
| **P4-4** | Removed and changed APIs: title shine → `filters.internal.addMask`; accessory atlas → `textures.createCanvas`; darkness layer `render()`; weather TileSprite + the test-API reads; the 8 types-only errors — **landed 2026-09-25** (`dd033c4a`, PR #380; §14) | P2 | M | P4-2 | `core/scenes/title/title.scene.ts`, `…/pokemon-accessory-rig.ts`, `…/visibility/darkness-layer.ts`, `…/weather/weather-overlay.ts`, `test-api.service.ts` (TileSprite reads only), `restaurant-facade.ts`, `dungeon-player.ts` (`:1060-1070` only), `animation-on-demand.spec.ts` |
| **P4-5** | Test doubles and retired patches: `phaser.mock.ts` / `phaser-scene.fake.ts` to v4's shape (`TintModes`, `filters`); retire `patchPhaserGamepadPlugin` (upstreamed), keeping its spec as a guard on the real prototype — **landed 2026-09-25** (`8ea2c198`, PR #380; §14) | P2 | S | P4-2 | `src/testing/phaser*.ts`, `src/app/shared/lib/input/patch-phaser-gamepad*.ts`, `phaser-game.component.ts` (the patch line only) |
| **P4-6** | The bump: exact pin (D5), the monorepo lockfile, config review (`roundPixels: true` stays explicit — v4's default flipped), first boot under SwiftShader, the full e2e suite, P4-1 frames diffed, a soak on the deployed build before release — **landed 2026-09-25** (`65dc2174` pinned 4.2.1, verification `40ebb281`, PR #380; §14) | P1 | M | P4-3, P4-4, P4-5 | `package.json`, singularity `pnpm-lock.yaml` (the pointer bump carries it), `docs/archive/design/47-phaser-4-upgrade.md` |
| **P4-7** | Use the one real debugging gain: an F3 entry and `__pmdTestApi.renderGraph()` over `renderNodes.setDebug` / `debugToString` — **landed 2026-09-27** (`shared/lib/rendering/render-graph.ts`; soak waived by the owner the same day). The API returns the raw dump; the F3 button logs it with identical consecutive siblings folded (` ×N`), because a hub frame is 1,851 nodes and folds to 21 lines. A root with nothing under it is a frame that drew nothing (the hub camera sits at alpha 0 while it fades in), not a broken capture | P3 | S | P4-6 | the F3 menu component, `test-api.service.ts` (one hook) |

Total: 1 L, 4 M, 3 S. P4-0 is worth doing even if D1 is "do not go".

### §7.2 Rollback

- Until P4-6, main never runs v4: P4-0 and P4-1 are v3 changes that stand on
  their own, and everything else lives on the `phaser-4` branch.
- P4-6 is one merge: `package.json` + lockfile + the seam code already on the
  branch. Rolling back is reverting that merge and redeploying; the next
  deploy replaces the lazy Phaser chunk.
- Nothing persisted or networked knows the engine version (§5): saves,
  RxDB collections, the Trystero protocol and api-time's state are
  untouched, so a rollback strands no data and a half-upgraded party still
  plays together.
- The one thing that cannot be rolled back by a revert is a v4-only feature
  adopted afterwards (D6) — which is why those wait until the bump has soaked.

### §7.3 The three.js lake (doc 44)

The lake is unaffected and should stay exactly where doc 44 put it: its own
canvas and its own WebGL context (D6 there, owner-approved 2026-09-24),
lazy-loaded, hub paused with `scene.pause()` + `game.loop.sleep()` while it
is open — both unchanged in v4. v4 does add ways to share a context
(`Extern` objects; the `YieldContext`/`RebindContext` render nodes), but its
own migration guide says not to make direct GL calls in a v4 game, and a
separate context keeps each renderer's state private. Two notes for the F3D
tickets: they do not wait on this epic, and both canvases size backing stores
from the device pixel ratio — while the lake is open the Phaser loop sleeps,
so the two budgets do not stack in practice, but P4-2 should keep
`MAX_BACKING_PIXELS` as the one cap.

---

## §8 What Phaser 4 would give us later (not in this epic)

For the record, so D6 has something to weigh: `TilemapGPULayer` (a whole
tile layer as one quad, seam-free — the districts' Tiled layers), the filter
set (blur, glow, pixelate, color matrix — weather and cutscenes), `SpriteGPULayer`
(GPU-animated crowds — the square's ambient life), the PCT atlas format
(90–95% smaller atlas descriptors — our AnimData JSON), and context
restoration. None is needed for parity; each is its own ticket after P4-6.

---

## §9 Recommendation

**Go after X**, where X = P4-0 (merged on v3), P4-1 (reference frames), and
P4-2's gate (crisp text on v4, proven against P4-1).

The single biggest reason for the ordering: our legibility layer is built on
the exact renderer hooks v4 deleted, and neither the compiler nor the unit
suite can see it — so the first v4 work has to be the one that can fail, with
a picture to fail against. If P4-2 cannot reproduce R22's text on v4's
camera pass in its L budget, stop there: stay on v3, keep P4-0, and revisit
when v4's rounding story settles.

The case for going at all is maintenance, not debugging (§3): v3 is frozen,
the measured bill outside the renderer is small (10 compiler errors, most of
them types; scene, input, tween, clock and physics APIs unchanged;
determinism untouched), and the size cost is ~31 KB brotli on a lazy chunk.

---

## §10 Decisions for the owner

### D1 — Go now, go after X, or do not go

- (a) Go now: bump, then fix what breaks. Every silent break in §2.7 would
  land in one PR with no reference to compare against.
- **(b) Go after P4-0, P4-1 and P4-2's gate — recommended.**
- (c) Do not go: stay on 3.90.0 and carry our own patches indefinitely.

### D2 — P4-0 now, on v3, regardless of D1

**Yes, recommended.** The global only exists because the UMD build happens
to set it; any bundler or packaging change (not just Phaser 4) removes it
and every scene throws in `init`. An S ticket with a lint rule closes it for
good.

### D3 — What "looks the same" means

- (a) Pixel-identical frames: unattainable — v4 changed rounding on purpose.
- **(b) The P4-1 probes stay crisp (text on whole device pixels at each DPR)
  and jitter-free (the 2026-09-17 measures), judged side by side —
  recommended.**

### D4 — Canvas renderer fallback

v4 deprecates Canvas; the device-pixel canvas is WebGL-only already.
**Keep `type: AUTO` through the migration (recommended)** — it changes
nothing for WebGL players and keeps a fallback; decide WebGL-only later,
ideally with a count of players who hit Canvas (we have no such telemetry
today).

### D5 — Version range

**Exact pin `4.2.1` (recommended)**, bumped deliberately: two of v4's four
releases fixed bugs in the very ESM build we would start consuming.

### D6 — v4-only features in this epic

**No (recommended).** Parity first; §8's features each get their own ticket
after P4-6 has soaked, so a rollback never has to undo a feature.

---

## §11 What this doc does not do

- It changes nothing under `src/`, and it does not fix P4-0 (owner's
  instruction, 2026-09-24).
- It does not publish the measurement branch; §4.2 recreates it.
- It did not boot v4 in a browser, run Playwright, or measure frame time
  (§4.5).
- It does not re-open doc 44's decisions.


## §13 Owner decision (2026-09-24) and what the web adds

**Decision:** wait until pmd-online settles (the 3D fishing epic F3D-5…7 and
the playtest follow-ups land), then upgrade **sooner rather than later** — the
owner wants the performance benefits, not only the maintenance argument. The
order stays P4-0 → P4-1 → P4-2 → the upgrade tickets, and none of it runs
beside the fishing work.

**Performance, from Phaser's own material** (no numbers for a game like ours;
measure with P4-1's reference scenes):
- The v3 pipelines are replaced by render nodes that own WebGL state; drawing
  uses GL element drawing with index buffers; the shader no longer performs
  vertex rounding, so batches break less often; shaders request only the
  texture units they need (a mobile win). Filters: "16x or more" on a game
  bottlenecked by filters on mobile. Sources: phaser.io/news/2026/04
  (Phaser 4 renderer), phaser.io/news/2026/05 (3 vs 4).
- New `SpriteGPULayer` (one draw call for massive counts) and
  `TilemapGPULayer` (fixed cost per screen pixel regardless of zoom). The
  dungeon floor and the DTEF café walls are candidates AFTER the move, not
  part of it.
- PCT atlas format, 90–95 % smaller than JSON atlases: relevant to the
  SpriteCollab manifests later, not now.

**Migration-guide items that touch our patched seams** (MIGRATION-GUIDE.md,
v4.0.0):
- §16 Round Pixels: `roundPixels` now defaults to **false** and "only operates
  when objects are axis-aligned and unscaled"; per-object
  `GameObject#vertexRoundMode` (`off` / `safe` / `safeAuto` default / `full` /
  `fullAuto`). **R22's crisp text and name labels depend on camera-level
  rounding and integer texel scale — P4-2's spike must test `full` /
  `fullAuto` on the text sprites, and the device-pixel canvas patch must be
  rewritten against `Camera#matrix` (now includes scroll;
  `matrixExternal` / `matrixCombined` removed).**
- §1 Pipelines → render nodes: every v3 pipeline hook we cast into is gone;
  "do not make direct WebGL gl calls".
- §3/§4: BitmapMask → `filters.internal.addMask()`; the title logo mask and
  `setTintFill` → `setTint().setTintMode(Phaser.TintModes.FILL)`.
- Not covered by the guide: ESM / global `Phaser` (P4-0 stands), Text
  resolution, Scale manager and DPR, tweens/timers/random — the local
  measurement branch (§4.2) is the evidence for those.

**Docs for agents:** there is no Phaser API MCP usable here. The "Phaser Game
Agent MCP" (`npx @phaserjs/game-agent`) is a paid cloud game builder
(credits), and the Phaser Editor MCP needs Phaser Editor. `https://docs.phaser.io/llms.txt` (HTTP 404) and `llms-full.txt` (HTTP 404) — not served; use the API docs at `https://docs.phaser.io/api-documentation/api-documentation` and the migration guide.

## §14 The upgrade (P4-2 … P4-6, fleet job #1313, 2026-09-25)

pmd-online runs on **`phaser: 4.2.1`** (exact, D5). The singularity lockfile
is the operator's to regenerate from that pin (P4-6); nothing here edits it.

### What changed, per step

- **P4-2, the gate.** `device-pixel-canvas.ts` wraps ONE v4 entry,
  `renderer.render(scene, children, camera)` — the per-scene-camera call into
  the `Camera` render node. For the pass the camera is a device-px camera:
  `matrix` and `matrixCombined` take the render scale on their output,
  `matrixExternal` moves only its translation, and `_x/_y/_width/_height`
  (which the node turns into its scissor, framebuffer size and background /
  flash / fade rects) scale with them; `finally` restores all of it. Not the
  render node itself: a filtered game object runs a NESTED pass through the
  node with a parent transform already in device px. World text keeps
  `vertexRoundMode = 'fullAuto'` (v4's per-object rounding) but draws through
  a corner-snapping Transformer (`canvas-text.ts`): v4 rounds the four
  vertices separately, which put a label drawn off its raster zoom at
  0.4943 texel/device px instead of 0.5 (`square-z2`); v3's `setQuad` rounded
  the corner and moved the quad, and so does this. `world-text-probe` reads
  the quad off the text's Transformer node. Also found: v4 copies
  `renderWebGL` into `_renderSteps` at construction, so the v3-era
  instance wraps (the text snap, the probe) silently never ran.
- **P4-3.** `camera-jitter-model.ts` re-derived from v4's `Camera#preRender`
  (no scroll floor; scroll baked into `camera.matrix`) and the NEAREST
  sampler (a sprite still lands on `Math.round(screen)` at an integer texel
  scale). `camera-pixel-grid` kept, and now moves this frame's `matrix` /
  `matrixCombined` / `midPoint` / `worldView` with the snap (v4 has already
  built them from the unsnapped scroll). The speech bubble no longer floors
  its anchor: v3 floored every sprite (`MultiPipeline.batchSprite`), v4
  floors none, and a floor would re-open the 2026-09-23 gap.
- **P4-4.** Accessory atlas via `textures.createCanvas`; title shine via
  `filters.external.addMask(face)`; the darkness RenderTexture calls
  `render()` — after every move of its shared eraser too, because v4 buffers
  a DRAW command holding the game object BY REFERENCE; the type-only
  errors (`fillPoints`, `anims.get`, `make.image`, the loader's native
  `Set`s). No `setTintFill` exists in `src/`. The weather TileSprite needed
  nothing: on v4 WebGL `texture.key` IS the art and every `displayTexture`
  read was already `?.`-guarded with that fallback.
- **P4-5.** `patchPhaserGamepadPlugin` retired — v4.2.1 ships its guards;
  `phaser-gamepad-upstream.spec.ts` holds Phaser's REAL prototype (loaded
  from source by path) to the sparse-array cases, which throw on 3.90.
  Test doubles gain `TintModes` / `setTintMode`.
- **P4-6.** `pnpm run test` 527 files / 7,449 tests (the four goldens, 17
  tests, identical); `tsc` app + spec 0; `eslint .` 0;
  `validate:story-keys` 0; Playwright `ui-scale-probe` (6), `fishing-3d`,
  `restaurant`, `dungeon-run`, `landing-round-trip`: 10 / 10.

### The gate (R22, `ui-scale-probe.spec.ts`, real DPRs)

| DPR | device box | render scale | every resting label + the bubble |
|---|---|---|---|
| 1 | 1280×720 | 0.6667 | 1.0000 texel/device px, offset 0.000 |
| 1.25 | 1600×900 | 0.8333 | 1.0000, 0.000 |
| 1.5 | 1920×1080 | 1.0000 | 1.0000, 0.000 |
| 2 | 2560×1440 | 1.3333 | 1.0000, 0.000 |

Negative control: the same build with world text left at `safeAuto` fails
DPR 1 (`↑ Guild Grounds` offset 0.333).

### P4-1 frames, v4 against v3 (differing px, % of frame)

Two baselines: the committed reference, and a v3 capture of TODAY's main
(same scripts, `ng build --configuration e2e` of main on 3.90.0) — the café
changed on main after the reference (restaurant R23), which v3-today shows at
0.95 % against the reference and 0 everywhere else.

| frame | DPR 1 vs reference | vs v3-today | DPR 2 vs reference | vs v3-today | why |
|---|---|---|---|---|---|
| `square-z4` | 14 (0.002) | 14 | 29 (0.001) | 29 | ok; text grid identical |
| `square-z2` | 686 (0.074) | 686 | 1,671 (0.045) | 1,671 | only the two minified (0.5 texel) sign labels; grid identical |
| `square-z1` | 227 (0.025) | 227 | 731 (0.020) | 731 | ok; grid identical |
| `north-walk` | 1,195 (0.130) | 986 | 3,898 (0.106) | 4,471 | the walker and the Stadium cones: v4 floors neither the lerped scroll nor the sprite |
| `cafe` | 9,255 (1.004) | 588 (0.064) | 39,102 (1.061) | 4,403 (0.119) | R23 content; the rest is tile-edge pixels |
| `club` | 27,557 (2.990) | 14,521 | 258,229 (7.005) | 157,154 | cone EDGES only (the sweep is 1.4 % / 6.9 % v3-against-v3); ADD interiors unchanged |
| `dungeon-fog-dark` | 0 | 0 | 0 | 0 | after the `render()` fix (40 % before it) |
| `dungeon-rain` | 0 | 0 | 0 | 0 | |
| `lakeside-3d` | 0 | 0 | 0 | 0 | |
| `dialog-200` | 0 | 0 | 0 | 0 | |
| `title` | 2.7 % | 2.7 % | 1.7 % | 1.7 % | v4 shine/filter pixels; painting now pinned |
| `main-menu` | 0.0 % | 0.0 % | 0.0 % | 0.0 % | painting now pinned; no renderer diff |

`diff.mjs`: "world text grid identical in all 7 frames that have one".

**The paintings are the harness, not the renderer.** The parity capture pins
the committed v3 reference pair — menu `feature/main-menu/4.png`, title
`feature/main-menu/1.png` — through its capture-only `__parityConfig.paintings`
hook. Phaser 4 may draw a different number of `Math.random` values (texture
UUIDs) before the preloader runs, but the two captures now load the same art;
the live picker remains random outside the capture hook. The remaining title
diff is the v4 shine/filter port, while the menu is pixel-identical here.

### Jitter (the model, `pnpm run measure:camera-jitter`, zoom 5, 60 frames)

| camera | reversals, steady clock | spread | reversals, ±10 % clock | spread |
|---|---|---|---|---|
| world-pixel floor (v3 `roundPixels`) | 31 / 31 | −2..8 | 32 / 32 | −3..9 |
| screen-pixel grid (ships, kept) | 0 / 0 | 0..7 | 14 / 14 | −1..7 |
| Phaser 4 alone (no grid, sprites on the pixel grid) | 0 / 0 | 0..7 | 7 / 7 | −1..7 |

The 2026-09-17 hub numbers are Arcade stepping (the 48px wall snap, the 15
stationary frames at 144 Hz), which v4 leaves as it was (`World.js` /
`Body.js` differ only by an internal `Set`); their replay harness was never
committed, so they were not re-run. A live `__pmdTestApi.renderJitter` walk
on the v4 build ran (0–3 reversals per 60-frame sample, holding each arrow in turn)
but is not a clean A/B and is not claimed as one.

### Bundle (production build, gzip 9 / brotli 11)

| | v3.90.0 (main) | v4.2.1 | Δ |
|---|---|---|---|
| Phaser chunk raw | 1,209,377 B | 1,388,786 B | +179,409 (+14.8 %) |
| Phaser chunk gzip | 330,908 B | 370,036 B | +39,128 (+11.8 %) |
| Phaser chunk brotli | 264,947 B | 296,447 B | +31,500 (+11.9 %) |
| All JS gzip | 2,681,978 B | 2,720,887 B | +38,909 (+1.5 %) |
| Initial bundle | 59.01 kB | 59.01 kB | 0 |
| Chunks assigning a global `Phaser` | 1 | 0 | |
| `Module 'phaser' … is not ESM` warning | yes | no | |

### Behavior (decided)

- **The dungeon keeps its screen-pixel grid** (parity, D3/D6), although the
  model rates Phaser 4 alone at least as well. Retiring it is one line in
  `followDungeonLeader`, with the table above as the before/after.
- **Districts and the square move more smoothly than on v3**: v3 floored
  their lerped scroll to a world pixel (the table's first row at zoom 3–4);
  v4 does not, and nothing re-adds it.
- **World text rounds its corner and keeps its size** (v3's rule), not v4's
  per-vertex rounding.
- **The title shine is an EXTERNAL mask.** The face is captured through the
  scene camera; only an external filter samples it in that space.

### Known follow-ups (not blocking parity)

- **Resolved in #826 (2026-09-25): the title shine renders through its glyph
  mask at DPR 1 and 2.** Phaser's default context-focused filter camera kept
  the shine source in scene coordinates, while the external mask captured the
  face with the device-scaled scene camera. The resulting UV spaces only
  overlapped by accident at some render scales. The title now sets
  `shine.filtersFocusContext = false`, so the filter camera focuses on the
  shine's own bounds and includes the parent/container and device-scale
  transform used by the mask. The mask remains at `scaleFactor = 1`: Phaser
  sizes its dynamic texture from the filter target's backing dimensions, so
  multiplying by DPR would overscale it. The render-seam test captures a
  center-crossing shine at 1280×720 / DPR 1 and 2560×1440 / DPR 2, compares the
  visible and hidden captures against the copied mask alpha, and checks that
  world-text rasters still cover one device pixel per texel. The v3 title
  never drew the shine, so this remains a v4-only enhancement.

  **Performance evidence:** at those two viewport/DPR pairs, the external
  mask texture exactly matches the output backing size (921,600 and 3,686,400
  texels), with no additional DPR multiplier. Phaser's focused source camera
  measures 45×202 and 48×219 pixels respectively; the filter output remains
  the full backing target. This is a render-target size measurement, not a
  wall-clock GPU benchmark, and the text raster and camera pixel grid are
  unchanged.
- **Rain at DPR 2** matched here, but v4 draws TileSprites with a new shader;
  keep an eye on it in the soak.
- **Painting identity is pinned in the parity capture.** `capture.mjs` injects
  menu 4 and title 1 through `__parityConfig.paintings`; the preloader uses
  those values only when the capture hook is present and keeps production
  randomness unchanged. A front-door repeat was 0 px at DPR 1; the menu
  matched the v3 reference at both DPRs, leaving only the known title shine
  pixels to compare.
