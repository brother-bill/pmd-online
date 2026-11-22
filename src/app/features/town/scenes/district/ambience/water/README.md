# Painted-zone water

`WaterRenderer(scene, spec, dependencies, options)` implements the isolated
`ZoneAmbienceRenderer` contract. Give all ambience adapters in a visit the same
`ZoneAmbienceBudget` instance. The caller supplies the painting texture key and
its already-read `PixelBuffer`, or an optional asynchronous pixel reader. The
renderer validates dimensions and the sidecar before allocating overlays.

Authored polygons and holes define pixel-center masks. Falling regions win over
flowing regions, which win over still regions; later regions of the same kind
win. Hole pixels can expose lower-precedence water. Color-mask and HSL helpers
are re-exported for authoring, but do not filter runtime water. Shore foam lies
inside the union's boundary and includes hole boundaries by default. An explicit
`excludeHoleFoam` region-id list suppresses those hole banks. Painting edges are
open outlets, so foam never follows the canvas boundary.

Each nonempty region becomes a cropped transparent sprite atlas with the existing
two-column gutters. Still crests use continuous world coordinates, so adjoining
authored regions share their phase without hard cell boundaries or independent
mean-color recoloring. Their native painting color is the base of a gentle
highlight at the existing water opacity; troughs preserve that color and peaks
retain the painting beneath the translucent overlay. The legacy square's
`waterShimmerFrame` remains unchanged. Flow crests travel with
the normalized authored vector; falling streaks travel downward, with height
attenuation and animated foam in the authored foot band. Foam and streaks are
baked into the registered water surface. Optional spray uses a tiny frame in the
same atlas and bounded actors without projected shadows. The painting is never
changed. Atlas/read/budget failures skip optional overlays and report diagnostics.

Scene update events advance visual time; callers should not also advance the
renderer from another update loop. Sleep/pause suspend it; wake/resume restore it.
Reduced motion is read live, freezes overlays at frame zero and hides spray.
There are no tweens, per-frame canvas uploads or gameplay RNG draws. Accumulated
elapsed time (including long frames) makes different delta partitions equivalent.
Lighting is read live and sprites use the supplied registration bridge. Without
that bridge, the current lighting tint is applied directly.

Atlases are shared only within a texture registry, keyed by painting object and
specification fingerprint. Each visit reserves its own share of the common
budget. Removing a water sprite releases its spray and lighting registrations;
the last atlas holder removes the texture. Destroy/shutdown/stale visits release
all resources and listeners. An asynchronous pixel reader cannot mount art after
its visit predicate becomes false. The adapter that captures that predicate must
invalidate it on scene restart as well as shutdown.

## Moonlight glints

Still and flowing regions also catch moonlight at night (`water-glints.ts`,
`BALANCE.zoneAmbience.water.glint`, doc 61 "Moonlight on the water"). The
spots are placed once per mount from the region's own mask: hashed tries
whose whole plus lies on that mask and on painted pixels, spaced apart, at
most `maxGlints` a renderer. Each glint is two bars from Phaser's built-in
`__WHITE` texture (`WATER_GLINT_TEXTURE`), ADD-blended at
`DISTRICT_LIGHTING_DEPTHS.emissive` (`glintDepth` or the presentation's depth
override it). The sprites are made at the first frame with any emissive
strength and follow that strength, so by day the renderer's sprites, atlases,
bytes and particles are what they were before glints. Reduced motion holds
every glint steady at its own level. Light quality draws every `lightEvery`th
glint with fewer steps and shorter arms. Glints use no texture of their own;
each costs two particles of the visit budget. Removing a region's sprite
removes its glints.

This module does not mount water in the square or wire district scenes. The
existing `mountPaintedWater` path and atlas packing remain unchanged.
