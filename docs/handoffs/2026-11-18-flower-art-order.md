# Flower art order: twelve new breeds, the 2D stage strips, and every 3D model

Owner request, 2026-11-18: "We need a dozen more breeds of flowers. They also
need to have 3D models." The operator makes the art. This file is the order:
what to draw, at what size, under which name, and how the code will use it.
The rules side is in doc 31 §2.4 and `docs/handoffs/2026-11-18-flower-growing-v2.md`.

Nothing here is wired yet. A new breed goes live as ONE row in
`src/app/shared/config/flower-species.config.ts` plus its content (furniture
rows, English name, model slots). `flower-species.config.spec.ts` fails until
all of it exists.

## 1. Twelve new breeds

### How to read a genotype table

Three loci, each 0, 1 or 2 dominant alleles: **r** red, **y** yellow, **w**
the white suppressor (`flower-genetics.ts`). Every table follows the same
three rules the five shipped species follow:

- **w = 0 is white**, whatever r and y say.
- For **w = 1 or w = 2**, the colour is the grid below (rows r = 0, 1, 2;
  columns y = 0, 1, 2).
- **`222` is the hybrid slot.** The grid's bottom-right cell is what `221`
  and `122`-style genotypes wear; only `222` itself wears the hybrid.

At most four colours a species (white included), and the hybrid only at
`222`. Both are spec rules today (`flower-genetics.spec.ts`,
`flower-species.config.spec.ts`).

Two new colours are needed: **pink** (proposed tint `0xf09ac0`) and **green**
(`0x6fbf5a`). Each is one row in `FLOWER_COLOUR_TINT` plus
`story.home.garden.colour.<colour>` in en.json.

### The breeds

Silhouettes are for a plant drawn in a 32×32 frame at 16 to 24 px. Each one
must read as itself from its outline alone, in one colour, because petals
are tinted (section 2).

| # | id | Silhouette at 16–24 px | Why it is in a Mystery Dungeon world |
|---|---|---|---|
| 1 | `rose` | One cupped head on a tall, thorny stem, two leaves | Roselia and Roserade; the classic gift flower |
| 2 | `sunflower` | The tallest plant: a big flat disc on one thick stalk | Sunkern and Sunflora; the sun-facing flower of the guild's fields |
| 3 | `cosmos` | Three thin stems, eight-petal flat stars, feathery leaves | Meadow dungeons; it springs up wherever explorers rest |
| 4 | `hyacinth` | A short, dense cone of bells on a fat stalk | Grows from a bulb fished out of the pond |
| 5 | `mum` | A round pompom, many short petals, low bush | Autumn festivals in town; the Elder's flower |
| 6 | `windflower` | Two wide cups on wiry stems that lean one way | Sky and wind dungeons; Whimsicott carry its seeds |
| 7 | `lavender` | Many thin upright spikes, no single head | Calming scent; the café uses it |
| 8 | `bellflower` | One arched stem with three hanging bells | Chimecho; the bells ring in the wind |
| 9 | `orchid` | One stem, a wide winged bloom with a lip | Jungle dungeons; Tropius and Comfey |
| 10 | `poppy` | A loose papery cup on a bare, bent stem | Field dungeons; a quiet nod to Sleep Powder |
| 11 | `lotus` | A flat pad on water with one cup bloom on it | Pond tiles; Lotad and Lombre |
| 12 | `gracidea` | Low tuft, two small bow-shaped blooms | Shaymin's gratitude flower; the special one |

### Colours and genotype tables

Grid rows are r = 0, 1, 2; each row lists y = 0 / y = 1 / y = 2 (for w ≥ 1).

| id | Colours (Ledger order) | Hybrid (`222`) | r = 0 | r = 1 | r = 2 |
|---|---|---|---|---|---|
| `rose` | white, pink, red, blue | blue | white / white / pink | pink / pink / red | red / red / red |
| `sunflower` | white, yellow, orange, red | red | white / yellow / yellow | orange / orange / yellow | orange / orange / orange |
| `cosmos` | white, pink, red, black | black | white / white / white | red / pink / pink | red / red / red |
| `hyacinth` | white, blue, pink, purple | purple | white / blue / blue | pink / pink / blue | pink / pink / blue |
| `mum` | white, yellow, red, green | green | white / yellow / yellow | red / red / yellow | red / red / red |
| `windflower` | white, blue, red, purple | purple | white / blue / blue | red / red / blue | red / red / red |
| `lavender` | white, pink, purple, blue | blue | white / purple / purple | pink / purple / purple | pink / pink / purple |
| `bellflower` | white, blue, purple, gold | gold | white / blue / blue | purple / blue / blue | purple / purple / purple |
| `orchid` | white, pink, purple, black | black | white / white / pink | pink / pink / purple | purple / purple / purple |
| `poppy` | white, red, orange, blue | blue | white / orange / orange | red / orange / orange | red / red / red |
| `lotus` | white, yellow, pink, gold | gold | white / yellow / yellow | pink / pink / yellow | pink / pink / pink |
| `gracidea` | white, pink, red | none (like hibiscus) | white / white / pink | pink / pink / pink | red / red / pink |

