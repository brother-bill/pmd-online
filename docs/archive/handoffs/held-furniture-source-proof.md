# Held furniture: source and causal proof (#2467)

This is engineering evidence for #2465, not accepted replacement art or a
production renderer option. No production source, registry row, save, footprint,
slot, camera, original or accepted asset was changed. No generation, upload,
browser capture or deployment was performed.

## Canonical source path

The characterization spec exercises the real functions:

- [home3dPiece/home3dBoxFaces](../../../src/app/features/home-3d/home-3d-layout.ts)
  through an explicit synthetic definition lookup, without changing the registry.
- [home3dPieceMesh](../../../src/app/features/home-3d/home-3d-room.ts), including the
  hidden-until-loaded path, five-face geometry and generated owned atlas.
- [home3dBoxPixels/home3dBoxAtlas/home3dFiveFaceBoxGeometry](../../../src/app/features/home-3d/home-3d-box.ts):
  source row orientation, the original image's left atlas half, the separately
  generated opaque back in the right half, and top/front/side/back UVs.
- [home3dOpaqueAt](../../../src/app/features/home-3d/home-3d-pick.ts) on real ray
  intersections, using the loaded material's texture and alpha threshold.

The source/display conversion is
sourceCut = box.cut.top * sourceHeight / displayArtHeight.
For the retained diagnostic it is 13.5 * 28 / 19, about 19.895 native rows.
The original top quad spans V=1 (source row 0) to V=1-13.5/19 at the cut.
The atlas halves U; it does not halve V.

DataTexture fixtures cover flipY=true and false with exact RGBA preservation,
including alpha 1 and 127. A separate mocked canvas-reader case verifies its
draw/getImageData contract and disabled smoothing. That mock is not evidence
of browser decoding, GPU rendering or visual acceptance.

## Causal experiment

A clearly synthetic 48x28 RGBA fixture has ten alpha-zero leading rows and
distinct opaque top/front/feet pixels. For all four placement rotations and
both DataTexture row conventions, the actual ray first intersects the top at
a transparent source texel; the next opaque intersection is the generated
back panel.

The experiment changes only the two rear V coordinates of the TOP quad to
1-10/28. It lives in the spec, not production. The same ray then resolves to an
opaque TOP texel. Positions, other attributes/normal presence, indices, bounds,
all U coordinates, front/side/back UVs, source and atlas bytes, material identity,
cut and 5.5 display pixel standing height remain unchanged. This supports a narrowly
validated opt-in top-source correction; it does not authorize automatic trimming.

Experimental requests are rejected if nonintegral, nonpositive, nonfinite or
at/past the source cut, or if any skipped alpha byte is nonzero. Counterexamples
include a single nonzero texel at the band's far edge and alpha 1/127. Using the
display-height denominator instead of source height produces a different UV
and is explicitly excluded.

## Recovered real-source corroboration

The [lossless fixtures and provenance](../../../src/testing/fixtures/held-furniture-renderer-proof/provenance.json)
contain the rejected private dining candidate and the old rejected cropped
comparison as unchanged PNG bytes plus exact RGBA data. The spec checks RGBA
SHA256 values before use. The original PNG hash is
b6e7400ca735094ac5836a55c5083c874bc10353cc79329127d74a58ef8a46d3;
the cropped PNG hash is
78613a5eefe7486424302b8d8cf7b0dc4066f20588aa51a48af3e4b36ebefab5.
All ten removed rows are alpha-zero; every remaining RGBA byte is identical.

On the untrimmed retained pixels, all four rotations reproduce the same
top-hole/back-panel versus top-only-inset ray result while preserving the
original cut 13.5, display height 19, standing height 5.5 and atlas bytes.

The earlier standalone screenshots did NOT isolate this cause: cropping also
changed inferred cut 13.5 to7 and standing height 5.5 to about5.2143.
The spec reproduces that confound, exact remaining 2D pixel-center mapping and the
unchanged projection audit's shallow finding at 12.214 < 16 display pixels.
The crop remains rejected; no audit assertion was relaxed.

The live dining table remains Dining_Table_Front.None, a card with rotations=1
and no boxTop. The diagnostic box is a synthetic lookup, not an assertion that
the live row is already a box. The cream runner is still missing from this
candidate, so this proof does not qualify it for adoption.

## Validation boundary

The source-path/causal spec passes seven cases, including all four rotations and
both DataTexture orientations. Focused renderer-folder tests, app/spec types
and changed-file lint results are recorded with the checked source receipt.
No game-wide build/full-suite/browser cycle is warranted for this test and
fixture preparation while the separate canonical native-home blocker remains.
Those gates stay enabled for the final compatible batch.

The next generic correction must test the actual production resolver and
loaded-mesh opt-in path, preserve every legacy default and activate no registry
row. Its source lease is #2469; this test-only adapter is not its implementation.

Real-house acceptance remains absent. A later frozen combined tree needs actual
accepted artwork, unchanged original 2D appearance, all allowed placement rotations,
Stage/Plan center and both peeks, walk/editor/ghost, contact/lighting/alpha/picking/
see-through and resource-lifecycle evidence. Existing rejected captures and
standalone crops cannot substitute for those checks. Raised lamps/trophies need
the separate genuinely authored base/attachment or turnaround contract (#2468).
