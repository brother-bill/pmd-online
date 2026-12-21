# 79 — Why placed objects in 3D do not read as one space: a measured diagnosis

<!-- doc-followups-baseline: 2 -->

Written by automated job 6825 (2026-11-24) for the parent ticket #4819. The
owner said on 2026-11-23 that placed objects in the 3D room and the camp
"don't feel like they're in the same area/room". This doc **measures**. It
changes nothing a player sees: every switch below defaults to as-shipped,
and nothing in the game imports them.

Paths are relative to `src/app/` unless they start with `scripts/` or `docs/`.

## §1 The instrument

**`shared/lib/three/look-switches.ts`.** Each switch flips exactly one thing
on a live view's renderer and scene. `restore()` puts back every object,
material, light and hook any switch touched (`look-switches.spec.ts` holds
that, one switch at a time and all at once).

| switch | states | what it flips |
|---|---|---|
| (a) `toneCurve` | none · aces | `renderer.toneMapping`, at the view's own exposure (every program rebuilt) |
| (b) `modelMaterials` | lambert · dielectric | every glTF model's `MeshStandardMaterial` (marked by `MODEL_FILE`): a Lambert copy with the same map, color, emissive and normal map, or the PBR material with metalness 0 |
| (c) `shadowMap` | off | `renderer.shadowMap.enabled` and every light's `castShadow` (what Low does) |
| (d) `contactShadows` | off | every `ContactShadows` group hidden: pieces', actors', the camp's cover |
| (e) `ambientOcclusion` | off | the camp post chain's GTAO pass (High and up only) |
| (f) `ambientFill` | hemisphere | a flat `AmbientLight` replaced by a `HemisphereLight` with the same mean: sky = ambient × 1.3, ground = ambient × 0.7, intensity followed every render |
| (g) `fog` | off | `scene.fog` |
| (h) `spriteTint` | white | every actor billboard's `uTint` forced white after the view writes it |
| (i) `unlit` | lit | every `MeshBasicMaterial` (contact blobs left out) swapped for a Lambert copy |

A switch the view has nothing for reports `applied: false` and takes no
capture (the room has no fog and no AO pass; Low has no shadow map; the
camp's fill is a hemisphere already).

**Where it is reached.** Only through the existing e2e probes, which exist
only where `__pmdTestApi` does (the dev server, or `environment.debugHooks`):
`__pmdTestApi.camp3d` and `home3d` each gained one call, `look()`. It
dynamically imports the view's probe-only module (`camp-3d-probe.ts`,
`home-3d-probe.ts`) and answers the target the switches act on (the
scene's renderer, scene, the post chain's AO pass, the flat ambient, the
actor billboards and the placed pieces, read from the scene by name) and
the `LookSwitches` class. The scenes carry no accessor of their own, so
none of it, and none of `look-switches.ts`, is in a player's chunk:
`camp-3d-chunk.spec.ts` and `home-3d-chunk.spec.ts` assert that. No chunk
cap was raised. On 2026-11-24 `main`'s camp chunk stood 13 B under its
175 KB cap, so even the one `look()` line tipped it over. The camp
probe's `walkerClearance` (probe-only too) moved into `camp-3d-probe.ts`
beside it, which leaves the camp at 179,082 B of 179,200 B. The room
stands at 172,479 B of its 169 KB (173,056 B).

