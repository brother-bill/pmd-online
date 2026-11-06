# Cultivator Psyduck: accessory handoff (#2010)

The plain Psyduck dialogue and three-stage group use existing townsfolk sprites.
The detective hat and wine glass have not been generated, published or drawn.

The current accessory system supports a head-anchored hat and a necklace. It
has no hand anchor for a held wine glass (`docs/pokemon-accessories.md`, marker
contract). Townsfolk construction does not supply wardrobe accessories. Do not
pretend an existing straw hat or necklace delivers the requested pair.

The bounded operator fallback is a one-direction custom Psyduck Idle sheet,
facing left, holding a wine glass and wearing a detective hat. Match the actual
SpriteCollab Psyduck Idle canvas and frame count below, retain the baseline and
native pixel grid: the verified Idle has 24×40 px frames, four frames with
16/20/16/20 tick durations. A left-facing strip is 96×40 px; source baseline/
anchor and shadow need checking against the real atlas before art acceptance.
Preserve the plain sprite until the custom art passes
2D/native/lighting review. Any later sprite override integration needs its own
exact source/art lane; do not generate, upload or spend tokens from this task.

Source evidence (read-only 2026-10-14):
`https://assets.tahatime.com/sprites/0054/manifest.json` includes normal `0000` and
named Shiny `0000/0001` with Idle/Walk. Select the named normal-family shiny coat;
Cutscene `0001` is separately flagged shiny and is not this student's coat.
The current townsfolk host requests only `HUB_STATION_ANIMATIONS = ['Idle']`;
any future custom Idle-only override must prove its normal direction/fallback
behavior through that host, not silently promise an unsupported manifest.
The stage-three student therefore uses explicit `0000/0001`, never a guessed URL.
The original source attribution remains SpriteCollab; no new contributor or
license is asserted for unproduced custom art.

The teacher is on the fence-side verge of the south-west corner at (424, 536);
students occupy (448, 528), (352, 552), and (376, 552). The real maximal-stage reach flood
keeps every row offered from at least 40 standable positions and preserves
every counter's original best prompt spot and at least 70% of its ground.
The three students face the teacher; the farthest is about 74 native pixels
away. The attempted tighter cluster placed the teacher within 11 pixels of existing
Shroomish. This revised layout passes the unchanged reach thresholds and
keeps all townsfolk at least 24 pixels apart. Initial visit:
one teacher. After `act1.guild-induction`: two plain students. After
`act1.complete`: the same students and one blue student, with outward-looking
teaching lines. All appearance gates use the existing townsfolk matcher and
apply on scene entry, as existing townsfolk sprite changes do.
