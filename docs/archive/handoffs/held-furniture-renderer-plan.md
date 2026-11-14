# Held furniture: raised-part contract and renderer boundaries

Architecture handoff, 2026-10-15, job #3292. Inspected source tree:
`daed1f2055c3d12d38f1df2f7f1bad9a5c2fcce9`.
This document changes no renderer, art, registry, manifest, save or placement.
Composite/turnaround implementation and every held-piece activation remain **held**
until their required accepted pixels and provenance are recoverable. No asset
request, spending, credential use, external message, publication or deploy is
proposed or dispatched here.

## Behavior (decided)

Keep each original 2D front sprite, placement, footprint, rotation allowance and
surface-slot count. A lamp, trophy, bow or glass part belongs to its existing
parent placement: no inventory item, slot consumption, free good or save field.
Existing `layer: 'surface'` objects are independently saved inventory placements;
they are expressly excluded. Their host resolution and lift restrictions remain
unchanged. Visual attachments must never enter `surfaceHostAt` or `room.placed`.

Choose a **presentation-only clean-base plus authored alpha attachment** contract
for the future generic renderer, represented by one placement-owned visual root
with explicit renderable leaves. Start with placement-fixed upright attachment
geometry; a piece may opt into a camera-facing attachment only when its accepted
art and all six camera stops support that representation. This is a technical
choice of seam, not permission to implement it or activate a piece without art.
A correctly authored whole-piece turnaround remains a separate alternative when
splitting the piece cannot preserve its silhouette or contact.

| Representation | Benefits | Required evidence and limitations |
|---|---|---|
| Clean box base + placement-fixed raised geometry | Base keeps real depth; attachment contact and local anchor turn together; yaw cannot slide it across the top | Accepted clean base and authored attachment faces for visible sides/back; an upright front card alone becomes edge-on. Crossed cards or a mirrored back are not substitutes for missing views. |
| Clean base + camera-facing attachment card | Silhouette remains legible at Stage/Plan and peeks; shares existing billboard vocabulary | Anchor stays in parent space while the card faces yaw about its own contact. Relative silhouette changes against the base and can expose a gap; must be accepted at every stop. Camera yaw never selects a different source view. |
| Correctly authored whole-piece turnaround | Artist controls lamp/trophy/glass and base contact in one image; fewer attachment lifecycle seams | Genuine cardinal views at consistent scale/contact; remains a billboard with painted depth, rather than volumetric glass. Needs original-2D preservation and explicit 3D-only selection. No inferred aquarium side, asymmetric mirror or box cut through a raised object. |

The current turnaround has two independent operations:
[`turnaroundFrame`](../../../src/app/shared/lib/home/furniture-3d-kind.ts) selects
`rot*2` for eight frames, `rot` for four, or `rot%2` plus a mirror for two.
[`home3dTurnaroundArt`](../../../src/app/features/home-3d/home-3d-art.ts) crops that
frame; [`Home3dRoom.faceView`](../../../src/app/features/home-3d/home-3d-room.ts)
rotates the resulting card to camera yaw. Yaw does **not** choose a side view.
Do not alter this global rule to invent held-piece views. Two-frame mirroring is
unsuitable for asymmetric lamps/trophies; preserve it for existing users only.
For a fixed geometric attachment, every exposed surface needs authored pixels,
even on a parent allowing only rot 0. For a billboard turnaround, require genuine
S/E/N/W frames for supported cardinal placements (a four-frame strip, or genuine
cardinals in an eight-frame strip); do not increase allowed placements to use them.
An implementation requiring fewer frames must explicitly map unreachable frames
and prove they cannot be selected, rather than padding them with invented art.

## Source and spec review

The following links are relative to this repository, not host-only review paths.