The room's probe also gained `setTimeOfDay('day' | 'golden' | 'night' |
null)`, as the camp's already had: it pins the room's `outdoorLight` to the
town keyframe each camp row stands for (`pinnedTownLight`: day 10:00,
golden the evening keyframe 16:00, night 21:00). A test-API hook
`setHomeHouse(id)` stands a second home style (the dome) without a deed.

**`scripts/probe-3d-look.cjs`**, modeled on `probe-flat-pieces-3d.cjs`. It
boots the BUILT e2e app under SwiftShader, gives the save a tier-2 home on
the Forest and places three yard pieces (`barrel`, `crate`, `logs_small`,
all shipped glTF models) and three room pieces (`crate`, `plant_leafy`,
`chest_open`), with the leader standing beside the first of each. For each
view, preset and time it takes one capture as shipped and one per switch.

How a capture is read (all in sRGB as drawn; L is Rec. 709 luminance 0–255,
S is HSV saturation 0–1):

- **Masks, not boxes.** With the shadow map, the contact blobs and AO off,
  one capture with everything, then one with each piece hidden and one with
  the actors hidden: the pixels that change are that piece's, or the
  sprite's. The gold outline rings and the HTML chips are hidden for every
  capture (they are UI, and a ring goes with the piece it rings).
- **Body**: mean L and S over the piece's mask, two px in from its edge.
- **Ring**: mean L and S of the floor half a cell outside the footprint,
  at `cellToClient` / `plotToClient` points, masked pixels left out.
  `L/ring` is body over ring.
- **Foot**: the piece's lowest 5 px rows over the floor's first 5 px below
  them, column by column. It carries the piece's own color.
- **Contact**: those floor rows under the foot over the ring. Below 1, the
  floor darkens where the piece stands, as a contact shadow or AO does.
- **Sprite**: the leader's mean L over its mask, against the ring (`L/ring`)
  and against the piece beside it (`vs model`).
- **Spread**: the range of ln(L/ring) over the three pieces and the sprite.
  It is the summary number for "one space". Things lit by one light, on
  one floor, sit at similar ratios to that floor unless their albedos
  differ. A switch that lowers the spread brings them together; one that
  raises it pulls them apart.

The spread mixes albedo with lighting: a dark barrel is dark in any light.
So the ranking below uses **how much each switch moves** the numbers, at the
same view, preset and time, not the shipped values alone.

## §2 What the code says, suspect by suspect

Read before measuring (2026-11-24, `main` at 3084f010e). §3 holds each one
to its numbers.

1. **The room has no tone curve.** `ThreeStage` sets only
   `outputColorSpace`, so the room renders with `NoToneMapping`. The camp
   (`Camp3dScene`, ACES at the row's exposure: Forest day 1.0, golden 1.12,
   night 1.25) and the Dev tools model viewer (`model-viewer-stage.ts`) use
   ACES. Indoors the room lights with `HOME_3D.lighting.indoor`: ambient
   2.4 and key 2.2. A Lambert surface facing the key takes (2.4 + 2.2) / π
   = 1.46 times its albedo, so any albedo above about 0.68 linear clips to
   white with no curve to roll it off.
2. **The room's fill is a flat `AmbientLight`.** Every normal gets the same
   2.4, so a model's top, sides and underside differ only by the key. The
   camp's fill is a `HemisphereLight` (sky over ground), which shades a
   model from top to bottom.
3. **glTF PBR beside Lambert.** The models load as `MeshStandardMaterial`
   (the library clones them untouched). No scene sets `scene.environment`
   or an `envMap` anywhere in `src/app`, so a PBR surface gets no
   specular from its surroundings. The room's floor, walls and picture
   cards are `MeshLambertMaterial`, and the camp's ground and cards are
   Lambert or patched shaders.
4. **The window's light is not light.** `home-3d-diorama.ts`: the shaft is
   an additive `ShaderMaterial`, and the sun patch and the door's spill are
   additive `MeshBasicMaterial` planes. They brighten what is behind them
   in screen space. They light no model and cast nothing, and `setDaylight`
   fades them toward moonlight by hand.
5. **Sprites graded twice in the room.** The code no longer does this: the
   room's actors are drawn with `tint: WHITE` (`Home3dScene.drawActor`,
   "the tint is theirs, never a second grade"), lit by `cardLight` over the
   room's own lights, which `moodMix` leans toward the room's tint. The
   mood `tint` still reaches the emote particles, the ambience flipbook and
   the garden's sparkles. In the camp the actors take
   `Camp3dLights.actorTint`, white except near a glow on the glow tier.
6. **No AO in the room, none in the camp below High.** `GRAPHICS.presets`:
   `ambientOcclusion` is true only for High and Ultra, and only the camp
   has a post chain (`camp-3d-post.ts`, GTAO).
7. **In the room only models cast shadows.** `home3dPieceMesh` sets
   `castShadow = false` on every card, box and decal; the models' meshes
   cast and receive (`Home3dRoom`, line 861). The shadow map exists only
   from Medium up (`shadowMapSize` 1024 / 2048 / 4096).
8. **Unlit materials miss the time-of-day grade.** In the room, the yard's
   facade and sign are `MeshBasicMaterial` tinted by hand
   (`setLightTint`); the window's planes are graded by `setDaylight`. In
   the camp, the exits' wash, the impostor trees (patched, baked under the
   light), the garden's rings and the glow decals are unlit.

## §3 What was measured

**Coverage, and what this run did not reach.** The operator asked on
2026-11-24 for the job to wrap up with what it had, and to list the rest as
follow-ups (§5). Everything below was measured under SwiftShader on the
fleet box (4 CPUs). The committed `results.json` is assembled from three
runs of the probe, and its `note` says which:

- **camp, High**: day (every switch) and golden (shipped plus five switches:
  none, lambert, dielectric, shadow map, contact). 640×360.
- **camp, Low**: day, golden and night, every switch. A trial run at
  1280×720, with the yard pieces one row nearer the house.
- **house, Low**: day and night, every switch. 640×360.

At High the camp drew a capture in about 2.8 minutes, the post chain and the
2048 shadow map paid on every frame. So a full matrix (three views, three
presets, every time) is a ~5-hour run on this box. Ultra was never tried; the
flat-piece probe found on 2026-11-23 that it does not draw its frames in
time under SwiftShader.

The captures are pairs, shipped on the left and switched on the right:
`records/review/3d-look/diagnosis/<view>-<preset>-<time>-<switch>-<state>.jpg`.

### As shipped

The tables are `node scripts/probe-3d-look.cjs --table` over the committed
`results.json`. Each piece cell is L/ring · S−ring · foot · contact.


#### camp: as shipped

| preset | time | spread | barrel L/ring · S−ring · foot · contact | crate L/ring · S−ring · foot · contact | logs_small L/ring · S−ring · foot · contact | sprite L/ring · vs model |
|---|---|---|---|---|---|---|
| high | day | 0.94 | 0.27 · 0.351 · 0.228 · 0.859 | 0.317 · 0.311 · 0.188 · 0.951 | 0.69 · 0.193 · 0.589 · 0.978 | 0.543 · 2.013 |
| high | golden | 1.03 | 0.284 · 0.252 · 0.219 · 0.952 | 0.31 · 0.243 · 0.184 · 0.99 | 0.796 · 0.125 · 0.641 · 1.084 | 0.629 · 2.212 |
| low | day | 1.019 | 0.265 · 0.379 · 0.152 · 1 | 0.309 · 0.377 · 0.134 · 1.002 | 0.733 · 0.21 · 0.898 · 0.782 | 0.426 · 1.609 |
| low | golden | 1.103 | 0.268 · 0.254 · 0.171 · 1.001 | 0.32 · 0.238 · 0.149 · 1.005 | 0.809 · 0.119 · 1.025 · 0.879 | 0.514 · 1.914 |
| low | night | 1.228 | 0.203 · 0.514 · 0.114 · 1.002 | 0.235 · 0.361 · 0.111 · 1.008 | 0.694 · 0.046 · 0.84 · 0.884 | 0.413 · 2.029 |

#### house: as shipped

| preset | time | spread | crate L/ring · S−ring · foot · contact | plant_leafy L/ring · S−ring · foot · contact | chest_open L/ring · S−ring · foot · contact | sprite L/ring · vs model |
|---|---|---|---|---|---|---|
| low | day | 0.126 | 0.661 · 0.1 · 0.584 · 1.047 | 0.701 · 0.174 · 0.771 · 0.902 | 0.638 · -0.265 · 0.739 · 0.816 | 0.723 · 1.094 |
| low | night | 0.157 | 0.671 · 0.137 · 0.58 · 1.067 | 0.703 · 0.21 · 0.778 · 0.901 | 0.639 · -0.32 · 0.742 · 0.817 | 0.747 · 1.114 |

#### Each switch, mean over the captures it applied to

| view | switch | captures | mean Δ spread (signed) | mean \|Δ spread\| | mean \|Δ ln L/ring\| | mean \|Δ contact\| | mean \|Δ sprite vs model\| | frame changed | frame Δ L | not applied |
|---|---|---|---|---|---|---|---|---|---|---|
| camp | toneCurve=aces | 0 | – | – | – | – | – | – | – | high: already aces; low: already aces |
| camp | ambientFill=hemisphere | 0 | – | – | – | – | – | – | – | high: no flat ambient light; low: no flat ambient light |
| camp | toneCurve=none | 5 | -0.343 | 0.343 | 0.247 | 0.016 | 0.47 | 0.637 | -6.9 | – |
| camp | modelMaterials=lambert | 5 | 0.04 | 0.04 | 0.048 | 0.002 | 0.139 | 0.001 | -0.16 | – |
| camp | modelMaterials=dielectric | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | – |
| camp | shadowMap=off | 2 | 0.022 | 0.022 | 0.046 | 0.042 | 0.078 | 0.359 | 10.2 | low: no shadow map at this preset |
| camp | contactShadows=off | 5 | 0 | 0 | 0 | 0.001 | 0 | 0.001 | 0.04 | – |
| camp | ambientOcclusion=off | 1 | 0.002 | 0.002 | 0.011 | 0.012 | 0.051 | 0.019 | 0.9 | low: no AO pass at this preset |
| camp | fog=off | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | – |
| camp | spriteTint=white | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | – |
| camp | unlit=lit | 4 | 0.022 | 0.022 | 0.013 | 0.006 | 0 | 0.007 | -0.225 | – |
| house | toneCurve=aces | 2 | 0.103 | 0.103 | 0.11 | 0.002 | 0.106 | 0.354 | 3.55 | – |
| house | toneCurve=none | 0 | – | – | – | – | – | – | – | low: already none |
| house | modelMaterials=lambert | 2 | 0.032 | 0.032 | 0.025 | 0 | 0.023 | 0 | -0.2 | – |
| house | modelMaterials=dielectric | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | – |
| house | shadowMap=off | 0 | – | – | – | – | – | – | – | low: no shadow map at this preset |
| house | contactShadows=off | 2 | -0.034 | 0.034 | 0.014 | 0.093 | 0 | 0.006 | 0.2 | – |
| house | ambientOcclusion=off | 0 | – | – | – | – | – | – | – | low: no AO pass at this preset |
| house | ambientFill=hemisphere | 2 | 0.041 | 0.041 | 0.052 | 0.001 | 0.049 | 0.206 | 3.6 | – |
| house | fog=off | 0 | – | – | – | – | – | – | – | low: no fog |
| house | spriteTint=white | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | – |
| house | unlit=lit | 2 | 0.001 | 0.001 | 0 | 0 | 0 | 0.002 | 0 | – |

Read across both views, as shipped:

- **The same crate reads twice as dark in the camp as in the room.** L/ring
  is 0.31–0.32 in the camp and 0.66–0.67 in the room. Its saturation over
  the floor is +0.24 to +0.38 in the camp and +0.10 to +0.14 in the room.
- **The room's pieces sit together; the camp's do not.** The room's spread
  is 0.13–0.16. The camp's is 0.94–1.23, and it widens toward night (Low
  1.02 → 1.10 → 1.23).
- **The room barely follows the hour.** Its floor ring darkens 11% from day
  to night (142 → 126). The camp's ground darkens 33% (183 → 123, Low). The
  room's pieces hold their L/ring to 0.01 across the hour.
- **Below Medium, nothing grounds a camp piece.** Contact is 1.00 for the
  barrel and the crate at Low (the floor under the foot is as bright as the
  ring) and 0.86–0.95 at High, where the shadow map darkens it. In the room
  the blobs show: contact 0.82 under the chest.
- **The sprite reads twice as bright as the model beside it in the camp**
  (sprite/model 1.6–2.2). In the room it is 1.09–1.11.

## §4 Ranking: what moves the "one space" reading

Each row is a switch's mean effect over the captures it applied to (the
switch table above). Ranked by how much it moves the pieces against their
floor (|Δ spread|, |Δ ln L/ring|), how far it reaches across the frame, and
the grounding at the foot.

| rank | cause | evidence (pair · numbers) | verdict |
|---|---|---|---|
| 1 | **The two views are on different tone curves, and the camp's ACES crushes its dark models.** | `camp-*-toneCurve-none`, `house-low-*-toneCurve-aces`. Camp without ACES: spread −0.34, \|Δ ln L/ring\| 0.25, sprite vs model −0.47, 64% of the frame changed. Room with ACES: spread +0.10, \|Δ ln L/ring\| 0.11, 35% of the frame. | **Confirmed, the largest lever.** ACES's toe pushes the dark-wood models darker and more saturated than the bright ground they stand on. The room has no curve, so the same model reads at twice the L/ring. |
| 2 | **No shadow map below Medium, and it is the only thing grounding a camp piece.** | `camp-high-*-shadowMap-off`. At High: 36% of the frame changed, frame L +10, contact moved 0.04 (the barrel's 0.86 back to ~0.9–1.0), \|Δ ln L/ring\| 0.05. Low and the software row have no shadow map: contact 1.00. | **Confirmed.** The shadow map carries both the camp's grounding and much of its mood; the phone tiers lose both. |
| 3 | **The camp's contact blobs do not show past the foot.** | `camp-*-contactShadows-off`: 0.1% of the frame, contact Δ 0.001. In the room, `house-low-*-contactShadows-off`: contact Δ 0.09, spread −0.03. | **Confirmed for the camp.** The blobs are laid (`Camp3dProps.layBlobs`) but stay under the models at the camp's camera, so they ground nothing. The room's work. |
| 4 | **The room's flat ambient.** | `house-low-*-ambientFill-hemisphere`: 21% of the frame, frame L +3.6, \|Δ ln L/ring\| 0.05, spread +0.04. | **Confirmed, moderate.** A sky/ground split shades the models top to bottom and lifts the floor against them. |
| 5 | **glTF PBR beside Lambert.** | `*-modelMaterials-lambert`: \|Δ ln L/ring\| 0.03–0.05, spread +0.03–0.04, sprite vs model 0.14 (camp). `*-modelMaterials-dielectric`: exactly 0 in every capture. | **Minor, and metalness is ruled out.** These three models already carry metalness 0. Missing an environment map costs them only their specular, a few percent of L. |
| 6 | **No AO in the room, none in the camp below High.** | `camp-high-day-ambientOcclusion-off`: 1.9% of the frame, contact 0.012, \|Δ ln L/ring\| 0.01. | **Minor** at this framing (one capture; the room was not measured with a substitute). |
| 7 | **Unlit surfaces.** | `*-unlit-lit`: camp 0.7% of the frame, room 0.2%, pieces ≤ 0.013. | **Minor.** The window's planes and the camp's washes lie off the pieces. Lighting them changes almost nothing, because the room's own light hardly moves with the hour (§3). |
| 8 | **Sprites graded twice.** | `*-spriteTint-white`: 0 in every capture, both views. | **Ruled out.** The code already draws the actors with a white tint (§2.5). The sprite's brightness against the model comes from rank 1 (its unlit art is not crushed by the toe the way the models' dark albedo is). |
| – | **Fog.** | `camp-*-fog-off`: 0% of the frame. | **No effect at the yard's framing.** The fog starts at the draw distance, past everything this camera shows. |

**What lighting does not explain.** Even with every switch flipped, the
camp's barrel and crate stay at a third of the logs' L/ring (0.27–0.32
against 0.69–0.81). That is their albedo: the furniture material audit
(#4820, `docs/art/furniture-material-audit-2026-11`) found the same woods
painted at different values across models. No light or curve change brings
them together.

### Fix order (the sibling tickets of #4819)

1. **One tone curve for both views** (rank 1). Put the room on ACES (or both
   on one curve) at an exposure that lands its floor where it is now, and
   re-balance the room's 2.4 + 2.2 under it. In the camp, lift the dark
   pieces out of ACES's toe: a lower contrast or a higher exposure on the
   rows, checked against the camp's own reviewed grade (doc 67). Re-run this
   probe and hold the room's and the camp's crate to one L/ring.
2. **Ground the camp's pieces on every tier** (ranks 2 and 3). Make the
   yard's contact blobs reach past the foot at the camp's camera (size and
   opacity per piece, as the room's already do), so Low and the software row
   ground what the shadow map grounds on Medium and up.
3. **A sky/ground fill in the room** (rank 4), of the same mean, so a model
   shades top to bottom as it does in the camp.
4. **Normalize albedo across furniture** (#4820, outside lighting): the
   spread left after 1–3.
5. **Later, only if 1–4 leave a gap**: an environment map for the PBR
   models (rank 5) and AO in the room or below High (rank 6). Both were
   measured small; the sprite tint (rank 8) needs nothing.

## §5 Not measured in this run (follow-ups)

Each is a run of the same script, merged into the same `results.json`
(`PROBE_MERGE=1` keeps what is there, view by view and preset by preset):

- **The software row** (Auto under SwiftShader), for the camp and the room:
  `PROBE_PRESETS=auto`.
- **The camp at High, golden's last four switches and the night row**:
  `PROBE_VIEWS=camp PROBE_PRESETS=high`.
- **The room at High**, where its 2048 shadow map and point-light lamps are
  on: `PROBE_VIEWS=house PROBE_PRESETS=high`.
- **The second home style** (the dome, `setHomeHouse`): `PROBE_VIEWS=dome`.
- **The room's yard shell.** All seven camps draw in 3D
  (`CAMP_3D_TERRAINS`), and `camp-3d-default.spec.ts` asserts that a friend
  plot's show home is toured in the camp's view. So the room's outdoor shell
  (`Home3dScene` with `shell.outdoors`) may be unreachable for a player.
  `PROBE_VIEWS=yard` tours plot-0 and records which view draws it.
- Ultra, which needs a GPU box rather than SwiftShader.

A full run is about five hours here. Run it in parts, under `setsid`, so a
2-hour job slot does not stop it.

## §6 The shared light rig (the contract the fix tickets build on)

Added by automated job 6837 (2026-11-24), the first sibling ticket of
#4819. **`shared/lib/three/stage-look.ts`** holds the general part of the
camp's look, so the room, the models and the grade (the §4 fix order) stand
under one light rig rather than three copies of it. Moving it changed no
pixel: `camp-3d-look.spec.ts` asserts, bit for bit, every value `CampLook`
set before the move (every camp, each row wholly, a three-way mid-blend,
the town clock's dusk, the fog at two draw distances, the sun followed onto
a pivot). The values were recorded on `main` at 6f97e2d34 into
`src/testing/fixtures/camp-3d-look-recorded.json`.

**What the rig is.** `StageLightRig<T>` over named rows `Record<T, StageLightRow>`:

| part | what it does |
|---|---|
| `fill` | one `HemisphereLight`, sky over ground. Equal colors make a flat ambient, which is the room's today (§2.2). |
| `key`, `keyDir` | one `DirectionalLight` and its unit direction. `follow(target, distance)` stands it `distance` out along `keyDir` from the point it lights, where its shadow box follows. |
| shadow | `StageShadowSettings`: PCF radius, darkness, bias and normal bias, set once at build. The box (`halfExtent`, `near`, `far`) is optional, so a room can fit its own to its walls (`home3dKeyShadowFrame`). `setShadowMap(size)` turns the map on, resizes it or turns it off. |
| fog | optional `StageFogShape`: linear, from `min(nearCap, draw × nearOfDraw)` to `draw × farOfDraw` (`setDrawDistance`). A rig without fog leaves `scene.fog` alone. |
| tone | `applyTo(renderer)`: ACES at the blend's exposure. |
| blend | `setBlend(blend)`: colors mixed in sRGB, numbers linearly, the key's direction as a normalized weighted sum (and the nearest row's own direction where the sum vanishes). It is summed in `order`, and a tie for `time`, the nearest row, goes to the earlier row. `blendRowColour` / `blendRowNumber` / `blendDirection` / `nearestRow` are exported, so an owner can mix its own extras by the same rule. |
| `meanLight` | the light a round object takes on average: half the fill's sky and ground, a quarter of the key. |

**A row** (`StageLightRow`, colors sRGB hex): `key`, `keyIntensity`,
`keyFrom` (toward the key, any length), `fillSky`, `fillGround`,
`fillIntensity`, `exposure`, and `fog` when the rig has fog. Every number
is an argument. Shared code imports no feature (`pmd/no-feature-import`).

**The shape, from §2 and §4.** The camp's sun is one kind of key, not the
contract's. The room (fix order 1 and 3) needs:

- **a row with no sun but a window key.** `keyFrom` is a direction, not an
  elevation and azimuth: `HOME_3D.lighting.keyPosition` as it is, or the
  window's normal. A row whose key is off says `keyIntensity: 0`;
- **a sky/ground fill of the same mean** (§4 rank 4), which the hemisphere
  fill is. Until that ticket the room's ambient maps to equal sky and
  ground;
- **ACES at an exposure of its own** (§4 rank 1), which `applyTo` gives
  any view;
- **no fog, and its own shadow box**, both optional above.

**Who uses it.**

- `CampLook` (`features/home/view-3d/camp/camp-3d-look.ts`) composes the
  rig over `campStageRows(look.times)`. Each sun maps to the key, the
  hemisphere to the fill and the horizon to the fog. It keeps what is the
  camp's own: the sky dome, the foliage rim, the actors' tint and the moon's
  softer shadow. Its public API did not change, so `camp-3d-scene.ts` is
  untouched.
- The Dev tools model viewer (`model-viewer-stage.ts`) builds its light from
  the same rig over `CAMP_3D.look.times`, with no fog and no shadow map. Its
  material audit's neutral stage still sets the rig's two lights by hand and
  puts them back.

**Cost.** The rig adds 400 B gzip to the camp's lazy chunk: 178,523 B
against `main`'s 178,123 B on 2026-11-24, under the 175 KB ceiling
(`CAMP_3D.maxGzipBytes`, whose comment records the measure). The ceiling
stays at 175 KB, and the payback is #4882.

## §7 The room and the yard on the rig (fix order 1 and 3, the room's side)

Added by automated job 6935 (2026-11-25), a sibling ticket of #4819. The
room's renderer (`Home3dScene`) now stands on `StageLightRig` through
`home3dLightRig`, over two rows in `HOME_3D.lighting`:

| row | key | fill sky / ground, intensity | exposure |
|---|---|---|---|
| `indoor` | 0xffe4b0 at 2.2, from `keyPosition` | 0xfff1d2 / 0xc2b79f at 3.12 | 0.70 |
| `outdoor` (the yard shell) | white at 2.0 | white / 0xc2c2c2 at 3.38 | 0.68 |

- **§4 rank 1 (no tone curve): fixed for the room.** ACES is set once, at
  construction, and each row sets its exposure. The exposure lands a mid
  floor (albedo 0.214, the house's noon ring in §3) where the old pipeline
  drew it. Measured: the house's Low floor ring went from L 141.6 to 141.5 at
  day, and from 125.3 to 124.1 at night.
- **§4 rank 4 (the flat ambient): fixed.** The fill is a hemisphere of the
  old ambient's MEAN (half the sky plus half the ground = 2.4 × 0xfff1d2
  indoors, 2.6 × white in the yard), split 1.3 to 0.7, as the `ambientFill`
  switch measured. A room's mood leans the ground at its own share of the
  sky (`home3dGroundShare`), so the split holds under a rug's light.
- **The grade is laid once.** In the yard the town tint multiplies the fill
  and the key. The unlit sign and house take it as their only grade, and so
  do the unlit effects (`tint`: the emote particles, the sparkles and the
  ambience). The residents stay white and take it from the lights.
  **§4 rank 8 (sprites graded twice) stays ruled out**: the code had already
  stopped doing it (§2.5), so this ticket changed nothing there beyond
  pinning it.
- **§4 rank 5's metalness half stays ruled out** (`dielectric`: 0 in every
  capture). The environment map is still fix order 5.
- **Kept out of the curve** (`toneMapped: false`): the cursor's outline and
  fill (shared with the camp's editor, so the camp's marks lose the ACES
  shift too), the dig target (already was) and the room's lamp glow decals
  (`HOME_3D.lamps.glowToneMapped`; the camp's glow keeps its curve). The
  hover outline is a shader with no tone mapping chunk, so it never had one.
- **Lamps**: the room's point lights take `HOME_3D.lamps.lightScale` 1.15
  over the shared `BALANCE.furnitureLight3d.intensity`. ACES gives a pool the
  same rise on a mid floor, and less on a light one, which the old pipeline
  lit until it went white.

**What it did to the numbers** (`records/review/3d-look/room-rig/`, shipped
captures only, `PROBE_PLAN=shipped`; `results-before.json` is `main` at
be8aed79f). The crate's L/ring in the house moved from 0.77–0.82 to
0.63–0.67, toward the camp's 0.31: the dark models now sit in the curve's toe,
as they do in the camp. The room's spread WIDENED, from 0.10–0.17 to
0.23–0.34. The models dropped, while the sprite's L/ring held (0.72 → 0.72
in the house at Low, day), so sprite/model rose from 0.94 to 1.12. That is
§4's rank-1 reading in the room: under the toe, a sprite's flat art is not
crushed the way the models' dark albedo is. The camp's half of fix order 1 (lifting
the dark pieces out of the toe there) and albedo (#4820) are what close
it.

**Bench** (`bench.json`, SwiftShader at 640×360, house, before and after
alternated on a quiet box): Low 52.5 → 50.3 fps, Medium 29.5 → 28.1 fps, with
draw calls unchanged (22 and 25). The cost is per pixel (the curve and the
hemisphere term). Low stays above Auto's 38 fps step-down (doc 67 §9.1).
The chunk crossed its cap: 174,791 B → 175,919 B, and `HOME_3D.maxGzipBytes` is
172 KB with a history line.

## §8 The models' material rule (rank 5, settled)

Added by automated job 6942 (2026-11-25), a sibling ticket of #4819. Rank 5
asked whether the glTF models answer the light the way the Lambert surfaces
around them do. It is settled with the material audit's census
(`docs/implementation/3d-look/model-materials.md`) and the `modelMaterials` switch
above.

**The rule: matte, at load.** `PmdModelLibrary` puts every model through
`matteModel` as its file is parsed, beside `smoothModel`. Every
`MeshStandardMaterial` is clamped to `STAGE_MODEL_MATERIAL`
(`shared/lib/three/stage-look.ts`): metalness at most 0 and roughness at
least 1. A metalness map goes once the factor is 0. A roughness map goes
under the floor, since it could only lower the factor. A packed map no slot
holds any more is freed. Color, color map, normal map and emissive are the
file's. The rule runs before the color grade (`material-grade.ts`), and on
every view that loads through the library: the room, the camp, the lake and
the Dev tools model viewer.

- **What it changes.** 1,056 of the set's 1,110 materials are metalness 0
  and roughness 0.9, and 51 more (the blooms' petals) are 0 and 0.92, so the
  rule moves every model by 0.1 of roughness or less. It also overrides
  `sudowoodo_stand`'s packed map, which only restated the same values. All
  it takes away is the broad key highlight a Standard material still draws
  at 0.9, which the Lambert floor beside it never has.
- **Opt-out: `ModelRow.metal`**, for a model that really is metal. No row
  sets it. The audit found every metal-looking piece's metal painted into
  its albedo, and a metallic surface with nothing to reflect draws dark.
- **No environment, on purpose.** The candidate was a small environment
  built from the rig's own sky and ground colors. three r185 already adds a
  hemisphere fill to a Standard material's diffuse exactly as it does to a
  Lambert one (`RE_IndirectDiffuse_Physical` and `RE_IndirectDiffuse_Lambert`
  both take `irradiance × albedo / π`), so the models already take the fill
  the surfaces take. And `scene.environment` reaches `MeshLambertMaterial`
  and `MeshPhongMaterial` too (r185 adds its irradiance to theirs,
  `lights_fragment_end`). An environment would be a second fill on every
  Lambert and Phong surface, not the models' missing share, and
  every reviewed grade would have to be re-balanced under it. Metal stays the
  one case that needs an environment, and no model is metal.

**Held by** `card-model-shading.spec.ts`, which gained a real PBR model: a
`MeshStandardMaterial` at the audit's factors (0, 0.9), put through
`matteModel`, and shaded with three's physical model term for term. That
means the Lambert diffuse, plus each key's `BRDF_GGX_Multiscatter`, its DFG
terms integrated over the hemisphere, and no indirect specular, since no view
has an environment. Measured at every camp row and stop and both home rows:

| rig | card / PBR model (bound 0.8–1.25) | PBR / Lambert model, as filed (r 0.9) | under the rule (r 1) |
|---|---|---|---|
| camp day | 1.146–1.151 | 1.023–1.024 | 1.018–1.019 |
| camp golden | 1.130–1.131 | 1.021–1.024 | 1.016–1.017 |
| camp night | 1.095–1.126 | 1.033–1.034 | 1.026–1.029 |
| home room | 1.039–1.051 | 1.013–1.014 | 1.011–1.014 |
| home yard | 1.038–1.049 | 1.011–1.013 | 1.010–1.012 |

The highlight is 1–3% of a round model's brightness, and the rule takes
0.1–0.6% of it away. That matches rank 5's capture-scale reading ("a few
percent of L"). The spec also checks that the rule never moves the model
away from the Lambert one. `pmd-model-library.spec.ts` covers the clamp, the
maps and the opt-out; `lakeside-dressing.spec.ts` covers the lake (below);
`model-viewer-stage.spec.ts` covers the viewer.

**The lake keeps its pipeline** (doc 44 §5.3). `lakeModelLook` re-tags each
texture `NoColorSpace` and turns each linear color factor into its display
value. It runs after the library, on the matte material, and touches neither
factor, so both hold together. The spec loads a jetty through a real library
with a packed metal-rough map and checks both.

**Captures** (`records/review/3d-look/model-rule/`, before on the left; the
before build is this branch with the `matteModel` call taken out). Taken with
`probe-3d-look.cjs` (`PROBE_PLAN=shipped`, `PROBE_CAMP_TIMES=day,night`) and
`capture-lake-scenery.cjs`, under SwiftShader, High and Low. They show the
room with three models (crate, leafy plant, open chest), the Forest camp with
three yard models and its scenery models at day and night, and the lake's
jetty (the lake follows the real clock, so both of its shots are at night).
`results.json` and `results-before.json` hold the measured numbers.

- **Room**: each piece's L moved by 0.1 or less, its L/ring by 0.001 or
  less, and the spread not at all (0.227–0.340 either side). The rule
  touched 1.4–1.8% of the frame (the model pixels), by at most 3–4 levels.
- **Camp**: each piece's L moved by 0.5 or less, and the spread by 0.010 or
  less (0.728–0.970). The camp's High frames differ by 12–14% of their
  pixels, and the lake's by 36–39%. That is the water, the sway and the
  wildlife caught at another moment, not the rule. The masked piece numbers
  above are the reading.
- **Lake**: the jetty reads the same. The pixels-in, pixels-out pipeline
  holds over the rule.

As predicted, the rule is not where the "one space" gap is. It closes rank
5 by making the models' response match the surfaces', and the spread stays
with ranks 1 and 4 and the albedo (#4820).

**Cost** (gzip, the chunk specs' own esbuild bundle): room 175,955 B →
176,112 B (cap 176,128 B, 16 B to spare), camp 178,691 B → 178,943 B (cap 179,200 B), lake
127,280 B → 127,465 B. No cap was crossed, so none was re-recorded. The
camp has 257 B left under its cap.

## §9 Whiscash Pond: models, bank, water and sprites in one light

Added by automated job 6967 (2026-11-25), a sibling ticket of #4819. The
lake keeps its own pipeline (pixels in, pixels out, doc 44 §5.3: linear
output with no encode, no tone curve, every texture `NoColorSpace`, every
authored color a display value). This section measures it with §1's method
and fixes what did not read as one place.

**The instrument.** `features/fishing/view-3d/lakeside-probe.ts`, the
lake's probe-only half, reached through `__pmdTestApi.lakeside` (a dynamic
import, so it ships in no player's chunk; `lakeside-chunk.spec.ts` holds
that). `look()` answers §1's `LookTarget` over the lake: its renderer and
scene, the leader (and a landed catch) as the sprites, and each dressing
slot by its model id as a "piece". The lake also needs four pins the camp
and the room did not: `pinStop(stop)` holds the sky at one of the four
palette stops (day, dawn, dusk, night) against the view's clock,
`freeze(ms)` hands every draw one clock time (the swell, the grass, the
leader's frame and the bobber stand still, so two captures differ only by
what changed), `pose({ az, dist })` holds the lens, and `toClient`,
`pieces` and `ground` place the rings. The dressing's model instances now
carry their model's `MODEL_FILE` mark, so `modelMaterials` finds them.

`scripts/probe-lake-look.cjs` drives it, with §1's measures required
from `probe-3d-look.cjs` (now importable) rather than copied. Two shots,
both a player's: **start**, the lake as it opens, and **shore**, the
right-hand stop (az 0.7) zoomed all the way out, which has the beach, the
bank, the jetty and the fisher in one frame. Each at High and Low, at all
four stops, 960×540 under SwiftShader. A piece's ring is the surface it
stands on: the deck for the fisher's things (the jetty's own mask is not
left out of their rings, since the deck is the jetty), the land or the
bank's grass for the beach and bank pieces, and the water beside the deck
for the jetty. `records/review/3d-look/lake/`: `results-before.json` (every
switch that applies), `results.json` (after: shipped and `contactShadows`,
with the benches), and the pairs.

### What the baseline said

- **Nothing grounded anything.** The lake has no shadow map at any preset
  and drew no contact blob: contact (the floor under a foot over its ring)
  was 1.0 or above under every piece, and `contactShadows` had nothing to
  switch.
- **The fisher left the place as the light fell.** Sprite L/ring was 1.30
  at day, 1.61 at dawn, 2.13 at dusk and 1.74 at night (High, start), and
  sprite/model went from 2.0 to 3.6. `spriteTint=white` was the largest
  lever after a tone curve (+0.31 spread). Two causes:
  1. **A regression since 2026-11-18.** #1534 made the shared billboard's
     unlit line decode its color (`sRGBTransferEOTF`) and leave the encode to
     the output. The lake's output encodes nothing, so every sprite at the
     lake was drawn decoded: darker and redder than its art, its tint taking
     effect to the power 2.2.
  2. Each palette carried a hand-set `spriteTint` (night 0.58, 0.64, 0.86)
     that did not follow the lights the deck stands in.
- **The models' rule from ticket 5 holds at the lake.** `modelMaterials=lambert`
  moved a piece's L/ring by 0.06 at most (mean 0.04–0.06), as in the camp
  and the room. But the library's color GRADE (#4820, crate, barrel and
  bench) did not hold: it converts a texel to CIELAB as linear, and the
  lake hands it display values, so a texel sat far lighter in CIELAB than
  its cluster and the grade missed it.
- **The bank's tufts are darker than their own land.** The bush's L/ring
  was 0.87 at High and 0.63 at Low, where no tufts draw: the camp's tuft
  shades each blade root to tip with LINEAR vertex colors (0.72 to 1.1),
  which the lake read as display values.
- **The foam glowed after dark.** It is unlit and was authored per
  palette; at night (0.45, 0.52, 0.65) it stood three to four times as
  bright as the moonlit sand it laps.
- Fog changed no piece at these framings, and `unlit=lit` changed nothing.
  ACES would widen the spread by 0.6 (the lake keeps no curve, doc 44 §5.3).

### What changed

| fix | where |
|---|---|
| The lake's billboards draw their art as painted: the decode is swapped for the display line in the lake's own copies (`lakeBillboardLook`). The shared shader is untouched (the room's chunk is 16 B under its cap). | `lakeside-scene.ts` |
| The sprites' tint is the light a round object takes from the stop's own lights (half the hemisphere's sky and ground, a quarter of the sun or moon: §6's `meanLight`, the rule the camp and the room light cards by), `lakeSpriteLight`. The palettes' `spriteTint` is gone. A caught item's icon takes it too. | `lakeside-scene.ts`, `fishing-3d.config.ts` |
| Contact blobs under every piece on the deck or the shore and under the fisher (`LakesideContacts`): the shared falloff, but each reaching past its foot (`spread` 1.8, at most 0.5 a side), since the lens is low and a base-sized blob hides under its piece, and lying on the land's slope. None in the water. | `lakeside-contacts.ts`, `lakeside-dressing.ts` (`footprints`, `version`) |
| The jetty's own contact: the water's and the land's shaders shade what is under the deck and within 0.45 of it, up to 0.5 (`DECK_SHADE_GLSL`). | `lakeside-shaders.ts`, `lakeside-scene.ts` |
| A graded model's grade reads display values at the lake: `PMD_GRADE_DISPLAY` decodes the color before the grade and encodes it after. | `material-grade.ts`, `lakeModelLook` |
| The tufts' vertex colors are turned into display values (`lakeTuft`). | `lakeside-grass.ts` |
| Fidelity: the foam is the day's foam in each stop's light (`lakeFoam`, the flat sand's light over the day's); the palettes' `foam` is gone. | `lakeside-scene.ts`, `fishing-3d.config.ts` |

### After

Spread, the fisher's L/ring, and contact under the jetty, the crate and the bench:

| shot | preset | stop | spread | sprite L/ring | jetty contact | crate contact | bench contact |
|---|---|---|---|---|---|---|---|
| start | high | day | 1.58 → 1.37 | 1.30 → 1.08 | 1.13 → 0.60 | – | – |
| start | high | dawn | 1.76 → 1.40 | 1.61 → 1.16 | 1.14 → 0.60 | – | – |
| start | high | dusk | 2.09 → 1.68 | 2.13 → 1.45 | 1.14 → 0.60 | – | – |
| start | high | night | 2.10 → 1.62 | 1.74 → 1.04 | 1.14 → 0.60 | – | – |
| start | low | day | 1.47 → 1.15 | 1.28 → 1.02 | 1.11 → 0.59 | – | – |
| start | low | dawn | 1.63 → 1.24 | 1.57 → 1.08 | 1.12 → 0.59 | – | – |
| start | low | dusk | 1.89 → 1.45 | 2.14 → 1.40 | 1.11 → 0.59 | – | – |
| start | low | night | 2.19 → 1.66 | 1.68 → 0.95 | 1.12 → 0.59 | – | – |
| shore | high | day | 1.54 → 1.24 | 1.42 → 1.18 | 1.40 → 0.94 | 1.18 → 1.11 | 1.17 → 1.25 |
| shore | high | dawn | 1.50 → 1.19 | 1.73 → 1.23 | 1.36 → 0.91 | 1.17 → 1.11 | 1.16 → 1.23 |
| shore | high | dusk | 1.74 → 1.31 | 2.23 → 1.42 | 1.39 → 0.93 | 1.22 → 1.16 | 1.37 → 1.44 |
| shore | high | night | 1.94 → 1.63 | 1.81 → 1.02 | 1.63 → 1.04 | 1.17 → 1.09 | 1.24 → 1.32 |
| shore | low | day | 1.49 → 1.21 | 1.37 → 1.12 | 1.27 → 0.87 | 1.16 → 1.07 | 1.01 → 1.02 |
| shore | low | dawn | 1.64 → 1.16 | 1.68 → 1.18 | 1.27 → 0.87 | 1.15 → 1.07 | 1.00 → 1.01 |
| shore | low | dusk | 1.85 → 1.21 | 2.17 → 1.36 | 1.25 → 0.84 | 1.18 → 1.10 | 1.13 → 1.14 |
| shore | low | night | 2.19 → 1.53 | 1.77 → 1.00 | 1.42 → 0.89 | 1.17 → 1.08 | 1.01 → 1.02 |

- The spread fell by 0.2–0.6 at every shot, preset and stop, and the
  fisher's L/ring now spans 0.95–1.45 over the day instead of 1.28–2.23.
  Dusk stays the highest: a low orange sun lights a round thing's flank
  more than the flat deck, which the rule follows.
- The jetty is grounded: the water and sand at its foot read at 0.6 of
  their ring (start) instead of above it.
- **The blobs show, but §1's contact number under-reads them here.** In
  the opening shot they darken ~1,300 px by ~10 levels (by pixel diff
  against `contactShadows=off`), and the crate's contact moved 1.17 →
  1.09. A blob spread past the foot also darkens the ring the number
  divides by, and at this lens most of each blob is behind its piece, so
  the bench's number rose a little. The pairs are the reading for the
  blobs.
- The rest of the spread is albedo (the dark tackle box and bait bucket
  against the light deck, #4820), as §4 found in the camp.

**Bench** (`lakeside.bench`, three 3 s runs a preset, the opening shot at
day, SwiftShader at 960×473 on the fleet box, before and after twice each,
alternated): High 4.0–5.0 → 3.3–5.3 fps (draws 42 → 43, +272 triangles),
Low 19.7–20.3 → 18.3–19.7 fps (38 → 39 draws, +136 triangles): one draw
for the blobs and the deck shade's few instructions a water and land
pixel, about 5% at Low on the software rasterizer. **Chunk:** 127,465 B →
129,750 B gzip, under the lake's 150 KB; the probe and the look switches
are not in it.

## §10 A contact shadow under every standing piece (ranks 2 and 3, fix order 2)

Added by automated job 6985 (2026-11-25), a sibling ticket of #4819. Fix
order 2 asked for the camp's pieces to be grounded on every tier, with the
yard's blobs reaching past the foot at the camp's camera, so Low and the
software row ground what the shadow map grounds on Medium and up. The room
had the same gap at a smaller size: a model's blob was three quarters of its
base, under it, and the model hid it.

**The rule** (`shared/lib/three/contact-shadows.ts`,
`HOME_3D.contactShadow.footprint`):

- **Over the drawn footprint.** Every standing piece lays its blob over what
  is drawn of it. For a model that is its visible bounds: `home3dModelBlob`
  for a fitted furniture model (measured with `expandByVisibleObject`
  before its heading turns it), and `contactFootprintOf` for any other model
  (the camp's house, the road sign, Sudowoodo's stand, a ground pickup, a
  yard model that is not fitted). A card's footprint is its picture across,
  no wider than its footprint, and its footprint deep, reaching back from its
  contact line. A box's is its base. A flat thing standing upright (a
  signpost's card, a pickup's picture, a facade) takes
  `flatDepthShare` (0.6) of its width as its depth; a facade reaches back
  from its line, because the house it stands for lies behind it.
- **Reaching past the foot.** The quad is `reach` (1.4) times the
  footprint (`contactBlobOver`), so it shows round the piece at the camp's
  camera too.
- **The darker core at the foot line.** The blob's darkness is a
  superellipse (`exponent` 3: a square with its corners rounded off, so a
  round pot's corners stay light), whole to `core` (0.6) and a smoothstep
  to nothing at the rim. The foot line, at 1 / `reach`, keeps 0.80 of the
  peak on each side's middle (`contactShadowAtFoot`). The peak,
  `HOME_3D.shadowAlpha`, went from 0.25 to 0.4. Under a shadow map the
  blobs keep `underShadowMap` (0.5) of it, as before. An actor's and a
  bush's blobs stay round (`ContactBlobShape`).
- **Every standing piece, both views, every preset.** The room, the yard
  shell and the camp lay one: model, card and box. That now includes a
  piece on a host's top, whose blob lies on the top (`Home3dContactShadow.y`;
  a box's real top, a picture table's guessed top, or the seated model's
  base), and a placeholder row. Floor and rug pieces still take none
  (#4720). The yard shell's house and slot sign take one too. Nothing is
  gated by tier: Low, Medium, High, Ultra and the software row draw the
  same blobs, at `underShadowMap` where the key light casts a map.
- **Still one draw per view.** Every piece's blob is an instance of one
  mesh (`camp-3d-shadows`, `home-3d-shadows`). `camp-3d-scene.spec.ts`
  states the count: 15 blobs in the budget's case, one instanced draw. No
  pass changed, so `CAMP_3D.drawBudget` stands.

**What it did to the numbers** (`records/review/3d-look/contact/`, shipped
captures, `PROBE_PLAN=shipped`, camp at day, SwiftShader at 640×360; before
is `main` at fc3c7e09f). `contact` is the floor rows under the foot over
the ring (below 1, the floor darkens where the piece stands):

| view · preset · time | barrel / crate | logs_small / plant_leafy | chest_open | spread |
|---|---|---|---|---|
| camp · Low · day | barrel 0.990 → 0.864 | logs 1.158 → 1.062 | – | 0.718 → 0.784 |
| camp · Low · day | crate 1.003 → 0.981 | | | |
| camp · High · day | barrel 0.840 → 0.808, crate 0.865 → 0.861 | logs 1.122 → 1.106 | – | 0.837 → 0.871 |
| room · Low · day | crate 1.065 → 1.038 | plant 0.978 → 0.696 | 0.978 → 0.656 | 0.227 → 0.225 |
| room · Low · night | crate 1.089 → 1.061 | plant 0.977 → 0.695 | 0.977 → 0.655 | 0.274 → 0.272 |
| room · High · day | crate 1.037 → 1.020 | plant 0.957 → 0.812 | 0.986 → 0.823 | 0.271 → 0.271 |
| room · High · night | crate 1.060 → 1.043 | plant 0.957 → 0.811 | 0.986 → 0.822 | 0.340 → 0.340 |

- **Ranks 2 and 3: closed for the camp at Low.** At Low the camp's pieces
  stood on nothing (contact 1.00 for the barrel and the crate). Now the
  floor under the barrel's foot reads 0.86 of the ring (0.99 before) and
  under the logs 1.06 (1.16). The crops
  (`camp-low-pieces-before-after.png`) show a soft band at every piece's
  foot where there was none.
- **The room grounds its models.** The leafy plant's pot and the open chest
  went from no contact to 0.66–0.82, at both presets and both hours.
- **The crate moved least**, in both views (2–3%). Its model fills its
  whole cell, so its blob shows only the reach's margin past it, and in the
  room the leader stands over its right side. It reads in the crops as a
  thin dark line at its foot. A larger `reach` or peak would ground it more,
  and would darken the floor round the chest and the house as much. Left
  as is.
- **The spread** (the range of ln(L / ring)) moved little: −0.002 to +0.066.
  The pieces' L/ring dropped 0.01–0.02 where their own pixels take a little
  of the blob at their foot. The "one space" gap stays with ranks 1 and 4
  and the albedo (#4820).

**Not captured**: Medium, Ultra and the software row. Ultra needs a GPU
box. The blobs run one code path at every preset (there is no tier gate to
measure), and the presets differ only in whether the key light casts a map
(`underShadowMap`), which High and Low above cover from both sides.

**Bench** (`bench.json`, SwiftShader at 640×360, Phaser parked, three 3 s
runs a preset, before and after alternated twice on one box):

| view · preset | before (fps, mean of 6) | after (fps, mean of 6) | draw calls |
|---|---|---|---|
| room · Low | 44.5 | 43.4 | 22 → 22 |
| room · Medium | 26.9 | 26.3 | 25 → 25 |
| camp · Low | 5.7 | 6.8 | 58–60 → 58 |
| camp · Medium | 1.7 | 1.7 | – |

The box carried a load average of about 14 from other jobs on a 4-CPU
quota, and runs of one build swung by more than the change (room Low 38.2
to 49.3 before). No change measured: the room moves 2–2.5%, inside that
swing, and the camp is lost in the load. Draw calls are unchanged, because
the blobs were already one instanced draw a view and stay one. The room's
Low stays above Auto's 38 fps step-down (doc 67 §9.1). Its Medium was under
it before and after under SwiftShader, as in §7. The camp's absolute
numbers here say nothing about a device; doc 67 §9.2 holds its software-row
measure.

**Cost.** Gzip, the chunk specs' own esbuild bundle: room 176,126 B →
176,122 B (cap 176,128 B), camp 178,982 B → 178,758 B (cap 179,200 B). The
blobs cost about 480 B gzip in each chunk. They are paid for by moving each
view's test-API probe into its probe chunk (`installCampProbe`,
`installRoomProbe`, a dynamic import made only where `__pmdTestApi` is on).
The room's `actorClearance` moved with it. No cap was raised.

## §11 The room's window is its daylight, its lamps its night light

Added by automated job 6998 (2026-11-25), a sibling ticket of #4819. §2.4
found that the window's light was not light: the shaft and the sun patch
were additive planes, the key came from a fixed `keyPosition` up, left and
toward the lens, and §3 measured the room's floor only 11% darker at night
(the camp's 33%).

**What changed** (`home-3d-diorama.ts`, `home-3d-scene.ts`,
`HOME_3D.lighting.hour`):

- **One direction for the shaft, the patch and the key.**
  `home3dWindowLight(shell)` gives the opening on the left wall's face, the
  way the light comes (`diorama.window.shaft`, reversed) and where each
  corner of the opening lands on the floor. The diorama builds the shaft and
  lays the patch from it. `home3dKeyFrom` aims the room's key that way
  (`home3dKeyShadowFrame` keeps the room's tight box), and
  `lighting.indoor.keyFrom` is the same direction. The yard keeps
  `keyPosition`.
- **The sun comes a little from the lens's side now** (`shaft` z −0.3, was
  +0.3). From behind the window, a card (lit by `cardPhase` against the lens)
  and the back wall would have taken none of the key. The patch moved about
  0.25 units toward the back wall. The key comes in lower than before (0.63
  of straight up against 0.72), so `keyIntensity` went from 2.2 to 2.5: the
  same light on the floor (`home-3d-light-rows.spec.ts`).
- **Under a shadow map, the left wall casts with its window cut out.**
  `home-3d-window-caster` is the wall up to the beam's top, minus the
  opening, plus the cross bars, as one geometry. It writes no color and no
  depth. It shows only while the key casts (`setShadowMapped`), so Low and
  the software row draw nothing more. A layer of its own would not do: three
  r185's shadow pass tests a caster's layers against the view's camera. So
  on Medium and up, the floor beside the left wall lies in the wall's shadow
  and the key reaches it only through the window: the patch is lit by the
  key, a piece standing in it is lit on its window side, and the cross bars'
  shadows fall across it. The painted patch stays at full over that light on
  every preset.
- **The hour moves the key, sun to moon** (`home3dWindowHour`,
  `home3dWindowKeyColour`). Day is 1 − the town's `nightStrength`. The sunset
  is `duskMix` while it is still day. At the town's 19:00 dusk the key leans
  0.55 of the way to 0xffa060 at 0.7 of its strength. By night it is the moon,
  0x8fa8ff at 0.35. The fill, the window's light thrown about the room, goes
  to 0.88 at dusk and 0.85 by night. The shaft and its patch take the key's
  color and share. The old night rim (`lighting.moon`) is gone. The lamps
  were already `1 − day` strong: point lights on `full`, the floor glow on
  `light`. `Home3dLamps` is untouched, so the camp's lamps are as they were.
- **The floor's own light does not fight the window.** The ticket's
  `home3dCellLight` became `home3dFloorLight` (#4727): a smooth field in the
  floor's `aoMap`, which takes down only indirect light. The key and the
  patch fall on it whole, so it needed no change.

**Captures** (`records/review/3d-look/window/`, before on the left, 960×540
under SwiftShader, `PROBE_PLAN=shipped PROBE_ROOM_TIMES=day,dusk,night
PROBE_ROOM_EXTRA='barrel:1:2;lamp:6:5'`). The probe gained the town's
`dusk` as a pinned hour for the room (`pinnedTownLight('dusk')`) and
`PROBE_ROOM_EXTRA`: a barrel on the patch's back half and a lamp clear of
the chest. The "before" build is `main` with only that probe change.

| preset · time | floor ring L (crate's) | barrel L | spread |
|---|---|---|---|
| High · day | 140.8 → 142.0 | 80.2 → 69.3 | 0.83 → 0.93 |
| High · dusk | 138.7 → 120.1 | 78.4 → 58.5 | 0.85 → 0.96 |
| High · night | 123.3 → 99.8 | 68.4 → 48.4 | 0.86 → 1.05 |
| Low · day | 142.5 → 151.9 | 79.0 → 74.7 | 0.83 → 0.90 |
| Low · dusk | 140.3 → 127.1 | 77.2 → 61.6 | 0.84 → 0.94 |
| Low · night | 124.7 → 103.2 | 67.4 → 49.1 | 0.50 → 0.59 |

- **The room follows the hour now.** Its floor ring falls 29% from day to
  night at High (142 → 100) and 32% at Low (152 → 103), against 12% before.
  The camp's ground falls 33%.
- **The spread widened by 0.07 to 0.19.** The lamp is in it now, and it
  stays bright as the room darkens round it, which is the point. The barrel
  stands on the patch's back half, with its front in the sunlit patch and its
  body in the wall's shadow band at High. The crops in the pairs show the
  patch lit by the key inside the band.
- Low's floor at day rose 9 L: the key now reaches the floor beside the
  crate from the window's side, where the old key's direction let the crate
  shade it.

**Bench** (`bench.json`, house, 640×360, Phaser parked, three 3 s runs a
preset, before and after alternated twice): Low 41.8 → 41.0 fps with 22
draws either side. Medium 25.1 → 25.2 fps, with draws 25 → 27: the caster,
once in the view (writing nothing) and once in the shadow pass. Low stays
above Auto's 38 fps step-down (doc 67 §9.1). Medium was under it before and
after under SwiftShader, as in §7 and §10.

**Cost.** The room's chunk measures 174,791 B gzip (the chunk spec's
bundle), under its 172 KB cap (176,128 B). No cap was raised.

## §12 The camp's post chain, shared: AO in the room at High and Ultra

Added by automated job 7021 (2026-11-25), a sibling ticket of #4819 (§4
rank 6: "no AO in the room"). §4 called the camp's AO minor and never
measured the room with one, so it did not show that the missing AO is not
a cause. This section measures it.

**What changed.**

- **`shared/lib/three/stage-post.ts`** (`createStagePost`) is the camp's
  chain, moved: a half-float target with a depth texture, GTAO, bloom and
  `OutputPass`, its addons dynamic imports. Every number is passed in
  (`StagePostNumbers`). A view names what the AO normal pass must not see
  (`hiddenFromAo`), and may add one pass of its own after the scene's
  (`afterScene`). `camp-3d-post.ts` is now that chain at `CAMP_3D.post`,
  with its height mist as `afterScene`. The camp's spec is unchanged and
  green, and its chunk measures 176,163 B gzip before and after.
- **The room** draws through it wherever the setting wants AO
  (`home3dPostWanted`: High, Ultra, or a Custom row with AO), at its own
  numbers (`HOME_3D.post`: radius 0.35, thickness 0.6, 16 samples, blend
  0.7, no MSAA, the camp's bloom). The chunk is the view's `loadPost`,
  asked for at the first draw. Low, Medium and the software row never
  fetch it (`home-3d-chunk.spec.ts`, `camp-3d-chunk.spec.ts`). `ThreeStage`
  gained a `render` seam for it.
- **Hidden from the AO normal pass, as the camp hides them**: every piece
  drawn as its picture (cards, floor and wall decals), the slot's sign and
  a pictured house, the residents' billboards, the window's glass and its
  caster (`Home3dRoom.hiddenFromAo`, `Home3dScene.hiddenFromAo`).
- **Drawn after the output** (`StagePostOptions.afterOutput`). The chain
  blends in linear light and tone-maps after, so a layer tuned to blend
  over the finished picture changes under it. A first build without this
  measured the change: the window's shaft and patch lost their warmth, the
  crate under the shaft read 11% darker, the contact blobs weakened by
  2–6% (AO only won that back), the void behind the cutaway went from
  0x0a0c14 to black under ACES, and the gold UI marks would have gone
  through the curve too. So the contact shadows (pieces' and residents'),
  the garden's marks, the yard's veils, the shaft, the patch and the
  door's spill, the lamps' glow, the effects, the cursor and the hover
  rings sit the chain out. They are drawn after the output, straight onto
  the canvas, through a camera that sees only them and the lights, with
  the scene's depth written back first and the backdrop painted where
  nothing was drawn (`Home3dRoom.afterOutput`, `Home3dScene.afterOutput`).
  Two pitfalls were found on the way: three clears for a color background
  even with `autoClear` off (the backdrop is held off for that draw), and
  a 4x multisampled target's resolved depth put the crate in front of the
  shaft that falls on it (the room takes no MSAA, as its canvas never had).

**Captures** (`records/review/3d-look/room-post/`, 640×360 under SwiftShader,
`PROBE_VIEWS=house PROBE_PLAN=shipped PROBE_COMPARE=<before raw>`; before
is `main` at 5bd105d6f). The pairs are `house-high-*-before-after.jpg`
and `house-low-*-before-after.jpg`. The AO switch on the new build gives
`house-high-*-ambientOcclusion-off.jpg` and `results-switches-high.json`.

| preset · time | crate L/ring | plant L/ring | chest L/ring | contact (crate · plant · chest) | spread |
|---|---|---|---|---|---|
| High · day | 0.633 → 0.621 | 0.559 → 0.521 | 0.602 → 0.596 | 0.972 → 0.958 · 0.829 → 0.790 · 0.823 → 0.770 | 0.259 → 0.329 |
| High · night | 0.629 → 0.616 | 0.522 → 0.481 | 0.559 → 0.552 | 1.018 → 0.999 · 0.823 → 0.774 · 0.820 → 0.750 | 0.415 → 0.494 |
| Low · day and night | unchanged | unchanged | unchanged | unchanged | unchanged |

- **Only the AO changed.** With the AO pass switched off on the new build,
  the High frame matches the old one pixel for pixel (no channel off by
  more than 2) at day and at night. Bloom is on there, and nothing in the
  room clears its threshold. Low is identical to the old build.
- **What the AO does.** 7.3% of the frame moves by more than 2 levels at
  day (6.7% at night), and 0.17% by more than 20: the floor round each
  piece's foot, the wall's foot along the floor, and the inside of the
  open chest. The floor under the chest darkens 6.4% at day (0.823 → 0.770)
  and the plant's 4.7%. The crate barely moves, because its blob already
  reads (1.4%).
- **It widens the spread** by 0.07–0.08, because the AO darkens the plant's
  leaves and the crate's slats as well as the floor. The models' L/ring
  falls by 0.006–0.041. That is AO's usual price, and the reason `blend`
  is 0.7, not the camp's 0.85.
- So rank 6 is **confirmed small for the room**, as §4 found for the camp.
  It is grounding, not a fix for the "one space" reading: the contact rows
  move as much as the §10 blobs did, and the rest of §4's spread is
  untouched.

**Bench** (`bench.json`, house at High, 640×360 under SwiftShader, Phaser
parked, three 3 s runs, before and after alternated twice): 12.7–21.7 fps
before, 2.3–8.7 after. GTAO's 16 samples and its denoise are per-pixel
work, which a software rasterizer pays in full. The camp at High measured
0.7–1.0 fps on the same box. Auto never picks High on a software
rasterizer (it picks the software row, doc 67 §9.2), so this is a box no
player runs High on. A GPU bench is still owed (§5's "Ultra" row needs
the same box).

**Cost.** The room's chunk measures 175,314 B gzip (174,791 B before,
+523 B), under its 176,128 B cap. No cap was raised.

## §13 One time-of-day grade, in the tone curve

Added by automated job 7052 (2026-11-26), a sibling ticket of #4819 (§2.8:
"unlit materials miss the time-of-day grade"). Before it, the time of day
reached a surface three different ways: the lights (lit surfaces), a
per-view sprite tint (the camp's `actorTint` on the snow and the
particles, the room's `tint` on its effects and ambience) and nothing at
all (the sky, the water, the fire, the light column, the glows). The post
chain's `OutputPass` drew everything at High through one curve, Low drew
each program through its own or none, so the two presets disagreed too.

**What changed.**

- **`shared/lib/three/stage-grade.ts`**: the grade is three's
  `CustomToneMapping`. `installStageGrade` replaces the stub in
  `ShaderChunk.tonemapping_pars_fragment` with the rig's ACES followed by a
  TINT, a SATURATION and a LIFT. Every program that includes
  `tonemapping_fragment` takes it, and so does the post chain's
  `OutputPass` (`CUSTOM_TONE_MAPPING`), where the curve runs at High and
  Ultra. Low has no chain, and each program grades itself by the same
  function. The lake and the Colosseum keep plain ACES and never call it.
- **One uniform, `pmdGrade`** (a struct: `tintOffset`, `saturationOffset`,
  `lift`). Built-in materials get it through `THREE.ShaderLib` (three
  clones those uniforms per program, and a plain-object value is cloned
  by reference, so every program reads the one `STAGE_GRADE`). A
  `ShaderMaterial` spreads `stageGradeUniforms()`; the chain puts it on
  its `OutputPass`. Each member is its offset from no grade, so a program
  that never received it draws plain ACES, never black.
- **Two defines** for what is not lit through the curve:
  `PMD_GRADE_NO_CURVE` (an unlit layer authored in display values, which
  took no curve on Low before: the snow, the flames, the embers, the light
  column, the window's shaft, the room's lamp glow) takes the grade
  without ACES; `PMD_GRADE_ADDITIVE` (the embers, the light column, the
  shaft, the sun patch, the door spill, the lamp glows) drops the lift's
  offset, which would add the lift once per layer. The grade is linear
  after the curve, so it commutes with a normal blend, and with an
  additive one without the offset (`stage-grade.spec.ts`).
- **A tint is a hue.** It is held to a luminance of 1 before it
  multiplies, so a grade moves the color and never the brightness the
  rows' exposure sets. That kept the night's floor (§2, 2026-11-20) a
  property of the lights.
- **The rig carries it.** `StageLightRow.grade` (absent: neutral), blended
  with the rows (tint and lift in sRGB, saturation linearly:
  `blendStageGrade`). `applyTo` sets the graded curve; `applyGrade`, before
  every draw, writes the exposure and the grade (the uniform is one per
  page, and the view that draws is the one it speaks for) and leaves the
  curve alone, so a look probe's `toneCurve` switch holds (`aces` is now
  the grade switched off).
- **The camp**: each biome row in `camp-biome.config.ts` (and the slice's
  rows in `CAMP_3D.look.times`, the Forest's and the Garden's) gained its
  `grade`. Day near neutral, golden hour warm and richer with warm blacks,
  the night grayer and a little cool with blue blacks. `actorTint` is gone,
  and with it the snow's `setTint` and the tint handed to the splash, the
  sparkles and the emotes. The lamp glow's local tint on an actor
  (`Camp3dLights.actorTint`) stays.
- **The room**: `HOME_3D.lighting.grade` (`day`, `dusk`, `night`), blended
  by the hour (`home3dGradeBlend`: the night as it comes in, the sunset
  while it is still day), the same rows indoors and in the yard, milder
  than the camp's night because the lamps carry a room by night. The
  room's `tint` on the emote particles, the sparkles and the ambience is
  gone. The yard's town tint on the unlit sign and house stays: it is
  their light, not a grade.
- **The CPU twin**: `acesFilmic(colour, exposure, grade)` ends in
  `gradeColour`. `card-model-shading.spec.ts` passes each rig's grade (the
  room at each hour row) and holds the same 0.8–1.25 bound;
  `camp-3d-look.spec.ts`'s night floor reads the graded curve.
- **Kept out**: the hover outline, the editor's cursor, the dig target
  and the exit wash (UI and wayfinding marks), and the post chain's
  restore pass (the backdrop).

**Tuning against the night's floor.** The first night grades (a cooler
tint and a lift near sRGB 0x070b18) lifted the house at deep night by
about 5 levels of 255, and the Snow's dusk, only 3.03 levels over its
night, fell under it. Two causes, both measured with the spec's own
model: a lift adds most where the picture is darkest, and a cool tint on
moonlit (already blue) light adds luminance even when it is neutral on
gray. The shipped night grades are milder: a light cool tint, the
saturation down to 0.76–0.86, and a lift whose luminance is no higher
than golden hour's, so the fall from golden hour to night has no rise.
The Snow's night takes no lift and the faintest tint, its blue the
moon's own.

**Captures** (`records/review/3d-look/grade/`, 640×360 under SwiftShader,
`PROBE_VIEWS=camp,house PROBE_PRESETS=high,low PROBE_PLAN=shipped
PROBE_COMPARE=<before raw>`; before is `main` at a264f9034). The pairs are
`camp-{high,low}-{day,golden,night}-before-after.jpg` and
`house-{high,low}-{day,night}-before-after.jpg`. The camp's framing in the
probe follows the wall clock (the same build framed it at cellPx 31.9 at
02:00 and 34.5 at 03:00 and 05:00), so the committed camp pairs were taken
for both builds back to back.

| view · preset · time | ring L | ring S | crate L | sprite L | spread |
|---|---|---|---|---|---|
| camp · High · day | 188.7 → 188.8 | 0.41 → 0.41 | 88.1 → 88.1 | 103.1 → 103.1 | 0.398 → 0.398 |
| camp · High · golden | 151.5 → 152.0 | 0.57 → 0.64 | 71.1 → 73.1 | 76.8 → 79.8 | 0.452 → 0.440 |
| camp · High · night | 184.8 → 184.5 | 0.35 → 0.24 | 112.7 → 113.9 | 79.3 → 82.2 | 0.286 → 0.275 |
| camp · Low · golden | 159.0 → 158.6 | 0.64 → 0.71 | 59.8 → 61.8 | 79.8 → 82.7 | 0.677 → 0.647 |
| camp · Low · night | 144.4 → 144.5 | 0.29 → 0.17 | 39.0 → 40.5 | 55.9 → 58.7 | 0.810 → 0.776 |
| house · High · night | 101.2 → 101.8 | 0.66 → 0.51 | 62.3 → 64.5 | 79.9 → 84.1 | 0.495 → 0.456 |
| house · Low · night | 102.3 → 102.9 | 0.65 → 0.50 | 58.4 → 60.6 | 73.3 → 78.1 | 0.324 → 0.307 |

- **Day is unchanged** in both views at both presets (the Forest's and the
  room's day grades are neutral). The house at day matches too.
- **Brightness held**: the floor and ground rings move by under one
  level of 255 at every row, which is the tint holding its luminance.
- **What moves is the saturation.** The golden ground richens (+0.07 of
  HSV saturation), the night grays (−0.11 in the camp, −0.15 on the
  room's floor). The night's fall comes mostly from the lift and the cool
  tint on near-gray moonlit ground, where HSV saturation is touchy; the
  saturation setting itself is 0.88 (camp) and 0.92 (room). A first set of
  grades (golden 1.08 with a deeper warm tint, night 0.82) moved the golden
  ground twice as far (+0.14); the shipped rows are the milder ones.
- **The spread narrows** a little at golden hour and at night, at both
  presets (0.01–0.04), because the lift and the gray night pull the dark
  models and the sprites up toward the ground they stand on. That is the
  direction #4819 wants, and small.

**Bench** (`records/review/3d-look/grade/bench.json`, the house room under
SwiftShader at 640×360, Phaser parked, three 3 s runs a preset, before
and after alternated twice): Low 42.2 and 42.9 fps before, 42.9 and 40.9
after; Medium 23.0 and 24.2 before, 24.5 and 23.2 after. The ranges
overlap on this box. Low stays above Auto's 38 fps step-down (doc 67
§9.1). Draw calls are unchanged (22 and 27). The camp's Medium bench drew
one call at 0–3 fps on both builds, a stall of the harness under
SwiftShader rather than this change, so it is not a reading.

**Cost.** The room's chunk measures 176,087 B gzip (175,314 B before,
+773 B), under its 176,128 B cap: the GLSL is written tight and the
grade's blend reuses the rig's `blendRowColour` / `blendRowNumber`. The
camp's chunk stays under its cap. No cap was raised.

## §14 Open items

§4's fix order 1–3 and ranks 5, 6 and 8 were closed by the sibling tickets
of #4819 (§6–§13). What is left:

- none (proposed as a fleet ticket by job 10667) The camp's half of fix order
  1 (§4, §7): lift the camp's dark pieces out of ACES's toe (a lower
  contrast or a higher exposure on the rows, against doc 67's reviewed
  grade). The room moved onto ACES in §7, and its spread widened until this
  and #4820 close it.
- #4820 Fix order 4: normalize the furniture's albedo, the spread no light
  or curve change closes (§4, "What lighting does not explain"; §9, §10).
- #4882 The camp chunk's payback for the light rig's 400 B under
  `CAMP_3D.maxGzipBytes` (§6, "Cost").
- none (proposed as a fleet ticket by job 10667) The probe runs §5 lists and
  no later section took: the software row for the camp and the room, the
  camp at High (golden's last four switches and the night row), the room at
  High with every switch, the dome (`PROBE_VIEWS=dome`), and the yard shell
  (`PROBE_VIEWS=yard`, which also answers whether a player can reach the
  room's outdoor shell), merged into `results.json` with `PROBE_MERGE=1`.
- none (needs a GPU box, which the fleet does not have) Ultra, and a GPU
  bench of the room's AO at High (§5, §12, "Bench").
- none (conditional: only if fix orders 1–4 leave a gap) Fix order 5's
  environment map for the PBR models (§4, §7); AO in the room at High and
  Ultra is built (§12).
