# Phone: world prompts and the chat dock (2026-11-23)

The operator's report, on `main` c1f763b80 after #1773, emulated touch phone
(`isMobile` and `hasTouch`):

1. The 3D camp's walk-up prompt showed a keyboard key cap on a phone:
   "[E] To Pokémon Square".
2. At 844x390 the resting chat was a 354x105 panel across the top of the
   camp, with an empty band (the head row, nothing in it but the arrow)
   above its input row.
3. At 390x844 the 3D view gets only the top ~180 px of the screen.

Captured with a Playwright probe against the e2e build (swiftshader, reduced
motion), the leader beside Sudowoodo's stall so the Gather / Wares prompt is
up.

## 1. The prompt on touch

Why a phone said [E]: `InputDeviceService` started on `keyboard` and moved to
touch only on a touch pointer event. Any `mouse` pointer event moved it back,
and an emulated phone's `click()` (a capture script's, or Play on the main
menu) is a mouse event. So is a trusted keydown, and a phone's on-screen
keyboard writing a chat line sends those.

Now a device whose primary pointer is a finger starts on touch. On such a
device a mouse event without a fine pointer anywhere (`(any-pointer: fine)`)
does not count, so a paired mouse still counts. Keys a soft keyboard or an
IME sends (`Unidentified`, 229, mid-composition) do not count either, and
neither do keys typed into a text field while on touch.

A world prompt on touch names the touch deck's button, lettered the way the
deck letters it (`[Ⓧ] Sudowoodo Wares` in 2D, a blue X face in the 3D
label), because the words are not a control and a bare label leaves nothing
to press.

| | 844x390 |
|---|---|
| 3D | ![3D camp, touch](after-844x390-touch-3d.png) |
| 2D | ![2D camp, touch](after-844x390-touch-2d.png) |

## 2. The chat on a short screen

Before: `chat-panel in-dock resting log-folded idle`, 354x105 at (478, 12).
The head row is 44 px tall and holds only the arrow.

![before](before-844x390-touch-3d.png)

After: `chat-panel in-dock resting one-row`, 354x55 at (478, 12), the arrow
at the row's end. The 3D prompt chip is at y 116..157 and the walker under
it, both clear of the row (the old panel reached y 117).

## 3. Portrait (not changed here)

Measured at 390x844 in the camp: the canvas box is 390x180 (21% of the
screen), the deck 390x664 under it, and between the chat's band (to y 357)
and the stick and diamond (from about y 630) the deck is ~270 px of empty
background.

![portrait](after-390x844-touch-3d.png)

That is the intended portrait layout for a scene that is not in
`PORTRAIT_FILL_SCENES` (`core/components/phaser-game/game-aspect.ts`). The
square, the two districts and the café are in it (polish pass 2026-11-22):
on an upright phone they take the whole screen the deck does not need, a
390x495 box at 390x844, and the deck shrinks to its controls.

Proposal, for a ticket of its own: add `Scenes.Plot` to the portrait fill.
`PlotScene` extends `DistrictScene`, the shape that set was opened to (a
follow camera that centers on the walker in whatever box it is given), and
the camp's 3D view draws into the same canvas box. At 390x844 that is 390x495
instead of 390x180, 2.75 times the area. The deck keeps its opaque band
rather than going translucent over the view as in landscape, the way the town
does it today. What to check first: the plot's screen-fixed layers (the
editor's dock, the house interior's framing) at a box taller than 16:9, and
the 3D view's camera at a portrait aspect.
