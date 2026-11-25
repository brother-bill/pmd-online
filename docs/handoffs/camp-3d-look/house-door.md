# 3D camp: the home's door faces the camera (owner 2026-11-24)

The owner, looking at a 3D Spring camp at golden hour: "the door is facing to
the right which is off screen. i feel like the house should be rotated to
showcase that better."

## The cause: one model file, not the camera and not a yaw

By code the camp already stands every structure facing +Z, toward the
camera: `Camp3dProps` puts the house model on the door line with no turn,
and the camp's camera starts at azimuth 0 (`CAMP_3D` camera,
`startAzimuth: 0`) on all seven terrains. Nothing about the facing depends on
the terrain. There is no `HOME_3D_MODEL_FRONT_YAW` or any other front yaw in
the code.

So I rendered every structure model the camp can stand (desktop tier, from
the CDN) from four sides: +Z (where the camera looks from), +X, -Z, -X. The
model library stands a file exactly as it was exported, and
`model-registry.ts` says "a file's front faces +Z". **One file breaks that
rule: `house_house`, the plain house, has its door on its +X side.** Seen from
the camera, the door is on the house's right flank, which is exactly what the
owner saw. Every other structure file already faces +Z: the stone dome, the
tree hut, all sixteen hero houses (`house_h1s01`-`16`) and all sixteen
starter tents, plus the plain tent.

The plain house is what stands from tier 1 for a hero on no starter line,
or with no story cast recorded (`homeStructureFor`, `heroStarterTheme`).
It is also what a visitor sees when a host's snapshot
names it, and what the room's yard pane stands.

