# The town on a phone held upright (polish pass 1, 2026-11-22)

The operator's report, on `main` 00d01071b at 390x844: the square drew in a
390x220 strip with black above and below (about y 312..532), the Town Time
readout covered the top-right building, and the chat field showed only "En"
of its placeholder.

## What the portrait behavior is meant to be

Portrait is meant to be **playable**, not blocked. No rotate prompt exists,
and none is designed:

- `docs/design/23-chat.md` §4 ("Touch"): "Portrait docks the bar below the
  canvas, over the control deck." The deck, the band sheet and the chat all
  have a portrait layout.
- `src/app/core/components/phaser-game/game-aspect.ts` and
  `phaser-game.component.scss`: on a touch screen held upright the canvas is
  pinned to the top at full width and the virtual control deck fills the
  space under it. The café already went further: it takes the whole screen
  the deck does not need (the "portrait fill", #1341's review).
- `docs/design/45-restaurant.md` §4.4: in portrait the café is "playable, not
  blocked", with a one-time "Turn your phone sideways for a bigger kitchen."
  hint (the `portraitHint` key in `en.json`, shown by
  `features/restaurant/ui/announcer/restaurant-announcer.component.ts`). That
  hint is the only "turn your phone" prompt in the game, and it is a hint,
  not a gate.

So the fix makes the town fill the height rather than adding a prompt.

## What the report's picture was

The report's geometry is a browser window 390x844 **with no touch screen**.
A 16:9 game in a 390-wide box is 219 tall, centered in 844, so it spans
y 312..531, the strip in the report. A real phone (or emulation with touch:
`isMobile` + `hasTouch`) matched the touch layout instead: a 390x180 strip
pinned to the top over a deck that was mostly empty. Both are fixed below.

## Before and after

All shots by `scripts/capture-portrait-town.cjs` against the e2e build
(`node scripts/capture-portrait-town.cjs http://localhost:4201 docs/review/portrait-town/after`).

| Viewport | Before | After | After, composer open |
|---|---|---|---|
| 390x844, touch (a phone upright) | ![](before-390x844-touch.png) | ![](after-390x844-touch.png) | ![](after-390x844-touch-open.png) |
| 844x390, touch (a phone on its side) | ![](before-844x390-touch.png) | ![](after-844x390-touch.png) | ![](after-844x390-touch-open.png) |
| 390x844, no touch (the report's window) | ![](before-390x844-window.png) | ![](after-390x844-window.png) | ![](after-390x844-window-open.png) |
| 1920x1080 desktop (must not change) | ![](before-1920x1080-desktop.png) | ![](after-1920x1080-desktop.png) | ![](after-1920x1080-desktop-open.png) |

Measured by the same script (CSS px):

| Viewport | Canvas before | Canvas after | Chat field before | Chat field after |
|---|---|---|---|---|
| 390x844 touch | 390x180 | 389x495, flush with the deck | 173 (resting panel in the deck's band) | icon at rest; 168 composing |
| 844x390 touch | 844x390 | 844x390 | 153 | 153 resting; 572 composing |
| 390x844 window | 390x219 at y 312 | 390x842 | **20** | 144 resting; 159 composing |
| 1920x1080 | 1920x1080 | 1920x1080 | 553 | 553 |

On the 390x844 phone a tile is now 495/390 = 1.27 times its size on the same
phone turned on its side (the game is 1080 tall either way, so a tile's size
follows the canvas height).