| Inspected source | Existing contract / spec evidence |
|---|---|
| [`FurnitureDef`](../../../src/app/shared/config/furniture-registry.ts), [`furniture3dKind`](../../../src/app/shared/lib/home/furniture-3d-kind.ts) | `art`, `feet`, `boxTop`, `turnaround`, `view3d` are distinct from footprint and rotations. Layer wins, then override, turnaround, box cut, card. [`kind specs`](../../../src/app/shared/lib/home/furniture-3d-kind.spec.ts) pin precedence, art prerequisites and frame mapping; [`registry specs`](../../../src/app/shared/config/furniture-registry.spec.ts) constrain art/placements. |
| [`home3dFurnitureArt` / `home3dTurnaroundArt`](../../../src/app/features/home-3d/home-3d-art.ts) | Plain PNG or manifest frame region; animated art with no manifest returns null. [`layout specs`](../../../src/app/features/home-3d/home-3d-layout.spec.ts) cover missing art, strip cropping, mirrors, placement-selected frames and ghost facing. A source rectangle does not establish attachment separation. |
| [`home3dPiece` / `home3dPieceTop`](../../../src/app/features/home-3d/home-3d-layout.ts) | Layout converts display pixels once using `HOME_3D_WORLD_PER_PX`; boxes pivot at footprint center, cards at bottom-center. Name chips currently use box height or card height, not a composite union. Layout specs cover feet, surface hosts, cuts, turns and unchanged pilot override. |
| [`home3dPieceMesh` / `Home3dRoom`](../../../src/app/features/home-3d/home-3d-room.ts), [`box builder`](../../../src/app/features/home-3d/home-3d-box.ts) | One mesh per placement today. `tintPiece` and `fadePiece` update only root material. `standingPieces` is instanceId→Mesh; `pieceKey` accounts for box/turnaround rotation. [`box specs`](../../../src/app/features/home-3d/home-3d-box.spec.ts) cover generated atlas ownership and late loads; [`scene specs`](../../../src/app/features/home-3d/home-3d-scene.spec.ts) cover removal, shadow/ghost disposal, light, highlight, fade, rotation and rebuild. [`room specs`](../../../src/app/features/home-3d/home-3d-room.spec.ts) concern required yard-support readiness, not accepted furniture completeness. |
| [`Home3dCursor`](../../../src/app/features/home-3d/home-3d-cursor.ts) | Shares mesh builder; ghost key includes kind, size, mirror and relevant rotation; appearance uses ghost opacity and camera-facing card logic. Scene/layout specs prove box and turnaround ghost behavior. A composite needs art identity in its key and all-leaf appearance. |
| [`Home3dPicker` / `home3dOpaqueAt`](../../../src/app/features/home-3d/home-3d-pick.ts) | Nonrecursive raycast (`intersectObject(mesh, false)`), nearest opaque hit, exact-root identity lookup. Samples UV-transformed alpha against material opacity/alphaTest. Unreadable/no-map art falls back to solid bounds. [`pick specs`](../../../src/app/features/home-3d/home-3d-pick.spec.ts) cover six camera stops, alpha gaps, nearest hits, loading/removed pieces and fallback bounds. |
| [`Home3dOccluders`](../../../src/app/features/home-3d/home-3d-see-through.ts) | Also nonrecursive; same alpha predicate; excludes subject ids, aims at footprint plus subject middle/top bounds. Scene specs cover fade and redraw. A Group alone would not be pickable or occlude. |
| [`view component`](../../../src/app/features/home-3d/home-3d-view.component.ts), [`scene`](../../../src/app/features/home-3d/home-3d-scene.ts) | Room `artFor().furniture` and cursor/ghost computed art independently call `home3dFurnitureArt`. Both must resolve the same composite descriptor. [`view specs`](../../../src/app/features/home-3d/home-3d-view.component.spec.ts) cover walk/visitor room wiring, ghost selection, chip top, highlight and pending view retirement; scene specs cover room rebuild and yaw propagation. |
| [`PmdAssetTextures`](../../../src/app/shared/lib/three/pmd-asset-textures.ts), [`disposeObject`](../../../src/app/shared/lib/three/dispose-object.ts) | Cache owns source/region textures, nearest filtering, sRGB, no mipmaps; late cache completion after cache disposal destroys its texture. `disposeObject` traverses geometry/materials, deliberately leaves cached textures alive. No dedicated specs for these two files currently; placement atlas disposal is exercised by box/scene specs. |

## Required accepted-art record and coordinates

Proposed optional `FurnitureDef` presentation metadata must be distinct from the
existing `turnaround` field: that field also affects turned 2D draws. Do not
activate it as a shortcut that changes original 2D behavior. Keep the original
`baseTexture` and ordinary `propDrawBox` path untouched. A future explicit 3D
composite discriminator must preserve `furniture3dKind` precedence for every row
without new metadata, including surface rows. **No metadata means precisely the
legacy path**, including its existing loading and tint fallback behavior.

Before any piece can opt in, retain an acceptance record containing:

- Parent furniture ID; representation; acceptance status/reviewer evidence; exact
  file paths and SHA-256 hashes of original, clean base and every raised-part
  image/view. A manifest hash alone is not a PNG hash.