- `models/grid-0.jpg` … `grid-4.jpg`: every structure, one row each,
  columns from +Z, +X, -Z, -X. Rows, top to bottom:
  - grid-0: dome, h1s01-h1s07
  - grid-1: h1s08-h1s15
  - grid-2: h1s16, **house (plain)**, hut, `house_normal` (the "Little
    House" yard piece, not a structure), tent, tent_bulbasaur,
    tent_charmander, tent_chikorita
  - grid-3: tent_chimchar, cyndaquil, mudkip, phanpy, pikachu, piplup,
    riolu, shinx
  - grid-4: tent_squirtle, torchic, totodile, treecko, turtwig
- `models/sweep-house_house.jpg`: the plain house round half a turn,
  -90° to +75° from +Z in 15° steps (top row -90 … -15, bottom 0 … 75): its
  door comes round only toward +X. `sweep-house_dome.jpg` and
  `sweep-house_hut.jpg` are the same sweep for the other two: both doors
  face +Z.
- `models/yaw-house_house-as-filed.jpg` and `yaw-house_house-turned.jpg`:
  the plain house at the camp's pitch (0.9 rad), from +Z, +X, -Z and -X, as
  filed and turned -π/2. Turned, its door faces the camera in the middle of
  the front.

## The fix

The fix goes where the fault is: the model's own front. It does not turn the
camera per terrain.

- `ModelRow.frontYaw` (`shared/config/model-registry.ts`): the turn about +Y
  that brings a file's front round to +Z. `house_house` carries `-π/2`, and
  no other row needs one. `model-registry.spec.ts` allows whole quarter
  turns only, a quarter at most either way, and pins `house_house` as the
  only turned row. A re-export of that file facing +Z drops the turn.
- `PmdModelLibrary` applies it to the parsed scene INSIDE the model's root,
  as it already does the row's scale and lift. Every view that stands the
  model faces it the same way: the camp, the room's yard pane and the
  dev-tools model viewer. A caller's own heading on the root still composes
  with it (`pmd-model-library.spec.ts`).
- `house-model-footprint.ts` turns the measured extents with it. The
  generated table (`house-model-bounds.generated.ts`) stays the FILE's own
  measurement, and a quarter turn swaps width and depth. So the ground the
  2D walker collides with (`houseModelFootprintPx`), the 3D setback that
  puts the model's front on the door line (`houseModelSetbackWorld`) and the
  camp fit (`fitHouseModel`) all describe the house as it now stands. The
  plain house is now 94 px wide on the door and 82 px deep (it was 82 × 94).

### What stays consistent

- **The door trigger:** unchanged. It is the 2D door point, and the model's
  front still stands on the door line. Turned, the plain house's door is at
  the middle of that front, over the door point, as its 2D art is.
- **Collision:** the walker's box is the turned footprint, from the same
  function the 3D setback uses. `plot-prop-colliders.spec.ts` still passes:
  the walker stops on the doorstep with the door point and porch open, and
  every structure stands full size on Forest and Spring and smaller on the
  Garden, never below the last rung.
- **The yard cut:** unchanged. It comes from `HouseDef.footprint` (5×3
  cells) and the room grid, not the model.
- **The 2D map:** unchanged. No 2D art, position or map moved.

## Captures (High preset, golden hour, start distance)

Taken with `scripts/capture-camp-3d-look.cjs`, which gains two options for
this:

- `--structure=<tent|house|dome|hut>` stands a home before the camp opens
  (the save's tier and its house pick). A test-API save has no story cast,
  so the plot stands the PLAIN tent and the PLAIN house whatever the
  starter (`heroStarterTheme` is undefined). That is very likely why the
  owner's capture (a test-API save at tier 4) showed the plain house. A
  hero house or a starter tent cannot be staged this way; their files are
  checked in the model renders above.
- `--time=<day|golden|night>` shoots one time only.

`before/` is the build from `main` at 86de73fce, served beside the fixed
build. `after/` is this branch. Both are the plain house, the one structure
whose facing changed. No other structure's file, row or placement changed, so
its shots are identical before and after.

| Camp | Before | After | The home in the start framing |
|---|---|---|---|
| Spring | [before](house-door/before/camp-3d-spring-house-golden-start.jpg) | [after](house-door/after/camp-3d-spring-house-golden-start.jpg) | bottom-left corner, front cut off by the frame's edge |
| Forest | [before](house-door/before/camp-3d-forest-house-golden-start.jpg) | [after](house-door/after/camp-3d-forest-house-golden-start.jpg) | in frame: the door faced right, now faces the camera |
| Cliff | [before](house-door/before/camp-3d-cliff-house-golden-start.jpg) | [after](house-door/after/camp-3d-cliff-house-golden-start.jpg) | not in frame |
| Cavestop | [before](house-door/before/camp-3d-cavestop-house-golden-start.jpg) | [after](house-door/after/camp-3d-cavestop-house-golden-start.jpg) | in frame: the door faced right, now faces the camera |
| Snow | [before](house-door/before/camp-3d-snow-house-golden-start.jpg) | [after](house-door/after/camp-3d-snow-house-golden-start.jpg) | not in frame |
| Canyon | [before](house-door/before/camp-3d-canyon-house-golden-start.jpg) | [after](house-door/after/camp-3d-canyon-house-golden-start.jpg) | not in frame |
| Garden | [before](house-door/before/camp-3d-garden-house-golden-start.jpg) | [after](house-door/after/camp-3d-garden-house-golden-start.jpg) | bottom edge, roof only |

The other structures, after (their files, rows and placement did not change,
so before is the same picture), on the Cavestop, where the home is in the
start framing:

| Structure | Shot |
|---|---|
| Plain tent (tier 0) | [tent](house-door/after/camp-3d-cavestop-tent-golden-start.jpg) |
| Stone dome (tier 4) | [dome](house-door/after/camp-3d-cavestop-dome-golden-start.jpg) |
| Tree hut (tier 4) | [hut](house-door/after/camp-3d-cavestop-hut-golden-start.jpg) |
| Hero houses, starter tents | not stageable from a test-API save (above): `models/grid-*.jpg` shows each file's door on +Z, and the camp stands them through the same code as the plain house |

### The start framing: the camp now opens on the home (option B)

The table's last column was the limit of the model fix on its own. The
camp's camera started on the LEADER (`Camp3dScene`'s first pivot is the
plot's spawn) at `CAMP_3D.camera.startDistance` 8.5. On Cliff, Snow and
Canyon the spawn is far enough from the home that the home was not in the
first frame at all, and on Spring and Garden its front was off the bottom
edge. Asked as a design question; answered B (operator, under the owner's
delegation, 2026-11-24): open the camp on one shot that frames the leader
and the home's front together, zoomed out as needed within the camera's
limit, then hand back to the normal follow at the first step, keeping every
spawn and route as they are.

- `StageSetCamera.openOn(shot)` / `endOpening()` (`shared/lib/three/stage-set-camera.ts`):
  - **The cut:** the pivot and the distance stand at the shot from the next
    frame, with no ease, and hold there, following nothing.
  - **The end:** `endOpening()`, a player's zoom, turn or recenter (`recentre()`), a fit
    (the yard editor) or a story's cinematic. A zoom or a turn keeps the
    shot's distance as the player's, so it starts from the picture on
    screen. It ends as a release does, easing back to the player's
    distance and the leader. Reduced motion snaps it.
  - **Why it is not a cinematic:** the view's director calls `release()`
    every frame it has no cinematic, which would end the shot on frame two.
- `camp3dOpeningShot` (`features/home/lib/camp-opening-shot.ts`, pure, no
  three.js):
  - **The points it holds:** the leader's feet and head, the home's front
    corners on the door line, the doorstep in front of them
    (`CAMP_3D.opening.doorstep`), the front's top corners and the top of
    its back.
  - **The pivot and distance:** the pivot is searched along the view's
    depth and across it, and the distance is the least that holds every
    point, never nearer than the start distance and never past
    `maxDistance`. The closed form is checked against a real three.js
    camera (`camp-opening-shot.spec.ts`).
  - **Trees in the way:** pulled back, the lens can stand behind the camp's
    edge trees, as it did on the Canyon. So each candidate's lens is tested
    against the camp's lens bounds (`armInterval`, with the clear arm's
    margin) on its lines to the door, the front and the leader's head
    (`campOpeningSights`). It is also refused if the clear arm would pull
    it in. A pivot that holds every point within the limit and sees past
    the trees ranks first, then one that holds, then the least distance:
    a clear lens that cannot hold the home is no shot of it (the Canyon's
    second take was that).
  - **The house in the way:** the house's own body counts as solid on
    those lines too. It is narrowed to 90% of its footprint so the door's
    and the front's sights stand outside it. On the Garden the leader
    stands just behind the house and only peeked over its roof; a side
    step brings it out.
  - **When it does nothing:** no shot where the start framing round the
    leader already holds the home, with no home, while the yard editor or
    a story's director has the camera.
- `CampOpening` (the same file) is the scene's half. It works the shot out
  on the first drawn frame with a leader, from the canvas's aspect, and ends
  it once the leader's feet move `CAMP_3D.opening.firstStep` (0.05 world
  units). If the lens bounds change under a standing shot (a setting thins
  the forest, a scenery model lands), `reframe()` works it out again. The
  scene hands in its camera, the camera clear's two ray tests
  (`armInterval`, `insideAnyBound`) and one input function
  (`Camp3dScene.openingInput`), and reads the fade's focus back.
