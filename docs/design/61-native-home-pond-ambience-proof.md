# Native home pond masks: Peanut Swamp and Turtleshell Pond

Companion to [61 — Zone ambience implementation contract](61-zone-ambience.md)
and [61 — Zone ambience proof](61-zone-ambience-proof.md). Ticket 2350 adds
conservative still-water interiors to the two remaining native water homes.
It uses the existing native paintings, sidecar parser, resource budget, frame
baker, lighting and visit-owned renderer. No map, collider, house footprint,
source PNG, manifest or registry changes are involved.

> **Local browser acceptance: passed, 2026-10-15.** Both real home cases pass
> motion, day/night, reduced-motion and retirement checks; all four actual
> day/night captures were reviewed. This does not claim deployment or shared
> home-contract readiness.

## 1. Native inputs

| Painting | Native dimensions | Untouched PNG SHA-256 | Water textures | Native selected pixels | Water atlas bytes |
| --- | --- | --- | --- | --- | --- |
| Peanut Swamp | 528 × 336 | `93cf8932dad8aad28f7a5231cc3ebec8a0a4f64beee3ee171fddf23f4812e0c6` | 7 | 26,529 | 8,935,760 |
| Turtleshell Pond | 480 × 336 | `86ced91b86f4b46f0a7fdfd7aa22d08b12496c9884c40cd95e8f710a726b07c2` | 4 | 12,990 | 4,197,472 |

The source files are served from the CDN under `feature/zone/` (they left this
repository on 2026-11-25, epic 74). Their import provenance belongs to
`docs/reference/zone-paintings/`'s manifest and README. These sidecars introduce no replacement painting and no new artwork
license claim.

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
feature colors, are each wholly animated or wholly static. The northeast ring
(x 348–363, y 170–181) is whole inside `north-east-pond`. Eight components that
an earlier candidate split are excluded whole by bounded polygon cuts.

## 3. Still-water compositing

Main's still baker (f360c03f8) composites a translucent highlight over the
painting's own color, at the shared still alpha (`zoneAmbience.water.opacity`,
0.22). Still crests share world phase across regions. The opaque regional-mean
recolor that showed angular blocks in Turtle's first browser run no longer
exists.

These conservative masks leave painted water outside them. So a crest that
reaches a mask edge stops against static water of the same color. Measured on
the decoded paintings over all 16 phases, the largest composited difference
between 4-adjacent animated and static pixels of identical native color is:

| Zone | Shared still alpha only | With sidecar still `opacity` |
| --- | --- | --- |
| Peanut Swamp | 54.2 RGB levels (dark water lifts further) | At most 8 RGB levels at `opacity: 0.14` |
| Turtleshell Pond | 34.9 RGB levels | 7.5 RGB levels at `opacity: 0.22` |

Both ponds opt into optional still-region `opacity`. It is finite in [0, 1]
and multiplies the completed surface alpha after foam. When absent (or 1),
every byte of the shared shimmer is unchanged. The parser rejects malformed
values, and rejects `opacity` on flowing or falling water. Turtle's 7.5 matches
the 7 that the reviewed private run accepted.

The first canonical Peanut captures showed conspicuous bright bands and hard
mask endings. Its authored opacity is now 0.14, with all seven masks, native
pixels and protected features unchanged. The native-frame regression now
bounds **every** pixel's highlight lift to eight RGB levels, so a seam against
identical static water cannot exceed that bound; it also requires lift above
one, retaining visible motion. Peanut failed this bound at 56 before the data
change. These CPU checks supplement the final real day/night captures, which
were reviewed and accepted after the correction.

## 4. Verification

The [native unit spec](../../src/app/features/town/scenes/zone/native-home-pond-ambience.spec.ts)
checks:

- source hashes and dimensions;
- parser refusal on wrong dimensions or slug;
- still-only semantics and Turtle-only opacity;
- that no destination pixel is non-native water or protected artwork, and that
  no pixel has two owners;
- the whole northeast ring and component ownership;
- transparent holes, changing baked frames, atlas limits and biome headroom;
- that every composited pixel only lifts its native color, within the
  translucent bound. This fails on the old opaque baker, with 632,983 Peanut
  and 538,129 Turtle violations.

It also mounts the real `WaterRenderer` on the native readback. That checks
identity placement on native bounds, live motion, reduced-motion freeze and
resume, suspension, idempotent release, and a held readback across shutdown.
The parser and baker cases for `opacity` live in `zone-ambience-contract.spec.ts`
and `water-frame.spec.ts`.

The [browser cases](../../e2e/tests/native-home-pond-ambience.spec.ts) use the
shared worker page and the real ZoneScene entry (`enterZone`, observed through
`zoneAmbience`), plus the generic `sceneSprites`, `phaserLoop`, `cameraEffects`
and `zoneWaterTexturesLive` hooks. Since 2026-11-05 a base stands only on the
seven camps, so the ponds are proved on the Friend Areas, where the zones are
still walked; until then these cases entered them as base grounds. Each case
requires:

- one visible, unscaled water sprite per region, on its native bounds over the painting;
- live atlases before leaving;
- frames advancing on the real loop;
- canvas luminance repainting from noon to midnight (the method
  `base-camp-grounds.spec.ts` uses), with the shimmer still moving at night;
- frame zero held across later loop frames under reduced motion, then resumed;
- no water sprite and no live atlas after walking the east road home.

The attachments are `<slug>-day`, `<slug>-night` and their `-facts` JSON.

**Native home integration.** `litPlotDescriptor` now supplies the real native
zone's slug, sidecar URL and biome to the existing `DistrictScene` ambience
mount. It preserves map/cache/lighting identity and leaves the seven legacy
camps unchanged. The shared district still owns loading, lighting, reduced
motion, abort and retirement; there is no second home renderer or test hook.
The descriptor regression failed before this bridge existed. The browser
cases first proved both sidecars mount on PlotScene; with base grounds limited
to the camps (2026-11-05) they prove it on ZoneScene.

Local acceptance passed both pond cases with one worker and zero retries.
All four final day/night PNGs were reviewed: Peanut's strong bands are reduced
and Turtle's reflection features, island, bridge and house remain intact.
The initial combined browser run passed 21 cases but timed out on two tutorial
cases; their test helper now uses the product's first-Enter typewriter
completion before acknowledging the same owned line. Only those two cases
were rerun and passed, without changing their assertions or 90-second cap.
Only the changed pond JSON was copied into the existing verified local build
for the final two pond cases; served bytes were hash-checked against source.
No unchanged JavaScript was rebuilt for that authored-data correction.

A CDN skip remains incomplete acceptance. No CDN upload, new paid art or
production deployment occurred. The shared native home-wire contract remains
a separate release dependency; local validation used its recorded candidate.

## Open items

- none (nothing left undone: both sidecars passed local acceptance on
  2026-10-15 and ship in `public/zone-ambience/`, with their night moods and
  lamps since 2026-11-22 (doc 61's "The water Friend Areas at night"); the
  native home-wire dependency §4 names stopped applying when bases were
  limited to the seven camps on 2026-11-05)