- Native PNG size, frame rectangle and alpha format; source coordinates are
  integer pixel-boundary coordinates, origin top-left, x right/y down, rectangles
  half-open. Transparent padding is explicit. Record native contact baseline and
  contact x within each frame, not just its opaque bounding rectangle.
- Display width/height and source-to-display scale for every frame, explicit
  `boxTop`/feet and clean-base contact. Do not assume native pixels equal display
  pixels: the desk is 48×36 native but 32×24 display. Preserve aspect except any
  independently reviewed scale decision; never infer a clean top by masking.
- Parent-local x/z contact anchor and vertical contact in **display pixels**,
  with an annotated accepted contact image. Origin is the unturned parent's
  footprint-center floor pivot; +x right, +z toward the front, +y up. Record
  attachment bottom padding and the source contact point separately from height.
- Allowed placement-to-view mapping, authored face orientation and per-view
  dimensions/contact. Record cutout versus translucent treatment explicitly.

Let `k = HOME_3D_WORLD_PER_PX`. Convert native displacement from source contact
`(cx,cy)` to display displacement `(sX*(u-cx), sY*(cy-v))`, then multiply by `k`
once. The attachment contact is `(anchorX, contactY, anchorZ)*k` relative to the
parent pivot. Its bottom image edge is `contactY - (nativeH-cy)*sY` display px.
For each clockwise cardinal placement turn use the existing box convention
`(x,z) -> (-z,x)` repeatedly around that pivot; y is unchanged. Parent world
translation follows this rotation. Do not rotate around the room origin or the
sprite's padded bottom edge. Camera-facing leaves rotate about their own contact
only after the parent-local anchor is transformed; fixed geometry stays fixed.
Yaw changes geometry orientation only where explicitly billboarded, never source
selection. Bounds and name-chip top include the transformed attachment envelope.

A clean base must actually contain the unobstructed authored support surface.
The raised PNG must contain only accepted raised-part pixels with transparent
surroundings. Never derive the base through color masks or heuristic erasure of
desk pixels. A crop rectangle that includes desk/table pixels is not a completed
attachment. This applies equally to trophy shelves, aquarium stands and runners.
A flat cream runner belongs in an accepted top surface if it lies flat; any
hanging cloth needs its own authored face/contact, not a stretched cream stripe.

Use existing cutout conventions for opaque/cutout art: alphaTest 0.5, double-sided
where appropriate, depthWrite on, transparent off. Ghost/see-through multiplies
opacity and alphaTest together and disables depth writes, using existing values.
Glass painted as opaque highlights/cutout holes can use that path. Genuinely
translucent glass requires a separate leased material/depth/sorting/picking
proposal and accepted pixels: do not enable global blending, make all furniture
transparent or pretend intermediate alpha works as volumetric glass. Keep this
piece held if it requires that material design.

## Recoverable per-piece availability (not an art acceptance)

**Update 2026-10-19.** All five have since shipped as whole replacements, so none
needs a composite. `dining_table` → `Dining_Table_V2.None` (a box) and
`winter_present` → `Winter_Present_Front.None` (a card) came first, in #1030. Then
`desk_study`, `trophy_shelf` and `aquarium` → their `_Front` sheets, hand-edited
boxes with rotations 4 (see
[the redraw doc](../../art/perspective-redraw-2026-10.md), "2026-10-16" and
"2026-10-19"). The rows below record the state on 2026-10-15. The contract above
stays the plan for any future piece whose raised parts cannot ride a box cut.

Authorities: [`baseline registry`](../../art/perspective-redraw-2026-10/acceptance/baseline-registry.json),
[current registry](../../../src/app/shared/config/furniture-registry.ts),
[manifest fixture](../../../src/testing/fixtures/objects-manifest.json),
[`shortlist`](../../art/perspective-redraw-2026-10/shortlist.json) and
[retained review](../../art/perspective-redraw-2026-10/review.md).
Original names/sizes below are recoverable metadata, not verified source bytes.
No original standalone PNG for these five was recovered from tracked files in
this checkout; their PNG hashes remain **unknown**, and must be recovered before
accepted-art integration. No inaccessible host-side review proves availability.