Shop seed stock follows the shipped pattern: two shop beds per species carry
`011` and `101` (opposite heterozygotes), a single-bed species carries `111`,
and the Wild row carries `222`. Every table above passes the spec's rules for
that stock (checked 2026-11-18: at most four colours, the hybrid at `222`
alone, no shop bed at `..0` or on the hybrid). One note: `011` shows WHITE on
rose, cosmos, orchid and gracidea (yellow alone does not colour them). Give
rose, orchid and gracidea `021` and `101` as their two shop beds, and cosmos
(whose r = 0 row is all white) `111` and `101`, so every shop bed reads as
coloured on the shelf.

### First seed, and what is unusual

`firstSeed` kinds are typed in `flower-species.config.ts` (`FlowerFirstSeed`).
Only `shop` is wired today; each other kind names the system that hands the
seed out (the wiring ticket for that system).

| id | First seed (`firstSeed`) | Unusual |
|---|---|---|
| `rose` | `shop` (the Wares shelf) | None. It is the plain, popular one. |
| `sunflower` | `resident: 'grass'` (a Grass-type resident's gift, Sunkern line first) | Tallest bed: casts a shadow, so nothing breeds into the cell north of it. |
| `cosmos` | `dungeon: 'meadow'` (a haul seed) | Clones twice as readily (`flowerCloneChance` × 2): it spreads. |
| `hyacinth` | `fishing` (a bulb on the line at the pond) | Fragrant: counts as one Bug helper for the flowers touching it. |
| `mum` | `story: 2` (the Elder hands one over) | Grows in winter (ignores winter's breed penalty). |
| `windflower` | `dungeon: 'sky'` | Its seeds drift: a bred seed may land two cells away, not one. |
| `lavender` | `shop` | No weeds sprout beside it. |
| `bellflower` | `resident: 'chimecho'` | A wild Chimecho visits the camp on a day it blooms (cosmetic). |
| `orchid` | `dungeon: 'jungle'` | Indoor flower: outdoors in summer it wilts one day sooner. |
| `poppy` | `dungeon: 'grass'` | Closes on a rainy day (draws as bud, still drinks). |
| `lotus` | `fishing` | Grows only on pond (water) cells and always drinks there; never wilts. |
| `gracidea` | `story: 3` (Shaymin's thanks) | Never crosses, only clones; a clone needs a friend's water that day (the visitor mark). Its radiant form comes only from a friend watering it with the Gold Can. |

The dungeon theme names are `ThemeTag` values (`dungeon-registry.ts`). Each "unusual" line is a rule for the
garden lib, behind a field on the row (for example `habit: { water: true }`
for the lotus), added with its species.

## 2. 2D: the stage strips

### The current art, and the style reference

The ten shipped beds are PMDO object strips, `objects/Flowers_Town_1.Flip` …
`objects/Flowers_Tropical_5.Flip`: horizontal strips of **32×32 frames**
holding a clump about **16 px** across, 4 or 10 frames of sway
(`animated-objects.config.ts`). **Style reference: `objects/Flowers_Town_3.Flip`**
(the tulip, a 1×1 bed): its outline weight, palette and light direction are
what a new strip should match. Today every stage is that bloom strip scaled
down (`FLOWER_STAGE_DRAW`) and every colour is a whole-sprite tint
(`FLOWER_COLOUR_TINT`), which tints the stems too.

### The new strips (two per species)

Each species ships **two** strips with the same frame layout:

| Strip | File | CDN key | What it holds |
|---|---|---|---|
| Base | `Flower_<Species>_Base.None.png` | `objects/Flower_<Species>_Base.None` | Soil, stem, leaves and the 1 px grey-purple outline, in full colour. Never tinted. |
| Petals | `Flower_<Species>_Petals.None.png` | `objects/Flower_<Species>_Petals.None` | Only the petals, in a WHITE ramp (3 to 4 values from `#ffffff` to a light grey), on transparency. Tinted in code. |

`<Species>` is the id with a capital first letter (`Flower_Rose_Base.None`).
The spec holds this shape (`stageStrip` in `flower-species.config.spec.ts`).

- **Frame size**: 32×32 px, plant drawn inside 16 to 24 px of it,
  bottom-centred with its feet on row 28 (PMDO pads object frames, and the
  renderer anchors the bed's bottom edge).
- **Frame order** (`FLOWER_STRIP_FRAMES`): frame 0 `seed`, 1 `sprout`,
  2 `bud`, 3 `bloom`, 4 `wilted`. One frame each: 160×32 px a strip.
- **Seed**: a soil mound with one visible seed. **Sprout**: two leaves.
  **Bud**: the full stem with a closed head (petals strip: a small closed
  tip). **Bloom**: the full plant. **Wilted**: the bloom drooping, petals
  fewer. The code still greys the wilt (`FlowerLook.tint`), so draw its
  petals white like the rest.
- **No sway frames.** The sway is code (`BALANCE` ambient `flower` motion);
  `.None` because the plant is not mirrored per frame.
- Palette: the PMDO Object palette (doc 31 §3), light from the top-left, no
  baked ground shadow (the renderer adds one).
- The base frames 0 and 1 (seed mound and sprout) may be the SAME art for
  every species. If so, ship them once as `Flower_Shared_Base.None` frames 0
  and 1 and say so; the row then points at the shared strip for those two
  stages.

**For the five shipped species** the same two strips are wanted
(`Flower_Daisy_*`, `Flower_Tulip_*`, `Flower_Pansy_*`, `Flower_Hibiscus_*`,
`Flower_Lily_*`), redrawn from their current beds, so their stems stop being
tinted. Until they land, the shipped beds keep drawing as today.

**Order of work**: rose, sunflower, lotus and gracidea first (the most
distinct silhouettes and the special one), then the rest.

## 3. 3D: model slots

Models cost credits, so the list is kept short. Today there are 25 flower
slots (`flower_<species>_<stage>` for 5 species × 5 stages, all
`placeholder` in `model-registry.ts`). At 17 species that pattern would be
85 models. The proposal is **19 models**:

| Slot | Count | Shared? | How the other stages are made |
|---|---|---|---|
| `flower_seed` | 1 | All species | A soil mound with a seed. |
| `flower_sprout` | 1 | All species | Two leaves on a short stem. |
| `flower_<species>_bloom` | 17 | One per species | The full plant. |
| bud | 0 | Uses the bloom | Code scales the `head` node to 0.4 and closes it (petals scaled toward the head's pivot). |
| wilted | 0 | Uses the bloom | Code rotates the `head` node 35° forward and down about its pivot, and greys the petal tint (the 2D `FlowerLook.tint` already is). |

So: **2 shared + 17 blooms**. For the five shipped species that is
`flower_seed`, `flower_sprout` and `flower_{daisy,tulip,pansy,hibiscus,lily}_bloom`;
their 20 other slots retire.

### What every bloom model must have

- **Named meshes** (the code finds them by name, case-sensitive):
  - `petals`: every petal, one mesh, material base colour WHITE (or a
    white-to-light-grey texture). Code multiplies it by the colour's tint,
    exactly as the 2D petals strip. Nothing else may be in this mesh.
  - `stem` and `leaves`: full colour, never tinted.
  - A node `head` holding `petals` (and the flower centre if it has one),
    its pivot at the base of the flower head. Bud and wilted pose this node.
  - The lotus: a `pad` mesh for the water pad, untinted.
- **Size**: author ONE plant, centred on the origin, standing in a box about
  1.0 × 1.0 units across and 0.8 to 1.6 tall (sunflower the tallest, lotus
  and gracidea the lowest). The registry row's `scale` takes it to camp
  units: one plant is 0.5 world units across, one cell (`CAMP_3D.worldPerPx`
  is 0.5 per 16 px cell), so `scale: 0.5`. A 2×2 bed draws four plants, one
  per cell (renderer change listed in the v2 handoff), so one model fits
  every bed size.
- **Pivot**: the base of the stem at the origin, y = 0 on the ground, so
  `yOffset` is 0.
- **Facing**: front toward +Z (doc 67 §3.3: "a file's front faces +Z, where
  the camp's camera looks from"). A flower with a face (sunflower, poppy)
  turns its face to +Z.
- **Triangles** (doc 67 §9, `pnpm run models:tiers derive <master.glb> <id>
  --small`): flowers are small props drawn by the hundred (658 flower
  instances cost about 4 fps alone), so cut with `--small`: about 13.5k /
  4.5k / 1.2k triangles for `high` / `desktop` / `phone`. Aim for the master
  near 13k. Textures 512 px are plenty; `--small` keeps the tiers' sizes.
- **Smooth shading** (owner, 2026-11-02): models render smooth with linear
  filtering. No pixel-art textures on models.
- **Shipping**: one registry row each (`status: 'shipped'`, `scale`,
  `yOffset`, `tiered: true`) and a `kind: "model"` credit row in
  `public/asset-attribution/manual.json` (doc 67 §7). The spec refuses a
  shipped row with no credit.

### The seed mound and sprout

- `flower_seed`: a low soil mound, about 0.6 units across and 0.15 tall, one
  seed visible on top. Untinted (no `petals` mesh).
- `flower_sprout`: two leaves on a stem about 0.35 tall, on a smaller mound.
  Untinted.

### Order of work

`flower_seed` and `flower_sprout` first (they make every garden read in 3D
at once), then the five shipped blooms, then the twelve new ones in the 2D
order above.
