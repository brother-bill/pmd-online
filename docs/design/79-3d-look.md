# 79 — Why placed objects in 3D do not read as one space: a measured diagnosis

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
| (b) `modelMaterials` | lambert · dielectric | every glTF model's `MeshStandardMaterial` (marked by `MODEL_FILE`): a Lambert copy with the same map, colour, emissive and normal map, or the PBR material with metalness 0 |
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
`__pmdTestApi.camp3d` and `home3d` each gained `lookTarget()` (the scene's
narrow accessor: its renderer, scene, post chain's AO pass, flat ambient,
actor billboards and placed pieces) and `lookSwitches()`, a dynamic import
of the module. The module is therefore a chunk of its own that no player
fetches. `camp-3d-chunk.spec.ts` and `home-3d-chunk.spec.ts` assert it is in
neither view's chunk. No chunk cap was raised: the home chunk had 199 B of
headroom before this work, and the probe's pinned light rides the lazy
module so the room's chunk stays under its 167 KB cap (170,973 B of 171,008 B).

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
  them, column by column. It carries the piece's own colour.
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