| Piece; unchanged saved geometry | Original source; native → display px | Proposed clean base | Raised parts / cardinal views / runner | Hash and acceptance status |
|---|---|---|---|---|
| `desk_study`; 2×1, rotations 1, slots 1 | `Desk_Study.None.png`; 48×36 → 32×24 | `Desk_Study_Front.None` candidate family, shortlist file null; no accepted clean image | Lamp-only authored alpha absent; exposed fixed faces absent; genuine whole-piece cardinals absent. Runner N/A | Original hash unknown; accepted base/attachment/view hashes absent. HELD; zero geometry-passing candidates. |
| `trophy_shelf`; 2×1, rotations 2, slots 3 | `Shelf_Trophy.None.png`; 48×30 → 32×20 | `Shelf_Trophy_Front.None` family, file null; no accepted clean image | Trophy-only alpha absent; fixed faces absent; rot 0/1 cardinals required by allowance, no accepted strip; no asymmetric mirror. Runner N/A | Original hash unknown; all proposed accepted hashes absent. HELD; zero geometry-passing candidates. |
| `aquarium`; 2×1, rotations 2, no surface slots declared | `Aquarium.None.png`; 48×42 → 32×28 | `Aquarium_Front.None` family, file null; stand cut is not tank separation | Tank/glass alpha absent; authored sides/back absent; rot 0/1 cardinals required, no accepted strip; no fabricated tank sides. Runner N/A | Original hash unknown; all proposed accepted hashes absent. HELD; glass treatment unresolved pending accepted pixels. |
| `dining_table`; 2×1, rotations 1, slots 2 | `Dining_Table_Front.None.png`; 48×28 → 32×19 | `Dining_Table_V2.None` family, file null; no usable clean box cut | No accepted separated raised parts/cardinals; cream runner remains draped over front in rejected proposal, no accepted flat-runner top or hanging-cloth alpha | Original hash unknown; accepted base/runner/view hashes absent. HELD; rerolls are rejected evidence, not accepted pixels. |
| `winter_present`; 1×1, rotations 1, no surface slots declared | `Winter_Present.None.png`; 24×27 → 16×18 | `Winter_Present_Front.None/02.png` candidate is explicitly rejected; not an accepted clean base | No accepted separate bow alpha or genuine replacement cardinal set. Runner N/A | Original hash unknown. Rejected candidate SHA-256 below; HELD after Stage rejection flattened gift/bow. |

Retained candidate families are under
[`candidates`](../../art/perspective-redraw-2026-10/candidates/); their existence does
not make them clean bases. Verified rejected winter candidate SHA-256:
`9b05da358e08e4a8f51559a01f042a4bc273dca6bb865dc9dd9160fb9904df1b`.
The [rejected captures](../../art/perspective-redraw-2026-10/acceptance/rejected/)
remain evidence of failure. This is the complete five-piece hold inventory;
none has a complete accepted composite or replacement turnaround package.

The accepted seventeen are a separate baseline, identified by
[`publication.json`](../../art/perspective-redraw-2026-10/acceptance/publication.json)
(file SHA-256 `4bbfecfe532a4501f5efd9bd840a6831aa6bd0e836c0e61bcea21b50a6dd4c34`)
and the review. Preserve those entries and originals; do not infer current CDN
publication from a staged publication record. The baseline registry file hash is
`b91e3efa0fd54b3c7888c6f058e70cd36eb1dc1b89b79c15760de7979225095f`.

## One placement-owned lifecycle

Future visual descriptor: one `instanceId`, root/pivot, explicit leaves and owned
resources; one appearance state and composite bounds. Keep semantic furniture
counts per placement, separately measure extra draw calls. Avoid treating each
leaf as another item or storing meshes in gameplay state.

1. Resolve the same accepted descriptor in room and ghost wiring. Validate all
   required images, hashes via retained integration evidence, native dimensions,
   regions and view mapping before declaring the composite complete. Stage all
   required loads and generated resources while hidden; publish the whole visual
   atomically. A pending base alone must never look like accepted furniture.
2. Missing/invalid opt-in metadata is an explicit failed composite, not permission
   to draw a partial base. On any required load failure, discard staged resources
   and restore the **whole original legacy visual**, marked failed/fallback in
   diagnostic state and excluded from accepted-composite evidence. Apply the same
   fallback to the ghost. If the original also fails, retain the legacy tint
   fallback and failure state. Never report complete or success from that fallback.
3. Apply current light tint, highlight and ghost/see-through state to every leaf,
   including textures completing after state changes. Retain shadow ownership at
   the parent; avoid duplicated floor contact shadows. Root-only material casts
   must become explicit per-leaf updates. Composite bounds feed name-chip top,
   cursor drop/subject bounds and occlusion targets without altering footprint.
