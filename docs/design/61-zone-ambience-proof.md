# 61 — Zone ambience proof: Waterfall Lake and Rub-a-Dub River

Companion to [61 — Zone ambience implementation contract](61-zone-ambience.md).
This page records the two shipped water sidecars, the maps they are proved on,
the focused checks that hold them, and what the four day/night captures must
show before they count as release evidence.

> **Capture status: PENDING.** No deployment-CI run of
> `e2e/tests/zone-ambience-proof.spec.ts` has attached the four captures yet.
> Nothing on this page is visual proof until a CI run attaches them with a
> clean provenance record (§4). The automated job that authored this did not
> run Playwright.

## 1. Native inputs

Both sidecars are traced in the paintings' own pixels and preserve their
art and manifest keys. Neither image was edited, resized or re-exported.

| Zone | Painting | Native size | Manifest sha256 | Registry `sourceId` |
|---|---|---|---|---|
| Waterfall Lake | [`waterfall-lake.png`](https://assets.tahatime.com/feature/zone/waterfall-lake.png) | 456×312 | `222beb15…cb910cbb1` | `Bo2Rrca` |
| Rub-a-Dub River | [`rub-a-dub-river.png`](https://assets.tahatime.com/feature/zone/rub-a-dub-river.png) | 480×336 | `1b342c8f…cb8f6a0` | `q14gNas` |

The runtime loads the same art as `feature/zone/<slug>.png` from the CDN,
listed in the [Rescue Team manifest](../reference/zone-paintings/staging/feature/zone/manifest.json).
The paintings themselves are third-party art and are not in this repository
(epic 74); the specs read facts derived from them (`src/testing/zone-pixels/`).
The sidecars are `public/zone-ambience/waterfall-lake.json` and
`public/zone-ambience/rub-a-dub-river.json`.

## 2. Authored geometry

**Method.** Each painting's water was read from its exact palette: saturated
blue (`b ≥ 150`, `b − r ≥ 100`) or the near-white foam and sparkle family.
Enclosed dry specks under 120–160 px (sparkles, ripple arcs) count as water.
Islands, boulders, banks and the wheel are far larger. The water was then cut
by hand-placed, axis-aligned zones, one per region. Each zone was traced on
pixel edges and simplified **inward only** (water may be given up, land never
claimed), with vertices pinned on the cuts so neighboring regions share an
exact seam. Shore foam does not draw along a seam (`water-regions.ts`). The
strict parser accepted each region before it was kept. The color helper
(`proposeWater`, §"Color-mask proposal" in the contract) supplied the tracing
rules. Kinds, flow directions, speeds, fall heights, foot bands, spray and foam
are authored decisions, not detected.

**Budget.** One visit may hold 8 textures. Each region is one 16-frame atlas,
so its bounds must stay ≤ 254 px wide (strip ≤ 4096 px). Both paintings use
exactly 8 regions, and every region mounts with no budget issue. The unit spec
mounts the real `WaterRenderer` on the decoded art to prove it.

### Waterfall Lake — 8 regions, 325 vertices including foot bands, 14.6 MiB retained

| Region | Kind | Native bounds (x,y w×h) | Pixels | Vertices (outline + holes) | Motion | Foam / spray |
|---|---|---|---|---|---|---|
| `lake-northwest` | still | 40,58 152×46 | 4248 | 50 | still | shore foam |
| `lake-northeast` | still | 264,58 152×46 | 4235 | 54 | still | shore foam |
| `lake-centre` | still | 152,79 152×233 | 32365 | 8 + 21 | still | shore foam |
| `lake-west` | still | 0,104 152×96 | 12417 | 34 | still | shore foam |
| `lake-east` | still | 304,104 152×96 | 12409 | 33 | still | shore foam |
| `lake-southwest` | still | 0,200 152×112 | 5784 | 61 | still | shore foam |
| `lake-southeast` | still | 304,200 152×112 | 5780 | 56 | still | shore foam |
| `main-fall` | falling | 192,0 72×79 | 5688 | 4 | down, height 64; foot y 62–79 | spray |

The central falling face covers the painted column x 192–263 from the top
edge down through its white foam, and the foot band holds that foam. The
central island is `lake-centre`'s one hole (21 vertices). The boulders at the
fall's foot, the four tree clumps and the meadows are outside every outline.
The two south regions were simplified at 5 px, the others at 2 px. The few
tree-gap pockets and thin rock-shadow strips this gives up stay painted but
unanimated.

### Rub-a-Dub River — 8 regions, 295 vertices including foot bands, 16.2 MiB retained

| Region | Kind | Native bounds (x,y w×h) | Pixels | Vertices (outline + holes) | Motion | Foam / spray |
|---|---|---|---|---|---|---|
| `upper-west-reach` | flowing | 0,72 128×128 | 11037 | 27 | (−1, 0.1) at 10 px/s | shore foam |
| `central-bend` | flowing | 128,48 120×200 | 16846 | 42 | (−0.7, 1) at 12 px/s | shore foam |
| `island-reach` | flowing | 248,96 232×181 | 29094 | 59 + 46 | (−1, 0.35) at 10 px/s | shore foam |
| `outlet` | flowing | 0,200 248×136 | 15973 | 43 | (−1, 0.45) at 14 px/s | shore foam |
| `fall-west` | falling | 44,0 47×72 | 3348 | 14 | down, height 60; foot y 60–72 | spray |
| `fall-centre` | falling | 214,0 37×48 | 1776 | 4 | down, height 36; foot y 36–48 | — |
| `chute` | falling | 284,0 35×121 | 1205 | 40 | down, height 120; foot y 110–121 | — |
| `fall-east` | falling | 382,0 44×112 | 4928 | 4 | down, height 98; foot y 98–112 | spray |

The river is not one directional polygon. Four reaches carry four headings:
- The upper reach runs west under the west fall's pool.
- The bend turns south-west from the center fall's channel past the curved headland.
- The island reach comes in from the east edge around the island; the island is its 46-vertex hole.
- The outlet follows the long south-west bank off the painting.

The four visible upper cascades are separate falling regions, each starting
at the cliff top with its foam inside its foot band. The `chute` is the thin
two-step cascade between the small cliff blocks. Spray is on the two wide
falls only. Land, the island, its pine and the red water wheel own no pixel.
Shore foam is drawn inward on the water side only.

## 3. Maps and reachability

**Waterfall Lake** (`public/maps/zone-waterfall-lake.json`, new) follows the
zone-test-map conventions at native bounds:
- 57×39 tiles of 8 px, which is 456×312.
- A `Below Player` image layer naming the painting.
- `Stations` holds only `spawn` (72,49), on the top-left meadow.
- `Exits` holds only `square` (20,48 6×16), at the meadow's west end where it meets the woods.

The obstacles are 32 rects cut on a 4 px grid against the painting. Any cell
holding painted water is solid; otherwise a cell is standable at ≥30% meadow
or bank color. That keeps the walker on the meadow and bank and off the lake,
fall, cliffs, boulders and trees. From spawn, the zoom-4 camera frames the
fall, its foam and the near lake. The fixture
`src/testing/fixtures/zone-waterfall-lake-obstacles.json` was emitted by
`pnpm run emit:map-obstacles zone-waterfall-lake`. There is no NPC, quest,
presentation name or world-map change.

**Rub-a-Dub River** keeps the reviewed home map from PR #900 (aaa4b56d5). Its
Ground Surfaces, segmented raw-water masks, house/sign/pond/spawn stations,
`hub` exit, protected island and pine, and all-tier yards are unchanged. One
object was appended: `square`, on exactly the `hub` rect (288,280 8×32). The
mount resolves each descriptor exit by name, so before this ZoneScene's
`square` had no rect. Plot's terrain descriptor routes only `hub`, so Plot
ignores the new rect. The fixture was re-emitted with the real generator and
differs from the previous one only by that exit. The native-obstacle baseline
fixture (`zone-rub-a-dub-river-native-obstacles.json`) is untouched.

Reachability uses `station-reach.ts` with the current walker foot body, on the
roster's largest, smallest and widest frames:
- **Waterfall Lake:** spawn is standable, and the walker reaches `square` by
  holding left. No reachable body position overlaps a pixel any water region
  owns. Lake, fall and island probes are unstandable.
- **Rub-a-Dub River:** spawn reaches both `hub` (Plot) and `square` (ZoneScene)
  by holding right. All earlier prompt, porch and yard-tier allowances still hold.

## 4. What the captures must show

`e2e/tests/zone-ambience-proof.spec.ts` is one serial file on the shared
worker page (`{ game }`, no separate boot). It enters each zone with
`__pmdTestApi.enterZone` and reads the guarded, read-only
`__pmdTestApi.zoneAmbience()`. That hook returns copied display-list facts:
water layer names, atlas frame, native position and size, depth, tint, whether
each atlas is still registered, spray counts, the painting, and the composed
lighting frame. Per zone, the test:

1. Waits until the renderer is `ready`, every authored region is on the
   display list with a live atlas, and the painting is visible.
2. **Mask alignment.** Each layer's offset from the painting and its frame
   size equal that region's raster bounds. The bounds are computed from the
   *served* sidecar by the renderer's own `rasterWaterRegions`. Every layer
   draws above the painting.
3. **Live progression.** Every region leaves its first sampled frame on
   Phaser's real loop. Spray becomes visible.
4. **Day.** `window.__pmdLighting.setHour(12)`, then a poll until
   `nightStrength` is 0. Attaches **`<Zone> day`** and its facts JSON.
5. **Night.** `setHour(0)`, then a poll until `nightStrength` is 1 and the
   painting's applied tint differs from day. The water tints must differ too.
   Attaches **`<Zone> night`** and its facts JSON.
6. **Reduced motion.** Under emulated `prefers-reduced-motion: reduce`, every
   layer sits on frame `0` with no visible spray. This is re-checked 4, 8 and 12
   rendered frames later, then motion resumes.
7. **Return and re-entry.** Holds the exit key (left on the lake, right on the
   river) until the hub is current. The zone observation is then gone and every
   earlier water atlas is unregistered. On re-entry, fresh atlases mount at the
   same native positions.
8. `finally`: `__pmdLighting.clear()` and `reducedMotion: 'no-preference'`.

The four required captures are **Waterfall Lake day**, **Waterfall Lake
night**, **Rub-a-Dub River day** and **Rub-a-Dub River night**. Reviewers must
see:
- **Waterfall Lake:** the fall face shimmering downward with spray at its foam
  foot, the lake rippling at its shores, and the meadow, boulders and island
  edge unanimated.
- **Rub-a-Dub River:** the reaches around the island moving along their
  headings, the island and the bank dry, and the decks intact. From the spawn
  view the upper cascades are off-camera; their alignment is asserted in step 2.

At night the same frame must be graded dark, with no unlit water rectangle.

**Provenance.** Each test also attaches `<Zone> provenance`: the app's
`git rev-parse HEAD`, `HEAD^{tree}`, a `dirty` flag for tracked edits, and the
CI run's `GITHUB_SHA` and `GITHUB_RUN_ID`. The e2e build's `version.json` is
unstamped, which is why git is asked directly. Deployment CI
(the deploy's `e2e (pmd-online)` job) already uploads
`playwright-report-pmd-online` for every pmd-online run, attachments
included. A capture counts as release evidence only when that report holds all
four images, the run passed, and its provenance names the released commit and
tree with `dirty: false`. Missing CDN assets make the test skip, and a skip is
**not** a pass for visual proof.

## 5. Focused-check evidence (automated job, 2026-10-15)

| Check | Result |
|---|---|
| `pnpm run test:dir src/app/features/town/scenes/zone` | 7 files, 46 tests passed |
| `pnpm run test:dir` over `district/ambience`, `services/test-api`, `plot/home-zone-water-geometry.spec.ts`, `features/town/lib/zone`, `shared/config` | 81 files, 1491 tests passed |
| `pnpm run typecheck` (app + spec; needs `NODE_OPTIONS=--max-old-space-size=4096` on this box, default heap exits 134) | passed |
| `pnpm exec tsc --noEmit -p e2e/tsconfig.json` | passed |
| `pnpm run lint`, plus `eslint --no-cache` on every touched file | passed |
| `pnpm run test:dir scripts` | 9/10. `author-zone-collision.spec.ts` fails identically on clean `main` (strip-only `enum`, `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`); unrelated |
| Full unit suite, Angular build, Playwright | **not run in the worker** (left to the combined CI batch) |

`zone-water-real-zones.spec.ts` decodes both paintings and checks:
- **Painting and contract:** each painting's sha256 and dimensions; a strict
  parse that drops nothing; region kinds and ids.
- **Containment:** zero owned pixels with land coloring, fewer than 0.5% owned
  non-water pixels (filled sparkles), and over 97% of painted water owned.
- **Falls and River features:** fall foam inside foot bands; the island, wheel,
  pine, banks and boulders unowned; at least 3 flow headings with no reach over
  half the flowing water.
- **Budget, maps and routes:** a full renderer mount inside the visit budget,
  and the map, fixture, availability-gate and route checks above.

The water renderer's frame-zero fix (named `'0'` instead of Phaser's
`firstFrame`, which is `spray` in a falling atlas) is already on `main`
(f360c03f8). Its regression uses Phaser 4.2.1's real `Texture` class.

## Open items

- none (proposed as a fleet ticket by job 10667) Take the four captures
  (Waterfall Lake day and night, Rub-a-Dub River day and night) from a
  passing deploy-CI run of `e2e/tests/zone-ambience-proof.spec.ts`, review
  them against §4, record the run id and its clean provenance here, and lift
  the "Capture status: PENDING" banner.
