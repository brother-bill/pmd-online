# Native home pond masks: Peanut Swamp and Turtleshell Pond

Companion to [61 — Zone ambience implementation contract](61-zone-ambience.md)
and [61 — Zone ambience proof](61-zone-ambience-proof.md). Ticket 2350 adds
conservative still-water interiors to the two remaining native water homes.
It uses the existing native paintings, sidecar parser, resource budget, frame
baker, lighting and visit-owned renderer. No map, collider, house footprint,
source PNG, manifest or registry changes are involved.

> **Browser status: PENDING, and blocked on canonical main.** Nothing on this
> page is visual acceptance. The browser cases need a PlotScene that mounts
> zone ambience for native homes (§4), and canonical main does not do that yet.

## 1. Native inputs

| Painting | Native dimensions | Untouched PNG SHA-256 | Water textures | Native selected pixels | Water atlas bytes |
| --- | --- | --- | --- | --- | --- |
| Peanut Swamp | 528 × 336 | `93cf8932dad8aad28f7a5231cc3ebec8a0a4f64beee3ee171fddf23f4812e0c6` | 7 | 26,529 | 8,935,760 |
| Turtleshell Pond | 480 × 336 | `86ced91b86f4b46f0a7fdfd7aa22d08b12496c9884c40cd95e8f710a726b07c2` | 4 | 12,990 | 4,197,472 |

The source files remain under `docs/reference/zone-paintings/staging/feature/zone/`.
Their import provenance belongs to that directory's existing manifest and
README. These sidecars introduce no replacement painting and no new artwork
licence claim.

## 2. What moves

Peanut's seven interiors are:

- the central pond's western and eastern reaches;
- the small northwest edge pool;
- the large west pool;
- the northeast edge pool;
- the east pool;
- the southern pool.

Turtle's four interiors cover the northwest, southwest, northeast and southeast
parts of the pond.

Every region is `kind: still`. There is no invented current, cascade,
shoreline foam or spray. `shoreFoam: false` keeps false foam off the
conservative interior edges. The `biome` field is omitted, so the
zone-selected biome keeps its live lighting and motion lifecycle. Peanut
leaves one of the eight shared texture slots for its firefly atlas.

The masks are conservative interiors. They do not claim to animate every
painted water pixel. Shore bands, water beside tightly grouped plants and
narrow gaps stay untouched. These stay static:

- **Peanut:** lily pads, islands, reeds, blue shrubs and the bottom-left creature.
- **Turtle:** the forest, the tree, the central island and building, the
  diagonal bridge, the landing and pier, and the turtle-shell objects.

The home's house ground lies outside the selected interiors on both maps.

Turtle's 42 connected reflection and highlight components, in its four painted
feature colours, are each wholly animated or wholly static. The northeast ring
(x 348–363, y 170–181) is whole inside `north-east-pond`. Eight components that
an earlier candidate split are excluded whole by bounded polygon cuts.

## 3. Still-water compositing

Main's still baker (f360c03f8) composites a translucent highlight over the
painting's own colour, at the shared still alpha (`zoneAmbience.water.opacity`,
0.22). Still crests share world phase across regions. The opaque regional-mean
recolour that showed angular blocks in Turtle's first browser run no longer
exists.

These conservative masks leave painted water outside them. So a crest that
reaches a mask edge stops against static water of the same colour. Measured on
the decoded paintings over all 16 phases, the largest composited difference
between 4-adjacent animated and static pixels of identical native colour is:

| Zone | Shared still alpha only | With sidecar still `opacity` |
| --- | --- | --- |
| Peanut Swamp | 54.2 RGB levels (dark water lifts further) | — (Peanut does not opt in) |
| Turtleshell Pond | 34.9 RGB levels | 7.5 RGB levels at `opacity: 0.22` |

Turtle therefore opts into the optional still-region `opacity`. It is finite in
[0, 1] and multiplies the completed surface alpha after foam. When absent (or
1), every byte of the shared shimmer is unchanged. The parser rejects
malformed values, and rejects `opacity` on flowing or falling water. Turtle's
7.5 matches the 7 that the reviewed private run accepted. Peanut's 54 is higher
than the 35 measured under the earlier opaque baker. The lane leaves Peanut
unchanged by design, so its edges need their own look in the browser
screenshots. These are CPU composites, not visual acceptance.

## 4. Verification

The [native unit spec](../../src/app/core/scenes/zone/native-home-pond-ambience.spec.ts)
checks:

- source hashes and dimensions;
- parser refusal on wrong dimensions or slug;
- still-only semantics and Turtle-only opacity;
- that no destination pixel is non-native water or protected artwork, and that
  no pixel has two owners;
- the whole northeast ring and component ownership;
- transparent holes, changing baked frames, atlas limits and biome headroom;
- that every composited pixel only lifts its native colour, within the
  translucent bound. This fails on the old opaque baker, with 632,983 Peanut
  and 538,129 Turtle violations.

It also mounts the real `WaterRenderer` on the native readback. That checks
identity placement on native bounds, live motion, reduced-motion freeze and
resume, suspension, idempotent release, and a held readback across shutdown.
The parser and baker cases for `opacity` live in `zone-ambience-contract.spec.ts`
and `water-frame.spec.ts`.

The [browser cases](../../e2e/tests/native-home-pond-ambience.spec.ts) use the
shared worker page, the home hooks and the real PlotScene entry, plus the
generic `sceneSprites`, `phaserLoop`, `cameraEffects` and
`zoneWaterTexturesLive` hooks. Each case requires:

- one visible, unscaled water sprite per region, on its native bounds over the painting;
- live atlases before leaving;
- frames advancing on the real loop;
- canvas luminance repainting from noon to midnight (the method
  `native-home-zones.spec.ts` uses), with the shimmer still moving at night;
- frame zero held across later loop frames under reduced motion, then resumed;
- no water sprite and no live atlas after walking the east road home.

The attachments are `<slug>-day`, `<slug>-night` and their `-facts` JSON.

**Dependency.** On canonical main, the `HOME_ZONES` descriptors in
`src/app/shared/config/terrain-registry.ts` carry no `ambience` options, so
PlotScene never mounts a sidecar. The native-home mount (operator commit
3ca98bddb: ``ambience: { slug: id, sidecarUrl: `zone-ambience/${id}.json`, biome: row }``)
has not landed. Until it does, both browser cases fail at "water mounted in
PlotScene". That is the honest result, not a flaky one. A CDN outage is an
explicit skip and proves nothing visual.

No browser execution, visual acceptance, CDN upload or deployment is claimed
here.
