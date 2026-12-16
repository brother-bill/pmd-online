# Story sets: the hideout and the Temporal Tower summit (2026-12-15)

Two walkable sets for the Act 3 beats that are told over a still painting
because no map exists for them (doc 70 §14.1):

| Set | Beats | Told over today | CDN key | Map |
|---|---|---|---|---|
| Team Rascal's stash behind the old mill, by day (§6 A3-3b) | A3-3b, A3-4a | `hideout` | `feature/set/hideout.png` | `public/maps/set-hideout.json` |
| The top of Temporal Tower at dusk | A3-2a | `door-of-dusk` | `feature/set/temporal-summit.png` | `public/maps/set-temporal-summit.json` |

**Status: staged; both sets load.** The paintings are here for review and
for the operator's upload (below).

- **The hideout is walked** since 2026-12-15: `HideoutSetScene`
  (`features/town/scenes/region/`, a story set in `region/story-sets.ts`, a
  region scene with no region behind it, so the gate never offers it) tells
  A3-3b and A3-4a when the square hands them over
  (`hideout-set-cutscenes.ts`, the R85 hand-off). Its painting is on
  `PENDING_UPLOAD` (`scripts/assets/asset-refs.ts`) until it answers, and
  until then the square tells both over the `hideout` painting, as before:
  the hand-off waits for the set's own painting and does not happen without
  it.
- **A3-2a is told on the summit** since 2026-12-16 (`TemporalSummitScene`,
  `region/summit-set-cutscene.ts`), and falls back to its `door-of-dusk`
  painting on the square while `feature/set/temporal-summit.png` does not
  load.

- [`staging/feature/set/`](staging/feature/set/) holds the two paintings,
  byte for byte as PixelLab returned them and as the CDN is to serve them.
- [`upload-allowlist.json`](upload-allowlist.json) has one row per painting:
  CDN key, bytes, sha256 and native size.
- [`masks/`](masks/) holds the hand-drawn collision masks (white is floor).
  They are kept OUT of `staging/` on purpose: `cdn.plan` lists every file
  under the staged directory, and a mask is not an asset.

## The paintings

Made with PixelLab's `create_image_pro` at 688×384, the size and 3/4
top-down view of the region maps (`feature/region/*.png`, doc 68 §3.2), on
plan generations only: six candidates at 25 generations each, 150 in all,
no credits. Each was given a region painting as its style image
(`feature/region/harrowfield.png` for the hideout's timber, `observatory.png`
for the summit's stone) and asked for no characters and no text.

| Set | Picked | Why | Passed over |
|---|---|---|---|
| Hideout | job `189e8e51` (style: outline, detail, shading) | Shelves floor to ceiling along the whole back wall, every keepsake tagged; the door in the front wall; the round cushion with the bell on it at the right; a clear plank floor and rug in the middle | `0663e4f9`: as good a room, but a grinding machine and barrels crowd the floor |
| Summit | job `d19168ec` (style: all four) | A round stone top with a clock face inlaid in the middle, which is where the door of dusk stands; bronze gears and broken arches on the rim; violet clouds lit orange below | `33f6bfc0` (bells on the floor, read as the Partner's bell), `f3714324` (no clock, nothing temporal), `8e75523e` (good, but a smaller floor) |

The hideout prompt, abridged: "a cozy cluttered thieves' stash inside the
storeroom of an old wooden mill, by day … tall wooden shelves from floor to
ceiling run along the whole back wall, crammed with stolen keepsakes … each
with a little paper tag … a plain wooden door in the middle of the bottom
wall … a round red cushion … with a small brass bell resting on it". The
summit's: "the round flat top of Temporal Tower, an ancient stone clock tower
high above the clouds, at dusk … in its center a large faint clock-face
circle is inlaid in the floor … left empty and clear … old bronze gears …
ruined stone columns and broken low walls ring the edge … a stone stair
arrives at the bottom center edge".

## Collision and points

Each map is `pnpm run author:zone-collision` over its mask; the Stations and
Exits layers are hand-placed after. A re-run keeps them and rebuilds only the
obstacles.

```bash
for s in hideout temporal-summit; do
  pnpm run author:zone-collision set-$s \
    --painting docs/reference/story-sets/staging/feature/set/$s.png \
    --mask docs/reference/story-sets/masks/$s.mask.png \
    --image feature/set/$s.png --output public/maps/set-$s.json
done
```

The masks are rectangles (and the summit's floor an ellipse) drawn over the
painting on a 16px grid: the hideout's floor between the shelves and the
front wall, less the crate and sack stacks on both sides, the cushion and the
door; the summit's floor inside the parapet, less every column's foot, the
two arches and the seven gears, plus the stair down the front.

| Map | Point | What stands there |
|---|---|---|
| `set-hideout` | `spawn` | Just inside the door, coming in |
| | `door` | The door from inside, where Magnemite is heard (A3-3b) |
| | `label-latias` | The left shelf's jars: the Soul Dew's label |
| | `label-canal` | The middle shelf's red box: the music box's label |
| | `label-whiscash` | The right shelf's shells: Whiscash's label |
| | `cushion` | Beside the Partner's cushion and the bell |
| | `nib-perch` | ON the top shelf, not the floor: where Nib sits in A3-4a |
| `set-temporal-summit` | `spawn` | The top of the stair |
| | `door` | The middle of the clock face: the door of dusk |
| | `dialga`, `palkia` | Either side of the door, on the clock's rim |
| | `hero`, `partner` | The pair, south of the door, facing it |

Each map has one exit: `mill` (the hideout's door, walked into going south)
and `stairs` (the summit's stair, south). Both maps are kind `other` in
`MAP_KINDS`.

## Checks

| Check | Holds | Runs |
|---|---|---|
| `shared/config/maps/story-set-maps.spec.ts` | each map draws its allowlisted key at the painting's size, the staged PNG matches its row's sha256, every point but `nib-perch` is floor the walker reaches from `spawn` (`station-reach.ts`, the walker's own body), and each exit is reached by walking into it | the unit suite |
| `shared/config/maps/map-kinds.spec.ts` | both maps have a kind | the unit suite |
| `features/town/scenes/region/hideout-set-cutscenes.spec.ts` | A3-3b's and A3-4a's every mark and walk on the hideout's floor (Nib, Magnemite and the buyer's shadow float), and what each scene does on cue | the unit suite |

## Publishing (the operator's)

The keys are NOT in `scripts/assets/cdn-keys.json` yet. That list holds only
keys that answered 200 to a HEAD and that the client names
(`scripts/assets/asset-refs.ts`), and `asset-refs.spec.ts` fails on a listed
key nothing references. The hideout's key, which the client names now, is on
`PENDING_UPLOAD` in the meantime; once the upload is done it comes off that
list and goes on this one (`pnpm run audit:asset-refs -- --write`). The
summit's goes in when the scene that loads it lands.

On the operator's host, from the checkout holding this folder:

```bash
mkdir -p ~/pokemon-assets/pipeline/staging/feature
cp -a docs/reference/story-sets/staging/feature/set ~/pokemon-assets/pipeline/staging/feature/
fleet run cdn.plan --param dir=feature/set
```

If the plan lists both as new, its upload command is:

```bash
fleet run cdn.upload --machine temple-of-taha-wsl --param dir=feature/set --param 'objects=new feature/set/hideout.png 132052B image/png; new feature/set/temporal-summit.png 102875B image/png'
```

Queue the command the plan prints if it differs. After the upload, check
each key's sha256 against `upload-allowlist.json`.
