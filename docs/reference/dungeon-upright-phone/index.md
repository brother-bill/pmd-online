# The dungeon on a phone held upright

_Chosen by the owner on 2026-12-27, from three previews: the tall picture, "A"
below. "Today" is the layout before it. A had a short band for the log, which the
same day went onto the picture instead ("The log", below): the pictures of A still
show the band._

On a tall phone held upright, a dungeon floor was the sideways picture as a
strip across the top, with a band of empty screen under it. Now the picture
takes that space. From the top: the picture, the row of L / ! / log / START / R,
then the stick and the face buttons.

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
| 393x873 upright | 20 × 9 = 180 | 11.0 × 16.1 = 177 | 19.7 / 35.7 |
| 390x664 upright | 16 × 9 = 144 | 12.3 × 11.5 = 142 | 24.4 / 31.8 |
| 360x640 upright | 16 × 9 = 144 | 12.0 × 11.8 = 142 | 22.5 / 30.1 |

The zoom is worked out from the picture's shape: no more tiles in total than the
same phone shows on its side, and no further from the leader in any direction
(`uprightRestZoom`). Every picture 16:9 or wider keeps the ordinary zoom.

- **What it gives:** tiles half as large again, and 10 rows of floor clear
  between HP / Belly and the bottom bar, where there were under 4.
- **What it gives up:** sight to the left and right (11 tiles for 20).

## The log

_Decided by the owner on 2026-12-27, the same day: on a phone the band under the
picture could shrink until no line of the log fitted._

![Short phones, at rest and open](log-short-phones.jpg)

The log has no band of its own on any phone held upright, tall or short.

- **At rest** it is its newest two lines on a see-through strip at the picture's
  foot, right over the bar (over Skip tutorial, where that is). The strip is one
  button, which opens the log. A line too long for it ends in an ellipsis.
- **Open** it is a see-through panel over the lower part of the picture and the
  row of L / ! / START / R, down to the stick and the face buttons, which stay
  free: the player walks with it open. It holds the transcript, Quick Chat (its
  icon alone), the chat field, and the channel where there are two or more. It
  opens at the newest line and stays where the player scrolls to. What it covers
  of the row takes no press and no focus until it closes.
- **The log's button** is in the middle of the row, between ! and START, on every
  floor, with the count of unread lines. It opens the log and closes it from the
  same place, yellow with a down arrow while it is open. B, Escape and the log
  key (L) close it too. Only Settings, Chat, Hide takes the button away; while a
  scene has the screen it is dimmed.
- **The leader** is never under it: the camera stands them higher only as far as
  the log would reach their tile or one beside it (`hudLogFrameCover`), and in a
  boss arena it runs on past the painting's foot by what the log covers.
- **The colors** are on the log's own scrim (`--dhud-log-bg`), which holds every
  one of them to 4.5:1 over a white floor.

How it rests and how it opens are two files, so that either can change alone:
`chat-log-strip.component.ts` and `chat-log-sheet.component.ts`.

![Taller phones, and larger text](log-tall-and-large-text.jpg)

## The rules

- **On a floor** the row stands just over the stick on every phone at most 500 CSS
  px wide where the picture then has at least the strip's height: 360x487 and up
  at that width. The picture takes all the rest.
- **In town** the row stands low on a tall phone, whose small viewport (`100svh`,
  the screen with the browser's bars showing) is at least 720 px. A tablet is
  unchanged.
- **The address bar** hiding changes neither the order nor the picture, since both
  are worked out from the small viewport. The extra px are over the row.
- **In town** the chat's icon stands over the row, and a story box stops above
  the icon. On a floor a story box stands over the picture, above the row.
- **With the touch buttons hidden** the picture takes their place too, and the
  open log has an arrow of its own to close it.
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
| [`log-short-phones.jpg`](log-short-phones.jpg) | The log at rest and open: 390x664 on snow with two channels, 360x640 on a dark floor with one |
| [`log-tall-and-large-text.jpg`](log-tall-and-large-text.jpg) | 390x760 at rest and open; 393x873 at 1.5 times the text size; 360x640 at twice |
| [`393x873-today.jpg`](393x873-today.jpg), [`393x873-a.jpg`](393x873-a.jpg) | Today and A, log shown |
| [`393x873-log-hidden.jpg`](393x873-log-hidden.jpg) | Today and A, log hidden |
| [`390x844.jpg`](390x844.jpg) | Today and A at 390x844 |
| [`360x640.jpg`](360x640.jpg) | A short phone: the same with the log shown, and today and A with it hidden |
| [`town-and-dungeon.jpg`](town-and-dungeon.jpg) | Where the row stands in town and in the dungeon, today and with A |
| [`boss-arena-a.jpg`](boss-arena-a.jpg) | A boss arena: the scene, then the fight |
| [`menus-and-wheel-a.jpg`](menus-and-wheel-a.jpg) | The menu, the bag and R's wheel |
| [`873x393-sideways.jpg`](873x393-sideways.jpg) | The same phone on its side, for the view range |

Take them again with `scripts/capture-dungeon-upright.cjs`, and the log's with
`scripts/capture-hud-small-screens.cjs` (`PMD_PROBE_PHONE=1`).
