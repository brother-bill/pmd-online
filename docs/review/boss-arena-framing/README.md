# Boss arena framing: before and after

Owner 2026-11-23: "for the boss dungeon arenas, we use dungeon tiles for the
edges that aren't drawn. but they look really ugly. we should just have the
camera positioned and zoomed so we don't need to fill any extra gap".

Every sheet has one row per arena, the shipped build on the left and this
branch on the right. Taken with `scripts/capture-boss-arenas.cjs` against
an e2e build of each (seed 3217, first option of every choice).

| Sheet | What it shows |
|---|---|
| [`fight-16x9.jpg`](fight-16x9.jpg) | The fight's resting camera, 1600x900 window (game 1920x1080, zoom 5) |
| [`fight-4x3.jpg`](fight-4x3.jpg) | 1200x900 window: the game stays 16:9 with bands, so the same view |
| [`fight-21x9.jpg`](fight-21x9.jpg) | 2100x900 window (game 2520 wide): the fill zoom rises to 6 for the 432 and 440 px paintings |
| [`fight-phone.jpg`](fight-phone.jpg) | 390x844 with touch (game 2338 wide): zoom 5.5 for the narrow paintings |
| [`scene-16x9.jpg`](scene-16x9.jpg) | The boss scene's first line at 16:9: the cast framed over the story box |
| [`scene-phone.jpg`](scene-phone.jpg) | The same on the portrait phone |

Before: the painting was cut to the 13x11 walkable room and the walls round
it were the dungeon's tileset, a hard-edged frame of tiles in every shot.

After: the whole painting is drawn (the room keeps the same painting pixels),
every floor tile is hidden, the camera is bounded to the painting, and on a
game wider than the art the zoom rises (in half steps, at most 6.5) until the
view fits. No fight shot shows anything past the painting. A boss scene that
pulls back to hold its cast over the box can still be wider than the art
(Mt. Thunder at zoom 4: 480 world px of view on 432 of painting); there it is
centered and the gap is the soft padding, the painting's own edge colors
extended, blurred and faded to black, never a tile.