4. Picking and occlusion use the explicit leaf list, update descendant world
   matrices and sample each leaf with `home3dOpaqueAt`. Map accepted hits back to
   the existing parent `instanceId` and anchor cell. A transparent attachment texel
   continues to the base or another nearer opaque object/floor; it does not hit
   the attachment rectangle. Exclude all leaves of a subject id from occlusion;
   a blocked leaf fades the whole placement. Do not merely change to recursive
   raycasts while leaving exact-root identity lookup or root visibility checks.
5. Move/rotate rebuilds the visual with a new generation token keyed by art version,
   representation and rotation as well as placement. Room rebuild, cursor clear,
   replacement and removal invalidate it before disposal. Pending completions
   cannot reattach or mutate a replacement. Dispose partially generated resources
   even when a later sibling load fails. Reapply selection/fade/light after rebuild.
6. `disposeObject` releases all placement geometry/material leaves jointly.
   Generated box atlases, texture clones and any composed attachment resources
   need idempotent ownership hooks; cache textures stay owned by
   `PmdAssetTextures`, even after a late placement load. Cache teardown handles
   its own late textures. Do not dispose a shared source to clean up one placement.

## Future leases and fail-before proof

No leases below are acquired by this document. Generic renderer work is held by
missing accepted art; synthetic fixtures may later prove engineering only after
an explicit renderer lease is assigned. Use these exact app-relative paths for
that chosen composite representation; do not take unrelated house behavior.

| Future lane | Exact source/spec/wiring/fixture paths |
|---|---|
| Generic metadata and pure coordinates (schema only; no real row activation) | `src/app/shared/config/furniture-registry.ts`, `src/app/shared/config/furniture-registry.spec.ts`, `src/app/shared/lib/home/furniture-3d-kind.ts`, `src/app/shared/lib/home/furniture-3d-kind.spec.ts`, `src/app/features/home-3d/home-3d-art.ts`, `src/app/features/home-3d/home-3d-layout.ts`, `src/app/features/home-3d/home-3d-layout.spec.ts` |
| Placement lifecycle, ghost, render leaves and real view wiring | `src/app/features/home-3d/home-3d-room.ts`, `src/app/features/home-3d/home-3d-room.spec.ts`, `src/app/features/home-3d/home-3d-cursor.ts`, `src/app/features/home-3d/home-3d-scene.ts`, `src/app/features/home-3d/home-3d-scene.spec.ts`, `src/app/features/home-3d/home-3d-view.component.ts`, `src/app/features/home-3d/home-3d-view.component.spec.ts` |
| Parent picking and occlusion (serialize with lifecycle lane) | `src/app/features/home-3d/home-3d-pick.ts`, `src/app/features/home-3d/home-3d-pick.spec.ts`, `src/app/features/home-3d/home-3d-see-through.ts`, `src/app/features/home-3d/home-3d-scene.spec.ts` |
| Resource proof and synthetic fixtures | New `src/app/features/home-3d/home-3d-composite.spec.ts`, new `src/testing/fixtures/home-3d-composite.ts`; `src/app/features/home-3d/home-3d-box.spec.ts`, new `src/app/shared/lib/three/pmd-asset-textures.spec.ts`, new `src/app/shared/lib/three/dispose-object.spec.ts`. Read existing cache/disposal sources; changing them requires separately adding `src/app/shared/lib/three/pmd-asset-textures.ts` / `src/app/shared/lib/three/dispose-object.ts` to the lease. |
| Later per-piece accepted-art integration, separate from generic work | `src/app/shared/config/furniture-registry.ts`, `src/app/shared/config/furniture-registry.spec.ts`, `src/app/shared/lib/home/furniture-3d-kind.spec.ts`, `src/testing/fixtures/objects-manifest.json`, `src/testing/fixtures/furniture-box-cuts.json`, `src/testing/fixtures/furniture-silhouettes.json`; new `docs/art/held-furniture/accepted-art.json`. Exact image paths must be added from recovered accepted records before leasing; none can be named as accepted now. No CDN/manifest publication implied. |
| Final combined-tree evidence, separate from implementation and art integration | `scripts/capture-home-3d-perspective.cjs`, new `docs/art/evidence/held-furniture-final/capture.json`, new `docs/art/evidence/held-furniture-final/review.md`; raw image paths must be enumerated in that lease from the final capture matrix before capture. No browser work in this child. |

Future fail-before tests must demonstrate failures against the old single-mesh
assumption before implementing the new path:

