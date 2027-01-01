# 67 — The base camp in 3D: the Forest pilot, as built

_Provenance: written 2026-11-02 by automated job 4776, the last child of #3303,
from the merged code at `16ebff8c` (pmd-online `main`, #1255), read file by
file. **As built, not a plan.** Where this doc and the code disagree, the
code wins; line numbers drift, so read the file before trusting a line. The
owner's decisions are marked **Owner**; everything else marked **Decided**
was decided by the child job that built it, and its PR says so._

**Status 2026-11-05: built on all seven West-road camps, 3D by default.**
Every camp's outdoor plot has a 3D view
(`CAMP_3D_TERRAINS = ['forest', 'cavestop', 'spring', 'snow', 'garden', 'cliff', 'canyon']`),
each drawn from its own biome row (§14). A device that can draw it
(`HOME_3D_DEVICE`) opens the camp in 3D (owner 2026-11-05, §2); one that
cannot keeps the 2D camp, and J / L3 or the dock's view toggle switches
either way. `MODEL_REGISTRY` has 180 slots; 60 are shipped
(the story batch's 42, among them the house, every starter tent, the
yard pieces, the room's five and the Forest's 15 `scenery_*`, plus the
other camps' 18 `scenery_*`; uploaded 2026-11-05) and the other 120 are
placeholders (§7, §5.3). The phone-tier browser
numbers are owed (§9). §14 is how each West-road camp was built; the
Spring (§14.4) is the first with water inside the camp, the Cliff (§14.7)
the first with a drop, the Canyon (§14.8) the first with a river and a
bridge. Since the owner's 2026-11-05 decision these seven camps are the
only base grounds.

Related: doc 58 (the home in 3D: the room walk view this copies, §1, and its
parked "yard in 3D", §5), doc 56 §4 (the 3D view and its lost-context rule),
doc 65 (Friend Areas as base camps), doc 44 (the lake: the first three.js
view, its Auto quality and SwiftShader floor), doc 66 (the loading curtain,
which the view's `scene.start()` sits outside of on purpose).

---

> **No starter tents or houses since 2027-01-01** ([doc 22 §5.2a](22-home-building.md)).
> What this document says of `house_tent_*` and `house_h1s01` to `house_h1s16`
> is the record of how they were built.

> **Four camps since 2026-12-25.** The Garden, the Snow and the Canyon were
> removed with the home rebuild (`RETIRED_CAMPS` in `terrain-registry.ts`): a
> base there moves to the Forest or the Cliff with its house and yard, and
> gets one free pick. The Forest, the Cliff and the Cave Stop are laid out
> from the purchased packs (`config/camp-layout.ts`). What this document says
> of the three removed camps is the record of how they were built. Winter's
> look (`WINTER_BIOME`) began as the Snow's.

## §0 In one screen

- **The 2D plot is the game; three.js is a picture of it** (§1). `PlotScene`
  keeps simulating, headless, behind a hidden canvas. Each animation frame
  the 3D view reads one `PlotFrame` from it and draws that. The walker, the
  colliders, the prompt, E, the pickups, the party and the stories are all
  the 2D camp's.
- **Gate and preference** (§2): a pilot camp, a device that can draw it,
  the 3D switch on, the editor closed, and the camp's own stored choice,
  `pmd:camp-renderer-v2`, which defaults to 3D (owner 2026-11-05).
- **The renderer** (§3): `Camp3dScene` composes the authored heightfield, a
  procedural world round it, the house and yard drawn by the home view's own
  builders, billboarded actors, `StageSetCamera` and `PmdModelLibrary`.
  `ThreeStage` (B3D-1) landed after the camp (§3.1): `Home3dScene` composes
  it, and the camp scene still owns its renderer.
- **The ground** (§4) is an 8-bit PNG, `public/maps/heightmaps/forest.png`,
  one texel per 8 painting px, written once by a script and edited by hand
  after that.
- **The house and the yard's standing pieces are solid on Forest** (§5), in
  both views at once, because the two views are one simulation.
- **Ground pickups** (§6): three authored Forest nodes pay a starter
  material once a garden day.
- **Model slots** (§7): 180 rows in `MODEL_REGISTRY` (recounted
  2026-11-05): 60 shipped (among them all 33 `scenery_*` rows of §5.1:
  the Forest's 15 and the other six camps' 18), 120 placeholders. §7.1 lists what is drafted and what is not produced.
- **Biomes** (§14): what grows, lies and shines round each camp is its row
  in `CAMP_BIOMES` (`camp-biome.config.ts`); the Forest's row is the
  pilot's values by reference. The rollout plan for the other camps, with
  the models each needs, is §14.3.
- **Stories play in 3D** (§8). The director's camera drives
  `StageSetCamera.cinematic`, and the cast is drawn from the frame.

---

## §1 The model: one simulation, two pictures

**`PlotScene` keeps simulating headless, and three.js draws a `PlotFrame`.**
This is doc 58 §1.2's walk-mode model, generalized from the room to the
outdoor plot (B3D-2, #1237).

- **The loop.** While the camp is in 3D, `PhaserLoopPark.simulate`
  (`shared/lib/rendering/phaser-park.ts`) keeps Phaser on
  `Game.headlessStep`. Its canvas is hidden, never destroyed. Arcade
  physics, the walker's keys and pad (Phaser's own listeners), the walk-up
  prompt and every verb run exactly as they do in 2D.
- **The facts** (`PlotFacts`, `features/home/services/camp-3d-walk.service.ts`)
  are read once when the view opens: the painting (texture key, CDN path,
  map size), `yardOrigin`, the yard room and its pieces, the house on its
  door (`home3dYardHouse`), and the road sign. `PlotScene.campFacts()`
  builds them.
- **The frame** (`PlotFrame`, same file) is read once per animation frame:
  the leader, the ghosts on this plot (`roomPeers`, each in its town coat),
  residents (none outdoors), the prompt (null whenever the 2D prompt is
  hidden), the chat lines, the ground pickups, a story's cast
  (`stageActors`), and Phaser's main camera (`camera`: its center and
  whether it follows the walker). `plotFrame()`
  (`features/home/scenes/plot-frame.ts`) is the pure builder, the twin of
  `roomFrame()`.
- **The vocabulary is shared with the room.** `WalkActorFrame`,
  `WalkKeyedActorFrame`, `WalkLeaderFrame`, `WalkPromptFrame`,
  `WalkChatLine`, `WalkPickupFrame` and `WalkStageActorFrame` live in
  `features/home/services/walk-frame.ts`. `Home3dRoomFrame` and `PlotFrame` are
  both built from them, so a ghost or a bubble is drawn the same way
  indoors and out.
- **Units.** A frame is in plot-world px, the painting's own pixels, with no
  origin to subtract (unlike the room, which is in cell space). Height is
  never in the frame: the renderer puts every point on the heightfield
  (`CampHeightfield.toWorld`). The world scale is the home view's, 0.5
  world units per 16 px cell (`CAMP_3D.worldPerPx`), so the house and the
  yard's pieces stand on the camp at the size they already have.
- **The source.** On a pilot camp, outdoors, `PlotScene.attachCamp3d()`
  registers `{ facts, frame }` with `Camp3dWalkService.attachSource` once
  the plot stands, and detaches it on shutdown. Every scene exit awaits
  `Camp3dWalkService.leavePlot()`, which resolves only once the view has
  disposed and Phaser is awake. It is awaited as `Home3dWalkService.leaveRoom`
  is.
- **The view** (`features/home/view-3d/camp/camp-3d-view.component.ts`, lazy) fetches
  the heightmap and the garden day, builds `Camp3dScene` on its own
  canvas, steps the camera input after each drawn frame (`framed`), and
  floats the prompt and chat chips through the drawn camera
  (`Camp3dScene.plotToCanvas`). It reads the town's clock for the time of
  day every `CAMP_3D.timeCheckMs` (1 s) as a blend of the three rows
  (`campTimeAtTime`, `CAMP_3D.timeCurve`; §3.4, "Look").
- **The host** (`features/home/ui/camp-3d/camp-3d-walk-host.component.ts`)
  is mounted from `phaser-game.component.html` while the camp is offered,
  open or interrupted, and holds the view behind one `@defer`. The HUD dock's
  slot 10 shows "2D view" in 3D and "3D view (preview)" in 2D. The room walk
  host uses the same slot, and the two are never up together.
- **The way out.** A lost context, a failed heightmap fetch, a throwing
  build or a throwing frame disposes the scene, wakes Phaser and emits
  `lostContext`. The service then shows the host's alert and stores nothing
  (doc 56 §4: a backgrounded phone tab is not a choice).

## §2 The pilot gate and the preference

`Camp3dWalkService` (`Home3dWalkService`'s shape, on `FullViewHost`) decides
only whether the 3D view is up. `offered` is true when ALL of these hold:

1. a source is attached (an outdoor plot is standing);
2. the camp is in the pilot: `CAMP_3D_TERRAINS` in
   `shared/config/camp-3d-pilot.config.ts`, read through the
   `CAMP_3D_PILOT_TERRAINS` token so a spec can move a camp in or out;
3. the device can draw it: `HOME_3D_DEVICE()` is null (asked once per
   attach, since the check makes a trial WebGL context);
4. the 3D switch is on: `Home3dOverlayService.enabled()`;
5. the home editor is closed (`HomeEditorStore.open()`).

The view is OPEN when it is offered, the camp preference is `3d`, and no
context has been lost on this visit.

- **The preference** is `CampRendererPreferenceService`
  (`features/home/services/camp-renderer-preference.service.ts`), localStorage key
  `pmd:camp-renderer-v2` (`CAMP_RENDERER_STORAGE_KEY`). It is its own choice,
  separate from the room's (`home-renderer-preference.service.ts`), because a
  player who likes the 3D room may still want the painted camp.
  - **Decided (owner 2026-11-05): the default is 3D** on a device that
    passes `HOME_3D_DEVICE` (WebGL2, `MAX_TEXTURE_SIZE` >= 2048, no
    Save-Data). That includes a software rasterizer: Auto draws it on the
    `software` row, 15-21 fps against §9.2's floor of 15. Anything else
    (no WebGL2, Save-Data) keeps the 2D camp. B3D-2's 2D default is gone;
    choices stored under it (`pmd:camp-renderer`) are dropped once, unread,
    so everyone starts from the new default and a choice made since sticks.
  - **2D-only mode (owner 2026-12-21).** A device that cannot draw 3D, or
    a camp whose 3D failed this session, gets ONE default 2D camp
    (`DEFAULT_TERRAIN`, none of the yard's pieces, beds or flowers, at home
    and on a visit alike) with nothing customizable (no Decorate, no ground
    picker, no ground ware) and a notice once per visit asking for a bug
    report (`View2dOnlyService`, `View3dFallbackNoticeComponent`). The 3D
    furniture has no 2D art. The save is never changed by it. The one piece
    there is the owner's Crafting Table, beside the house, as they could craft
    nowhere else (2026-12-30, `plainCampTable`).
  - **The simple camp by choice (owner 2026-12-29).** Settings → Video
    offers the same 2D camp and plain house to everyone
    (`View2dOnlyService.choose`, localStorage `pmd:simple-camp`, per device).
    Switching asks first: it cannot be decorated, nothing placed is lost, and
    3D is there again at any time. Going back asks nothing: the same switch,
    or the camp's "3D view" (J / L3). It is no failure, so it shows no notice
    and fetches no 3D file. Where the packs are, the simple house is not the
    furnished one, so choosing 3D in there lets the player out onto the camp.
  - The arrival's curtain lifts onto the camp's first 3D frame with its
    house and yard models standing (`Camp3dWalkService.holdFirstFrame`,
    within `HOME_3D_WALK.firstFrameSettleMs`): a placeholder card waits out
    of the scene for its model and stands in only for a slot with none.
  - Presentation only: it never enters the save, a home snapshot or a party
    message, so a visitor never inherits it.
- **What stores a choice.** J / L3 (`toggle`), the dock's "3D view
  (preview)" (`to3d`) and "2D view" (`to2d`) do. A lost context does not.
  The view stays 2D until the player leaves the plot or presses the toggle.
- **Adding a camp to the pilot** is one row in `CAMP_3D_TERRAINS`, plus that
  camp's heightmap (§4) and its biome row (§14). Read §5 before also adding
  it to `PLOT_PROP_COLLIDER_TERRAINS`; §14.2 is the whole checklist, as the
  Cave Stop went in.

## §3 The renderer

### 3.1 `ThreeStage` (B3D-1) — extracted from the home, 2026-11-03

**Update 2026-11-03:** `ThreeStage` now exists
(`shared/lib/three/three-stage.ts`, spec beside it), extracted from
`Home3dScene` with no behavior change, and `Home3dScene` composes it. The
billboard registry moved with it, as `PmdActorBillboards`
(`shared/lib/three/pmd-actor-billboards.ts`), which the camp already uses.
`LakesideScene` composes it too now; `Camp3dScene` is not on the stage
yet. The rest of this section is what was true before, and still is for the
camp.

#3303's plan had a B3D-1, `ThreeStage`: a shared renderer, loop and
lifecycle that `Camp3dScene` would compose. **It never landed** before the
camp shipped (searched 2026-11-02). #1250's handoff says the scene took
`Home3dScene`'s lifecycle "because B3D-1's ThreeStage has not landed", and
nothing replaced it later. What a `ThreeStage` would have shared lives in
each scene today, in the same shape:

- one `WebGLRenderer` on the view's canvas, created in a protected
  `createRenderer` (the GPU boundary a headless spec overrides);
- a RAF loop that asks for the next frame only after this one drew, and hands
  a throw to `onFrameError` instead of letting it escape;
- `resize(width, height, dpr)` in device pixels;
- a `bench(ms)`: frame times against wall time, for the probe and the test
  API (`ThreeAutoQuality` is deleted; Auto is `GraphicsAutoRun`, fed the
  view's drawn frames, §9.2);
- `dispose()`, which frees every geometry, material, texture and render target
  and then calls `forceContextLoss()`. A throw during the build frees what was
  built and the context before it rethrows.

`Home3dScene` (`features/home/view-3d/home/home-3d-scene.ts`) and `Camp3dScene` both
carry all of this. `LakesideScene` (`features/fishing/view-3d/lakeside-scene.ts`)
has an older, looser version: its own renderer, a `bench`, and a dispose
that ends in `forceContextLoss()`. When the next view arrives, extract the
lifecycle then; §13 item 1 has the details.

### 3.2 `StageSetCamera`

`shared/lib/three/stage-set-camera.ts`, numbers in `STAGE_SET_CAMERA`
(`shared/config/stage-set-camera.config.ts`). B3D-4, #1244.

It is the camera of a diorama seen from the front, which the player may lean
round a little but never walk behind. It is plain numbers with no three.js and
no DOM, like `Home3dStageCamera`. `step(dt, follow)` returns an `OrbitPose`,
`pivot` is the ground point it orbits, and the scene puts the pivot at the
ground's height plus `CAMP_3D.view.pivotRise` and calls `placeOrbitCamera`.

- **The pitch** is fixed at 0.9 rad. No input moves it.
- **The azimuth** sits on one of `stops`, `[-0.4, 0, 0.4]`. `turn(±1)` goes
  to the next stop over `turnSec` (0.35 s, smoothstep) and clamps at the
  ends with no wrap. The constructor refuses any stop past
  `STAGE_SET_MAX_AZIMUTH` (π/4), so the far side of the set, which nobody
  painted, is out of reach whatever the input.
- **The zoom** is `Home3dStageCamera`'s: `zoom`, `zoomStep`, `wheel`,
  `zoomTo` and `fitTo` (which sets where `recentre` returns), clamped to
  3–14 world units and damped as `1 - exp(-damping·dt)` with damping 10.
- **The follow** waits until the target leaves a 0.5-unit dead zone, then
  eases.
- **`cinematic(goal)`** takes the pivot (and the distance and stop, if the
  goal names them) until `release()`, which eases back to the player's
  framing. Input during a cinematic still moves the player's goal, and the
  release lands there.
- **Reduced motion** snaps every ease: a turn, the zoom, the follow, and a
  cinematic and its release.

It is a sibling of `home-3d-stage.config.ts` rather than a key in it, so the
home's camera and this one never edit the same const (doc 58 §1.4's reason).

**The camp passes its own numbers** (`CAMP_3D.camera`, owner 2026-11-04: "the
camera can be positioned better"): pitch 1.04 (lower, after the slice's 1.1),
start distance 8.5 under a 35° lens (was 6 under 40°), zoom 4–15, damping 5
and a 0.35 dead zone for a softer follow, a 0.45 s turn. The stops, and so
J/L3 and the turn keys, are the stage set's.

### 3.3 `PmdModelLibrary` and `MODEL_REGISTRY`

`shared/lib/three/pmd-model-library.ts` and `shared/config/model-registry.ts`.
B3D-5, #1245, with the slots in B3D-11, #1254.

- **The registry** maps id → `{ path: 'models/<id>.glb', scale, yOffset,
  status, tiered? }`. A `placeholder` row has no file. A `shipped` row must
  have a `kind: "model"` credit row at the same path in
  `public/asset-attribution/manual.json`, which `model-registry.spec.ts`
  enforces and `docs/asset-attribution.md` documents. A `tiered` row ships one
  GLB per video tier, `models/<id>.<tier>.glb` (`phone`, `desktop`, `high`,
  `modelFilePath`), loaded at the tier `GraphicsSettings.modelTier` names
  (§9.1).
- **`load(id, placeholder)`** returns the caller's placeholder itself, **with
  no request at all**, for a row that is not shipped. For a shipped row it
  HEAD-checks the CDN URL (`BALANCE.modelHeadTimeoutMs`, 8 s), then fetches it
  (`BALANCE.modelFileTimeoutMs`, 30 s), parses it and returns a clone. Every
  placement shares one model's geometry and materials.
  - A 404 or a failure is the placeholder, remembered for the session
    (`sessionMisses`).
  - A timeout goes to the injected `onTimeout`. The camp view wires that to
    `ConnectionHealthService.record('timeout', …)`, because a slow edge is
    the banner's business and never a 404.
  - **A tiered row** (#3531) tries its tier, then each tier BELOW it, never
    above (`model-tiers.ts`, `modelFileCandidates`). The CDN's
    `models/manifest.json` lists each model's tiers with their byte sizes
    (`scripts/derive-model-tiers.ts` writes it): a listed file is fetched
    with no HEAD, an unlisted tier is skipped, and a model the manifest does
    not name (or no manifest) is HEAD-checked tier by tier. `setTier` moves
    later loads, and `releaseUnused` frees the files nothing stands as any
    more. Bytes the 2D camp fetched ahead (`ModelPrefetchService`) are taken
    instead of downloaded.
- **The loaders are lazy.** `createGltfParser` reaches GLTFLoader,
  DRACOLoader and, given the view's renderer, KTX2Loader only by dynamic
  `import()`, so they form their own chunks and load only for a shipped slot
  (`pmd-model-library-chunk.spec.ts`, 41,092 B gzip together). Both decoders
  are served by the app itself: `angular.json` copies three's
  `examples/jsm/libs/draco/gltf` to `/draco/` (`DRACO_DECODER_PATH`) and its
  Basis transcoder to `/basis/` (`BASIS_TRANSCODER_PATH`), both lazy in the
  service worker (`ngsw-config.spec.ts`).
- **Owner, 2026-11-02: models render SMOOTH**, with linear texture filtering
  and normal shading, never nearest-filtered, whatever the file's samplers
  say. The library sets both. A file's front faces +Z, where the camp's
  camera looks from.
- `dispose()` frees every geometry, material and texture the library made,
  and the Draco workers. The scene disposes the library with itself.

### 3.4 `Camp3dScene`: what it draws

`features/home/view-3d/camp/camp-3d-scene.ts` (B3D-9, #1250). It was rebuilt in the
same PR to match the owner's approved vertical slice (2026-11-02: pmd-online
draft PR #1243, branch `pilot/camp-3d-tripo-models`,
`docs/art/camp-3d-tripo-pilot/README.md`, "Vertical slice: technique +
settings"). Every number is in `CAMP_3D` (`features/home/config/camp-3d.config.ts`).

- **Ground.** `campWorld()` (`camp-world.ts`) is the authored heightfield
  inside the camp, where the walker stands. Outside it, fbm hills climb to a
  valley rim, with a path cut toward the camera and a pond bowl off the west
  edge. `buildCampGround()` (`camp-3d-ground.ts`) draws it as one
  vertex-colored mesh (grass, dirt, rock, sand and mud) in one draw. Step 3's
  painting drape (`camp-terrain.ts`) was deleted for it.
- **World.** `CampFoliage` (`camp-3d-foliage.ts`, `camp-3d-foliage-geometry.ts`,
  `camp-3d-materials.ts`) draws instanced oaks and conifers, with baked
  billboards past the impostor distance, plus grass, flowers, ferns, bushes
  and rocks. **Every material is opaque**: leaves are cut out with
  `alphaTest` 0.5 and alpha-to-coverage, never `transparent`, because the
  owner saw see-through trees in the slice. The forest grows only where the
  2D camp is not walked: off the camp's edge, or on its tree bank. One wind
  vertex shader and a rim light are added through `onBeforeCompile`.
  `CampPond` (`camp-3d-water.ts`) uses the lake's waves, ripples and sky,
  extracted to `shared/lib/three/water-shaders.ts`.
- **Look.** `CampLook` (`camp-3d-look.ts`) has a hemisphere fill, one
  directional light, a gradient sky dome, linear fog and ACES tone mapping,
  set from the biome's three rows (`day`, `golden`, `night`). Sprites are
  unlit, so each row carries an `actorTint`. Since 2026-11-18:
  - **A smooth curve on the town's clock.** The light is a BLEND of the
    rows (`CampTimeBlend`, `camp-time-of-day.ts`). `CAMP_3D.timeCurve` gives
    the blend at each of the town's lighting keyframes, and between two
    keyframes it eases on the town's own curve (`lightingSpanAtMinute`,
    the clock `Home3dScene`'s yard reads through `lightingAtTime`). It is
    the night until 05:00, warms through the morning (07:00 is 0.6 day, 0.4
    golden), is the day at 10:00, warms through the afternoon to golden
    hour at 16:00, is mostly night by dusk at 19:00 (0.4 golden, 0.6 night)
    and wholly night at 21:00. Colors mix in sRGB, so a half-way dusk is as
    deep as it looks; intensities, exposure and angles mix linearly, and the
    light's direction is the weighted, normalized sum. "Always daytime" is
    the day row; Reduce Motion changes nothing, because the blend is light,
    not motion. The view reads the clock every second (`timeCheckMs`), and a
    blend within 1e-4 of the one drawn is skipped.
  - **What the blend moves.** The sun or moon (direction, color,
    intensity), the hemisphere, the fog, the sky's uniforms, the exposure,
    the foliage's `uRim` and `actorTint`. It also moves the fire's light and
    glow (`timeFactor`), the light columns and exit beacons (`strength`) and
    the water (light, sky, and its colors eased to the night's). Each mixes
    its own per-row table (`mixByTime`). All of these are uniforms or light
    properties, so a blend compiles no program.
  - **The billboards.** The forest's impostors are baked again only when
    the nearest row changes (`nearestCampTime`). That happens three times a
    day: about 06:08, 13:01 and 18:05. Between bakes each impostor's
    `MeshBasicMaterial.color` is the light now over the light at the bake,
    per channel (`CampLook.meanLight`: half the hemisphere's sky and ground
    plus a quarter of the sun, the mean a round tree takes), so a far tree
    keeps step with the blend for a color uniform.
  - **The moon.** At night the directional light is the moon: cool
    (`0x9db4ff`) and higher (46°). On a tier with a shadow map, its shadow
    is softer and fainter (`shadow.moon`: PCF radius 7 and intensity 0.45,
    against the sun's 4 and 0.72), eased in with the night's share. Both are
    uniforms of three's 5-tap Vogel PCF, so the cost is the same. Its rim
    (`rim`, `rimStrength` 0.5) lights the foliage (`uRim`, as before), the
    standing cards and the actors. No light is added. The actors' rim is
    `PmdBillboard`'s one-texel edge (`aimBillboardRim`, shared with the
    lakeside), aimed at the light every draw at `CAMP_3D.look.actorRim`. The
    cards' rim is the same edge test on the card's picture
    (`rimCard`, `camp-3d-materials.ts`: the yard's card pieces, the pickups
    and the road sign) at `cardRim`, added as light times the albedo. The
    rims burn at every hour, at each row's strength, as the foliage's
    always did.
  - **The grade.** Golden hour is warmer: a lower, more orange sun, the
    haze (the horizon, which is the fog) warm under a blue zenith, and a
    warmer bounce. Each biome keeps its identity (the Cave Stop grayer over
    the slate, the Spring a pale mist, the Snow a rose alpenglow, the Canyon
    the reddest). Dusk is deeper because it is mostly the night's row,
    mixed in sRGB. `camp-3d-biome.spec.ts` ("the grade") holds all three:
    every golden haze between 10° and 45° of hue, the identities, and dusk
    under half of golden hour's light. The tone mapping stays ACES, reviewed
    on the rows' own grass, dirt, sprite white and sky (the curves in JS,
    not screenshots). AgX grayed every row (about −0.1 value and −0.15
    saturation at the same exposure), so every biome would need a regrade.
    Neutral kept the authored sky but pushed the grass to saturation
    0.83-0.93. ACES with the warmer golden row takes the golden horizon from
    a gray (hue 212°, saturation 0.04) to a warm haze (34°, 0.13).
  - **Cost per tier** (all four `GRAPHICS` rows and the software row).
    Draws are unchanged: `camp-3d-scene.spec.ts`'s exact budgets did not
    move. Shader cost is unchanged except on a standing card with a picture,
    which takes one more texture fetch and a few ALU per fragment (one
    program, `camp-card-rim`). The billboards' rim fetch already ran with a
    black `uRim`, and the impostors' color multiply was always in
    `MeshBasicMaterial`. Impostor bakes are three a day on every tier
    (≈0.002 a minute), as with the old phase switch (07:00, 16:00, 21:00).
    The CPU side is a ~30-color blend once a second, plus one camera-basis
    read a draw for the rim.
- **Props.** `Camp3dProps` (`camp-3d-props.ts`) draws the house through
  `Home3dHouseFacade`. The yard's pieces come from `home3dPieces` (the room's
  own layout) and are drawn by `home3dPieceMesh` (the room's own builder),
  laid with the grid's top-left on `yardOrigin` and their feet on the
  heightfield. It also draws the frame's ground pickups (`syncPickups`) and
  the road sign as a card. Each prop asks its model slot first (§7).
- **Actors.** The leader, ghosts, residents and a story's cast come from
  `camp3dActors()` (`camp-3d-actors.ts`), drawn through `PmdActorBillboards`
  and `PmdBillboard` with their feet at the heightfield's height. Their ids
  are the room's (`leader`, `peer:<id>`, `roster:<id>`), plus `stage:<id>`
  for a cast member.
- **Settings.** `setGraphics(settings)` applies a row of `GRAPHICS`
  (`shared/config/graphics.config.ts`, the slice's Low/Medium/High/Ultra
  table, #3531). That covers the pixel ratio (`graphicsPixelRatio`:
  `min(dpr, 2) × renderScale`), the sun's shadow map, the cover's share, the
  draw and impostor distances, and AO and bloom. AO and bloom go through a
  post chain (`camp-3d-post.ts`, GTAO + UnrealBloom + OutputPass) that is
  its own lazy chunk, loaded the first time a setting asks for it. The
  yard's contact blobs show only while there is no shadow map.
- **Nothing here adds a rule or a collider.** The camp's mechanics are the
  2D plot's.

## §4 The heightmap, and how to re-author it

**The artifact is the PNG**, `public/maps/heightmaps/forest.png`: 8-bit
grayscale, one texel per `CAMP_3D.texelPx` (8) painting px, so 63×69 for the
504×552 Forest painting (B3D-3, #1241). It ships with the build beside the
map JSON (`campHeightmapUrl`: `maps/heightmaps/<camp>.png`), under `/maps/**`,
which the service worker's `local-assets` group already caches.

- **What a texel means** (`camp-heightfield.ts`, pure): a texel's value is the
  height at the center of its 8 px square, and 255 stands
  `CAMP_3D.heightWorld` (1.25) world units up, which is 40 painting px of
  rise. Between centers the ground is bilinear, and past the outermost
  centers it is held flat, so any sample is finite. `decodeCampHeightfield`
  gives the height, slope and normal at any plot px, and `toWorld` maps a
  plot px to a world point. The walker is told about the same ground that
  is drawn.
- **Decoding in the browser** (`loadCampHeightfield`, `camp-heightmap.ts`)
  uses `createImageBitmap` with `colorSpaceConversion: 'none'` and no
  premultiply, and reads the red channel (`grayFromRgba`). A texel's byte is
  therefore the byte the script wrote. A failed fetch or decode is a failed
  mount, the lost context's way back to 2D.
- **The first pass is a script**: `pnpm run author:camp-heightmap <camp>`
  (`scripts/author-camp-heightmap.ts`, from the camp's `public/maps/<camp>.json`).
  It draws:
  - the clearing, a gentle rise south to north with soft ripples
    (`CAMP_3D.author`);
  - the obstacle band joined to the map's border (the edge trees), raised as a
    bank that ramps up over `bankRampTexels`. Interior colliders (a tent, the
    campfire) stay at ground level;
  - the camp's largest yard square round the `house` point
    (`campYardSquare`, the camp's own limit, §4.1), flat at the door's height
    and blended out over `yardBlendPx`, so no piece on any yard it sells
    leans.

  It writes the PNG with `node:zlib`, because the workspace has no PNG
  dependency. **It refuses to overwrite an existing PNG without `--force`**,
  since the PNG is meant to be edited by hand after the first pass. `--out
  <png>` writes elsewhere for a look.
- **To re-author by hand**: open the PNG in any editor that keeps 8-bit
  grayscale (no color profile, no alpha) and paint it. Lighter is higher.
  Keep the yard square flat at the door's value. Then run
  `pnpm run test:dir src/app/features/home/view-3d/camp/camp-heightfield.spec.ts`. It
  decodes the committed PNG (`src/testing/gray-png.ts`) and fails if:
  - the size is not one texel per 8 px;
  - the yard square is not flat at the door's height on every cell the yard
    does not refuse to a map collider;
  - spawn, the door, the sign or one of the three friend-plot signs is not
    on finite ground;
  - any cell a walker reaches from the arrival point is steeper than
    `CAMP_3D.maxWalkSlope` (0.5). Reached, not merely collider-free: the
    Spring's map leaves its pool and ledge open behind a wall nobody
    crosses, and that ground is dug and raised on purpose (2026-11-04).

  The world round the camp (`camp-world.ts`) reads its rim heights from the
  same field, so nothing else needs changing.
- **A new camp's heightmap** is the script with that camp's id, then the same
  spec with a row for it. The 3D ground only needs the heightmap.
  `CAMP_3D.world.bankMinHeight` (0.64) is the texel height above which the
  forest may grow inside the camp.

### 4.1 Per-camp yard limits (#6142, 2026-12-13)

A yard is sold only as large as its camp's ground holds
(`YARD_LIMIT_BY_CAMP`, owner 2026-12-09). Forest, Snow, Cliff, Canyon and
Cave Stop hold the 19×19 (`grand`, through the 17×17 `broad`); the Spring
holds the 17×17 (`broad`); the Garden stops at the 15×15 (`full`).

- **Why Snow, Cliff and Canyon.** From the door, the nearest arrival point, road sign
  or road home is 236 px off on the Snow, 344 on the Cliff and 200 on the
  Canyon, and a 19×19 yard reaches 152. On the other four, one of them was
  inside a 17×17 (the Spring's re-lay is §14.4).
- **The Forest re-laid for the 19×19** (#6142 follow-up C, 2026-12-13,
  §14.13): its arrival, road home and road sign moved 80 px south, one
  alcove of the east tree line. Its nearest is now the road home, 155 px
  off.
- **The Cave Stop re-laid for the 19×19** (#6142 follow-up C, 2026-12-13).
  It is the smallest map (456×456), and its door (228,240) is the middle of
  a hollow 360 px wide between the walls (x 48 to 408). From the door the
  road sign (352,340) was 124 px off and the arrival point (366,304) 138,
  both inside a 17×17. The road home (`hub`, x 399) was already 171 off,
  outside a 19×19, which reaches 152 (x 76 to 380, y 88 to 392).
  - **What moved: the arrival and the sign, not the house.** The arrival is
    (388,304) and the sign (388,344), in the 28 px lane between the 19×19's
    east edge and the wall, both still at the road home. Moving the door
    would have moved every saved Cave Stop yard against the north funnel's
    colliders, which are symmetric about x 228, so a piece saved on a free
    cell could land on a refused one. The arrival lane stays open with the
    yard full: `plotPropColliders` drops the body of any piece that would
    cut the door, the sign or the road home off from the arrival.
  - The square's top two rows lie in the north bank and its next rows in the
    funnel, refused cells all, so the yard gains less than its area:
    196 free cells at 15×15, 237 at 17×17 and 278 at 19×19.
  - **Off the square:** the fallen branch (96,240 to 62,288, in the lane
    by the west wall, a walk-up radius clear of both west boulders); Sudowoodo's
    stall (76,304 to 344,406, below the square's south-east corner, its box's
    top on the yard's bottom edge); the north cave mouth 12 px further north
    (y 28 to 16), its foot just short of the square's top row. The twig pile
    and the tall grass were already below it.
  - **The campfire stays on the yard.** It is yard dressing at a cell offset
    from the door (`camp-dressing.config.ts`), inside the default 7×7 at every
    size, so no yard can be bought out from under it; moving it off a 19×19
    would stand it nine cells from the door.
  - The heightmap was re-flattened (`--reflatten-yard`: 627 texels changed,
    714 under colliders kept, flat at 87), and the fixture re-emitted
    (`pnpm run emit:map-obstacles cavestop`).
- **The Garden stays at 15×15** (#6142 follow-up C, 2026-12-13). Its yard
  is the one path past the house (§14.6), three to five cells wide, and the
  15×15 already spans that path from hedge to hedge. A bigger square only
  adds rows at the top and bottom, and almost all of it is refused cells:

  | yard | free cells | gain over 15×15 | reached from the arrival |
  |---|---|---|---|
  | 15×15 | 53 | — | 29 |
  | 17×17 | 63 | 10 | 34 |
  | 19×19 | 73 | 20 | 41 |

  One ring (15×15 to 17×17) is 64 cells, so neither size earns its place.
  The gain would also cost the arrival clearing: from the door (220,384)
  the road sign and the near edge of the road home are both 128 px off
  (inside a 17×17, which reaches 136), and the arrival point is 144. A
  17×17's new top row is the clearing the player arrives in, 8 px under
  the arrival point.
  `terrain-station-reach.spec.ts` holds the measurement ("keeps the Garden
  at 15×15") and fails if the path ever widens enough to be worth it.
  - The map's `cutscene_trigger` rect (168,288 72×8) is a PMDO leftover.
    Nothing reads it (the tutorial's thanks scene is staged round the
    arriving hero, `tutorial-thanks-cutscene.ts`), and it already lies
    inside the 15×15.
- **The heightmap.** Each camp's flat square is its own limit
  (`campYardSquare(door, camp)`). Each raised camp was re-flattened with
  `pnpm run author:camp-heightmap <camp> --reflatten-yard`. The re-flatten
  now keeps every texel under a map collider (the edge bank and its trees,
  the Canyon's river, the Cliff's drop) unless a cell the yard does not
  refuse reads it. The yard refuses a cell over a collider anyway.
  - The Snow's hand-raised pad under the dais was restored on the four
    rows the blend had sloped, as in #4606.
  - The bank's trees still stand in the square's top rows on the Cliff and
    the Canyon, over refused cells.
  - Since the Spring, the re-flatten also keeps every texel no walker
    reaches from the `spawn` point (a texel flood that stops at colliders),
    on the same terms. The Spring's pool, its shore and the woods beside it
    lie behind the wall along the shore with no collider of their own, and
    the 17×17's blend had dug up the pool's floor, dropped shore texels
    under the water's level (104) and lowered the bank under the woods.
- **What moved off the squares.**
  - Snow: the dais went from 1.55 to 1.34 and from y 218 to 197, with its
    stone mark, to fit the pad between the bank and the yard. The two
    pickups went to the strips between the yard and the drift walls.
  - Cliff: the door's lip rocks went down onto the drop (y 418).
  - Canyon: the bridge stands 22 px west of the painting's rails, with the
    water still under its deck. The north-east mesa face and shrub went
    higher on the mesa, and the Wares stall went 16 px west.
  - Forest: the arrival, the road home and the road sign went 80 px south,
    and the north and west banks' scenery and one pickup moved (§14.13).
  - Spring: see §14.4, "The 17×17".
- **The editor's camera.** It frames the 19×19 at about 18.2 on a desktop
  beside the palette. That is past the walk's 15, so `CAMP_3D.camera` has a
  `fitMaxDistance` (19) for the editor's fit alone. The walk's zoom, and the
  ground and water fades tuned to it, keep their 15.
- **Raising another camp** is that camp's row, plus its heightmap,
  scenery, pickups and stall clear of the bigger square. The specs that
  hold it are `camp-heightfield`, `camp-3d-yard-sizes`, `camp-3d-scenery`,
  `camp-pickups.config`, `wares-stall-reach` and `terrain-station-reach`,
  each over the camp's own limit.

## §5 Prop colliders, and why only some camps have them

**Off the pilot, a camp's props have no body, on purpose**
(`features/home/scenes/base-ground.ts`'s header). A collider big enough to read as
a building seals the narrow camps: there the garden is a 72 px path, and a
112 px house across it leaves a base with no way out. So in 2D the house is
drawn, feet-anchored and y-sorted, and only the yard's placement rule treats it
as solid.

In 3D a walker passing through a house reads as broken. So on the terrains in
`PLOT_PROP_COLLIDER_TERRAINS` (`camp-3d-pilot.config.ts`: the Forest, the
Cave Stop and the Spring since 2026-11-04, the Snow, the Garden, the Cliff
and the Canyon since 2026-11-05: every camp),
`plotPropColliders()` (`features/home/scenes/plot-prop-colliders.ts`, pure, B3D-7,
#1247) builds three families of box:

- **the house** (`houseColliderBoxes`): the rows above the doorway
  (`houseSolidBox`, the same box the yard refuses to pieces), and the doorway
  band down to the art's feet, cut by a `BALANCE.plotPropColliders.doorGapPx`
  (20 px) gap centered on the door. It is as wide as the footprint and never
  wider than the art, because a house is mostly roof and the eaves overhang
  ground a walker may stand on;
- **every standing yard piece** (`yardPieceBox`): one box from its rotated
  footprint, inset by `pieceInsetPx` (3). "Standing" (`isStandingPiece`)
  means `layer: 'object'` and not walkable. A floor tile, a rug, a flower bed
  or a crop bed is walked over;
- **the camp's own pieces** (`camp-dressing.config.ts`, owner 2026-11-04):
  today the Forest's and the Cave Stop's campfire, two cells right and
  three down from the door cell at every tier. It is a yard furniture row with an instance id
  `dressing:<id>`, never saved: `PlotScene` draws it with `drawPlacedItem`,
  refuses its cells to new pieces, and hands the kept ones to the 3D view
  as `PlotFacts.dressing`, which stands them on their model slot with a
  `CampFire` (light, flames, embers, smoke; Medium and up) on top. It
  yields to an owner's piece already on its cells and to the route guard,
  and then it is neither drawn nor solid in either view.

**They are live in both views at once**, whether or not `CAMP_3D_TERRAINS`
lists the camp. The 3D view draws the 2D walker, so a box that only one view
honored would be a wall in one and air in the other.

**The guard.** A yard has no door-path rule outdoors, so an owner may put a
crate on the porch. `plotPropColliders` floods the camp from the arrival spawn
(at `reachStepPx`, 4) and skips any piece whose box would cut a route the bare
camp has: the door, the sign, or the road home. The
skipped piece is still drawn and still the owner's. It just is not solid.

**Why camps join one by one**: the Forest, the Cave Stop, the Spring (its
strip is 232 px at the house) and the Snow are wide enough for the house's
boxes. The Garden is not, and its door was moved instead (§14.6). Since the
owner's 2026-11-05 decision the seven West-road camps are the only base
grounds, so every one of them must reach 3D; a camp that fails the reach
specs has its path made to work (a box shaped or a station moved within
the rules), never left out. A camp joins
`PLOT_PROP_COLLIDER_TERRAINS` only after its reach specs pass with those boxes
in (`terrain-station-reach.spec.ts`, `friend-plot-reach.spec.ts`), and the
narrow camps are exactly the ones base-ground's reason protects. Putting a
camp in the 3D pilot without its colliders would bring back the walk-through
house. Putting it in the collider list without the reach specs could seal it.

### 5.1 Scenery dressing: authored, and never solid (#3519)

The procedural forest (§3.4) is the mass of the woods. The **scenery** is the
hand-placed landscaping round the clearing: hero conifers, a fallen log,
mossy rocks and a boulder, stumps, mushroom clusters, flower bushes, ferns,
grass clumps and torch posts. These are the pilot's 15 Tripo models
(`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch).

- **Slots.** One `scenery_<kind>` row per model in `MODEL_REGISTRY`
  (`scenery(kind, size, base)`, `SCENERY_KINDS`, `sceneryModelId`), each
  `tiered`. They were committed `placeholder` and are shipped since
  2026-11-05 (§5.3). A placeholder piece (or one whose file fails) draws
  nothing, asks for nothing, and moves no tree, so with every row a
  placeholder the camp is the camp from before #3519, instance for
  instance (`camp-3d-scenery.spec.ts`, `camp-3d-foliage.spec.ts`).
- **The list.** `CAMP_SCENERY` (`features/home/config/camp-scenery.config.ts`).
  The Forest has 30 pieces in four groups: north (the trail's mouth, the
  log and boulder), west and east (along the tree bank) and south (the
  trail toward the camera, framed by two torches). Each piece has an `id`,
  a `kind`, `x`/`y` in painting px, a `yaw` in degrees, an optional
  `scale`, and a `rank`. Since 2026-11-05 every camp has its own list and
  its own kinds (§5.3); every camp is placed.
- **Standing it.** `campSceneryPlacements` (`features/home/view-3d/camp/camp-3d-scenery.ts`)
  places each piece at `CampHeightfield.toWorld`. It then sinks the piece
  under the lowest ground beneath its base (`SCENERY_FOOTPRINT[kind].base`,
  rotated as three.js rotates it) by `CAMP_3D.scenery.sink`, so a slope
  shows no daylight under it. `CampScenery` holds one group per piece and
  asks `PmdModelLibrary` for its slot.
- **Ranks follow the preset** (`sceneryShown`):

  | Rank | Shown on | Forest count |
  |---|---|---|
  | `hero` | Low and up: the frame of the set (torches, log, boulder, hero conifers) | 13 |
  | `dressing` | Low and up | 9 |
  | `detail` | rows whose cover density reaches `CAMP_3D.scenery.detailFromDensity` (0.5): Medium and up | 8 |

  So Low draws 22 pieces and Medium and up draw all 30. **The software row
  draws none, and fetches none.** A piece is asked for only the first time
  a setting shows it. Measured, the 13 heroes alone took SwiftShader from
  17.4 to 8.5 fps at the default zoom, below §9.2's floor of 15. `hero`
  marks the pieces to bring back first if a cheaper path (impostors, say)
  ever lets a lighter row draw some.
- **No double planting.** Only a piece that is shown AND whose model
  stands keeps the forest out (`CampScenery.keepOut()`: a circle of its
  footprint's corner plus `keepOutPad`). `CampFoliage.setKeepOut` hides
  every tree, bush, fern, flower and rock instance inside one. Their seeded
  placement is untouched: the random draws run in the same order, so the
  forest stays the same, and an empty list puts back every instance. The
  camera's clear arm reads the scenery's bounds beside the trees'. To later
  replace a procedural kind with a model, list its spots here and drop that
  kind's count in `CAMP_3D`; nothing else changes.
- **Never solid, and why.** (§5.4 since holds a tall piece a walker can now
  reach, by its drawn foot.) A piece adds no collider. Instead, every piece
  stands where the 2D walker can never be: on the tree bank under the
  painting's edge trees, or off the painting. A collider would change the
  2D camp's mechanics (§5's reach specs and the yard's rules) for a picture
  only 3D players see, and a model wall the 2D view does not draw is the
  invisible wall of §5.2. `camp-3d-scenery.spec.ts` enforces it. It keeps
  every footprint:
  - `WALKER_CLEAR_PX` (16 px) off every cell the walker reaches (the
    `station-reach` flood with the house's boxes);
  - off the yard square;
  - `walkUpPromptRadiusPx` off the spawn, door, sign, friend signs and
    pickups;
  - off the trail's dirt (`PATH_DIRT_PAD`) and the pond ring;
  - off every other piece.
- **Draws.** A standing model costs one draw per mesh (all 15 are one
  mesh), plus a shadow draw on rows with a shadow map. Each piece is its own
  draw, not instanced: 30 is too few to be worth an instancing path, and
  the GLBs differ.
- **Previewing staged models (dev and e2e builds only).** In a dev build, or
  the e2e build (`environment.debugHooks`), run
  `localStorage.setItem('pmd:model-preview', 'scenery_*')` and reopen the
  3D view. The library then treats those placeholder rows as shipped
  (`shared/lib/three/model-preview.ts`; a comma list of exact ids or
  `prefix*`). It still fetches `models/<id>.<tier>.glb` from the CDN, so
  point that at a staging folder: a Playwright `context.route`, or the
  local overlay server. The production build never reads the key.
- **Measured** (2026-11-04). SwiftShader, 960×540, `taskset -c 0,1`, the
  e2e build, on a loaded box (load average 10 to 16). Each pair is the
  default zoom / zoomed out. "Placeholders" is the committed state, and
  "Shipped" previews the staged `scenery_*` files:

  | Row | Placeholders | Shipped, every rank on every row (first cut) | Shipped, as committed |
  |---|---|---|---|
  | software | 17.4 / 15.6 fps | 8.5 / 10 fps | 17.5 / 14.9 fps (nothing drawn or fetched; same draws, so the difference is the box) |
  | Low | 3.7 / 3.0 fps | 3.7 / 3.2 fps | 3.7 / 3.1–3.4 fps (22 pieces, +13 / +20 draws) |
  | High | 0.2 / 0.1 fps | 1.1 / 0.4 fps | 0.9 / 0.2 fps |

  High is meaningless on SwiftShader, and it is not this change's
  question. Low did not regress.

### 5.2 No invisible walls on the map (owner playtest, 2026-11-04)

`forest.json` came from PMDO's ForestCamp ground. Its collision layer also
carried that game's tents (136..200 × 288..336 and 304..384 × 208..256) and
its campfire (304..336 × 360..384). Our camp draws none of them, so in both
views they were walls on open grass and flowers. The owner hit the
bottom-left one, under the starter tent. They are deleted from the map, and
`src/testing/fixtures/forest-obstacles.json` is regenerated
(`pnpm run emit:map-obstacles forest`).

**The rule** (`features/home/scenes/camp-map-walls.spec.ts`, for every
`PLOT_PROP_COLLIDER_TERRAINS` camp): every collider on the map is part of the
tree wall. It must touch or overlap, through other colliders, the map's
border. A solid thing drawn inside the clearing is the plot's own box (§5),
never the map's. The spec also walks the reach flood over the old boxes'
ground.

### 5.3 Scenery per camp (2026-11-05)

§5.1 was built on the Forest alone. Every camp now has its own list and
its own models, with the same rules applied to each.

- **Kinds by camp.** `CAMP_SCENERY_KINDS` (`model-registry.ts`) names each
  camp's own models: the Forest's 15, and §14.3's 18 for the other six
  camps (Spring 3, Snow 4, Garden 2, Cliff 2, Canyon 5, Cave Stop 2).
  `SCENERY_KINDS` is all of them, one slot each. `CAMP_SCENERY` is typed
  per camp (`CampSceneryList`), so a camp's list cannot name another camp's
  kind (`tsc`). The scenery spec checks this too. This is how the Snow
  never borrows the Forest's mossy log.
- **The 18 new slots** are `scenery(kind, size, base)` rows, like the
  Forest's 15. Sizes are §14.3's. Bases and footprints
  (`SCENERY_FOOTPRINT`) were read off the staged desktop tiers
  (`~/pokemon-assets/pipeline/staging-camps-2026-11/models/`).
  **All 33 are shipped (owner, 2026-11-05)**: the operator uploaded the
  story batch's 42 models and these 18 to the CDN, so `scenery()` now
  returns a `shipped` row with the same numbers. Each has its credit row
  in `manual.json`. The same flip shipped the 15 starter tents
  (`starterTent`), `plant_leafy` and the room's five pieces
  (`roomShipped`: the room fits a model to its piece, so the row has no
  size of its own). The 11 single-file slots (bench, crate, anvil,
  hammock, …) were not uploaded and stay placeholders.
- **The rules, per camp** (`camp-3d-scenery.spec.ts`, `describe.each`
  over `CAMP_SCENERY`). Each camp's real heightmap, map, house boxes,
  signs and pickups are checked against §5.1's list: off the reach flood
  by `WALKER_CLEAR_PX`, off the yard square, off the prompt radius of the
  spawn, door, sign, friend signs and pickups, off the 3D path's dirt and
  out of any water (`pondField`, which counts the pools), near the camp,
  no overlap, and sunk under the lowest ground beneath the base. Also: only
  the camp's own kinds, at most 16 heroes and 24 non-detail pieces.
- **Two named exceptions**, each on its own piece or kind:
  - **`solid`, a painted solid prop.** The piece stands on a box the 2D
    map already has (the Snow's seven snow lumps). Both views hold the
    walker off that box, so the rule is reversed: the footprint must sit
    inside the box (`SOLID_OVERHANG_PX`, 4 px, past it at most), and the
    box must be one of the map's own colliders. It is exempt from the
    prompt-radius rule, because the 2D camp already has that lump there.
    `camp-map-walls.spec.ts` lets a free-standing box through only when a
    solid piece names it. Until the model stands (a placeholder, the
    software row, which shows no scenery, or a file still loading),
    `CampFoliage` draws a **stand-in rock** on each such box
    (`sceneryStandIns`: centered, as wide as the box's narrow side, in the
    biome's color and cap) on every setting, the software row included.
    So a lump box is never an invisible wall (§5.2). The model's keep-out
    removes the rock once the model stands.
  - **`walkOver`, a ground decal** (the Snow's dais, 0.16 units thick at
    its 3 units). The walker crosses it. It is sunk until its walked face
    (`surface`, 0.64 of its height over its base) lies
    `CAMP_3D.scenery.decalLift` (0.012) over the highest ground under it.
    The walker's feet therefore stand on the inlay, and its rim and ridges
    rise at most `DECAL_MAX_RISE` (0.13 units, ~4 px of sprite). The
    heightmap is flat under it (`DECAL_FLAT`, 0.03). Until the model
    ships, the biome's `world.marks` colors the dais's stone into the
    ground.
- **The plank bridge** (Canyon) is a deck the walker stands on, but its
  mesh's planks are pillowy, so the walker never stands on the mesh. Its
  `walkOver` has a `deck` (0.66 of its half-depth, inside the rope rails):
  the walker stands on the heightfield (`CampWorld.walkHeightAt`, the
  painting's flat floor under the bridge), the world cuts the river under
  it (`riverCutAt`), and the bridge is sunk until its walked face lies on
  that floor. The 2D map's rail boxes run along the deck's edges, so every
  walker body over the water is between the rails
  (`camp-3d-scenery.spec.ts`, "keeps the walker on a bridge's deck";
  §14.8).
- **Placed now:** the Cave Stop (5: the north cave mouth and four slate
  boulders off the ring, past the painting's edge), the Spring (4: the
  ledge behind the pool, its two boulders, a crystal at the head) and the
  Snow (18, §14.5), the Garden (5, §14.6), the Cliff (13, §14.7) and the
  Canyon (22, §14.8).
- **Seen with the models** (the dev/e2e preview, §5.1, `scenery_*`, the
  CDN's `models/` routed to the staging folder, before the upload): two
  passes on the Snow (§14.5) and one on the Spring and the Cave Stop. A
  further pass covered the placeholder state, which is what a player sees if
  a model fails to load: nothing is drawn but the stand-in rocks and the
  dais mark.

### 5.4 What the walker bumps into in 3D (owner, 2026-12-21)

"We should be able to walk through shrubs/bushes or step over rocks or other
objects if they are small height." The map's walls were traced from the
painting, so in 3D a walker stopped on open lawn a few cells short of the
bank. On the seven camps the plot now stands the walls the 3D view DRAWS.

- **One rule** (`CAMP_WALK`, `features/home/config/camp-walk.config.ts`): a
  thing is solid when its top stands more than `solidAboveL` (0.4 leader
  heights, 0.375 world units) over its ground. `kinds` names the exceptions:
  plants are walked through at any height, fences and torches stay solid.
- **The ground.** A map wall opens where the camp draws level lawn: off the
  bank, no steeper than `maxWalkSlope`, 8 px clear of water and the cliff's
  drop, 16 px clear of the painting's edge, off anything drawn tall (a
  boulder, a bridge's rails, a trunk). A strip across the whole map is the
  camp's border and never opens. The two wooded camps also open the foot of
  their bank (`CAMP_WALK.bank`: the Forest 48 px, the Spring 40, no steeper
  than 1), where their bushes, mushrooms, stumps and slabs stand; every trunk
  and boulder there holds its own foot. `closed` holds the woods round the
  Spring's pool by hand. The Garden's hedges are bushes: they are walked
  through, into the meadows behind.
- **Tall props** keep a box, cut down to the drawn foot (`SCENERY_FOOTPRINT`'s
  `base`): the Cliff's fences are 8 px deep, not 16.
- **Frozen, not worked out in the game.** `pnpm run emit:camp-walk-ground`
  writes `camp-walk-ground.generated.ts` from the maps, the heightmaps, the
  seeded forest and the scenery rows (`src/testing/camp-walk-ground.ts`). Run
  it after any of them changes: the file is `camp-walk-ground.spec.ts`'s
  snapshot. That spec also holds that the ground only grows and that every
  way stays in reach.
- **Who reads it.** `PlotScene.standCampWalls` swaps the walls in, so keys,
  click-to-walk, visitors and a story's cast all share them. The yard still
  refuses pieces on the MAP's walls, and the house's size is still fitted to
  them. 2D-only mode shows the painting and keeps the map's walls.
- **Stepping up.** `campStepField` (`camp-3d-step-lift.ts`) raises the ground
  under the actors' feet over each low rock, an eased hump `CAMP_WALK.step`
  tunes. It rides the bushes' chunk: the camp's own is at its ceiling.

## §6 Pickups and regrowth

Before this, a camp paid no material at all. Wood, twigs and fiber came from
the dungeon haul, the pond and the workshop shelf. A pickup is a small daily
trickle of the starter crafting inputs, never a farm (B3D-6, #1246; the scene
half B3D-8, #1248).

- **The nodes** are `CAMP_PICKUPS` (`shared/config/camp/camp-pickups.config.ts`),
  keyed by terrain, authored on the Forest and the Cave Stop, the same three
  on each: `fallen-branch` (1 wood), `twig-pile` (2 twigs) and `tall-grass`
  (2 plant fiber). The Spring has two (`fallen-branch`, `tall-grass`): its
  17×17 yard fills the meadow wall to wall and down the green's south
  tongue, so the only ground off it is the band under the pool's wall,
  where the nodes lie west of the arrival point (§14.4). Each is held by
  `camp-pickups.config.spec.ts` to these rules: standable and walk-up-able from
  spawn (for the default, largest and smallest walker, with every structure
  standing on the door), outside the largest yard square, and at least
  `BALANCE.walkUpPromptRadiusPx` from the door, the sign, the three friend-plot
  signs and each other.
- **The rules** (`shared/lib/camp-pickups/camp-pickups.ts`, pure): `isAvailable`,
  `take`, `regrowsOn` and `pickupStamps`. A node regrows
  `BALANCE.campPickups.regrowGameDays` (1) **garden** days after it is taken.
  The day is `GardenService`'s: the game day on a trusted clock, never behind
  the garden's stored pointer, and the pointer itself while the clock is
  untrusted. Winding the device clock forward regrows nothing. Winding it
  back reopens nothing, because a take never moves a stamp backwards
  (`laterDayKey`).
- **The record** is `pmdTownRecords.home.pickups`: terrain → node id → the
  garden day it was last taken. It is per terrain, so moving the base and
  back never hands the old camp's nodes back early. `home` is free-form in
  the schema, so this needed no schema bump and no contract change.
- **The order** (`CampPickupsService`, `features/home/services/camp-pickups.service.ts`):
  1. roll the garden to the reachable day;
  2. stamp the node in town records (`TownRecordsService.mutatePickups`);
  3. only then pay, through `ItemGrantService` under
     `pickup:<terrain>:<node>:<day>`, so a replayed take of the same morning
     can never pay twice.

  The worst case is a tab dying between steps 2 and 3: a bare node with
  nothing paid, which costs a twig. The other order could pay twice, which
  is a farm.
- **Visitors** (MP-1): `available()` is empty while visiting, and `take`
  refuses with `visiting`, which the scene says out loud.
- **In the scene**, each available node is drawn with its item's sprite and
  is a walk-up anchor (`pickup:<id>`) with the `pickup` verb of
  `HOME_INTERACT`. Pressing it takes the node, plays the sound, says the line
  and removes the sprite. Regrowth shows after the garden day rolls.
  `PlotFrame.pickups` lists the drawn nodes, so the 3D view draws them too
  (B3D-11). Each is a `pickup_<itemId>` slot whose placeholder is the item's
  card, or `CAMP_3D.view.pickupStandIn` when the item has no picture.

## §7 Model slots, and the models still to produce

Each prop the camp draws asks `PmdModelLibrary` for its slot first and keeps
today's drawing as the placeholder: the house's sheet, the piece's card, box or
turnaround, the flower sprite at its stage, the pickup's item card (B3D-11,
#1254). **While every slot is a placeholder the library makes no request**, and
the loader chunk is never imported (`camp-3d-props.spec.ts`,
`camp-3d-chunk.spec.ts`). A drawn model costs one draw call per mesh in place of
its placeholder's one (`Camp3dPropsCounts.modelMeshes`).

**The slot ids**, built only by the helpers in `model-registry.ts`.
`model-registry.spec.ts` holds every family complete against the registry it is
keyed off.

| Family | Id | Helper | Count |
|---|---|---|---|
| Structure, by house id (`house-registry.ts`), the 16 hero houses (`h1s01`–`h1s16`, #2474) included | `house_<structure>` | `houseModelId` | 36 |
| Standing yard piece: outdoor, `layer: 'object'`, not a flower or crop bed (`hasYardModel`) | `<furnitureId>` | `yardModelId` | 86 |
| Flower bed, per species and stage (`flowerLook().stage`; seed, sprout, bud, bloom, wilted) | `flower_<species>_<stage>` | `flowerModelId` | 25 |
| Crop bed, per crop and stage (`asCrop`; a crop never wilts) | `crop_<crop>_<stage>` | `cropModelId` | 4 |
| Ground pickup, by material | `pickup_<itemId>` | `pickupModelId` | 3 |
| Set dressing, no reader yet | `forest-tree`, `forest-stump`, `forest-rock`, `camp-fire` | — | 4 |
| Authored scenery (§5.1, §5.3), by kind (`SCENERY_KINDS`, `CAMP_SCENERY_KINDS`) | `scenery_<kind>` | `sceneryModelId` | 33 |

The house asks its slots in order (`camp3dHouseModelIds`,
`features/home/lib/camp-model-ids.ts`), the first model that comes standing: the
structure the plot stands for the owner (`Home3dYardHouse.intended`), then the
one 2D draws, which is the plain tent or house for every starter (owner
2026-12-21, doc 56 §3). So a themed owner's camp stands its `house_h1sNN` or
`house_tent_<starter>`, and the plain model without that file (owner 2026-11-10:
the 3D camp stands a themed house as a model). The sixteen lines are a closed
list: a new starter needs no model and stands `house_tent` and `house_house`. A model takes the scene's light and
the camp's night grade, never the 2D night sheet.

**Shipping one** is a one-row change: `status: 'shipped'`, its `scale` and
`yOffset` (and `tiered: true` if it ships per tier), plus its credit row
(`kind: "model"`, same `path`) in `public/asset-attribution/manual.json`. Then
upload `models/<id>.glb` (or `<id>.phone.glb` / `.desktop.glb` / `.high.glb`)
to the CDN. The spec refuses a shipped row with no credit.

### 7.1 The operator's list (Tripo3D), by slot id

**Shipped (2026-11-04, tiered, staged in
`~/pokemon-assets/pipeline/staging-story-2026-11/models/` until the upload):**
`house_tent_mudkip` (new Tripo model from the tent's own sprite, 65 credits;
its door came out facing +x, so -90° of yaw is baked into the three tiers' root
node, as the pilot bakes its yaw fixes),
`house_house`, `well`, `stump_table`, `barrel` and `campfire` (the slice's
masters and tiers). A starter tent ships as `starterTent('<id>', <base>)`, the
size the same for every one. The lists below are as they were before.

**Shipped (2026-11-10, tiered, approved by the owner):** the hero houses
`house_h1s01`–`house_h1s16` (#2474), one a starter line in `HERO_HOUSE_CODES`
order, Tripo models of the accepted themed exteriors, each
`heroHouseModel('<id>', <base>)`: the plain house's size 3.0 and the base off
its desktop tier. Their credit rows are in `manual.json`; the files reach the
CDN through the owner's upload, and until a file is there the camp falls back
as above.

**Drafted, not shipped (27).** A Tripo model exists on the pilot branch
(`pilot/camp-3d-tripo-models`, draft PR #1243,
`docs/art/camp-3d-tripo-pilot/models/`), and its README records how each was
made and its yaw fix. Each still needs the owner's look, the upload, a credit
row and its registry row flipped. The pilot also has phone and desktop tiers
(`models/slice/`) for `house` (the `house_house` slot), `barrel`, `campfire`,
`stump_table` and `well`, made with `tools/tiers.mjs`.

- Structure: `house_house`
- Yard: `campfire`, `logs_stacked`, `logs_large`, `trunk_small`, `bench`,
  `mailbox`, `sign`, `crate`, `lantern_stone`, `lantern_paper`, `hammock`,
  `anvil`, `potters_wheel`, `woven_basket`, `cottage_mushroom_stool`,
  `cottage_log_stool`, `garden_wheelbarrow`, `garden_scarecrow`,
  `mission_board`, `tent`, `stump_table`, `well`, `barrel`
- Pickups: `pickup_wood`, `pickup_twigs`, `pickup_plant_fiber`

**Not yet produced (115).**

- Structures (19): `house_tent`, `house_dome`, `house_hut`,
  `house_tent_bulbasaur`, `house_tent_charmander`, `house_tent_squirtle`,
  `house_tent_pikachu`, `house_tent_chikorita`, `house_tent_cyndaquil`,
  `house_tent_totodile`, `house_tent_treecko`, `house_tent_torchic`,
  `house_tent_mudkip`, `house_tent_turtwig`, `house_tent_chimchar`,
  `house_tent_piplup`, `house_tent_shinx`, `house_tent_riolu`,
  `house_tent_phanpy`
- Yard pieces (63): `pot`, `fence`, `flowerpot_pink`, `flowerpot_white`,
  `hedge`, `stump_chair`, `logs_small`, `trunk_large`, `tree_town`,
  `berry_basket_blue`, `berry_basket_red`, `block_blank`, `block_guild`,
  `block_vault`, `chest_open`, `sign_crossroads`, `tent_plain`,
  `house_normal`, `statue_guild`, `statue_dungeon`, `statue_friend`,
  `plant_leafy`, `plant_tall`, `bell`, `campfire_set`, `fountain_stone`,
  `hot_spring`, `market_stall`, `tent_camping`, `beach_ball`,
  `beach_sandcastle`, `beach_surfboard`, `beach_tiki_torch`,
  `cafe_herb_pot`, `cafe_menu_board`, `cottage_birdhouse`, `cottage_fern`,
  `cottage_honey_pot`, `craft_barrel_of_wood`, `crystal_cluster`,
  `crystal_glow_shroom`, `extra_crates`, `extra_succulent`,
  `festival_drum`, `festival_koi_flag`, `festival_lantern_stand`,
  `garden_beehive`, `garden_bird_bath`, `garden_lantern_post`,
  `garden_sunflower`, `spooky_cauldron`, `spooky_gravestone`,
  `spooky_pumpkin`, `toys_kite`, `winter_candy_cane`, `winter_pine`,
  `winter_snowman`, `crafting_table`, `rustic_stool`, `plank_table`,
  `iron_lantern`, `clay_vase`, `clay_planter`
- Flower beds (25): `flower_<species>_<stage>` for daisy, tulip, pansy,
  hibiscus and lily × seed, sprout, bud, bloom and wilted
- Crop beds (4): `crop_reviver_seed`, `crop_reviver_sprout`,
  `crop_reviver_bud`, `crop_reviver_bloom`
- Set dressing (4): `forest-tree`, `forest-stump`, `forest-rock`,
  `camp-fire`. Nothing reads these yet. The forest is procedural (§3.4).
  The pilot's 15 scenery models are the `scenery_*` family below (§5.1),
  rows since #3519, staged and not yet uploaded.

The order is the operator's call. The yard pieces a new Forest camp starts
with, and the ones the crafting loop makes (`crafting_table`, `plank_table`,
`rustic_stool`, `clay_planter`), are the ones a player sees first.

## §8 Cutscenes in 3D

B3D-12, #1255. Before it, the arrival stories (`maybeThankForRescue`, the
home-arrival beat) refused while any 3D view was open, and
`CutsceneDirector.panTo` moved only Phaser's 2D camera.

- **The guards** now ask only whether a ROOM's 3D view is up
  (`PlotScene.roomIn3d`). The camp's own view no longer stops a story. A
  room's still does: the arrival stories are staged on the camp, and would
  play behind the room's view.
- **The cast is in the frame.** `CutsceneStage.actorFrames()` reads each
  stage actor (species, variant, x, y, dir, moving, alpha) for a renderer other
  than Phaser, and `PlotFrame.stageActors` carries them. `camp3dActors` draws
  each as a billboard (`stage:<id>`) while any of its 2D sprite shows. A
  billboard has no opacity, so a fade is all or nothing.
- **The director's camera.** `PlotFrame.camera.following` is false while the
  director has stopped the follow. While it is, the view hands the stage-set
  camera the 2D camera's center on the ground (`camp3dCinematic` →
  `StageSetCamera.cinematic`). It calls `release()` on the frame the follow
  resumes.
- **No prompt chip** shows while a story is on: while the frame has stage
  actors or the camera is not following.
- **Reduced motion** snaps the cinematic and its release, as it snaps every
  ease of that camera.
- `tutorial-thanks-cutscene.spec.ts` and `plot.scene.spec.ts` hold that the
  story runs with camp 3D open and never with room 3D open.

## §9 Phone tiers, with the measured numbers

### 9.1 Settings → Video (#3531)

The camp draws at the row `GraphicsSettingsService.settings` holds
(`core/services/graphics/`), and the view applies every change live
(`setGraphics`, `setLimits`). The presets are the vertical slice's table,
`GRAPHICS.presets` (`shared/config/graphics.config.ts`):

| | Software (Auto only, §9.2) | Low | Medium | High | Ultra |
|---|---|---|---|---|---|
| Textures (model tier) | 512 (`phone`) | 512 (`phone`) | 512 (`phone`) | 1024 (`desktop`) | 2048 (`high`) |
| Sun shadow map | off (contact blobs) | off (contact blobs) | 1024 | 2048 | 4096 |
| AO / bloom | off / off | off / off | off / on | on / on | on / on |
| Foliage density / draw distance | 0.35 / 45 | 0.35 / 45 | 0.6 / 65 | 0.85 / 90 | 1.0 / 130 |
| Render scale (× `min(dpr, cap)`) | 0.75 | 0.75 | 1.0 | 1.0 | 1.5 |
| Trees as impostors from | 0 (every tree a billboard) | 22 | 30 | 40 | 70 |
| Ground spacing outside the camp (`groundStepScale`) | ×3 | ×1 | ×1 | ×1 | ×1 |
| Cover drawn (`coverShare`) | 0.25 | 1 | 1 | 1 | 1 |
| Trees past `thinTreesFrom` drawn (`farTreeShare`) | 0.3 past 16 | all | all | all | all |
| Most pixels drawn (`maxPixels`) | 460,000 | no limit | no limit | no limit | no limit |
| Dense shapes lit at their vertices, no multisampling (`plainLight`) | yes | no | no | no | no |

The last five rows are the software row's levers; on the four player
presets they are "no change", so a GPU draws exactly what it drew before
the row existed.

- **The settings section** (`VideoSettingsSectionComponent`, in the Settings
  dialog): Quality as a radio group (Auto, Low, Medium, High, Ultra, and
  Custom once an Advanced control has moved), each with one line; "Reset to
  Auto"; and an Advanced disclosure with texture resolution (512/1024/2048,
  which moves the model tier with it), shadows (Off/Low/Medium/High: the
  presets' four maps), ambient occlusion, bloom, foliage density, draw
  distance, render scale (50 to 150 %, because Ultra's row is 1.5), and two
  caps beside the preset: the device pixel ratio cap (1, 1.5, 2; default 2,
  the slice's `min(dpr, 2)`) and the frame rate cap (30, 60, unlimited).
  Changing a control makes the quality Custom; a cap never does. Native
  radios and checkboxes, `libGameRange` and `libGameBtn`, as the rest of the
  dialog. Copy is `story.settings.video.*`.
- **Per device, never synced:** localStorage `pmd:graphics`. A first visit
  carries the old two-step choice over (`pmd:3d-quality`: Light is Low, Full
  is High).
- **Auto** (`GraphicsAutoRun`, fed the view's drawn frames): with no verdict
  on this device, it guesses from the view's own context's GPU string,
  `navigator.deviceMemory` (8 GB where hidden) and whether the screen is a
  phone (`UI_PHONE_LAYOUT_QUERY`), by the slice's rule (`guessGraphicsPreset`;
  any software renderer the graphics notice knows is the `software` row,
  §9.2). The guess is
  made as the context is created, before the camp is built
  (`Camp3dSceneOptions.graphics` as a function of the GPU string), so the
  first frame, the model tier and the post chain are the guess's, never the
  blind High's. The camp's canvas has no MSAA of its own: from Medium up the
  post chain's 4x target is the anti-aliasing, and Low draws aliased, as
  the room and the lake do (build-sites 41593141075). It then times
  frames 20 to 80 once (`GraphicsFrameProbe`): under 38 fps one preset down,
  over 58 fps on 8 GB or more one up. The verdict is stored, so later visits
  open straight at it. After that a watch (`GraphicsFpsWatchdog`) steps Auto
  down one preset whenever the camp holds under 45 fps for 10 s (whole
  seconds; a gap over 0.5 s, a hidden tab, starts it again), and the view
  says so ONCE per device, in a status line with an OK button. The watch
  sleeps under a 30 fps cap. Choosing Auto or "Reset to Auto" forgets the
  verdict, so the next 3D camp measures again.
- **The fps cap** is `GraphicsFrameCap` in the scene's RAF loop: a tick up to
  a quarter interval early still draws, so 60 on a jittery 60 Hz display
  draws every frame and 30 draws every other. A view on a `ThreeStage` hands
  it to the stage as `frameDue` (the lake does, 2026-11-21): a frame not due
  skips draw, render and the bench count, and the next draw's dt runs from
  the last drawn frame. The camp's loop moves onto that when it adopts the
  stage.
- **The model tier swaps live.** A new `modelTier` sets the library's tier
  and re-asks for every model that stands (`Camp3dProps.reloadModels`); each
  old model stays until its new file lands, and then the old files are freed.
  While every slot is a placeholder, nothing is asked for.
- **Prefetch.** While the 2D camp offers 3D, `Camp3dWalkHostComponent` asks
  `ModelPrefetchService` to fetch the house's, the standing pieces' and the
  crop beds' files at the preset's tier (`camp3dPrefetchModelIds`), only
  files the manifest lists and at most `GRAPHICS.prefetchMaxBytes` (12 MB)
  held. The view's library takes them. With no shipped tiered model, not even
  the manifest is asked for.
- **Tiers from masters:** `pnpm run models:tiers derive <master.glb> <id>`
  (`scripts/derive-model-tiers.ts`) cuts each tier to `GRAPHICS.tiers`
  (the slice's "Prop tiers": 45k/15k/4k triangles, ×0.3 with `--small`;
  2048/1024/512 textures with its unsharp mask) and encodes the textures as
  KTX2 (or `--textures webp` at the slice's qualities), then writes
  `manifest.json` beside them. (No `--` after the script name: pnpm passes it on, and the script reads it as the command and prints its usage.) Publishing the staged tiers is the operator's step,
  in the private asset-publishing runbook. `models:tiers compress <dir> --out <dir>`
  re-encodes derived tiers with meshopt (2026-12-20: all 398 shipped models,
  phone 37.8 → 23.1 MB, desktop 107.7 → 62.8, high 242.4 → 132.5). Publish
  those only once the live client carries the decoder (`model-parser.ts`): an
  older one shows placeholders for them. The textures stay WebP: as KTX2 they
  measured twice the download (ETC1S) for an eighth of the GPU memory. The tools live in their own prefix (the script's header), not in the
  workspace.
- **The camp and the home room read it.** The room applies the row and the
  caps live, as the camp does (`Home3dScene.setGraphics` / `setLimits`): the
  pixel ratio (`graphicsPixelRatio`, render scale under the player's cap),
  the key light's shadow map (`shadowMapSize`; the furniture models cast it,
  the floor and walls take it, the contact blobs stay under it at
  `underShadowMap`), and the model tier, swapped in place
  (`Home3dRoom.reloadModels`, then `releaseUnused`). On the phone model tier
  its lamps glow and its surfaces sample at Light's anisotropy
  (`home3dQualityOf`). The room never probes or watches for Auto: it tells
  the store its GPU before the first frame (`device`, `noteSoftwareRenderer`,
  `recordAutoGuess`), so a software rasterizer opens at the `software` row.
  The Colosseum and lake views still read the two-step
  `ThreeQualitySettingService` (Auto/Full/Light).

- **Owner, 2026-11-02: the slice's table overrides the original brief.** The
  brief said both tiers would have no shadow map and Light would have a pixel
  ratio cap of 1. High has the shadow map from the slice's table, and
  Low's ratio is the slice's. `camp-3d-scene.spec.ts` asserts the values
  (#1250's handoff).
- **Draw calls** on `main` (`camp-3d-scene.spec.ts`, every preset) are at most:
  terrain 1, plus the house (`houseCalls`, 1), plus one per yard piece, one
  per pickup and one per actor, plus `sceneryCalls` (2: the sign and every
  contact shadow as one instanced draw), plus `worldCalls` (37: sky, pond, a
  near and a far draw per tree variant and its bark, and 11 for the cover).
  Thirty-six shadowed pieces still cost one shadow draw.
- **The chunk** (`camp-3d-chunk.spec.ts`) measured 128,279 B gzip
  (2026-11-02, with the model library and the props' slots; 126,136 B
  before them), against `CAMP_3D.maxGzipBytes` = 130 KB. The budget is the
  measure rounded up to the next 5 KB and never above 175 KB. The post chain
  and the model loaders are separate lazy chunks and are not counted. The
  walk host is the only importer, inside `@defer`.

**B3D-13 (#1256, open at the time of writing)** adds the tiers' last pieces.
It is not on `main`, so the names below are its own:

- **Changed 2026-12-21:** the blade grass draws fewer, wider and simpler blades
  the farther a tile is from the lens (`CAMP_3D.blades.thin`), and a tree
  between the lens and the leader fades, where the camera used to move in
  (`cameraClear.fade`).
- **Grass** becomes its own instanced draw (`CampGrass`), scattered from
  `hashString('camp-3d-grass:' + terrainId)` / `mulberry32` and never the
  gameplay RNG. It grows on grass ground only, and is shown from
  `foliageDensity >= 0.5`: none at Light, its share at Medium and up.
- **A measured budget**, held exactly. The case is the whole world at full
  detail, the largest 13×13 yard at its 12-piece slot cap, a full party (the
  leader and 7 ghosts), 8 residents and the Forest's 3 pickups:

  | Tier | Main pass | Shadow map | GTAO normals | Triangles (headless count) |
  |---|---|---|---|---|
  | Full (High) | 71 | 41 | 18 | 3.43M, of which grass 1.47M (15,300 tufts) |
  | Light (Low) | 71 | 0 | 0 | 0.70M |

  Light's main pass equals Full's because of a swap: it drops the grass and
  draws the contact blobs.
- **The chunk** measured 129,226 B gzip with the grass, and the budget
  stays at 130 KB.
- **The bench** also reports textures, geometries and peak JS heap, and adds
  a phone-profile probe (390×844 @3x, touch, SwiftShader; Full and Light,
  Phaser headless against parked) with its own Playwright config.

### 9.2 The software row (owner, 2026-11-04)

On a software WebGL renderer (SwiftShader, llvmpipe, softpipe, Windows'
"Microsoft Basic Render Driver") the Forest camp ran at about 4 fps even at
Low. It is not fill-bound: render scale barely moves it. It is bound by
**instances and vertices**: SwiftShader runs an instanced draw instance by
instance, so each instance costs about 50 to 75 µs at Low however small it
is (658 flowers, two instances each, cost about 4 fps alone), a mesh tree's
overlapping double-sided leaf cards cost far more than its billboard, and
the ground's 188k-triangle grid cost ~40 ms by itself (measured by hiding
each part in turn, 2026-11-04).

So Auto picks a fifth row, `software`, below Low, and only there:

- **Detection** is the GPU string the camp's own context tells
  (`readGpuRenderer`: `WEBGL_debug_renderer_info`'s unmasked renderer; where
  a browser hides that extension, the plain `RENDERER` string, read only
  when it names a software rasterizer, so a masked "WebKit WebGL" still
  reads as hidden), tested by the graphics notice's rule
  (`isSoftwareRenderer`, through `isSoftwareGraphicsDevice`).
- **Auto** guesses it before the camp is built, and `GraphicsAutoRun.begin`
  makes it final at once (`noteSoftwareRenderer`): no probe, and the probe
  and the watch never step to it or from it. It also replaces a verdict an
  earlier visit stored (Low, from before the row existed).
- **It is not a choice.** Settings → Video still lists Auto, Low, Medium,
  High and Ultra; Auto's line names it ("Using Lightest on this device").
  A player on software GL can pick Low (or anything) and gets exactly that
  preset; Auto or "Reset to Auto" brings the row back. An Advanced control
  moved from it makes a Custom row that keeps its levers. A GPU's Auto never
  reaches it: the watch still stops at Low.
- **What it thins**, and what never: every Advanced control is Low's. Every
  tree is a billboard (`impostorFrom` 0), and the billboards then take the
  meshes' camera fade (`uCardFade`, on only when every tree is one), so a
  card between the lens and the leader never hides him. Every tree out to
  16 units from the camp's center stays (the ring round the clearing and
  the bank's trees); past it, 30 % of the trees are drawn, picked evenly
  over every distance (`keptAtShare`). A quarter of the flowers, ferns,
  bushes and scattered rocks are drawn; the pond's ring of rocks always
  stays. The ground's grid outside the camp is three times coarser (the
  camp's own heightfield grid is untouched, and the hills are fogged). The
  house, the yard, the tents, the campfire, the pickups, the path and the
  actors are not foliage and are drawn as at Low.

Measured 2026-11-04 on the Forest camp at the top home tier, the e2e build,
headless Chromium on SwiftShader (`--use-angle=swiftshader`), 960×540 at
DPR 1 (buffer 720×405 at render scale 0.75), `taskset -c 0,1`, Phaser
stepping headless beside the camp, 10 s benches (`__pmdTestApi.camp3d.bench`):

| Camera | Row | fps | Draw calls | Triangles | Trees (mesh / billboard) | Flowers | Ferns | Bushes | Rocks |
|---|---|---|---|---|---|---|---|---|---|
| Start (8.5 units) | Low (before) | 4.1–4.4 | 43 | 679,168 | 152 / 557 | 658 | 147 | 119 | 124 |
| Start (8.5 units) | Software (after) | 18.4–19.3 | 27 | 77,656 | 0 / 260 | 164 | 36 | 28 | 39 |
| Zoomed out (15 units) | Low (before) | 3.3 | 46 | 679,174 | 152 / 557 | 658 | 147 | 119 | 124 |
| Zoomed out (15 units) | Software (after) | 17.9–18.0 | 30 | 77,662 | 0 / 260 | 164 | 36 | 28 | 39 |

Phaser parked made no real difference (19.0 against 19.2 at the start).
The levers, one at a time from Low's counts, were what showed where the time
goes: every tree a billboard took Low from 4.1 to 6.0 fps; the ground
three times coarser with no foliage took 13.7 to 33 fps; no flowers at all
added 3 to 8 fps depending on what else stood. Render scale 0.5 instead of
0.75 bought ~1 fps while the foliage stood, so the row keeps Low's 0.75.

**Owed: the phone-profile numbers.** The table above (§9.2, desktop
SwiftShader) is the only browser measurement so far. Automated jobs cannot
launch a browser (the monorepo's e2e guard), and the phone probe has
never run. The target is
doc 58 §1.7's: at least 30 fps at Light on the software floor. The e2e test
(§11) records one `camp3d-bench` annotation per CI run at the device's
quality, and that is the only browser number the suite takes. Auto's probe
and watch (§9.1) are the first numbers taken on real players' devices, and
they are kept on the device only.

### 9.3 The camp, the house and the shop with no graphics card (2026-12-29)

A player at 1920×919 reported the home "a bit laggy". Measured with
`e2e/perf/home-3d-frames.spec.ts` (its header has the switches): the e2e
build with the packs on, headless Chromium on SwiftShader, the page's thread
slowed four times, a top-tier Forest camp, the same box one after the other.
A frame counts when it is finished, not when it is asked for.

| Place | Before: fps, ms a frame (median) | After |
|---|---|---|
| Camp | 2.6, 393 | 5.1, 192 |
| House | 1.4, 719 | 7.3, 133 |
| Sudowoodo's shop | 0.4, 2,497 | 2.7, 370 |

Drawing is nearly all of it: the page's own thread took 6 to 25 ms of those
frames, with at most one task over 50 ms in five seconds. What cost most, and
what the software row does about it:

- **The window's size.** §9.2 was tuned at 960×540, and at 1920×919 the row
  shaded 3.4 times the pixels. `maxPixels` bounds the picture whatever the
  window; a player who moves the render scale gets what they asked for.
- **The laid-out camps** (`camp-3d-layout.ts`) ignored `coverShare` and drew
  every bush and flower. They now thin their cover evenly; trees, rocks and
  bridges, which a walker bumps into, always stand.
- **The rooms' light** (`pack-room-set.ts`) was worked out at every pixel of
  every surface, hidden ones too, at four samples a pixel. With `plainLight`
  a shape with many vertices for its size is lit at them, large plain walls
  stay lit by the pixel, the sun comes from the light grid rather than its
  own picture, and there is no multisampling.
- **A room is drawn by itself**, one draw a material and a room, so one out
  of sight is skipped. This is every preset's.

A graphics card draws what it drew: at High the house's picture before and
after differs only in what moves. Beside a card that is never the slow part
(`PMD_FRAMES_GPU=free`, Medium, the thread still slowed four times) the
page's thread takes 13 ms a frame in the camp, 3 in the house and 4 to 5 in
the shop, before and after. The furnished rooms now run Auto's watch too
(§9.1): until then a card that kept up in the camp and not in the shop was
never stepped down there.

Sentry cannot say how fast players' devices draw: it is errors only, with
tracing at 0, and holds no frame rate or long task for any scene.

## §10 Accessibility parity

The view meets the room walk view's bar (doc 58 §1.8), held by
`camp-3d-a11y.spec.ts`:

- **The canvas is `role="img"` and is never focusable** (no tabindex). The
  walk's keys are heard on the window, so the view never takes or traps
  focus, and a lost context takes no focus with it. Its name is the camp,
  where the leader stands in squares, and the current prompt, never the
  camera. One short hidden line (`story.home.view3d.camp.controls`)
  describes it, and `aria-keyshortcuts` comes from the player's bindings.
- **The prompt and chat chips are `aria-hidden`**: the canvas names the
  prompt, and the chat log already reads the lines. A lost context is a
  `role="alert"`. The loading line is a `role="status"`.
- **Keyboard, pad and touch** (`camp-3d-input.ts`, `Camp3dControls`,
  `bindCamp3dInput`):

  | Command | Key | Pad | Touch / mouse |
  |---|---|---|---|
  | Turn left / right one stop | `,` / `.` (`camp3d.camera-turn-left` / `-right`) | right stick flick left / right (`PAD_STICK`) | ↶ / ↷ buttons |
  | Zoom in / out (held) | `=` / `-` (the room's) | RT / LT (the room's) | + / − buttons, wheel, two-finger pinch |
  | Recenter | `c` (the room's) | R3 (the room's) | "Recenter" button |
  | 2D ↔ 3D | J | L3 | the dock's slot 10 |

  Every button is a `libGameBtn` with an `aria-label` and
  `aria-keyshortcuts`. `camp3dCameraKeyGate` keeps the camera's keys off
  every plot, walk and report key. The Controls dialog has a "Camp in 3D"
  section, listed only while 3D is on and a camp is in the pilot.
  - **Decided (B3D-10): the pad's turn is a right-stick flick, not a
    button.** Every pad button is already live on the camp, and LB / RB are
    the emote ring and Quick Chat, which are not bindings, so the conflict
    check cannot see them. The flicks are bindable routes past the standard
    mapping (32/33), read only by `padRouteTravel`. The Controls dialog
    cannot capture a stick, so a remap moves the turn onto a real button,
    and Reset brings the flick back.
- **Reduced motion** stills the wind, the water and the actors' animation, and
  snaps every camera ease.
- **Text.** The view is a canvas sibling (`ui-scale.config.ts`, screen space).
  It magnifies one font size off `--ui-magnification` and authors the rest in
  em, with 44 px tap-target floors.

## §11 The e2e seam

- **The test** is one serial test appended to `e2e/tests/home-3d.spec.ts`,
  not a new file. On the Forest plot, in order:
  1. the dock offers 3D;
  2. the real J opens a non-blank WebGL canvas, and `pmd:camp-renderer` is
     `3d`;
  3. the turn key moves the camera one stop;
  4. real arrow keys stop on the house's foot beside the door gap;
  5. E at a yard Crafting Table opens the crafting dialog;
  6. one pickup is taken and its line read;
  7. the bench is recorded as a `camp3d-bench` annotation;
  8. Settings → Video through the real menu (#3531): High, then Low, and the
     open camp's model tier swaps from `desktop` to `phone`; then "Reset to
     Auto";
  9. "2D view" returns, with the choice stored as `2d` and Phaser's frame
     counter moving.
- **Test API** (`shell/test-api/test-api.service.ts`, behind
  `environment.debugHooks`):
  - `campRendererPreference` (`state`, `clear`): the stored choice and
    whether the view is offered, open or interrupted. **Every `resetGame`
    chooses 2D for the camp** and awaits the view's close, as it does for
    the room, so a test opens 3D through the real J or the dock's button.
  - `camp3d`: the live renderer's probe, installed by the view while it
    draws. `state()` gives frames, graphics (the mode, the preset, the row
    and the caps the scene draws at), models (the library's tier and the
    files that loaded), terrain, time of day, camera, stop, distance,
    prompt and counts. `bench(ms, phaserParked)` benches
    with Phaser headless or parked.
  - `campPickups()` / `takeCampPickup(id)`: list and take a node through the
    scene's real press.
- **Fakes for unit specs**: the view's GPU and network are the
  `CAMP_3D_SCENE_FACTORY` and `CAMP_3D_HEIGHTFIELD` tokens, so a spec hands
  in a headless scene (a `createRenderer` override) and a test field. A spec
  may build real three.js pieces: the view harness gives its fake scene a
  real `StageSetCamera`. `lakeside-chunk.spec.ts` skips `src/testing`, which
  no chunk bundles.
- **`scene-loading-paths.spec.ts`** lists the view's three.js `scene.start()`
  as UNCURTAINED, as the home, Colosseum and lake views are listed. The 3D
  view is not a scene handoff, so doc 66's curtain does not cover it.

## §12 Tickets → PRs

The B3D ids are #3303's children. The PR numbers are pmd-online's.

| Id | Ticket | PR | What landed |
|---|---|---|---|
| B3D-1 | — | — | `ThreeStage`: not built before the camp; extracted from `Home3dScene` on 2026-11-03 (§3.1). `Camp3dScene` still owns its renderer |
| B3D-2 | #3331 | #1237 | `PlotFrame`, `PlotFacts`, `PlotSceneSource`, `plotFrame()`, `walk-frame.ts`; `Camp3dWalkService`, `CampRendererPreferenceService`, `CAMP_3D_TERRAINS` (shipped empty) |
| B3D-3 | #3332 | #1241 | `forest.png`, `author:camp-heightmap`, `camp-heightfield.ts`, `src/testing/gray-png.ts`; a painting-drape terrain, replaced in #1250 |
| B3D-4 | #3333 | #1244 | `StageSetCamera`, `STAGE_SET_CAMERA` |
| B3D-5 | #3334 | #1245 | `PmdModelLibrary`, `MODEL_REGISTRY` and its credit rule, `/draco/`, the Draco notice |
| B3D-6 | #3335 | #1246 | `CAMP_PICKUPS`, `camp-pickups.ts`, `CampPickupsService`, the `home.pickups` stamp, the `pickup` grant source |
| B3D-7 | #3336 | #1247 | `plotPropColliders`, `PLOT_PROP_COLLIDER_TERRAINS` (Forest), `base-ground.ts`'s pilot exception |
| B3D-8 | #3337 | #1248 | Pickups in the 2D plot: drawn, walk-up anchors, the `pickup` verb, `PlotFrame.pickups`, the test hooks. Landed under the runner's "wip(job-4685)" title |
| B3D-9 | #3338 | #1250 | `Camp3dScene`, rebuilt to the owner's vertical slice: ground, world, foliage, pond, look, `GRAPHICS`, post chain, `water-shaders.ts` |
| B3D-10 | #3339 | #1253 | The view, host, dock toggle, camera input and bindings, a11y, Auto, chunk budget, test API, e2e; **Forest switched on** |
| B3D-11 | #3340 | #1254 | Model slots for the house, yard pieces, flowers and crops per stage, and pickups; pickups drawn in 3D |
| B3D-12 | #3341 | #1255 | Cutscenes on the 3D camp |
| B3D-13 | #3342 | #1256 (open) | Phone tiers: the grass draw, measured budgets, bench memory, the phone probe |
| — | — | this PR | This doc, its index row, doc 58 §5, the app CLAUDE.md helpers |
| — | #3531 | this job | Settings → Video (presets, Auto, Advanced, caps), the tier manifest and fallback, live tier swap, prefetch, `models:tiers` (§9.1) |
| — | #3519 | — | Authored scenery: 15 `scenery_*` slots (placeholder), `CAMP_SCENERY` for the Forest, `CampScenery`, the forest's keep-out, the dev/e2e model preview, and the map's PMDO phantom walls removed with their guard (§5.1, §5.2) |

Handoffs: `records/archive/handoffs/pmd-camp-3d-view-mount.md` (B3D-10, this repo), and
the superproject's `records/handoffs/pmd-camp-3d-slice-renderer.md` (B3D-9).

## §13 Found while writing

1. **`ThreeStage` is a gap, not a helper.** (Closed for the home on
   2026-11-03, §3.1; the camp and the lake are still to move.) `Home3dScene` and
   `Camp3dScene` carry the same renderer lifecycle, and `LakesideScene` a
   looser one (§3.1). The CLAUDE.md helper list names `StageSetCamera` and
   `PmdModelLibrary`, and says `ThreeStage` does not exist, so nobody
   imports a class that is not there. Extracting it is a refactor ticket of
   its own, with `home-3d-scene.spec.ts`, `camp-3d-scene.spec.ts` and the
   lake's specs as its guard.
2. **A stale name in a comment.** `Camp3dWalkService.offered`'s doc comment
   names `Camp3dWalkOfferComponent`, which does not exist. The dock's offer
   is a `HudDockItemDirective` template inside `Camp3dWalkHostComponent`.
3. **Pickups on every camp.** `CAMP_PICKUPS` has all seven; each camp
   authored its own against its own collision (§14.2).
4. **Under the post chain (Medium and up) sprites go through ACES** with the
   rest of the frame. `PmdBillboard.setLinearOutput` only undoes the double
   sRGB encode, so sprite colors are close to the 2D ones but not exact
   (#1250's known gap).

## §14 Every West-road camp in 3D: biomes, the Cave Stop, and the rollout

_Added 2026-11-04 (branch `feat/camp-3d-all-camps`). The owner's request:
"all the base building/environment/terrain outside the tent/houses" for the
West-road camps, as the Forest has it. The camps are `CAMPS` in
`terrain-registry.ts`; home zones, the hub, regions and dungeons are out of
scope._

_Updated 2026-11-25 for the look review (#4818). The as-built sections below
record each camp as it shipped on 2026-11-04 and 05. Since then the review
has changed four things on every camp: the bushes and shrubs grow as clumps,
the Garden's hedges are natural hedges rather than rows of one bush, the
wild flowers are a few single plants rather than drifts, and a shader ground
cover grows with the blade lawn. Each place below that those changes
overtake says so, and §14.10 describes them._

### 14.1 The biome table

The pilot built one biome into `CAMP_3D`: oaks and conifers, a meadow, a
pond off the west edge, a valley rim, the slice's warm light. Snow, a canyon,
a cave or a spring drawn with it would be wrong. So what a camp's world is
made of is now one typed row per camp, `CAMP_BIOMES`
(`features/home/config/camp-biome.config.ts`, free of three.js), read by the scene
through `campBiome(terrainId)`:

| Field | Read by | What it says |
|---|---|---|
| `world` | `campWorld` (`camp-world.ts`) | `CAMP_3D.world`'s shape: ground colors (grass, dirt, rock, sand, mud), hills, the valley rim, the trail toward the camera, the yard's dirt margin, the bank height; plus `hasPond` (no pond: `pondField` is far outside everywhere, no bowl, the water mesh hidden) and `rimCameraSide` (the rim's share on the camera's side, so a walled camp keeps its walls off the lens) |
| `forest` | `CampFoliage.placeTrees` | `CAMP_3D.forest`'s shape: variants per kind (0 grows none), densities, the view gap; plus optional `palettes` per kind (oaks, conifers, bushes: dark, mid, light hex) |
| `cover` | `CampFoliage` | `CAMP_3D.cover`'s counts and flower colors; plus the scattered rocks' `rockScale`, `rockColour`, `moss`, `bankFootprint` (a rock or a bush inside the camp stands only where the bank runs that many of its scales out each way, so neither overhangs walked ground) and `viewClear` (no rock or bush within that many units off the camp's edge on the camera's side) |
| `grass` | `CampBladeGrass` (through `CampLazyLawn`) | `share` of `CAMP_3D.blades.count` and its under-layer's, and `blades`, the camp's blade look (absent: no lawn, the Snow) |
| `look` | `CampLook`, `CampPond.setLook`, the actors' tint and rim | per time of day, `CAMP_3D.look.times`' rows, blended on the town's clock (§3.4); and the fog's `nearCap` / `nearOfDraw` / `farOfDraw` |
| `world.pools` | `campWorld` (`waters`, `pondField`), `CampPond` | water inside the camp (§14.4): a painting-px box and a level as a heightmap value; the surface shows where the authored ground is below the level |
| `water` | `CampPond` | the water's colors, day and night (`CAMP_3D.water` for the Forest and the Cave Stop) |
| `lightColumn` | `CampLightColumn` (`camp-3d-light-column.ts`), `CampPond.setGlow` | a shaft of light on a painting point, its strength per time of day, and the glow it pools on the water under it; null for none |
| `forest.clear` | `CampFoliage.placeTrees` | painting-px boxes inside the camp where no tree grows, bank or not (the Spring's ledge, boulders and pool) |
| `world.marks` | `campWorld` | painting-px discs with a rim colored into the ground (the Snow's dais stone, §14.5) |
| `cover.capColour` | `CampFoliage`, `rock()` | a rock's cap in place of moss (the Snow's snow caps) |
| `snowfall` | `CampSnowfall` (`camp-3d-snowfall.ts`) | falling flakes: count, Low's share, box, size, speed, color; absent for none |

- **The Forest is unchanged by construction.** Its row is `CAMP_3D`'s own
  objects by reference (`forest`, `look.times`, `look.fog`) or spread from
  them (`world`, `cover`), with the flags at their no-op values
  (`hasPond: true`, `rimCameraSide: 1`, `bankFootprint: 0`,
  `viewClear: 0`, grass share 1).
  The seeded scatter draws the same numbers in the same order (a kind with
  no variants is the only branch that skips a draw, and the Forest has
  both). `camp-3d-biome.spec.ts` holds the references, and every existing
  camp-3d spec passed unchanged. Before/after screenshots of the Forest at
  High (golden, day, night, both turns, zoomed out) and Low, from a build of
  the base commit and of the branch, are identical in composition (the
  report lists them).
- **Draw calls do not grow.** A biome only fills, thins or hides the same
  instanced draws; a kind with no variants, or no pond, is fewer. The budget
  in `CAMP_3D.drawBudget` is the Forest's and stays exact.
- **What a biome cannot say yet** (each is a §14.3 item, built when its camp
  needs it): a river (the Canyon's: the Spring's pools are boxes, a river
  wants a polyline), a drop on the camera's side (a cliff ledge), ambient
  particles past the Snow's snowfall (spray, motes). Water inside the
  camp and a light column came with the Spring (§14.4); snowfall, ground
  marks, rock caps and per-camp scenery with the Snow (§14.5, §5.3).

### 14.2 The template: the Cave Stop

Chosen because it was closest to working: only 2 phantom boxes, a wide round
clearing (the house's boxes pass the reach specs), no water to model, the
smallest map (456×456, 57×57 texels), and a look the procedural kit already
covers with new colors (rock, grass, ferns, a few conifers).

What it took, in order. **This is the checklist for every next camp.**

1. **Phantom colliders.** `camp-map-walls.spec.ts`'s rule over the map: two
   free-standing boxes, PMDO's `Assembly` (288,144 24×24) and `Storage`
   (312,168 24×24), named objects on open grass in the painting. Deleted from
   `cavestop.json`, and `pnpm run emit:map-obstacles cavestop` regenerated
   `src/testing/fixtures/cavestop-obstacles.json`. The walls spec now runs
   for it (it reads `PLOT_PROP_COLLIDER_TERRAINS`).
2. **Heightmap.** `pnpm run author:camp-heightmap cavestop` (57×57, values
   62..220, bank 1,568 texels, the yard 208×208 at (124,136) flat at 87),
   then a hand pass: every bank texel past the first raised by 14 a texel
   of distance into the ring, capped at 245, so the ring reads as cave
   walls behind the painted rocks while the walked edge is untouched.
   `camp-heightfield.spec.ts` now runs every pilot camp's map (one row in
   `PILOT_MAPS`): yard flat at the door, points on finite ground, no walked
   cell steeper than 0.5.
3. **Biome row** (`CAVESTOP` in `camp-biome.config.ts`): no pond; a steep,
   high rim (13 units, from the camp's edge) on three sides and an eighth of
   it toward the camera, where the south path leaves; dark slate on slopes
   from 0.12; the painting's bright green hollow, worn earth for the yard
   and trail; no oaks, and no trees on the ring or within 6 units of it (two
   teal conifer variants thinly on the rim's top); 420 boulders (0.35–1.2
   scale, slate, mossed) within 24 units, kept to the ring by `bankFootprint`
   2.2 (bushes too; a rock's mesh reaches ~1.85 of its scale) and, with the bushes, out of the lens by `viewClear` 9; 520 ferns, 140 bushes, 6
   flower patches; 70 % of the grass; a cooler sky and a darker bounce off
   the rock.
   - **Since #4818 (§14.10):** the bushes and shrubs grow as up to 30
     clumps on the ring's inner edge and by its boulders, none on the
     camera's side of the ring. The ferns are thinned to 30 % and the rocks
     to 40 % in the lens's lane, and to 70 % and 80 % elsewhere. The flower
     patches draw nothing now: the wild flowers are three singles
     (bellflowers and an orchid). The lawn grows moss-dark clover and small
     ferns at the foot of the walls as ground cover.
   - **Review notes** (first screenshot pass, fixed in the row above): the
     Forest's tree density put full-size conifers on the north ring, a
     boulder stood in front of the lens by the south trail, and the
     painting's pale stone, as dirt and as rock, read as fog in the slice's
     light. The second pass found big bushes just off the south edge in
     front of the lens, so `viewClear` covers bushes as well as rocks.
4. **Colliders.** Added to `PLOT_PROP_COLLIDER_TERRAINS`: the station-reach,
   friend-plot-reach, pickups and walls specs pass with the house's boxes in.
   Its campfire dressing is the Forest's, at the same offset
   (`camp-dressing.config.ts`), solid and lit in 3D.
5. **Pickups.** Three nodes (`fallen-branch` 96,240, at 62,288 since the
   19×19 yard, §4.1; `twig-pile` 112,400; `tall-grass` 200,424), held by
   `camp-pickups.config.spec.ts`'s rules.
6. **Pilot.** Added to `CAMP_3D_TERRAINS`.
7. **e2e** (§11's seam): one more test in `e2e/tests/home-3d.spec.ts`, the
   Cave Stop opened by the real J, a non-blank canvas, the real arrow keys
   stopped by the house's foot, one of its pickups taken, and J back to 2D.
8. **Frame rate** (§9's bench, `camp3d.bench(8000)` per row, headless
   Chromium on SwiftShader, `taskset -c 0,1`, tier-1 house, 2026-11-04;
   the base commit's build against the branch's):

   | row | Forest before | Forest after | Cave Stop |
   |---|---|---|---|
   | software (Auto's verdict, 960×540) | 17.0 fps, 27 draws | 16.5 fps, 27 draws | 20.9 fps, 20 draws |
   | Low (960×540) | 5.1 fps, 43 draws | 5.4 fps, 43 draws | 7.4 fps, 24 draws |
   | High (1280×720) | 1.9 fps | 1.7 fps | 2.0 fps |

   The software row keeps §9's bar and its draws are unchanged for the
   Forest; Low and High on a software rasterizer are not §9's hardware
   rows (no GPU on this box), so they show only that nothing grew. The
   Cave Stop draws fewer (no oaks, no pond, fewer kinds).
   - **Third review pass**: both turns, day, and the zoomed-out view at High and Low:
     the boulders sit on the ring, nothing stands before the lens, and the
     walker, the sign and the pickups stand clear.

### 14.3 The other five camps

Audited 2026-11-04 from each map, its painting and its collision fixture.
"Phantoms" counts boxes the walls rule finds (not joined to the border);
some are duplicates of each other, so the unique count is given too.

| Camp | Painting | What it is | Phantoms (unique) | Water | Width at the house |
|---|---|---|---|---|---|
| Spring (`spring`) | 600×600 | Luminous Spring: deep teal forest both sides, a glowing pool at the north under a light column, a stone ledge with three waterfalls above it, two big boulders, a grass strip south | 0 | the pool, inside the map (pond station at 380,344) | ~230 px |
| Snow (`snow`) | 600×648 | Final Stop: a snowfield, an ice-crystal cave front (an above-player layer of ice pillars) at the north corners, a carved snowflake dais in the middle, a snow trail south with footprints | 7 (7) small boxes on the field: check each against the painting's snow lumps before deleting | none | wide |
| Garden (`garden`) | 408×672 | Garden's End: a 72 px grass path through flower meadows and hedges, big round oaks and gray boulders, a giant stump with Gracidea under a green light beam at the top | 6 (6): PMDO objects on the red rug by the stump | none | 72 px (the narrow camp `base-ground.ts` protects) |
| Cliff (`cliff`) | 792×528 | Cliff Camp: a grass ledge, a pale sand trail and rail fences along the north slope, round pines, and the south edge a rock face dropping into open sky | 16 (8): PMDO's two tents, assembly/storage, stumps (some on the cliff face) | none | wide |
| Canyon (`canyon`) | 1152×624, 8 px grid | Canyon Camp: terraced purple sandstone mesas north, a river west to east under a plank bridge, sand trails, leafless trees, a broadleaf forest band south | 51 (~29): PMDO campfires, tents, pots, logs, fences; and painted props with real boxes (the leafless trees, two red rock clusters) | the river (pond station at 860,440) | wide |

**Per camp, what its 3D needs**, procedural first, models where the kit
cannot draw it. Model ids follow §5.1's `scenery_<kind>` family; each needs
a Tripo prompt, its reference redraw from the painting, then `models:tiers`.

1. **Spring** — **done 2026-11-04, §14.4** (procedural; its three models
   below are still owed, and so are the spray motes).
   - Heightmap: the script, then by hand: dig the pool's bowl under the
     painted pool (north of the strip, already outside the walk), raise the
     waterfall ledge behind it.
   - Biome: deep teal conifer palettes only (no oaks), dark teal bushes,
     ferns, the Forest's grass in a bluer green; no pond off the west edge
     (`hasPond: false`); a cool, misty look with a lower fog cap.
   - New code: **water inside the camp**, the pond's shader on an authored
     outline (`CampPond` from a polygon in the biome row instead of the
     west ellipse). The Canyon's river reuses it.
   - New code: a **light column** (an additive, unlit cylinder, kept out of
     the AO pass like the fire), and spray motes.
   - Models: `scenery_spring_ledge` (a mossy gray stone ledge, ~6 units
     wide, three thin waterfalls pouring from notches in its lip),
     `scenery_spring_boulder` (a big rounded mossy boulder, ~2 units, the
     painting's pair), `scenery_spring_crystal` (a pale teal crystal cluster
     glowing at the spring head, ~1.5 units).
   - Colliders: run the reach specs with the house in; the strip is 230 px.
2. **Snow** — **done 2026-11-05, §14.5** (procedural, with its four
   models placed; shipped the same day).
   - Phantoms: compare each of the 7 boxes with the painting first; any
     painted snow lump keeps its box and gets a 3D rock on it (a snow rock
     model or a procedural rock with a snow palette), the rest go.
   - Biome: snow ground (white to pale blue, no grass, no flowers), snowy
     conifers (the conifer builder with a white light tone), snow-capped
     rocks; a cold, bright look; night with a bluer moon.
   - New code: **snowfall** (one instanced draw of flakes round the camera,
     Medium and up, stilled by reduced motion).
   - Models: `scenery_ice_pillar` (a cluster of tall translucent-looking,
     opaque pale-blue ice crystals, 2–3 units), `scenery_ice_arch` (a
     snow-capped ice cave arch with icicles, the north corners' frame),
     `scenery_snowflake_dais` (a round carved stone dais, flat, ~3 units
     across, a snowflake inlaid; a ground decal, never a step: the walker
     crosses it), `scenery_snow_rock` (a rock half buried in snow).
3. **Garden**.
   - Phantoms: the 6 boxes on the rug go (`emit:map-obstacles garden`).
   - Colliders: the path is 72 px, so the house's boxes will likely seal it.
     Solved by moving the door (§14.6), since the Garden cannot drop out
     (owner, 2026-11-05: the West-road camps are the only base grounds).
   - Biome: oaks only (big, round), hedges as dense bushes along the path,
     the meadow's flowers at high density in the painting's pink, white,
     blue and yellow, gray boulders. (The plan as written. Since #4818 the
     hedges are natural hedges and the flowers six singles in the beds,
     §14.6 and §14.10.)
   - New code: the light beam (shared with the Spring).
   - Models: `scenery_gracidea_stump` (a giant old tree stump, roots
     spreading, pink-and-white Gracidea growing on its flat top, ~3 units),
     `scenery_garden_boulder` (two stacked gray boulders, ~1.5 units).
4. **Cliff**.
   - Phantoms: the 8 unique boxes go.
   - New code: **a drop on the camera's side.** The south edge is a cliff
     falling into sky, and the camera looks from the south, so the world
     there must fall away (a negative rim on the camera side, a rock face
     the ground mesh already colors as rock on its slope) with a cloud sea
     far below (one plane with the water shader's sky, or a cloud texture).
   - Biome: bright grass, the pale sand trail as dirt, round pines (the
     conifer builder, rounder), a high open sky, little fog.
   - Models: `scenery_rail_fence` (a log post-and-rail fence segment, two
     posts and two rails, ~2 units long), `scenery_cliff_rocks` (a few gray
     rocks at the cliff lip).
5. **Canyon** (last: the most new code and the most judgment).
   - Phantoms: of ~29 unique boxes, the PMDO set pieces go; the leafless
     trees and the two red rock clusters are painted, so they keep their
     boxes and get a model each, standing exactly on the box. The walls
     rule then needs an allow-list of painted solid props, each naming its
     model slot, so it still catches every other box.
   - Heightmap: terraces (the mesas north as two or three flat banks), the
     river carved under the painted river, the bridge's span level.
   - New code: the river, the Spring's in-camp water on a polyline.
   - Biome: dry yellow-green grass, sand dirt, purple-gray sandstone rock,
     broadleaf oaks south only, dry shrubs.
   - Models: `scenery_plank_bridge` (a wooden plank footbridge, rope rails,
     ~3.5 units long; walkable, so a deck the walker stands on, flat),
     `scenery_dead_tree` (a leafless, twisted gray-brown tree, ~2 units),
     `scenery_red_rocks` (a cluster of red-brown boulders, ~1.2 units),
     `scenery_mesa_wall` (a terraced purple-gray sandstone cliff segment
     that tiles side by side, ~4 units wide, ~2 tall),
     `scenery_canyon_shrub` (a round dry green shrub on a rock).
6. **The Cave Stop's own models** (procedural today, models later):
   `scenery_cave_boulder` (a pale blue-gray slate boulder, ~1.5 units, to
   replace the procedural rocks on the ring) and `scenery_cave_mouth` (the
   north cave mouth as a rock arch framing the dark interior, ~6 units wide).

**Order:** Spring (done), Snow (done), Cave Stop's models with the Garden's collider
question, Garden, Cliff, Canyon. Each camp is the §14.2 checklist plus its
own new code; the in-camp water (Spring) comes before the Canyon, and the
light beam (Spring) before the Garden.

### 14.4 The Spring, as built (2026-11-04)

The third camp in the pilot, and the first with water inside the camp. The
§14.2 checklist, step by step:

1. **Phantom colliders.** The walls rule finds none, but it missed two:
   PMDO's `Assembly` (384,384 24×24) and `Storage` (384,480 24×24) each
   touch the east wall's 8 px edge, so they count as wall, yet both stand
   on the strip's painted grass. Deleted from `spring.json`, the fixture
   regenerated (`pnpm run emit:map-obstacles spring`), and
   `camp-map-walls.spec.ts` now walks the reach flood over both spots with
   the house's boxes in. **Lesson for the next camps:** after the rule, lay
   every box over the painting; a box touching the wall can still be a
   phantom.
2. **Heightmap.** `pnpm run author:camp-heightmap spring` (75×75, values
   68..204, the yard 208×208 at (196,352) flat at 71), then a hand pass,
   done by a script kept with the branch's notes rather than the repo (the
   PNG is the artifact):
   - everything +30, so the pool's bowl has room below the strip (the yard
     is flat at 101);
   - the pool: the painting's teal water (its main body, the light's glow
     filled in), dug from the water level (104) down by distance from its
     shore to 8 at the middle; the south shore a wavy line, pulled north at
     the painted beach, never a texel row's straight edge;
   - the shore round it just above the water, the boulders' two mounds
     beside it, and the ledge across the north (a steep south face at
     y ~100, higher ground behind);
   - the dark grass between the strip and the trees held under the bank's
     tree height (`bankMinHeight`), so no tree grows on it, as none is
     painted there; the trees' bank starts where the painting's trees do
     (x ~104, curving in toward the foot).
   `camp-heightfield.spec.ts` has a `spring` row. Its slope check now reads
   the cells a walker REACHES from the arrival point (it read every
   collider-free cell, and the Spring's pool and ledge are collider-free
   behind a wall nobody crosses): the Forest and the Cave Stop pass it
   unchanged.
3. **Biome row** (`SPRING`): conifers only, in four teal palettes, and
   dark teal bushes; `forest.clear` keeps every tree off the ledge, the
   boulders and the pool (high ground, but not woods); 420 ferns, 150
   bushes, 90 small mossy rocks kept to the bank (`bankFootprint` 2.2),
   10 pale flower patches (white, teal, lilac); 85 % of the grass in a bluer
   green; no west pond; a lower rim (9); a cool, misty look (a blue-green
   bounce, a paler horizon) with the fog drawn in (`nearCap` 16).
   - **Since #4818 (§14.10):** the bushes and shrubs grow as up to 38
     clumps round the ledge, the pool's edge and the side banks, never in
     the water. The ferns are thinned to 35 % in the lens's lane and 80 %
     elsewhere. The flower patches draw nothing now: the wild flowers are
     two hyacinths in the meadow, two lilies on the pool's shore and one
     lotus on the water. The lawn grows clover, with white specks only along
     the pool's edge, as ground cover.
   - **New: water inside the camp** (`world.pools`). One pool,
     `spring-pool`, a box over the painting's pool (x 168..432, y 96..312)
     at level 104. `campWorld` turns each pool into a `CampWaterBody` in
     `waters` (the west pond, when the biome has one, is another), and
     `pondField` reads a pool by depth under its level, so the cover, the
     grass and the rocks keep off it exactly as they keep off the pond.
     `CampPond` now draws any body: one plane per body at its level, its
     surface discarded over dry ground, so its edge is the heightmap's own
     contour. Its colors are the biome's (`water`: the painting's teal; a
     pale shore, never white, which read as an outline). A pool's grass
     runs to the waterline: the pond's sand band, on the heightmap's
     texel-sized slopes, read as a jagged brown halo at Low.
   - **New: the light column** (`lightColumn`, `CampLightColumn`): one
     additive, unlit cylinder from the pool's middle into the sky, brighter
     by night (0.55 day, 0.6 golden, 0.9 night), out of the AO pass, its
     shimmer stilled by reduced motion; its foot glows on the water through
     the pool's own shader (`CampPond.setGlow`), so it costs one draw.
   - Draws: the pool replaces the Forest's pond, plus one for the column.
4. **Colliders.** Added to `PLOT_PROP_COLLIDER_TERRAINS`: station-reach,
   friend-plot-reach, pickups and walls pass with the house's boxes in (the
   strip is 232 px at the house). No campfire dressing: the painting has
   none.
5. **Pickups.** Two (`fallen-branch` 270,578; `tall-grass` 330,578) on the
   green's south tongue below the yard (§6 says why two). Moved to the band
   under the pool's wall for the 17×17 (below).
6. **Pilot.** Added to `CAMP_3D_TERRAINS`.
7. **The pool's spec** (`camp-3d-pool.spec.ts`, every pilot camp with a
   pool): it holds water (deeper than 0.3 in the middle); dry ground on
   every side of its box, so no straight water edge; no water within 8 px
   of any cell a walker reaches with the house's boxes in (the 2D map's
   wall along the shore is what keeps walkers off it, in both views); the
   arrival point, door, signs and pickups on dry grass; the light column
   standing in the water. `camp-3d-biome.spec.ts` adds: no tree in the
   camp off its bank or in a `clear` box.
8. **e2e**: "walks the Spring in 3D" in `e2e/tests/home-3d.spec.ts`: the
   real J, a non-blank canvas, the real arrow keys north up the strip
   stopped by the wall at the shore (y ≥ 312, short of the water), a pickup
   taken, and J back to 2D.
9. **Frame rate** (`camp3d.bench(8000)`, default zoom / zoomed out, headless
   Chromium on SwiftShader, `taskset -c 0,1`, tier-1 house, 2026-11-05, the
   branch's e2e build; the Forest benched in the same session for a fair
   pair, on a busy box):

   | row | Forest | Spring |
   |---|---|---|
   | software (Auto's verdict, 960×540) | 17.7 / 15.7 fps, 27 / 30 draws | 24.5 / 19.2 fps, 21 draws |
   | Low (960×540) | 6.4 / 3.1 fps, 43 / 46 draws | 7.1 / 4.4 fps, 29 draws |
   | High (1280×720) | 3.2 / 0.2 fps | 3.2 / 0.4 fps |

   The software row stays above §9.2's floor of 15 at both zooms. Low and
   High on a software rasterizer are not §9's hardware rows; they show only
   that nothing grew (the Spring draws fewer: no oaks, one water, no fire).
10. **Reviews** (three passes; day, golden, night, both turns, zoomed out,
    the pool's shore, at High and Low, beside the 2D camp). First pass: a
    bank tree's canopy filled the lens on the right (the bank ran right up
    to the strip, where the painting has dark grass), and the pool had a
    white rim. Second: the south shore was a straight line (one texel row),
    and trees could stand on the ledge. Third: at Low the shore's sand band
    was a jagged brown halo. Each is fixed above.

**The 17×17** (#6142, 2026-12-13). The Spring sells yards up to the 17×17
(`broad`), not the 19×19 the Snow, the Cliff and the Canyon took.

- **Why not the 19×19.** The walkable meadow runs from the wall along the
  pool's shore (y 312) to the map's bottom edge (y 600): 288 px, and a
  19×19 is 304. Round the door (300,456) it is y 304..608, past the map's
  edge, with the arrival point and the road home inside it. Moving the door
  does not help: the square's top would have to clear the arrival band,
  which puts its bottom 32 px off the map. Moving the arrival and the road
  home north of the wall puts them on the pool's shore, which takes a new
  wall around the shore and the woods. That is a re-cut of the map, not a
  re-lay, so the Spring stopped at the fallback.
- **The re-lay.** The 17×17 is y 320..592 round the unmoved door, so no
  saved yard moves. Only the 8 px band under the wall stays off it.
  - The arrival point went from (374,320) to (374,316), in `spring.json`
    and the descriptor's `spawnDefault`. A walker stands there: its body
    hangs below its feet, and the wall ends at 312.
  - The road home's trigger went from (407,312) 8×16 to 8×8, its half on
    the band. The half it lost was inside the 17×17's first row. A walker
    on the band walking east still meets it, and it keeps its prompt and
    click target.
  - The road sign (396,276) stands past the wall already.
  - Then `pnpm run emit:map-obstacles spring`.
- **What moved off the square.** The two pickups went from the green's
  south tongue (y 578, inside the 17×17) to the band: `fallen-branch`
  (260,316) and `tall-grass` (320,316), a radius apart and west of the
  arrival point and the pool's walk-up. The Wares stall stays in the
  meadow's north-west corner: like the 13×13's and the 15×15's, the
  17×17's cells under it are refused. The scenery and the pool are all
  north of the wall.
- **The heightmap.** `pnpm run author:camp-heightmap spring --reflatten-yard`:
  66 texels changed (the band to the door's 101, and the tongue's last
  row), 690 kept. The pool, its shore, the wall and the woods kept their
  bytes (the behind-a-wall rule in §4.1). The walked ground is now all yard,
  so `camp-heightfield.spec.ts` finds it level throughout.

**Still owed on the Spring:** the spray motes. Its three models
(`scenery_spring_ledge` with the falls, `scenery_spring_boulder`,
`scenery_spring_crystal`; §14.3) are placed and shipped since 2026-11-05
(§5.3); where a model does not stand (the software row, a failed file)
the ledge and the boulders are the heightmap's mounds.

### 14.5 The Snow, as built (2026-11-05)

The fourth camp in the pilot, and the first with its own models placed
(§5.3). It works through the §14.2 checklist as follows:

1. **Phantom colliders.** The map had 9 free-standing boxes, and each was laid
   over the painting by hand (the Spring's lesson, §14.4).
   - Seven are real. Each is a painted snow lump:
     - (120,144 16×16)
     - (80,168 32×24)
     - (168,240 16×16)
     - (120,288 16×16)
     - (432,264 32×24)
     - (464,272 16×16)
     - (408,336 16×16)
   - These keep their boxes, and each gets a `scenery_snow_rock` placed on it as a `solid` piece (§5.3).
   - Two were PMDO's `Assembly` (424,120 24×24) and `Storage` (480,136 24×24). Both stood on open snow, so they were deleted from `snow.json`, and the fixture was regenerated with `pnpm run emit:map-obstacles snow`.
   - `camp-map-walls.spec.ts` checks the following:
     - the Snow has exactly the seven painted boxes;
     - a free box passes the walls rule only when a solid scenery piece names it;
     - the reach flood walks over both old spots.
2. **Heightmap.** `pnpm run author:camp-heightmap snow` produced a 75×81 map with values 63..220. The yard is 208×208 at (196,324), flat at 78. A scripted hand pass followed:
   - The two cave corners (north of y 176, west of x 200 and east of x 400) rise as ice walls, capped at 248.
   - The side drifts rise gently.
   - A flat disc sits under the dais: 108 px radius, blending out to 136, at value 89.
   - The yard's texels are never touched.
   
   `camp-heightfield.spec.ts` has a `snow` row (600×648, at least 10,000 walk cells).
3. **Biome row** (`SNOW`):
   - **Ground and trees:**
     - Snow ground runs from white to pale blue (no grass: `grass.share` 0, and no flowers or ferns).
     - Conifers come in four frosted palettes; there are no oaks.
     - `forest.clear` covers the whole painting, so no tree grows inside the camp. The painting has none. In review 1, a bank conifer filled the lens at the spawn. The near band is thinned to 0.06.
   - **Rocks:**
     - There are 160 snow-capped rocks. `cover.capColour` replaces the moss with the cap.
     - There are 60 dark bushes on the bank. Since #4818 they and the
       shrubs grow as up to 14 frosted clumps on the drifts and the slopes
       just off them, and the field stays bare (§14.10). The Snow has no
       lawn, so it grows no ground cover and no wild flowers.
     - There is no west pond, and the rim is low (13).
   - **Look:**
     - The look is cold and bright: a white sun (exposure 0.82 by day).
     - Night has a bluer moon (1.0, the actors tinted 0x9aaad8).
     - The fog is drawn in (`nearCap` 20).
   - **New: ground marks** (`world.marks`). Each mark is a painting-px disc with a rim, lerped into the ground color after the mud step. The Snow's one mark is the dais's stone, so the camp reads right even before the dais model loads.
   - **New: snowfall** (`snowfall`, `CampSnowfall`, `camp-3d-snowfall.ts`):
     - It is one `THREE.Points` draw of 1,400 flakes. Each flake is fixed in the world and wraps round a 28×10-unit box that follows the camera's pivot, so walking never drags the snow along.
     - Fall and sway run in the vertex shader on one clock, so a frame costs one uniform write.
     - Flakes are faded near the lens and into the haze, unlit and tinted by the time of day. They write no depth, cast no shadow and stay out of AO.
     - Reduced motion stops the clock, so the flakes hang still.
     - `snowfallShare`: none on the software row, 40 % on Low, all of them from Medium up.
4. **Stand-in rocks.** `CampFoliage` takes `sceneryStandIns`. It draws one capped rock on each solid piece's box, on every setting including the software row, so a lump box is never an invisible wall (§5.2). The model's keep-out removes the rock once the model stands.
5. **Colliders.** The Snow is added to `PLOT_PROP_COLLIDER_TERRAINS`. Station-reach, friend-plot-reach, pickups and walls pass with the house's boxes in. There is no campfire dressing, because the painting has none.
6. **Pickups.** There are two, on the open snow south of the yard's corners: `fallen-branch` (152,404, wood) and `twig-pile` (444,404, twigs).
7. **Pilot.** The Snow is added to `CAMP_3D_TERRAINS`.
8. **Scenery** (18 pieces, §5.3):
   - the 7 lump rocks;
   - the two ice arches framing the north corners;
   - two pillar clusters by the arches, plus two lower ones off the sides;
   - the dais (`walkOver`) on the painting's snowflake;
   - four detail drift rocks past the painting's edge.
9. **Specs.**
   - `camp-3d-snowfall.spec.ts` covers the share per preset, the points' setup, and the step, tint and viewport.
   - `camp-3d-biome.spec.ts` gets "the Snow's own world": no grass, flowers or ferns; snowfall only on the Snow; 7 stand-ins on every preset, removed by the keep-out; the dais mark's color.
   - The scenery spec now runs per camp.
   - The pilot, collider and walk-service lists include the Snow.
10. **e2e.** "walks the Snow in 3D" in `e2e/tests/home-3d.spec.ts`:
    - the real J and a non-blank canvas;
    - the real Up arrow from (176,300), over the low lump at (168,240) (it stopped there until 2026-12-22, `CAMP_WALK`);
    - a pickup taken;
    - J back to 2D.
11. **Frame rate.** Measured with `camp3d.bench(8000)` at the default zoom and
    zoomed out, in headless Chromium on SwiftShader (`taskset -c 0,1`), with
    the tier-1 house, on 2026-11-05. The build was the branch's e2e build,
    with the scenery models loaded (the `scenery_*` preview, as shipped).
    The Forest was benched in the same session for a fair pair, on a busy box:

    | row | Forest | Snow |
    |---|---|---|
    | software (Auto's verdict, 960×540) | 14.7 / 13.4 fps, 27 / 30 draws | 20.5 / 22.5 fps, 15 / 16 draws |
    | Low (960×540) | 4.0 / 3.4 fps, 49 / 66 draws | 5.7 / 5.6 fps, 27 / 33 draws |
    | High (1280×720) | 0.5 / 0.1 fps | 1.2 / 0.4 fps |

    The Snow's software row clears §9.2's floor of 15 at both zooms. It
    shows no scenery, no snowfall and no grass, and its stand-in rocks
    are 7 more instances in the rocks' one draw. The Forest's software
    row is under 15 this time, against 17.7 / 15.7 on 2026-11-04 in the
    same harness. A drafting agent was running beside the bench, which
    explains the gap; the Snow, benched just before it, was spared. Low
    and High on a software rasterizer are not §9's hardware rows. They
    only show that the Snow draws less than the Forest: no oaks, no grass,
    no water, no fire, and the snowfall is one draw.
12. **Reviews.** There were three passes. Each covered day, golden and night, both turns, zoomed out, High and Low, beside the real 2D camp. Shots are `snow-r1-*`, `snow-r2-*` and `snow-r3-*`.
    - **First pass** (placeholders): a bank conifer's canopy filled the lens at the spawn. Fixed with `forest.clear` and the thinner near band.
    - **Second pass** (the models through the dev/e2e preview, §5.1):
      - the arches, pillars and dais read as the painting's ice cave;
      - the lumps stand on their boxes;
      - nothing floats or blocks the walk.
    - **Third pass** (placeholders, the fallback when a model fails):
      - the stand-in rocks hold every lump;
      - the dais mark carries the snowflake's disc;
      - nothing is drawn where a model is missing.

**Still owed on the Snow:** nothing for the pilot. The dais mark's rim is only as smooth as the ground mesh's vertices. It shows only if the dais model fails to load.

### 14.6 The Garden, as built (2026-11-05)

The fifth camp, and the narrow one: Garden's End is one 72 px grass path
between two hedges. It could not drop out of the pilot (owner,
2026-11-05: the seven West-road camps are the only base grounds), so its
path was made to work with the house's boxes in.

1. **Phantom colliders.** The six PMDO boxes on the red rug by the stump
   were deleted from `garden.json`; the fixture was regenerated.
2. **The door, moved (the collider choice).** At the old door (204,420)
   the house's boxes filled the path wall to wall: the doorway band and
   the rows above it are as wide as the house, wider than 72 px, and the
   road home sealed. Three ways out were weighed:
   - *trim the house's boxes on the Garden only*: a walker would then
     pass through the eaves in 3D, the walk-through house the colliders
     exist to stop;
   - *shape the hedges' boxes*: they are painted hedges, so opening them
     makes an invisible gap in a wall the eye sees;
   - *move the door within the rules*: the chosen fix. The `house` station
     moved to (220,384), where the path widens at the clearing's foot.
     The house's box now rests against the east hedge, a 20 px lane stays
     open west of it (more than the 16 px walker), and the door is
     reached from the south up the path. Station-reach, friend-plot-reach,
     pickups and walls all pass with the boxes in.
   The whole yard there is the path, so the route guard yields most of a
   full yard's pieces: `plot-prop-colliders.spec.ts` holds the Garden
   (`ONE_PATH_CAMPS`) to a floor of the tier's slots, not half the yard.
3. **Heightmap.** A hand pass: the path, the meadows and the hedges one
   flat lawn, the yard square flat, the stump's plateau raised to a bank.
   `camp-heightfield.spec.ts` has a `garden` row (408×672, ≥3,000 walk
   cells).
4. **Biome row** (`GARDEN`): big round oaks only, in the wood and the
   plateau's two corners; gray rocks; the light column over the stump
   (y 98); the Forest's warm light.
   - **The hedges** stand on the path's walls, drawn on every setting, the
     software row included, because they are the path's walls. As built
     (2026-11-05) each was a row of one dense bush repeated along the wall
     (`hedgeBushes`, 134 of them, each its radius + 16 px off the reached
     ground). The owner found them "so odd ... straight lined ... cluttered"
     (#4818), so since 2026-11-25 each row is a natural hedge
     (`hedgePlants`, `camp-3d-hedge.ts`, in the crowns' lazy chunk):
     overlapping palette bushes of all three builds, 0.85 to 1.6 of the
     row's scale wide and 0.75 to 1.35 of their width tall, unbroken from
     the row's first point to its last. No plant reaches nearer the path
     than the old row's bush did on the line. A bigger plant stands back
     into the meadow (`CampBiomeHedge.meadow` names that side), and the
     step between two plants is a random share of their leafy cores, so
     they always overlap. Four rows, 95 plants (128 before), each row from
     its own seed, so the hedges never shift the cover's random stream.
     Five specimen shrubs stand alone in the meadows behind the side
     hedges (`CampBiomeHedge.specimens`, from Medium up).
   - On the software row each hedge plant is an opaque mound in the bush
     palette (`solidBush`, the `hedge-solid` draw): the leaf cards'
     cut-out overdraw on 134 bushes near the lens was most of that row's
     frame (§14.9).
   - **The flowers**, as built, were drifts seeded straight into the
     painting's meadows (`flowerAreas`, weighted by area, never on the
     path) in its pink, white, blue and yellow. Since #4818 the drifts draw
     nothing (their draws are still spent, so the cover stands where it
     did) and the Garden grows six single bloom plants in the same beds
     (`wildFlowers.areas`): tulips, pansies, a rose and a hyacinth, kept
     off the hedges' whole depth and the specimens (§14.10). The lawn grows
     clover all through it and white daisy specks as ground cover.
5. **Scenery** (5): the Gracidea stump on its plateau (hero), the
   plateau's boulders, a boulder at the clearing's edge, two meadow
   boulders.
6. **Pickups:** `fallen-branch` (194,560, wood) and `tall-grass`
   (212,620, plant fiber), both on the path south of the door.
7. **Specs:** the biome spec's "the Garden's own world" (hedges on every
   preset, under the keep-out; flowers only in areas; since #4818 every
   hedge line covered end to end, the hedge natural, the specimens from
   Medium up); the pilot lists.
8. **e2e:** "walks the Garden in 3D": the real Left arrow from (204,320)
   passes through the west hedge (it stopped there until 2026-12-22, `CAMP_WALK`), a pickup, J back to 2D.

### 14.7 The Cliff, as built (2026-11-05)

The sixth camp, and the first with a drop on the camera's side.

1. **Phantom colliders.** 23 boxes went (PMDO's tents, assembly/storage
   and stumps, some on the rock face), and nine decorations painted below
   the lip were removed from the map's layers.
2. **The drop (how it was solved).** The painting's south edge is a rock
   face falling into sky, and the camera looks from the south.
   - **2D:** seven `Cliff_Lip` boxes follow the painted grass edge, so the
     walker stops on the grass in both views, never on the face. Five
     `Rail_Fence` boxes stand under the painted fences along it, and two
     `Pine_Trunk` boxes under the pines that grow there. A friend plot's
     sign moved off the face to (640,324).
   - **3D:** the biome's `world.drop` names the lip as a polyline. Past
     it, `CampWorld.fallAt` drops the ground 9 units over a 24 px face
     (smoothstep, with a little rough noise), inside and outside the camp
     alike. `groundColour` streaks the face as vertical rock. Nothing grows
     on it (grass, flowers, rocks and trees all need `fallAt === 0`).
   - **The cloud sea** (`camp-3d-clouds.ts`, `CampCloudSea`): one
     Lambert-lit plane 400 units wide, 7.5 under the floor, a seamless
     tiled fbm from white to blue-gray, drifting at 0.15; reduced motion
     stills it (the scene's clock is 0). One draw on every setting, the
     software row included, so the fall never ends on bare ground. It
     casts no shadow and stays out of the AO pass.
3. **Heightmap** (a scripted hand pass): the ledge flat at 110 with
   a soft ripple kept 24 px off the yard square; the north slope rising
   from y 140 to a ridge at y 232. `camp-heightfield.spec.ts` row:
   792×528, ≥6,000 walk cells.
4. **Biome row** (`CLIFF`): bright grass at half share, the pale sand
   trail as `world.trails` (bare dirt along a polyline); round pines
   (`forest.roundConifers`), with three anchored on the painting's trunk
   boxes (`forest.anchors`, exempt from the bank rule, each held on a map
   box by the spec), the rest only outside the painting; no moss; a high
   open sky (horizon 0xcfe4f6) and thin fog.
5. **Scenery** (13): the five lip fences as `solid` pieces on their boxes
   (with `sceneryStandIns` now laying a row of rocks along a long box,
   not one rock, so a fence box is never an invisible wall before its
   model loads); four north fences as dressing; four `cliff_rocks` along
   the lip.
6. **Pickups:** `fallen-branch` (112,252) and `tall-grass` (180,280).
7. **Specs:** `camp-world.spec.ts` "campWorld with a drop";
   `camp-3d-clouds.spec.ts` (the plane, drift, reduced motion, seamless
   tiling); the biome spec's "the Cliff's own world" (fence stand-ins in
   their boxes, nothing on the drop, ledge over drop).
8. **e2e:** "walks the Cliff in 3D": the real Down arrow from (300,290)
   stops on the grass at the lip (y in [320,340)), a pickup, J back.

### 14.8 The Canyon, as built (2026-11-05)

The seventh and largest camp (1152×624): mesas, a river and a bridge.

1. **Phantom colliders.** 77 boxes went: every PMDO pot, campfire,
   fence, log, tent, assembly and storage, and the unnamed duplicates.
   Boxes running into the south wood were trimmed to its painted edge,
   one long box split in two to follow it. The nine leafless trees and
   four red rock clusters are painted, so they keep their boxes and get a
   `solid` piece each. 90 colliders remain.
2. **The river (how it was solved).** The biome's `world.river` is a
   polyline down the painted water's middle, measured off the painting
   (38–46 px wide): west to east at y 326, round the bend to y 293, south
   at x 673 under the bridge, east at y 485, running on 200 px past both
   map edges. `CampWorld.riverCutAt` cuts the ground along it (half-width
   22 px, an 8 px bank, 0.55 units deep); the heightmap itself stays flat.
   Four pool tiles at one level (value 65) fill the cut; tiles that meet
   share an edge (the pool spec's `seam`), so the water runs on across
   them. Outside the camp the hills would dip under the water, so the
   world holds a valley floor at the camp's edge height along the river
   (fading out 24–120 px off it).
3. **The plank bridge (`walkOver` with a `deck`).** The mesh's planks are
   pillowy, so the walker never stands on them. The walker stands on the
   heightfield (`walkHeightAt`, flat under the bridge: the hand pass kills
   the floor's ripple within 32 px of it), the river is cut under it, and
   the bridge is sunk until its walked face lies on that floor. Two
   `Bridge_Rail` boxes (632,374 and 632,418, 88×8) run along the deck's
   edges in 2D, so a walker's body over the water stays between the
   rails; the scenery spec checks every reached cell over the river.
4. **Heightmap** (a scripted hand pass): the floor at 100 with a soft ripple;
   the mesa boxes north of the river raised in their painted bands
   (+58, +100, +150 by y) with a stepped edge, the yard square kept flat;
   the south wood a +56 bank. Row: 1152×624, ≥15,000 walk cells.
5. **Biome row** (`CANYON`): dry yellow-green grass, pale sand trails
   (the main west–east trail, the north loop, the south-west plaza),
   red-purple sandstone rock; broadleaf oaks only south of the river's
   line (`forest.clear` covers everything north of y 432), and the wood
   outside the camp stands 7 units back (`campMargin`), so the east road's
   arrival and the zoomed-out lens stay open; shrubs and
   sandstone-colored rocks; a warm dry light and a pale hot sky.
6. **Scenery** (22): the nine dead trees (scale 0.6, 0.5 for the one on
   the river's bank, each squared to its 16 px box) and four red rock
   clusters, all `solid`; the bridge (hero, `walkOver`); four sandstone
   faces on the mesas' terraces and four dry shrubs, dressing.
7. **Pickups:** `fallen-branch` (150,412), `twig-pile` (300,372),
   `tall-grass` (480,360).
8. **No camp is off the pilot now.** Specs that needed a ground off the
   pilot use a home zone the plot scene can still draw
   (`'sacred-field'`).
9. **e2e:** "walks the Canyon in 3D": the real Down arrow from the
   bridge's middle (672,396) stops on the planks before the south rail
   (y in [400,418)), a pickup, J back.

### 14.9 Frame rates and reviews, the Garden to the Canyon (2026-11-05)

**The software row** (§9.2's floor of 15), `camp3d.bench` at 960×540 on
SwiftShader (`taskset -c 0,1`), the branch's e2e build, default zoom /
zoomed out, on an otherwise idle box:

| Camp | Software row (fps) | Draws | What it draws |
|---|---|---|---|
| Forest, this branch | 15.3 / 14.6, 16.4 / 15.4 | 27 / 30 | 260 billboards, 164 flowers, 36 ferns, 28 bushes, 39 rocks |
| Forest, `894f8eaf` (#1290, the base) | 14.6 / 13.8, 15.0 / 13.5 | 27 / 30 | the same |
| Garden, hedges as leaf cards | 11.2 / 11.0 | 19 | 264 billboards, 153 flowers, 134 hedge bushes |
| Garden, hedges as mounds (shipped) | 17.6 / 16.6, 17.3 / 16.6 | 20 | the same, the hedges one opaque draw |
| Cliff | 18.9 / 18.4 | 15 | 121 billboards, 60 flowers, the cloud sea |
| Canyon | 19.1 / 18.4 | 18 / 22 | 230 billboards, 51 flowers, the river |

- **The Forest is not slower on this branch.** It was benched against
  its base build in one session, alternating (B, A, B, A). The branch
  matched or beat the base each time. Its counts and draw calls are §9.2's
  exactly. The gap to §9.2's 2026-11-04 numbers (18.4–19.3 / 17.9–18.0)
  shows on the base build too, so it comes from the box and not the code.
  Run to run, the same build varies by about ±1.5 fps. The zoomed-out
  row sits right at the floor.
- **The Garden's cost was its hedges.** On a narrow path, 134 leaf-card
  bushes sit close to the lens, and their cut-out overdraw cost about
  6 fps. As opaque mounds (`solidBush`, 80 triangles each) they cost
  about 1. (The natural hedges of #4818 are 95 plants, still mounds on
  that row. The table above predates them and the singles, and was not
  re-benched for them.)
- **Not changed:** drawing the sky last, so the depth test skips covered
  pixels, bought nothing on SwiftShader. It was tried and reverted.

**Reviews.** Each camp had three passes. Every pass covered day, golden
and night, a turn, zoomed out, and Low and the software row, each beside
the real 2D camp. The shots are `garden-r*`, `cliff-r*` and `canyon-r*`.
- **Garden:**
  - r1: the hedges read as beads (fixed with denser, smaller bushes), and
    the flowers were too sparse (now seeded in the meadows). Both were
    redone in the look review: natural hedges and six singles (§14.10).
  - r2: the path reads as itself between its hedges, with the stump under
    its light and the boulders in the meadows.
  - r3: the software row's mounds.
- **Cliff:**
  - r1: the face was a gray blur, a pine filled the lens, and the grass
    was too tall. Fixed with a 24 px streaked face, the wood set back and
    the grass at half share.
  - r2/r3: the ledge, the fall and the cloud sea read as the painting's
    cliff on every turn.
- **Canyon:**
  - r1: oaks boxed in the east arrival, and the camera was pulled in to
    the walker. Fixed by setting the wood back (`campMargin`) and
    thinning the grass.
  - r2: zoomed out, the wood still filled the frame (`campMargin` 7).
  - r3: the river, the bridge, the mesas, the dead trees and the red
    rocks all read clear.
- **Seen, not changed:** the flower model's heads are small and dark
  beside the painting's pastel meadows. That model is shared with the
  Forest, so it belongs to its own pass. (Gone since: every camp's wild
  flowers are the bloom models, a few singles a camp, §14.10.)

**Bars every camp is held to** (the owner's): no clipped or floating piece,
nothing on a path, a door or the yard (the biome spec's footprint check and
§5.1's scenery rules), no invisible wall (§5.2), the §9 fps bar at Low,
Medium, High and the software row, accessibility parity (§10), and three
reviews of the screenshots before anyone is shown them.

### 14.10 The look review: clumps, hedges, single flowers and ground cover (#4818, 2026-11-23 to 25)

The owner's brief (#4818, 2026-11-23): the camps should read as natural
ground, not as scattered props. Shrubs grow as natural clumps, not single
bushes spread evenly over the lawn. Wild flowers are a few single plants,
not a carpet of flower models. Ground foliage is drawn by a shader that
matches the blade grass, so the ground cover and the lawn read as one
surface. Each change was its own ticket with before and after pictures at
the High preset. The review's index, and the whole set of seven camps
before and after, is `records/handoffs/camp-3d-look/README.md`.

**The bushes and shrubs, as clumps** (`cover.clumps`, `CampBiomeClumps`;
`camp-3d-clumps.ts`, in the crowns' lazy chunk). A camp no longer scatters
its `cover.bushes` and `cover.shrubs`. It seeds clumps: each seed at a
tree's foot, by a rock, on the bank's inner edge, on the camp's rim or at
the water's edge (`anchors`, weighted per camp), within `within` of the
camp's edge and at least `gap` from every other seed, so there is open
ground between clumps. Round each seed stand two to six plants (per camp):
a big lead plant and smaller ones within `radius`, overlapping but never on
top of one another, each a palette bush or, `shrubShare` of the time, a
shrub. A clump that keeps fewer than its minimum is dropped whole, so no
bush stands alone, and the clumps are ordered nearest the camp first, so a
setting that draws a share keeps the ones in view. The same ground rules
hold as for the scatter: wild ground only, off the dirt, the water, a
river's bed and every keep-out, out of the lens's lane (`viewClear`), and
nothing within half a walker's sprite of the reached ground. The clumps
draw from a stream of their own, and the cover stream still spends the old
bushes' draws, so the ferns and rocks stand where they stood and are only
thinned (`thin`, by place order).

| Camp | Clumps (at most), plants each | Seeded at | Bushes, shrubs at High, before → after |
|---|---|---|---|
| Forest | 36, 2 to 6 | the trees' feet, the rim, the bank's edge | 203 → 75, 101 → 43 |
| Garden | 22, 2 to 5 | the wood's edge, the plateau's bank | 176 → 119 (the hedges in), 84 → 41 |
| Cliff | 7, 2 to 3, small and squat (`size` 0.8, `height` 0.6) | the pines, the rocks, the ridge's bank; never toward the drop | 13 → 3, 24 → 7 |
| Cave Stop | 30, 2 to 6 | the ring's inner edge and its boulders, within 6 units of the camp | 115 → 47, 58 → 24 |
| Canyon | 14, 2 to 4 | the red rocks and the river's banks (`shore`) | 48 → 8, 41 → 16 |
| Spring | 38, 2 to 6 | the ledge and the pool's edge (`shore`), the side banks | 122 → 61, 75 → 55 |
| Snow | 14, 2 to 4 | the drifts and the slopes just off them; the field bare | 47 → 17, 41 → 10 |

The counts are `CampFoliage.counts()` on a new player's yard, with the
camp's own keep-outs. No preset of any camp draws more meshes, bushes,
shrubs, ferns or rocks than before. (The built game's own count in a
start shot differs from these by a few plants either way, the Forest's 68
bushes and 40 shrubs, the Cliff's 5 and 8: the live camp's keep-outs are
not exactly the spec's. The review's pictures carry the live counts.)

**The Garden's hedges** are natural hedges now, not rows of one bush; §14.6
describes them.

**The wild flowers, as a few singles** (`cover.wildFlowers`,
`CampBiomeWildFlowers`, `scatterWildFlowers`). The procedural flower
patches are retired: nothing is drawn of them, but their draws from the
cover stream are still spent (`spendRetiredFlowerDraws`), so every fern,
bush and rock after them stands where it did. The bloom-model drifts that
replaced them looked "very ugly and out of place" to the owner, so each
camp now grows a few single plants of two to four kinds, each at least 3
units from any other (`CAMP_3D.wildFlowers.spacing`), on the open lawn,
never in the long grass, off every keep-out, sign and hedge. Medium, High
and Ultra draw every single (never thinned by density, which dropped a
camp's only plant of a kind first). Low and the software row draw none and
fetch none. The budget is 10,000 triangles (`triangleBudget`, the Cliff's
four singles at 9,068), where it was 300,000 times the density for the
drifts.

| Camp | Kinds | Plants at High, drifts → singles |
|---|---|---|
| Forest | daisy, poppy, bellflower; a lotus on the pond | 191 → 6 |
| Garden | tulip, pansy, rose, hyacinth, in its beds behind the hedges | 180 → 6 |
| Spring | hyacinth; lilies on the pool's shore; a lotus on the pool | 145 → 5 |
| Cliff | windflower, lavender | 84 → 4 |
| Cave Stop | bellflower, orchid | 25 → 3 |
| Canyon | sunflower, poppy | 41 → 4 |
| Snow | none | 0 → 0 |

**The ground foliage, a shader ground cover with the blade lawn**
(`camp-3d-ground-cover.ts`, its own lazy chunk; every number and each
camp's row in `config/camp-ground-cover.config.ts`). Two instanced draws of
leaf cards, built the way the blades are and drawn on the blades' own
patched Lambert (`camp-3d-field-shader.ts`), so the lights, fog, shadow
map, back-light, wind and distance fade are the lawn's: a low draw of
clover rosettes and fallen leaves (12 triangles a plant) and a tall draw of
small ferns and wildflower specks (30 triangles). The outline of each is
cut in the fragment shader. It grows off the lawn's own ground reading,
within its reach and clear of every keep-out, at the lawn's share
(`grass.share`), so a thinner lawn grows a thinner cover. Each camp grows
only the kinds its look names (`look.draws` sets how much of each draw):

| Camp | Its ground cover | Plants at High (low / tall draw), triangles |
|---|---|---|
| Forest | clover in the lawn, fallen leaves in the wood, small ferns, white, yellow and blue specks | 8,500 / 2,210, 168,300 |
| Garden | clover all through the lawn (`floor` 0.9), white daisy specks | 8,500 / 884, 128,520 |
| Spring | clover, white specks only along the pool's edge (`speck.water`) | 7,225 / 274, 94,920 |
| Cave Stop | moss-dark clover, small ferns at the foot of the walls | 5,950 / 928, 99,240 |
| Cliff | heather specks over the open lawn, dry lichen lying on it | 2,125 / 1,105, 58,650 |
| Canyon | straw lying over the open ground (`litter.narrow`), a few yellow specks | 2,720 / 176, 37,920 |
| Snow | none (no lawn) | none |

Low and the software row draw none on every camp. The draw budget is
`groundCoverDrawBudget`: two more main draws at Full, none in the shadow
map or the AO pass, none at Light. The cover and the wild flowers share
one budget (`camp-3d-ground-cover.spec.ts`): at every preset the cover's
most plus the flowers' whole 10,000 stays within the drifts' old cap of
300,000 triangles times the foliage density. The heaviest case, the Forest
at Ultra, is 198,000 + 10,000 = 208,000 against 300,000, so no camp draws
more triangles than it did before the review.

**The blade lawn is unchanged** by the review: each camp's blade count in
the start shot is the same before and after (Forest and Garden 244,800,
Spring 208,080, Cave Stop 171,360, Cliff 122,400, Canyon 85,952, Snow
none).

**Pictures.** Every camp's start shot at day and golden hour, before and
after, and the Garden's and the Forest's farthest zoom, with what each shot
drew (bushes, shrubs, wild flowers, ground cover, blades), are in the
review's index, `records/handoffs/camp-3d-look/README.md` ("After"). They are
SwiftShader pictures from the fleet box, and its list for retaking them on
a real GPU is there too.

### 14.11 The fidelity pass on the shared systems (#4819, 2026-11-26)

A sibling ticket of #4819 (doc 79), on the Forest as the reference: the
camp-wide systems brought in step with the yard and scenery models by the
material audit's numbers (`docs/implementation/3d-look/model-materials.md` and its
JSON). Each biome's own rows (`camp-biome.config.ts`) are the next ticket's;
`camp-3d-foliage-albedo.spec.ts` is the band they can be held to. The
pictures and the measures are in `records/handoffs/camp-3d-look/fidelity.md`.

| system | the audit's number | before | after |
|---|---|---|---|
| ground near detail | the ground's color 4 samples a unit; models 360 px a unit and up (phone tier) | grain at 2.3 and 7 cells a unit | a grit octave at 22 cells a unit on every tier, faded where a cell falls under 3 px; the grain moves saturation too; pebbles on bare ground |
| oak canopies | Forest leafy models: sRGB luminance 0.22–0.39, saturation 0.49–0.86 | 0.36–0.44, 0.50–0.59 | 0.29–0.35, 0.60–0.70 |
| conifers | the same | 0.38–0.47, 0.44–0.53 | 0.29–0.36, 0.58–0.72 |
| fern (cover) | `scenery_fern` 0.32, 0.76 | 0.59, 0.42 | 0.35, 0.66 |
| bushes, shrubs | the same band | 0.28–0.37, 0.54–0.63 | unchanged (already in it) |
| blades | grass models' saturation 0.75; the ground grass's 0.61–0.65 | 0.49–0.52 over a blade | 0.63–0.66, luminance within 0.02 |
| foliage rim | the models show none | every silhouette alike, in shade too | a back light: whole with the key behind the plant, `rimFront` 0.4 in front, dimmed in shadow |
| sky, fog | — | — | unchanged (below) |

- **The ground's luminance is kept.** The ticket names the audit's density
  and saturation numbers. No model is ground, and the ground's grasses
  already sit in the models' saturation band (0.61 and 0.65), so the
  reviewed ground keeps its colors. What darkens the yard pieces against
  it is doc 79's rank 1 (the toe) and the albedo (#4820).
- **The trees move in luminance as well,** because they have twins among
  the models (`scenery_conifer_a` beside a procedural conifer). Each hex is
  the old one with its chroma about its luminance raised (oaks × 1.22,
  conifers × 1.42) and its value lowered (× 0.80, × 0.76): every hue and
  each palette's dark-to-light order stay.
- **The rim** was light added on every silhouette whatever side the sun or
  moon stood on, and in shade: the night's blue conifers glowed. It now
  follows the key as the blades' back light does (`directLight`, already
  shadowed). At the camp's camera the low golden sun stands behind the wood
  (about 0.7 of the old rim), the day's high sun nearly overhead (0.45),
  the moon at the lens's side (0.4). The lake sets its rim to black, so its
  tufts are untouched.
- **Sky and fog: measured, not changed.** The camera's pitch keeps the
  horizon out of every framing, start and farthest zoom, so the sky reaches
  the picture only in the pond's reflection. The fog starts at
  `min(26, draw × 0.42)` × the hour's `near` (26 at High, 18.9 at Low, 16
  at Low's golden hour). From the farthest zoom the north bank's hero models
  stand about 24 units off, so the fog reaches them only on Low and the
  software row, and there it fogs the models and the procedural plants by
  the same chunk. Neither has a gap to close against the models; their
  colors are the biome rows' and the atmosphere file's.
- **Cost.** No draw call, program or pass was added (`drawBudget` and
  `camp-3d-scene.spec.ts` unchanged). The ground's fragment takes one more
  noise tap near the lens on every tier, and the foliage rim a dot product
  and a divide. The chunk spec stays under its 175 KB cap.

### 14.12 Each camp's look rows under the shared rig and grade (#4819, 2026-11-26)

The sibling of §14.11 for each biome's own rows (`camp-biome.config.ts`,
`look.times`): the light tuned so a camp's models, ground and sprites read
as one place at day, golden hour and night. Judged by numbers, not
pictures (owner, 2026-11-26). `camp-3d-look-rows.spec.ts` computes them
and holds them. Two High day frames were taken after, the Canyon's and the
Garden's (the two camps whose rows changed most), into
`records/captures/camp-3d-look-rows/`; no before set.

**How it is measured.** Nothing renders. As the night's floor does
(§14 above, `camp-3d-look.spec.ts`), each surface is three's Lambert from
the look's real lights, through ACES at the row's exposure and its grade,
its luminance encoded (0–255):

- the **ground**: the lawn's albedo (grassA and grassB mixed), facing up,
  taking the whole key;
- a **model**: the mean albedo of the camp's own `CAMP_SCENERY` models
  (the material audit's sRGB luminance, piece by piece), lit as a round
  model seen from the camera at its start (the fill by its visible face's
  mean normal, the key by `cardPhase`);
- a **sprite**: the same gray, lit as `cardLight` lights a billboard (the
  card's normal leaned up 0.6, the key by the same phase).

The hour moves the whole picture; the **relation** is what has to hold.
The table's "drift" is ln(model ÷ ground) at golden hour and at night
against the day's, in percent (and the same for the sprite). The Forest is
the reference (#4852's pass): its sprites fall 10.5% by night, so the band
is 12% for every camp.

**What was wrong.** A bright floor sits in ACES's shoulder by day and hardly
darkens by night, while the models stand in its toe and fall with the
light. So on the Garden, the Cliff and the Canyon, which all carried the
Forest's day and night rows (the Garden all three), the models dropped 15
to 20% further behind the ground by night than by day. The Snow's field
did the same (−12.6%). The Spring went the other way at golden hour: the
Forest's orange sun darkens a blue-green lawn more than its models, which
stood out of it by 13%. By day the bright lawns lost a fifth of their
color in the shoulder (saturation 0.79 to 0.81 of their own, the Forest
0.92), and under the moon the Canyon's straw kept 0.43 of its color.

| camp | exposure, day / golden / night | lawn by day (0–255) | drift at golden, model / sprite | drift at night, model / sprite | lawn's color, day / night | house at night |
|---|---|---|---|---|---|---|
| Forest | 1.0 / 1.12 / 1.25 (unchanged) | 172.8 | +6.0 / +7.7 | −8.5 / −10.5 | 0.92 / 0.75 | 63.4 |
| Cave Stop | unchanged | 165.0 | +7.6 / +9.2 → +6.4 / +9.0 | −2.8 / −6.9 → −3.9 / −7.1 | 0.88 / 0.88 | 63.3 |
| Spring | unchanged | 155.9 | +10.3 / **+13.3** → +5.9 / +9.6 | +2.4 / −2.7 → +1.0 / −2.9 | 0.95 / 1.29 | 63.9 |
| Snow | 0.82 → **0.78** / 0.92 / 1.2 | 205.8 → 203.3 | −2.5 / −0.1 → −0.4 / +1.9 | **−12.6** / **−12.2** → −10.5 / −10.2 | (white) | 62.6 |
| Garden | 1.0 → **0.9** / 1.12 / 1.25 → **1.3** | 192.2 → 186.1 | 0.0 / +1.9 → +5.5 / +7.3 | **−14.7** / **−16.5** → −4.2 / −9.1 | 0.80 → 0.84 / 0.65 → 0.63 | 63.4 → 66.0 |
| Cliff | 1.0 → **0.9** / 1.12 / 1.25 → **1.3** | 198.2 → 192.4 | −2.4 / +0.1 → +1.1 / +4.7 | **−15.0** / **−16.3** → −7.0 / −9.9 | 0.79 → 0.84 / 0.63 → 0.62 | 63.3 → 65.9 |
| Canyon | 1.0 → **0.86** / 1.12 / 1.25 → **1.3** | 202.1 → 194.2 | −2.5 / −0.8 → +5.2 / +7.1 | **−18.3** / **−19.8** → −4.8 / −9.5 | 0.81 → 0.88 / **0.43** → 0.52 | 63.3 → 67.7 |

Bold is outside the spec's bands (12% of drift, a lawn under 200 with over
0.82 of its color by day and at least half under the moon). The house is
the night's floor model (mid-gray roof and darkest wall, 60–90).

**What changed, camp by camp.**

- **Garden** (its own rows now, the Forest's golden hour kept): day
  exposure 0.9 and a green bounce off the lawn (`hemiGround` 0x8a8c58 for
  the Forest's brown 0x9a8560); night exposure 1.3 and a moonlit lawn's
  bounce (0x5a6c7a).
- **Cliff:** day exposure 0.9 and a sand-and-lawn bounce (0xa29470); night
  exposure 1.3 and bounce 0x60687a. Its grades unchanged.
- **Canyon:** day exposure 0.86 (the brightest floor) and a sandstone
  bounce (0xa8885c); at night exposure 1.3, a less blue moon (0xaab8f4)
  and sky (0x7488c4) over a warm dusty bounce (0x6c6a7a), and the night's
  grade saturation 0.88 → 0.96, so the straw keeps its color. The moonlight on
  the ground is still 2.5 times as blue as red (the Forest's 3.2, the
  spec's floor 1.5).
- **Snow:** day exposure 0.82 → 0.78, nothing else. Its night has no
  room: a brighter bounce or exposure takes its dusk past three quarters of
  golden hour's light (`camp-3d-biome.spec.ts`), and trading sky for bounce
  or moon for fill darkens the models faster than the field in the toe.
  Holding the day lower is the lever left, and it keeps more of the
  field's shading, which is what its exposure was for.
- **Spring:** golden sun 0xffad62 → 0xffc286 (a paler gold, the mist's),
  and the day's bounce 0x4e6a5c → 0x5c7a68.
- **Cave Stop:** the day's bounce 0x6e6a58 → 0x7a7660 (a little lighter,
  still darker than the Forest's). It was in band; this evens its golden
  hour against its day.
- **Forest:** unchanged, the reference (`look.times` is still
  `CAMP_3D.look.times`, held by the spec).

**Measured, not changed.**

- **By day the three bright camps' models stand a little darker against
  their ground** (model ÷ ground: Garden 0.299 → 0.283, Cliff 0.389 →
  0.376, Canyon 0.293 → 0.271), the price of a lawn that keeps its
  color. All three stay at or above the Forest's 0.285.
- **The night's floor** holds everywhere (every house 62.6 to 67.7; the
  three opened nights rose 2.6 to 4.4). Dusk stays deeper than the night
  by more than 3 and under three quarters of golden hour's light in every
  camp.
- **Fog:** §14.11's reading stands: the fog reaches the models only from
  the farthest zoom on Low and the software row, and there it fogs models
  and plants alike. No row's fog changed.
- **Rim:** no row's rim changed. Since #4852 the rim follows the key and
  its shadow, so it moves with the sun and moon these rows set; the numbers
  above are surface means, which the rim, a silhouette's edge, does not
  reach.
- **Cost:** none. Every change is a uniform or a light's value; no draw,
  program or pass.
- `camp-3d-look-recorded.json` was re-recorded: the Forest is bit for bit
  the same, and in each other camp only the keys its rows set moved, with
  `meanLight`, which follows them.

### 14.13 The Forest, re-laid for the 19×19 yard (#6142 follow-up C, 2026-12-13)

The Forest is the default camp and the 3D pilot. Its 15×15 yard reached
120 px from the door (228,204), and its arrival point (350,304) was 122 px
off, the road sign (340,344) 140. A 19×19 reaches 152, so both stood inside
it. The road home (383,304, 8×16) was already 155 px off. (The ticket also
named a "north road home" about 124 px off. That is PMDO's `north_exit`
rect. No descriptor wires it, and the map's `North_Exit` collider walls the
north trail off at y 76–80. The plot has one way off, the east `hub` rect.)

**What moved: the arrival, not the door.** Moving the door would move every
saved yard with it (yards are door-relative), and the clearing is only 15
to 17 cells wide between the banks. West of 188, where the arrival and the
sign would clear a 19×19, a door would push a saved 15×15's west columns
onto the bank, where the yard refuses a cell. So the door stays, and no
saved piece moves or loses its cell.

The east tree line is painted as three equal alcoves, 80 px apart (the
colliders repeat with that period: x 392 is open at y 224–240, 304–320 and
384–400). The road home stood in the middle one. It now stands in the
lower one, and the arrival and the sign moved with it, 80 px south each:

| point | before | after |
|---|---|---|
| `hub` exit | (383,304) 8×16 | (383,384) 8×16 |
| `spawn` (and the descriptor's `spawnDefault`) | (350,304) | (350,384) |
| `sign` | (340,344) | (340,424) |

Nothing was repainted. The fixture was re-emitted
(`pnpm run emit:map-obstacles forest`).

- **The square.** The 19×19 round the door is x 76–380, y 52–356. It spans
  the clearing from bank to bank and reaches the north trail's mouth. Its
  cells over the banks are refused, as on the Cliff and the Canyon. Free
  cells: 163 at 15×15, 190 at 17×17, 210 at 19×19. The gain is smaller
  than a ring (64, then 72) because the clearing's width holds about 15
  cells; the new ground is mostly rows at the top and bottom.
- **The heightmap** was re-flattened
  (`pnpm run author:camp-heightmap forest --reflatten-yard`): 328 texels
  changed, flat at 91, and 931 under the banks, or behind the north trail's
  wall where no walker reaches, kept their bytes.
- **Scenery** (`CAMP_SCENERY.forest`). The north bank's log, its
  mushrooms, the mossy rock, the trail's two torches and the flower bush
  now stand north of y 52, under the trees behind the lip. The torches
  moved 2 to 6 px; the log went from y 56 to 24 and the mushrooms to its
  west end. The north-west boulder and its fern, and the west bank's
  stump, flowers and mushrooms, moved west of x 76 (the boulder from x 80
  to 44). The south stump moved 6 px west and 8 south, a walk-up radius
  off the new sign.
- **Pickups.** `fallen-branch` moved from the east pocket under the tree
  line (352,152), which is inside the square now, to the south-west corner
  (144,416). The other two already lay below the square.
- **The Wares stall** (284,404) already stood below the square, and still
  passes `wares-stall-reach.spec.ts` beside the new arrival and sign.
- **The campfire** is dressing on the yard's own grid (`CAMP_DRESSING`,
  two cells right and three down from the door). It is in every yard by
  design, and its cells are refused to new pieces. It did not move.
- **The ground cover's counts** on the Forest moved by a few plants a kind
  with the road home's trail (`camp-3d-ground-cover.spec.ts`); the draws
  are the same.
- **e2e.** The smoke tier's home journeys stand on the Forest
  (`home-arrival`, `plot-round-trip`) and read the arrival and road home
  off the map, so they follow the move.

## §15 Open items

- none (proposed as a fleet ticket by job 12366) Sudowoodo's shop with no
  graphics card is still about 3 fps (§9.3): draw only the room the player
  is in and the ones its doorways show.
- none (proposed as a fleet ticket by job 12366) No frame rate reaches us
  from players' devices (§9.3): put the scene's median fps, the video preset
  and whether the renderer is software into the in-game report's data.
- none (proposed as a fleet ticket by job 10667) `Camp3dScene` onto
  `ThreeStage` (B3D-1's camp half; §3.1, §12, §13 item 1): the camp still
  owns its renderer, RAF loop, bench and dispose. Compose `ThreeStage` as
  `Home3dScene` and `LakesideScene` do, with the camp's `GraphicsFrameCap`
  becoming its `frameDue`, guarded by `camp-3d-scene.spec.ts`.
- #3342 done: B3D-13, phone tiers (the grass draw, measured budgets, bench
  memory, the phone-profile probe), PR #1256, merged after §12 was written.
- none (proposed as a fleet ticket by job 10667) The phone-profile numbers
  (§9.2, "Owed"): the phone probe has never run. Run it on a phone profile
  and record the camp's fps, draw calls and memory against doc 58 §1.7's
  target, at least 30 fps at Light on the software floor.
- none (proposed as a fleet ticket by job 10667) The Spring's spray motes
  (§14.3 item 1, §14.4 "Still owed"): particles at the falls and the pool,
  the one piece of the Spring's plan not built.
- none (proposed as a fleet ticket by job 10667) The stale comment of §13
  item 2: `Camp3dWalkService.offered` (`camp-3d-walk.service.ts`) still
  names `Camp3dWalkOfferComponent`, which does not exist. The offer is a
  `HudDockItemDirective` template in `Camp3dWalkHostComponent`.
- none (operator's art queue: models are produced, approved and uploaded by
  the operator, in an order the operator picks) The model slots still
  placeholders (§7, §7.1): the drafted Tripo models awaiting the owner's
  look and upload (draft PR #1243), and the ones not produced yet. Each
  ships as a one-row registry change plus its credit row (§7).
- none (accepted: #1250's known gap, no fix asked for) Under the post chain
  sprites go through ACES with the frame, so their colors are close to the
  2D ones but not exact (§13 item 4).
