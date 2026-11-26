# 3D home room surfaces: before and after the weave (#4727, T2)

Each image is one tier-2 room, emptied, in the 3D editor at the stage
camera's default framing, wearing one tileset's wall AND floor swatch
(`scripts/capture-home-3d-surfaces.cjs --section both`, 1280x720 at DPR 1
under SwiftShader). Top: `main` at 40051cd18, which repeats the atlas's
`_0` frame (a top-left corner tile) once per cell. Bottom: this branch,
where each face is woven from the tileset's own frames
(`home-3d-surface-weave.ts`): the solid middle (7) on the floor, the
south-open edge (13) along the wall's foot and the north-open edge (1)
under the beam, the swatch's own variant as the ground and the others as
accents.

| Tileset | Why it is here |
|---|---|
| [TinyWoods](TinyWoods.jpg) | The Tiny Woods wall; three wall variants, two floor |
| [MtBlaze](MtBlaze.jpg) | Animated lava on the wall's edges, drawn still |
| [FrostyForest](FrostyForest.jpg) | One variant of the wall's north edge: that row repeats, as the tileset has no alternative |
| [BuriedRelic1](BuriedRelic1.jpg) | Three floor variants |
| [SurroundedSea](SurroundedSea.jpg) | One (animated) floor variant: the water repeats per cell, as the tileset has no alternative |

These are T1's five cut tilesets (`../survey.md`). `capture.json` holds
what each apply returned in both runs.
