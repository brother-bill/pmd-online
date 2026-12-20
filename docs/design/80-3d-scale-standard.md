# 80. The 3D scale standard

Status: **live** (part of #4859, automated job 6893, 2026-11-24). The owner
said on 2026-11-24: "some fences are hugely tall compared to the pokemon
sprites, we need to make sure the size of all of our 3d objects are relative
to each other and scaled correctly/realistically."

This is one standard for every 3D model, in the camp and the room alike.
The numbers are in `src/app/features/home/config/model-scale.config.ts`.
The check is `src/app/features/home/lib/model-scale.spec.ts`. The
measurements are in
[`docs/implementation/3d-look/model-scale.md`](../implementation/3d-look/model-scale.md),
and the review sheets in the records (`records/review/3d-look/scale/`).

## 1. The ruler: the leader as both views draw it

Both 3D views draw a sprite at one texel to `HOME_3D.worldPerTexel`
(1/32 world unit, so a 16-texel cell is half a world unit). A Pikachu in the
yard and a Pikachu in the room are therefore the same height, and that
height is the ruler.

- **1 L** (one leader) is Pikachu's Idle facing down, from the top of its
  ears to its feet: 30 texels, so **0.9375 world units**.
  `sprite-pose-bodies.json` holds the 30, and the spec reads it.
- **World units per meter: 2.34.** Pikachu's Pokédex height is 0.4 m, so
  1 m is 2.34 world units.
  - This is a meter in the PMD world, where furniture is built for Pokémon.
    A table is a crate high because the Pokémon who eat at it are a Pikachu
    high.
  - A real 1 m fence would stand 2.5 L, two and a half times the leader.
    That is the "hugely tall" the owner saw. So the classes below are sized
    to the Pokémon, not to people.
- **The tall Pokémon is Dragonite**: 36 texels, 1.2 L. PMD draws a tall
  Pokémon only a little taller than a small one: a 2.2 m Dragonite is
  1.2 L. A doorway sized to clear it clears every sprite except the few
  serpents.

## 2. The classes

Each class has a target height and a band in L. A model's drawn height is
its box as its view stands it, from the ground to its highest point.

| class | target (L) | band (L) | target (world) | target (PMD m) |
|---|---|---|---|---|
| `fence` (a fence or a low wall) | 0.45 | 0.30–0.60 | 0.42 | 0.18 |
| `stool` (a seat with no back; a chair's seat is this high) | 0.40 | 0.23–0.45 | 0.38 | 0.16 |
| `seat` (a chair, a sofa, a bench, overall) | 0.55 | 0.23–0.68 | 0.52 | 0.22 |
| `table` (its top) | 0.45 | 0.18–0.45 | 0.42 | 0.18 |
| `counter` (a counter or a desk) | 0.53 | 0.18–0.53 | 0.50 | 0.21 |
| `surface` (a thing on a table) | 0.25 | 0.00–0.45 | 0.23 | 0.10 |
| `bed` | 0.65 | 0.30–1.40 | 0.61 | 0.26 |
| `piece` (any other piece of one or two cells) | 0.70 | 0.00–1.13 | 0.66 | 0.28 |
| `large` (four cells or more, no other class) | 1.20 | 0.10–2.00 | 1.13 | 0.48 |
| `lampPost` | 1.40 | 0.90–2.00 | 1.31 | 0.56 |
| `sign` (a signpost or a notice board) | 1.00 | 0.50–2.00 | 0.94 | 0.40 |
| `stall` | 1.60 | 1.00–2.00 | 1.50 | 0.64 |
| `tent` | 2.00 | 1.10–2.80 | 1.88 | 0.80 |
| `structure` (a house) | 3.00 | 2.20–3.40 | 2.81 | 1.20 |
| `tree` | 3.00 | 1.70–4.50 | 2.81 | 1.20 |
| `plant` (a bush, a fern, a clump) | 0.70 | 0.25–1.30 | 0.66 | 0.28 |
| `flower` (a flower or a crop at any stage) | 0.45 | 0.15–0.85 | 0.42 | 0.18 |
| `pickup` (wood, twigs, fiber) | 0.40 | 0.20–0.60 | 0.38 | 0.16 |
| `landform` (rocks, ledges, logs, arches, bridges) | 1.50 | 0.00–4.00 | 1.41 | 0.60 |

The doors and the eaves:

- **A door** must clear the tall Pokémon with room to spare: at least
  1.6 L, so 1.5 world units.
- **The eaves** stand over the door. That is why the `structure` band
  starts at 2.2 L.
- No model's box shows its door, so the sheet checks doors and eaves by
  eye. The bounds check only the overall height.

The furniture classes `stool`, `seat`, `table`, `counter`, `surface` and
`piece` are the fit audit's height bands
(`FURNITURE_3D_HEIGHTS.bands`, in table tops of 0.425 world units),
restated in L. The spec holds the two tables equal, so they cannot drift
apart.

- A table's own top caps its band (`furniture3dTopCells`).
- A model takes its class from its fit band unless
  `MODEL_SCALE_FURNITURE_CLASS` names one: a fence, a bed, a lamp post, a
  sign, a stall, a tent or a tree. A starter's tent (`tent_<starter>`) is
  a `tent`.
- Every landscape kind has its class in `MODEL_SCALE_SCENERY_CLASS`.

## 3. The rules

1. **One size in both views.**
   - The same piece stands the same size in the room and the yard. Both
     views stand a furniture model by one fit (`furniture3dFit`), from one
     fit row.
   - A model that keeps its own size keeps it in both views
     (`furniture3dOwnSize`: the fence, whose posts are tuned so a row of
     panels shares them).
   - The spec stands every outdoor piece a room may hold in both views'
     real stand code and compares the boxes.
2. **A fence is a run, never a scale.**
   - A landscape fence (`SCENERY_RUNS`, the rail fence) takes its piece's
     `scale` as its length only.
   - The run is laid as whole panels end to end, each at the fence class's
     target height (`sceneryPanels`). A long fence is more panels, not a
     taller fence.
3. **Fix by data, not by re-export.** An outlier comes in through its row:
   - in the room and the yard, the fit row (`scale`, `heightCells`,
     `stretch`);
   - in the camp, the registry's size or the scenery piece's own `scale`.
4. **An exception says what would bring the model in.** When no data fix
   can, without breaking something else, the row goes in
   `MODEL_SCALE_EXCEPTIONS`:
   - Breaking something else means standing past its footprint, or a trunk
     leaving its map box.
   - The exception names the cure: a footprint, or a re-export of a given
     shape.
   - An exception on a row that has come back into its band fails the spec
     as stale.
5. **A new model ships in scale.**
   - Measure it: `pnpm run measure:furniture-models -- --write` or
     `pnpm run measure:camp-models -- --write`.
   - Then run `pnpm run audit:model-scale -- --write`.
   - The spec fails a model that stands outside its class's band, and a
     shipped camp or room model with no measured box.

## 4. What changed with this standard

Fences first:

- **The Cliff's rail fences** stood 0.48 L to 1.80 L. Each piece's `scale`
  lengthened the fence and raised it alike, so the longest (`fence-lip-east`,
  scale 1.5) stood 1.69 world units, nearly twice the leader. Each piece is
  now a run of panels at 0.45 L (0.42 world units), as long as before.
- **The yard Fence Post** stood 0.37 L in the yard, at its own size, but
  only 0.22 L in the room, fitted to its cell. It now stands 0.37 L in both.

What is still out, with its cure, is in `MODEL_SCALE_EXCEPTIONS` and the
review's exceptions table:

- the yard Tent, 0.87 L (its 3 × 2 footprint);
- the Market Stall, 0.64 L (its 2 × 1 footprint);
- the Canyon's nine leafless trees, 1.07–1.28 L (their one-cell map boxes).

## 5. Open items

- none (each cure is a choice nobody has made yet: a bigger footprint or a
  re-export) the models still out of their band, listed with their cures in
  `MODEL_SCALE_EXCEPTIONS` (§4): the yard Tent, the Market Stall and the
  Canyon's nine leafless trees. The spec fails an exception as stale once
  its model comes back into its band (§3 rule 4).
