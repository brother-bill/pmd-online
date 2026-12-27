# The dungeon bar on small screens: the layouts to pick from

Every picture is the game itself, on one pinned floor with the same party and
the same eight items. `before` is the bar before 24 December 2026, `now` is
the bar released on 27 December 2026. `a`, `b`, `c`, `d1` and `d2` are
switches in the Dev tools hub (F3, Dungeon), off by default.

**D is built from what was liked in the others:** B's move cards, the eight
quick slots open beside them, and A's log on one line over the bar. On an
upright phone the four moves are always on screen. D has two upright versions
to pick from.

**Recommended: D1.** It takes half the height of D2, every move can be read
and pressed, and the items are one swipe away.

## D

| Upright phone | What it is | What it gives up |
|---|---|---|
| **D1: one row** | The four moves stay in place; the items, Bag and Menu scroll beside them. 30 CSS px high. | A long move name loses its last letter or two. About four items show before a swipe. |
| **D2: two rows** | The moves with their whole names, over the eight items, Bag and Menu. | Twice the height: 62 CSS px. At the largest HUD size on a short phone picture it runs into HP and the map. |

On a computer D1 and D2 are the same:

- **The slots start open.** Their button folds them, and the choice is
  remembered. They stand in the bar at every text size. Only where a window is
  under about 800 CSS px wide, or a touch pad takes the sides, do they stand
  over the bar's right end at larger text.
- **The log is one line** over the bar, and the newest line replaces the one
  before. The arrow or L opens it, and the same folds it. Enter, or its chat
  button, opens it with the text field focused; sending or Escape folds it.
- **On a touch tablet** the bar and the log stand between the stick and the
  buttons, above START. Nothing of the HUD is under the pad.

| | Picture |
|---|---|
| 1366x768, text size 1.5 | [picture](d-1366x768-large-text.jpg) |
| 1366x768, text size 1.5, log opened | [picture](d-1366x768-log-open.jpg) |
| 1280x720, normal text | [picture](d-1280x720.jpg) |
| 1366x768, largest text | [picture](d-1366x768-largest-text.jpg) |
| Upright phone, D1 | [picture](d1-393x873-phone.jpg) |
| Upright phone, D2 | [picture](d2-393x873-phone.jpg) |
| Touch tablet, 1366x768 | [picture](d-tablet-1366x768.jpg) |
| Touch tablet, 1180x820 | [picture](d-tablet-1180x820.jpg) |

## A, B and C, for comparison

| | What it is | What it gives up |
|---|---|---|
| **A: one flat row** | The four moves and the eight quick slots in one row, about half as tall as today. | Range, power and rank words on the cards. From the 1.5 text size the log is one line over the bar until it is opened. At the largest text a long move name takes two lines. |
| **B: moves first** | The moves with every fact, and one button that opens all eight slots. The log always stands beside the bar. | The slots are one press away. The tallest bar of the three. |
| **C: moves and a block of eight** | The four moves in one row beside the eight slots in two rows of four, as the bar was. | Range, power and rank words from the first larger text size. From 1.75 the log is one line over the bar until it is opened. |

On an upright phone, L opens the moves and R the items in A, B and C:

- **A** shows only the slots that hold an item, then Bag and Menu, 30 CSS px each.
- **B** shows three buttons: the eight slots, Bag and Menu.
- **C** shows no bar. START has the bag and the menu.

## The same in all of them

- **Low on space is one rule:** a window 800 CSS px tall or less, a text size
  over normal, a window under about 820 CSS px wide, or a phone. With room to
  spare the bar is as it was. Browser zoom makes a window shorter, so it counts.
- **Low on space means** smaller buttons, no page count, and Bag and Menu as
  icons, all on one line. Their names, the item count and the page are still
  read out, and a mouse gets a tooltip.
- **Slot numbers go on past eight** (9, 10 and so on) on the pages with the
  rest of the bag. They say where you are. Only 1 to 8 have a key.
- **The floor counter is on the screen's center line.** HP and Belly give way
  first: beside it, then one over the other, then under it. The large map
  shrinks next. The counter takes a second line last.
- **The log starts as narrow as its text field allows,** and its corner grip
  widens it.
- A phone held sideways keeps its own layout.

## The pictures of A, B and C

| | 1366x768, text size 1.5 | 1280x720, normal text | 1366x768, largest text | Upright phone, 393x873 |
|---|---|---|---|---|
| Before | [picture](before-1366x768-large-text.jpg) | [picture](before-1280x720.jpg) | | |
| Now | [picture](now-1366x768-large-text.jpg) | [picture](now-1280x720.jpg) | | first in each phone picture |
| A | [picture](a-1366x768-large-text.jpg) | [picture](a-1280x720.jpg) | [picture](a-1366x768-largest-text.jpg) | [picture](a-393x873-phone.jpg) |
| B | [picture](b-1366x768-large-text.jpg) | [picture](b-1280x720.jpg) | [picture, slots open](b-1366x768-largest-text.jpg) | [picture](b-393x873-phone.jpg) |
| C | [picture](c-1366x768-large-text.jpg) | [picture](c-1280x720.jpg) | [picture](c-1366x768-largest-text.jpg) | [picture](c-393x873-phone.jpg) |

- [C with four requests, a party of eight and full quick slots](c-1366x768-full-party.jpg).
- Each phone picture shows, left to right: now, the option on today's short
  picture, and the option on the tall 393x414 picture.
- [The party panel's tab](party-tab.png) at rest, pressed and after a tap:
  before on top, after below. This fix is not part of the choice.

`scripts/capture-hud-small-screens.cjs` and `scripts/capture-party-tab.cjs`
take them again.