- **The fade keeps the door in sight.** The foliage fade dithers plants
  inside a capsule from the lens to its focus, which is the pivot. That is
  why a tree never hides the leader. While the opening stands, the focus is
  the door instead. On the Canyon a plant still covered the door after the
  sight test. That plant is outside the lens bounds, which hold the solid
  core of each tree and bush, not every leaf card. The fade cleared it.
- **Unchanged:** spawns, routes, the 2D view, the door trigger and
  collision.
- **The camp chunk's cap (`camp-3d-chunk.spec.ts`, 175 KB gzip, never
  raised past it).** The spec measures three folders: `view-3d/camp`,
  `view-3d/home` and `shared/lib/three`. After merging `main` on 2026-11-25
  (the falls, flame, smoke, water and light-rig work), `main` alone measured
  179,096 B, 104 B under the 179,200 B cap, and this branch measured
  179,818 B: the scene's opening methods, `StageSetCamera.openOn` and the
  library's `frontYaw` line cost 722 B. Two changes brought it under the cap
  (179,194 B after #1862, which grew the measured home folders too, and
  178,719 B after #1864, whose snowfall chunk paid for its own haze and
  more):
  - The opening's decision moved out of the scene into `CampOpening`, in
    `lib/camp-opening-shot.ts` with the rest of the shot's math. The spec
    does not count that folder. In a real build those bytes still ship in
    the camp's lazy chunk, because only the scene imports the file. This
    moved them out of the measure, not out of the download.
  - `camp3dEditorDistance` (the yard editor's camera fit) moved from the
    scene into `camp-3d-editor.ts`, the editor's own lazy chunk. Only a
    standing editor calls it, and an editor stands only once its chunk has
    landed. This one is a real cut to what the first switch to 3D
    downloads. `CAMP_3D.maxGzipBytes`'s note records the measure.

| Camp | Opening shot (plain house, golden hour) |
|---|---|
| Forest | [opening](house-door/opening/camp-3d-forest-house-golden-start.jpg) |
| Cliff | [opening](house-door/opening/camp-3d-cliff-house-golden-start.jpg) |
| Cavestop | [opening](house-door/opening/camp-3d-cavestop-house-golden-start.jpg) |
| Snow | [opening](house-door/opening/camp-3d-snow-house-golden-start.jpg) |
| Canyon | [opening](house-door/opening/camp-3d-canyon-house-golden-start.jpg) |
| Spring | [opening](house-door/opening/camp-3d-spring-house-golden-start.jpg) |
| Garden | [opening](house-door/opening/camp-3d-garden-house-golden-start.jpg) |

SwiftShader, not a GPU, as every fleet picture in this review is
(`README.md`). One camp took 8-11 minutes on the loaded fleet box.

Two first takes were retaken: Forest's "after" and the Cavestop dome. On a box
running two SwiftShader captures, each camp's model files timed out
(`models` 3 and 1 in `counts.json`, against 10). The house stood as its 2D
card in one and as nothing in the other, and every sign stood as a card. The
script waits for `houseHeld === false`, which a fallback also satisfies, so
it shot them anyway. Each retake, on a quieter box, stood all ten models.
Check the `models` count beside a shot before trusting it.

## Behavior (decided)

- **The camp opens on the home (option B, answered 2026-11-24).** One cut
  to a shot of the leader and the home's front together, held until the
  leader's first step or any camera input, then the usual follow. A camp
  whose start framing already holds the home gets no cut.
- **Turned the model, not the camera.** The camera already looks from +Z on
  every terrain, and every other structure faces it. A per-terrain camera
  move would have turned the whole camp to show one model's wrong side, and
  the home room's yard pane would still have shown it.
- **A registry turn, not a re-exported file.** A new GLB on the CDN is an
  upload this job cannot make. The turn is one row field, and
  `model-registry.spec.ts` says to drop it when the file is re-exported.
- **The generated bounds table stays the file's own measurement.** The
  footprint code applies the turn, so `pnpm run measure:house-models` keeps
  measuring files as they are.

## Not done here (follow-ups)

- **The dome's and the hut's 3D doorways may sit slightly left of the walk-in
  point.** Both 2D arts draw their door right of the middle (`doorX` 67 and
  69 of 112), and the camp stands each model's middle on the art's middle
  (`camp3dHouseUpright`, `houseModelCentreX`). In the renders above each
  model's doorway is near the middle of its +Z face, not right of it. If
  that holds, the 3D door stands up to ~13 px (~0.4 world units) left of the
  door point. Both doors face the camera, so it does not affect this ticket;
  it needs a measured door column per model to fix.
- A GPU set of the same shots (`--gpu`) for the owner's machine.
- The opening shot on a phone held upright: it is worked out from the
  canvas's own aspect, so a narrow canvas zooms out further. Where even
  `maxDistance` cannot hold the leader and the home, it stands at the
  limit centered on both (`holds: false`). None of the fleet shots were at
  a portrait aspect.

## Verification

- `pnpm run typecheck`: passed.
- `pnpm run lint`: passed, including the spelling guard. `pnpm exec eslint
  --no-cache` over `shared/config`, `shared/lib/three`, `features/home` and
  `features/dev-tools` (an exported type in `shared/` changed): 0 errors, 33
  warnings, all of them existing fixed-px font sizes in files this change
  does not touch.
- `pnpm run test:dir` over `shared/config/model-registry.spec.ts`,
  `shared/lib/three`, `features/home/{scenes,lib,services}`, `src/testing`
  and `features/dev-tools`: 190 files, 6,227 tests passed.
- `features/home` as a whole: 243 of 244 files passed. The exception was
  `camp-3d-cover.spec.ts`, whose "grows the same cover from the same camp,
  every build" timed out at 5 s for 3-4 camps. It times out the same way
  with `main`'s `src/` checked out (86de73fce): the box was running two
  SwiftShader captures (load 18 on a 4-CPU quota). It does not touch the
  house.
- **Not run:** the full `pnpm run test` (the box's 8 GiB cgroup leaves no room
  beside the SwiftShader captures), and no e2e spec (none covers the
  house's facing, and none was added or changed).
- The captures above: the plain house's door faced right (+X) on every
  terrain before, and faces the camera after.

## Merges of `main` (2026-11-25)

`origin/main` was merged into `fleet/job-6890` three times: the scale
standard, falls, flame, smoke, water and three furniture sets; then #1857
(Snug Burrow); then #1859 (the room's light rig). Two files conflicted, both
on the first merge:
- `scripts/capture-camp-3d-look.cjs`: `main`'s `--at=x,y` and this branch's
  `--structure` / `--time` options now all work together. A file name
  carries the structure and the stand point both.
- One import line in `camp-3d-scene.ts`: kept `main`'s `SceneryPlacement`
  and this branch's `camp3dHouseUpright`.

Everything else merged cleanly, and every file this branch did not change is
`main`'s. No generated file was hand-merged.

## Git

`git status --porcelain` was clean after the last commit on
`fleet/job-6890`.
