# Validated top-source inset (#2469)

This is an unactivated local renderer capability, stacked on engineering proof
#2467 / PR #961. No production furniture row declares it. The seventeen accepted
replacements and all five held originals retain their exact registry values,
assets, saved IDs, footprints, slots and rotation allowances. No art was generated,
edited, accepted, uploaded or deployed.

## Contract

FurnitureDef.boxTopSourceInset is an optional integer count of leading native
SOURCE rows. It is local presentation metadata, not room/save/API state.
home3dPiece carries a nonzero request into Home3dBox without changing its cut,
height or pivot. Missing/zero metadata retains the exact legacy object shape;
the field alone does not select a box or override layer/turnaround precedence.
The original 2D propDrawBox ignores it at every rotation.

home3dBoxSourceInset validates only after actual loaded pixels are normalized
to PNG row order. It rejects nonfinite/fractional/negative requests, invalid
source dimensions/length, a source cut outside the image, reaching/passing the
source cut, and ANY skipped nonzero alpha byte. Alpha1 and127 are not treated
as blank even though the renderer's alphaTest may discard them. The entire row
width is checked; no centre-only sample or automatic trimming occurs.

The boundary uses sourceCut = cut.top * sourceHeight / displayArtHeight.
A display-row comparison or display-height UV denominator is wrong.
No metadata/zero/invalid request resolves to0 and keeps legacy rendering.

home3dPieceMesh leaves its hidden initial geometry on the legacy path. After
the existing alive/disposed guard and source read, it passes the validated inset
explicitly to home3dFiveFaceBoxGeometry. Only the rear two V coordinates of the
TOP quad change to1-inset/sourceHeight, before the original-image atlas U mapping.
The front top edge, other UVs, positions, indices, vertex shading, bounds, cut,
standing height, shadow, source texture and generated atlas bytes do not change.
No source PNG/atlas crop, quantization, resampling or audit exception is applied.

Generated atlases remain owned by their material; cached source textures remain
cache-owned. Failure, late-load retirement and repeated disposal keep the existing
behavior. This does not implement intrinsic lamp/trophy/transparent-glass geometry;
the genuine accepted base/attachment or turnaround contract remains separate.

## Evidence and limits

The loaded-source regression failed before implementation: top-rear V stayed1
instead of the requested1-10/28. Actual production-path tests now cover source
validation, initial hidden/legacy state, all four placement rotations, both
DataTexture row conventions, source/display ratios, nonzero/partial-row alpha,
cut boundaries, missing/zero/invalid values, load failure and retired loads.
Buffers, atlas/source pixels, bounds, placement and standing height are compared.

Private before/after snapshots cover ALL100 current registry box/rotation cases,
including exact piece descriptors, geometry attributes/indices and generated atlas
hashes. Every record is identical. The normalized snapshot SHA256 is
50dd3b52a1b56541039236a2507f8d0535d1a6a895aeb55ac3ae3e88b36a9aee.
Capture instrumentation was removed. The live registry has zero declarations
of the new field. Synthetic opt-ins are not production activation.

Focused verification:423 tests across16 relevant renderer/drawing/kind/registry
files pass; app/spec typechecks and changed-file lint are recorded with the exact
checked-source receipt. Folder logs retain existing jsdom canvas-not-implemented
warnings; no real browser/GPU/house acceptance is claimed. Exported local types
changed, so final combined verification MUST include uncached lint, all declared
TS projects, full Angular units, content checks, build and browser release gates.
Do not repeat that expensive boundary over the known separate canonical native-home
wire failure. No final gate is skipped or represented as passed.

## Landing and activation

This preparation depends on the reviewed source proof and remains a stacked draft
until its parent source and compatible final batch can land. Keep the native-home
shared producer/API work with its owning shell; do not flatten snapshots or alter
the real schema to obtain a green check.

A later per-piece ticket needs genuine accepted source pixels and measured prefix,
correct unchanged cut, fidelity (including the missing cream runner), and actual
full-house Stage/Plan/centre/both-peeks, walk/editor/ghost, picking/see-through and
resource acceptance. The rejected cropped dining image still fails the unchanged
shallow audit; it is not adopted. This generic capability does not complete #2216
or authorize paid calls, a manifest change, CDN publication or deployment.
