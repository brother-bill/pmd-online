# The dungeon on a phone held upright

_Chosen by the owner on 2026-12-27, from three previews: the tall picture with a
short log, "A" below. "Today" is the layout before it._

On a tall phone held upright, a dungeon floor was the sideways picture as a
strip across the top, with a band of empty screen under it. Now the picture
takes that space. From the top: the picture, a short log, the row of L / ! /
START / R, then the stick and the face buttons.

| Today | A |
|---|---|
| ![Today, 393x873](393x873-today.jpg) | ![A, 393x873](393x873-a.jpg) |

## How much of the floor a player sees

Turning the phone never shows more of the floor (doc 06 §3.8 keeps the zoom
locked without the Farsight Specs). One tile is 120 of the game's px at the
ordinary zoom and the game is 1080 tall, so a wide picture is 9 tiles tall, and
from 16 to 22 across by the screen's shape.

| Screen | Today, across × down | A, across × down | A tile, CSS px, today / A |
|---|---|---|---|
| Any 16:9 window | 16 × 9 = 144 | unchanged | 120 at 1080p |
| 393x873 on its side | 20 × 9 = 180 | unchanged | 43.7 |
| 393x873 upright | 20 × 9 = 180 | 13.0 × 13.6 = 177 | 19.7 / 30.3 |
| 393x873 upright, log hidden | 20 × 9 = 180 | 11.0 × 16.1 = 177 | 19.7 / 35.7 |
| 390x844 upright | 19.5 × 9 = 175 | 13.1 × 13.0 = 171 | 20.0 / 29.7 |
| 360x640 upright, log hidden | 16 × 9 = 144 | 12.0 × 11.8 = 142 | 22.5 / 30.1 |

The zoom is worked out from the picture's shape: no more tiles in total than the
same phone shows on its side, and no further from the leader in any direction
(`uprightRestZoom`). Every picture 16:9 or wider keeps the ordinary zoom.

- **What it gives:** tiles half as large again, and 10 rows of floor clear
  between HP / Belly and the bottom bar, where there were under 4.
- **What it gives up:** sight to the left and right (13 tiles for 20), and a long
  log.

## The rules

- **A tall phone** has a small viewport (`100svh`, the screen with the browser's
  bars showing) of at least 720 CSS px, and is at most 500 wide. The buttons take
  about 300 px and the log 160, so under 720 what is left for the picture is
  hardly more than the strip.
- **A shorter phone** keeps its order: picture, row, log, stick and buttons. With
  the log hidden the picture takes the log's space there too. A tablet is
  unchanged.
- **The address bar** hiding changes neither the order nor the picture, since both
  are worked out from the small viewport. The log's band gets the extra px. Unit
  tests hold this; a headless browser has no address bar to watch it with.
- **The log** is about five lines, two at the largest text size, where a line
  wraps. It has its band to itself, so it does not fold. With the chat hidden in
  Settings the picture takes its space. Nothing else ever stands there: the map,
  the team and the bag are the HUD's.
- **The row** stands in the same place in town and in the dungeon, just over the
  stick. In town the chat's icon stands over it, and a story box stops above the
  icon.
- **With the touch buttons hidden** the picture takes their place too.
- **The menu and the bag** are sheets from the screen's foot. They go up over the
  picture as far as their rows need and leave 240 px of it in sight, more than the
  whole strip was. They cover the row, whose START their own Back / Close stands
  in for.

Where it lives: `core/services/touch-device/upright-layout.ts` (the rules and the
zoom), `phaser-game.component.scss` (the heights), and the
`:root[data-upright-row-low]` block of `styles.scss` (what hangs under the
picture).

## The pictures

The same floor and party throughout; which items lie on the floor varies from
run to run.

| File | What it is |
|---|---|
| [`393x873-today.jpg`](393x873-today.jpg), [`393x873-a.jpg`](393x873-a.jpg) | Today and A, log shown |
| [`393x873-log-hidden.jpg`](393x873-log-hidden.jpg) | Today and A, log hidden |
| [`390x844.jpg`](390x844.jpg) | Today and A at 390x844 |
| [`360x640.jpg`](360x640.jpg) | A short phone: the same with the log shown, and today and A with it hidden |
| [`town-and-dungeon.jpg`](town-and-dungeon.jpg) | Where the row stands in town and in the dungeon, today and with A |
| [`boss-arena-a.jpg`](boss-arena-a.jpg) | A boss arena: the scene, then the fight |
| [`menus-and-wheel-a.jpg`](menus-and-wheel-a.jpg) | The menu, the bag and R's wheel |
| [`873x393-sideways.jpg`](873x393-sideways.jpg) | The same phone on its side, for the view range |

Take them again with `scripts/capture-dungeon-upright.cjs`.