- Asymmetric synthetic contact/anchor fixtures at rotations 0/1/2/3; compare
  analytical local-to-world coordinates, unchanged y, pivot and footprint. Native
  padding and non-unit display scale expose double conversion and feet errors.
- Stage and Plan, center and both peeks: fixed geometry stays placement-fixed;
  billboard child faces yaw about its contact; frame selection changes only with
  placement rotation. Keep the current turnaround/ghost regressions green.
- Rays through opaque attachment, its hole onto opaque base, and holes through
  both to floor/another placement; every hit returns parent identity, never a
  synthetic child. Occlusion detects attachment-only blockers, excludes whole
  subjects and uses union top/center targets.
- Whole-placement light tint, highlight and fade, including a state change during
  loading, restoration, rotation and shell rebuild. GPU alpha cut and CPU predicate
  remain equivalent; ghost depth/opacity and all-leaf appearance match the room.
- Deferred loads resolved/rejected in both orders: no partial success, whole
  fallback on failure, ghost parity, removed/replaced roots stay absent, stale
  completions cannot mutate replacement; parent/ghost removal jointly releases
  geometry/material/generated texture exactly once while cached sources survive.
- No metadata exactly matches legacy classification/art/loading/picking; frozen
  saved-room fixtures preserve placements, allowance, slots and original 2D draw
  inputs. Synthetic pixels prove these contracts only, never real art acceptance.

Shared-file overlaps with **#2451/#2452/#2453** include registry/manifest fixtures,
room/scene/view/cursor wiring and evidence capture. The recoverable
[house brief](../../art/house-redraw-2015/brief.md) and
[budget dependency record](../../art/house-redraw-2015/budget.json) identify those as
serial downstream house lanes; their detailed scopes are not established here.
Serialize all shared paths after checking their actual leases/heads, then rebase
and revalidate the combined tree. Do not take over house day/night/door, façade,
ground or camera features. **#2287/#2425 remain prerequisites/holds**: this handoff
neither claims them completed nor bypasses their acceptance or asset authority.
Recover their authoritative decisions before scheduling dependent work. No new
money or asset-action ticket is filed by this document.

## Final frozen-tree acceptance

Freeze the combined source commit/tree, build digest/config, exact registry and
manifest fixture hashes, runtime asset hashes, room/save fixture, camera stops,
viewport/DPR and capture tool revision. Reconcile required PNG bytes with accepted
records, not just filenames. List every accepted component hash and original hash;
missing art or acceptance keeps that piece and its integration held.

Prove the accepted seventeen and all five originals remain unchanged against the
retained baseline/accepted hashes; compare original 2D rendering as well as registry
fields, saved placements, footprints, slots and rotation allowances. Exercise every
allowed placement rotation (desk/dining/gift: rot 0; trophy/aquarium: rot 0/1).
Pure coordinate tests also exercise all four turns without broadening allowances.

Capture the **actual furnished house** at Stage and Plan, at center and both peeks,
with walk, editor selection/lift/place/rotate and ghost paths represented. Keep the
full-house uncropped frame and raw captures; labeled crops are supplementary.
Inspect raised silhouettes, clean base surfaces, lamp/trophy asymmetry, cream
runner color/extent, bow height, aquarium glass/depth order, tabletop contact,
transparent-texel picking, whole-placement see-through and name-chip placement.
Include overlapping furniture and actors so glass/depth/occlusion failures cannot
hide in isolated renders. Reject floating contacts, flattened raised parts,
duplicated painted parts, sliding anchors, phantom sides or incomplete composites.

[`capture-home-3d-perspective.cjs`](../../../scripts/capture-home-3d-perspective.cjs)
is a starting point: its `shot()` checks existing filenames and its ledger resume
reads previous results without a tree fingerprint. A future leased change must
namespace captures by the frozen evidence fingerprint, validate it before any
resume and reject reuse after source/art/config changes. Filenames existing is
not evidence for the new tree. Retain earlier raw/rejected evidence with its own
fingerprint and rejection reasons; never overwrite or relabel it as accepted.
Isolated piece crops and synthetic fixtures cannot establish full-house approval.

## Verification of this handoff

Review local source links, symbol contracts, spec assertions, five-piece inventory,
recorded hashes and future lease coverage. This docs-only child needs no game lint,
typecheck, unit, build or browser run under its explicit acceptance scope. Those
checks are not claimed. Final batch lint, every declared TS project, full Angular
suite/content checks and browser acceptance remain at the final CI/operator
boundary on the frozen combined tree. No runtime acceptance follows from this doc.
