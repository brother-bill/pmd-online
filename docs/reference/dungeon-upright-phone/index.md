# The dungeon on a phone held upright: three previews

_2026-12-27. Previews to choose from, not a decision. All three are in the game
behind Dev tools → World → Dungeon → Upright phone A / B / C, off by default; with none
on, the layout is today's._

**Recommendation: A.** The picture gets the empty space, tiles are half again
as large, and the floor between the HUD's bars goes from under 4 rows to 10,
without showing more of the floor than the phone does on its side.

## What a player sees today

One tile is 120 of the game's px and the game is always 1080 tall, so the
picture is always 9 tiles tall. Its width follows the screen's long side over
its short one, from 16 to 22 tiles.

| Screen | Tiles across × down | Total | A tile, CSS px |
|---|---|---|---|
| Any 16:9 window | 16 × 9 | 144 | 120 at 1080p |
| 393x873 on its side | 20 × 9 | 180 | 43.7 |
| 393x873 upright | 20 × 9 | 180 | 19.7 |
| 390x844 upright | 19.5 × 9 | 175 | 20.0 |
| 360x640 upright | 16 × 9 | 144 | 22.5 |

**Does today's rule hold?** Yes: the same phone shows the same tiles both ways
up. Two things blur it.

- In a browser tab the address bar takes height, so the long side is shorter
  upright and the short side is shorter sideways. Upright then shows a little
  less (19 tiles for a picture of 1080x508) and sideways up to 22. Upright is
  never the better one.
- The HUD covers far more of the upright picture. Between HP / Belly and the
  bottom bar there are 3.7 rows of floor upright and 8.4 sideways, where the
  bar is put away.

## The three options, at 393x873

| | Today | A | B | C |
|---|---|---|---|---|
| Picture, CSS px | 393 × 177 | 393 × 414 | 393 × 177 | 393 × 314 |
| Tiles (log shown) | 20 × 9 = 180 | 13.0 × 13.6 = 177 | 20 × 9 = 180 | 14.8 × 11.8 = 176 |
| A tile, CSS px | 19.7 | 30.3 | 19.7 | 26.5 |
| Rows between HP / Belly and the bar | 3.7 | 10.1 | 3.7 | 7.8 |
| Log's height, CSS px | 148 | 164 | 401 | 263 |
| Log hidden | an empty band | picture 393 × 574, 11.0 × 16.1 = 177 | map, team or bag | map, team or bag |
| Gives up | | tiles to the left and right (13 for 20); a long log | the picture stays a strip | some of each |

- **A**: the picture takes the room and the log keeps about five lines.
- **B**: today's picture. The log fills the band under it.
- **C**: a 5:4 picture, close to the 16 tiles of a desktop's width, and a log of
  about eight lines. With the log hidden the picture stays as it is.

At 390x844: A 13.1 × 13.0 = 171, B 19.5 × 9 = 175, C 14.8 × 11.8 = 175.

**The view rule in A and C.** The zoom is worked out from the picture's shape:
no more tiles in total than the same phone shows on its side, and no further
from the leader in any direction. It stays locked there without the Farsight
Specs, and at the ordinary zoom for every picture 16:9 or wider. A trades
sight to the sides for sight up and down; it never adds to the total.

## The row of L / ! / START / R

- **A tall phone** (100svh of 720 CSS px or more): picture, log, row, stick and
  buttons, in every option, with the log hidden too. The stick and the face
  buttons are on exactly the same pixels as today.
- **A shorter phone** keeps today's order: picture, row, log, stick and buttons.
  The buttons take about 300 px and the log 160, so under 720 what is left is
  hardly more than today's strip.
- **The address bar.** The height is 100svh, the screen with the browser's bars
  showing, which does not change when they hide. The picture's height comes from
  it too, so when the bar hides only the log's band grows: the order, the picture
  and the zoom stay. Unit tests hold this; it has not been watched on a real
  phone, since a headless browser has no address bar.
- **In town** the row stands 52 px higher than that today, with the chat icon
  under it. The previews put it in the dungeon's place, with the icon's band over
  the row, so the row does not move between the two. Proposed for all three.
- A tablet (wider than 500 px) keeps today's layout.

What leans on the row's place, with the row low:

| Piece | What it does |
|---|---|
| Chat widget and HUD dock (`--pmd-touch-shoulder-h`) | Hang right under the picture, by a new `--pmd-touch-band-gap` |
| Dungeon menu and bag sheets (`PmdBandSheetDirective`) | Start under the picture and cover the row, which today's bag leaves clear (doc 85 §4). Their own Back / Close stands in |
| The square's bag over the map | Keeps the row clear, by `--pmd-touch-sheet-gap` |
| The town's menu sheet | Stands on the screen's foot as before |
| The wheels of L and R | Whole screen; unchanged |
| Story box | Stands in the log's band, over the row, off the picture |

## The pictures

The same floor and party throughout; which items lie on the floor varies from
run to run.

| File | What it is |
|---|---|
| [`393x873-today.jpg`](393x873-today.jpg) | Today, log shown |
| [`393x873-a.jpg`](393x873-a.jpg) | A |
| [`393x873-b.jpg`](393x873-b.jpg) | B |
| [`393x873-c.jpg`](393x873-c.jpg) | C |
| [`393x873-log-hidden.jpg`](393x873-log-hidden.jpg) | All four with the log hidden |
| [`390x844.jpg`](390x844.jpg) | All four at 390x844 |
| [`360x640.jpg`](360x640.jpg) | A short phone: with the log shown all four are today's layout; with it hidden A and C draw 12.0 × 11.8 = 142 tiles |
| [`boss-arena-a.jpg`](boss-arena-a.jpg) | A in a boss arena: the scene, then the fight |
| [`873x393-sideways.jpg`](873x393-sideways.jpg) | The same phone on its side, for the view range |
| [`town-and-dungeon.jpg`](town-and-dungeon.jpg) | Where the row stands in town and in the dungeon, today and with A |
| [`menu-and-wheel-a.jpg`](menu-and-wheel-a.jpg) | A with the bag open, and with R's wheel |

Take them again with `scripts/capture-dungeon-upright.cjs`.

## What the HUD would need

The HUD's own files are untouched here.

- **Every option, and today**: at 360 px wide the frame is wider than the
  picture, so Menu is cut at the right edge; at the largest text size the map
  and the bar run off it.
- **A**: the actions page may stand over the picture, or it scrolls in the 459 px
  under it. The requests card shows in full where today's strip clipped it, and
  should start folded. The map's plate could be as large as what is explored.
- **B and C**: while the band shows the map, the team or the bag, the picture's
  own map and party column go away. The minimap needs an input to fit its box;
  the preview sizes its canvas from outside.

## Not settled

- With the log in its band there is no fold arrow: hiding it is Settings → Chat.
- With the touch buttons hidden the picture keeps its size and the log takes the
  buttons' place, where the town's picture grows instead.
- A Monster House was not tried by itself: it changes nothing about the picture's
  shape or the camera.
- Homes and other maps drawn as a strip keep the row high.
