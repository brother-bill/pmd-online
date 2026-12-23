# Dojo prize wall: art previews

The art for Marowak's prize wall: the training mat, the honor wall and the
dojo headband. These are previews. No game code or CDN file changed.

The owner saw a first round on 2026-12-22, approved headband B and asked for
the mat and the honor wall to be redrawn. This folder holds the redraw. The
first round is in the git history (commit `a64b33a22`).

## Decision

The build tickets read the picks and prices from this table.

| Piece | Pick | Price (tickets) |
| --- | --- | --- |
| Training mat | not picked yet (suggested: B) | not set yet (suggested: 18) |
| Honor wall | not picked yet (suggested: A) | not set yet (suggested: 36) |
| Dojo headband | **B** (owner, 2026-12-22) | 24 (settled) |
| Training Dummy | already in the game (`dojo_dummy`) | 12 (settled) |

- **Mat B:** the skull helmet says Marowak at a glance, even at real size.
- **Honor wall A:** three equal bays, so the even grid is the first thing you
  see. Its warm brown stands out more from the straw mat.

## The pictures

| # | File | What it shows |
| --- | --- | --- |
| 1 | `redraw-1-mat-a.png` | Mat A close up: three tatami panels, brown border, crossed bones |
| 2 | `redraw-2-mat-b.png` | Mat B close up: six tatami panels, belt-black border, skull helmet |
| 3 | `redraw-3-wall-a.png` | Honor wall A close up: three bays, with a bone club under each |
| 4 | `redraw-4-wall-b.png` | Honor wall B close up: one long bone club over twelve name plates |
| 5 | `redraw-5-yard-a.png` | Mat A and wall A in a yard, beside Marowak |
| 6 | `redraw-6-yard-b.png` | Mat B and wall B in a yard, beside Marowak |
| – | `10-headband-b.png` | The approved headband B, unchanged from the first round |

The yard shots are the game itself (the e2e build): a real plot, with the
player as Marowak. Each piece was added to the running scene at its real
size.

The game keeps wall pieces indoors today. Both honor walls have posts that
reach the ground, so either can hang in a room or stand in a yard. Standing
in a yard needs its registry row to allow it.

## What was measured

Both pieces are drawn on the 24 px grid of the shipped furniture, as 72×48
files shown at 48×32 in the game (16 px a cell). The mat takes 3×2 cells and
the wall 3×1. The drawing script records which part every pixel belongs to
and stops on anything uneven. All four passed:

| Piece | Measured, in file px |
| --- | --- |
| Mat A | 3 panels of 20×40, seams 2, border 4 on every side with the outline, crest centered. Mirrored left to right and top to bottom |
| Mat B | 6 panels of 20×19, seams 2, border 4 on every side with the outline, crest centered. Mirrored left to right |
| Honor wall A | 4 posts and 3 rails, all 4 wide; 3 bays of 18; 8 plates of 6×8, 2 apart; 3 clubs of 16×8. Parts mirrored left to right |
| Honor wall B | 2 posts and 3 rails, all 4 wide; 12 plates of 4×8, 2 apart; 1 club of 46×8 on 2 pegs. Parts mirrored left to right |

On the walls the light comes from the top left on every part, so the shading
is not mirrored but the layout is.

## What each part of the honor wall is for

- **Posts and rails:** the frame, and what the plates and clubs hang from.
- **Name plates on red cords:** Marowak's students. Most are blank. Two keep
  a painted strip where a name was. None has a letter.
- **Scroll in the middle:** the dojo's crest, crossed bones on A and the skull
  helmet on B.
- **Bone clubs on cradles or pegs:** the training weapons.

## How it was made

The mats and walls are placed pixel by pixel from a script. No generator was
used in this round. The bone, coat and straw colors are Marowak's own sprite
colors, with in-between straw tones, darks for outlines and the belt, and the
wardrobe palette's red for the cords.

The headband is drawn by hand in `ACCESSORY_PALETTE` keys, 11×5, inside the
11×9 hat box. As a `waresHat` it sits at `CAFE_HAT_Y + 1`.

```text
.000000000.
09889998890
0A9888889A0
09889998890
.000000000.
```

Finished files are in `source/`: `dojo-mat-a.png`, `dojo-mat-b.png`,
`honor-wall-a.png`, `honor-wall-b.png` and `dojo-headband-b.png`.

## Credits

- Mats, honor walls and headband: drawn for this project.
- Marowak (0105), and Pikachu (0025) and Tyranitar (0248) on the headband
  sheet: [PMDCollab SpriteCollab](https://github.com/PMDCollab/SpriteCollab),
  whose credit files name CHUNSOFT for these base sprites.
- The yard, house and furniture: the game's own CDN files, credited in
  `docs/asset-attribution.md`.
