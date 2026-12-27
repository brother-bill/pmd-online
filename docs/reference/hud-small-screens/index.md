# The dungeon bar on small screens

The bar goes by the room there is, not by the device: a computer's window made
small gets what a phone gets, and changes back when it grows. How it decides is
in [doc 69 §7](../../design/69-dungeon-hud-and-gate.md) and `hud-fit.ts`.

Every picture is the game itself, on one pinned floor with the same party and
the same eight items. **Text and HUD size** is one setting, from 0.75 to 2; the
default is 1.

| Picture | Text and HUD size | What to see |
|---|---|---|
| [Phone, 393x873](phone-393x873.jpg) | text default (1), HUD default (1) | One slim row: the four moves, three items in sight with an arrow to the rest, then Bag and Menu, always there. |
| [Computer window, 700x600](window-700x600.jpg) | text default (1), HUD default (1) | The same row on a computer. All eight items fit, so there are no arrows. The log is one line over it. |
| [Computer, 1366x768](computer-1366x768-size-1.5.jpg) | text 1.5, HUD 1.5 | The cards in one row and the eight slots in plain view, with no button to fold them. |
| [Computer window, 760x600, panel closed](window-760x600-size-2-panel-closed.jpg) | text largest (2), HUD largest (2) | The slots do not fit, so one button stands over Bag and Menu. |
| [The same, panel open](window-760x600-size-2-panel-open.jpg) | text largest (2), HUD largest (2) | All eight. Picking one, Escape, B or a press beside it shuts it. |
| [Touch tablet, 1366x768](tablet-1366x768.jpg) | text default (1), HUD default (1) | The bar stands between the stick and the buttons. |

## A phone on its side

It keeps its own layout. Moves always in sight is on trial there, behind a
switch that is off by default (Dev tools, Dungeon).

| Picture | Text and HUD size |
|---|---|
| [844x390 as it is](sideways-844x390.jpg) | text default (1), HUD default (1) |
| [844x390 with the moves in sight](sideways-844x390-moves-in-sight.jpg) | text default (1), HUD default (1) |

`scripts/capture-hud-small-screens.cjs` takes them again.
