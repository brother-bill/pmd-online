# Dojo prize wall: art previews

Two designs (A and B) of the three pieces that have no art yet: the training
mat, the honor wall and the dojo headband. These are previews. No game code
or CDN file changed.

## Decision

Waiting for the owner. The build tickets read the picks and prices from this
table.

| Piece | Pick | Price (tickets) |
| --- | --- | --- |
| Training mat | not picked yet (suggested: B) | not set yet (suggested: 18) |
| Honor wall | not picked yet (suggested: A) | not set yet (suggested: 36) |
| Dojo headband | not picked yet (suggested: B) | 24 (settled) |
| Training Dummy | already in the game (`dojo_dummy`) | 12 (settled) |

Why these three:

- **Mat B.** The ring and start lines say "sparring" at a glance, and the
  blue stands out on the Dojo's pale stone and on a wooden floor. Mat A is
  close in color to both floors.
- **Honor wall A.** It reads clearly in every picture. Wall B is open, so the
  Dojo's flower hedge shows through it and its tags get lost.
- **Headband B.** The bone is Marowak's own mark, and the black band shows on
  a white skull. Headband A nearly disappears on Marowak.

## The pictures

| # | File | What it shows |
| --- | --- | --- |
| 1 | `01-mat-a-dojo.png` | Mat A, woven straw in three panels with indigo edging, in the Dojo |
| 2 | `02-mat-a-home.png` | Mat A in a home |
| 3 | `03-mat-b-dojo.png` | Mat B, blue sparring canvas with a painted ring and rust corners, in the Dojo |
| 4 | `04-mat-b-home.png` | Mat B in a home |
| 5 | `05-wall-a-dojo.png` | Honor wall A, framed board with two rows of ten name-plates, in the Dojo |
| 6 | `06-wall-a-home.png` | Honor wall A in a home |
| 7 | `07-wall-b-dojo.png` | Honor wall B, bamboo rack with hanging tags and a bone, in the Dojo |
| 8 | `08-wall-b-home.png` | Honor wall B in a home |
| 9 | `09-headband-a.png` | Headband A, white cloth with a red mark and one tail, on Pikachu, Marowak and Tyranitar, on both floors |
| 10 | `10-headband-b.png` | Headband B, black belt cloth with a bone, on the same three, on both floors |

Every sheet has the piece at its real size on a 1920×1080 screen (5 screen
px per art px in the Dojo, 8 in a home) and enlarged with nearest-neighbor
scaling. View them at 100% to judge the real size.

On both honor walls three plates carry a plain ink stroke and the rest are
blank. No plate has a letter on it.

## How the pictures were made

- **Dojo.** The game itself (the e2e build), in Marowak's first bout:
  `buildDojoArena` on `DOJO_TILESET` (WesternCave1). That tileset draws the
  arena's walls as a flower hedge. The piece was added to the running scene
  under the fighters. The game cannot place furniture there today.
- **Home.** The game's own tier 2 house room, with every piece placed by the
  home editor. In that browser only, the mat's PNG replaced the sheet of
  `chart_compass_rug` (already 3×2), and the wall's replaced
  `painting_large`, with its row widened to 3×1. Everything else in the room
  is shipped furniture. The last panel is the 3D room view, which players get
  by default. In 4, 6 and 8 some furniture models had not loaded yet, so
  those pieces show their flat stand-ins.
- **Headbands.** Real SpriteCollab sprites, first Idle frame, front and side.
  Each band is seated by `resolveAccessoryPose` with the body's own entry in
  `cosmetic-fit.generated.ts`. The floors are cut from the shots above. Ground
  shadows are left out.

## The art

Finished files are in `source/`, and the untouched PixelLab results are in
`source/pixellab/`.

The mats and walls are drawn on the 24 px grid that the shipped neighbors use
(`Chart_Compass_Rug` is 72×48) and shown at two thirds, so a 72×48 file is
48×32 in the game, 16 px a cell.

| File | PNG | In the game | Cells |
| --- | --- | --- | --- |
| `dojo-mat-a.png`, `dojo-mat-b.png` | 72×48 | 48×32 | 3×2, rug |
| `honor-wall-a.png` | 72×45 | 48×30 | 3×1, wall |
| `honor-wall-b.png` | 72×48 | 48×32 | 3×1, wall |
| `dojo-headband-a.png` | 11×7 | 11×7 | hat |
| `dojo-headband-b.png` | 11×5 | 11×5 | hat |

The mats and walls came from PixelLab `create_image_pro_from_style`, nine
candidates each, styled from shipped sheets. Hand edits after that, with no
resampling:

| Piece | Seed, candidate | Styled from | Edits |
| --- | --- | --- | --- |
| Mat A | 11, second | Compass rug, long rug, bath mat | One-pixel dark outline |
| Mat B | 12, third | Compass rug, long rug, bath mat | One row removed, outline closed on all sides |
| Honor wall A | 13, first | Large painting, Bidoof Plaque, compass rug | Hook removed, PixelLab's letter-like marks replaced with plain strokes, one row added |
| Honor wall B | 14, first | Expedition Map, Training Dummy, compass rug | Six rows removed to fit the wall, stray pixels cleared, three strokes added |

PixelLab job ids, 2026-12-22, 15 generations each: mat A
`bf34b8c6-7ffe-42a7-b52a-75ef5a85059c`, mat B
`9599942b-7b1b-4787-914c-d65ebe861b32`, honor wall A
`9ff45909-b8ab-41f4-9aab-f502115f7311`, honor wall B
`a9056233-4e25-486e-9930-0b937f389f3a`.

The headbands are drawn by hand in `ACCESSORY_PALETTE` keys, inside the 11×9
hat box. As a `waresHat`, A sits at `CAFE_HAT_Y + 2` and B at
`CAFE_HAT_Y + 1`.

```text
Headband A        Headband B
.00000000..       .000000000.
08888888800       09889998890
08885588080       0A9888889A0
03335533080       09889998890
.0000000880       .000000000.
.......0830
........00.
```

## Credits

- Mats and honor walls: made with PixelLab for this project, edited by hand.
- Headbands: drawn by hand for this project.
- Pikachu (0025), Marowak (0105), Tyranitar (0248) and Charmander (0004):
  [PMDCollab SpriteCollab](https://github.com/PMDCollab/SpriteCollab), whose
  credit files name CHUNSOFT for these base sprites.
- Arena tiles, room and shipped furniture: the game's own CDN files, credited
  in `docs/asset-attribution.md`.
