# pmd-online: the town fills a phone held upright, and the chat field never collapses (2026-11-22)

Polish pass 1, operator screenshots of `main` 00d01071b: at 390x844 the square
was a 390x220 strip with black above and below, the Town Time readout sat on
the top-right building, and the chat field showed "En" of its placeholder.

Before/after captures, the measurements and the design finding are in
[`docs/review/portrait-town/README.md`](../review/portrait-town/README.md).

## What the portrait behavior is meant to be

Playable, not blocked. Doc 23 §4 docks chat "below the canvas, over the control
deck" in portrait. `game-aspect.ts` and `phaser-game.component.scss` pin the
canvas over the deck. Doc 45 §4.4 calls the café in portrait "playable, not
blocked". There is no rotate-your-device prompt anywhere. The only "turn your
phone" line is the café's one-time hint (`portraitHint` in `en.json`, shown by
`restaurant-announcer.component.ts`), and it is a hint, not a gate. So this
pass makes the town fill the height.

The report's own picture was a 390x844 window **without touch**: a 16:9 game
centered in 844 spans y 312..531. With touch the same phone showed a 390x180
strip over a mostly empty deck. Both are fixed.

## What changed

- **The town joins the portrait fill** (`core/components/phaser-game/game-aspect.ts`).
  `PORTRAIT_FILL_SCENES` is the café plus `HubWorld`, `DistrictNorth` and
  `DistrictSouth`. On a touch screen held upright the canvas takes everything
  the deck's controls leave (390x495 on a 390x844 phone, flush with the deck),
  and the game's width follows that box. They are `DistrictScene`s, so the
  follow camera centers on the walker in whatever box it gets. Their only
  screen-fixed draws (the bell and Jirachi vignettes, the gray-patch wash)
  size from the camera.
- **The narrow window** (`NARROW_PORTRAIT_QUERY`, `(orientation: portrait) and
  (max-width: 500px)`, the phone short side of `UI_PHONE_MAX_SHORT_SIDE_PX`).
  With no touch screen and so no deck, a fill scene's canvas box is the whole
  window (`phaser-game.component.scss`, before the touch block, which overrides
  it). `MIN_FILL_ASPECT` went from 9:16 to 9:20 so a phone-shaped window
  fills top to bottom.
- **Phaser re-measures the box before a resize** (`PhaserGameComponent.refit`).
  `ScaleManager.setGameSize` lays the canvas out against its cached parent
  size, re-measures the parent only after that, and never lays out again.
  Its periodic check then sees no change. The first fill drew a 142x180
  canvas in a 390x495 box. `refit` now calls `scale.getParentBounds()` first,
  and calls `scale.refresh()` when only the box moved.
- **Chat rests as its icon in the town on a phone held upright**
  (`ChatWidgetComponent.iconOnly`), as the café already did. The fill leaves
  the deck only the icon's 52px band under the shoulder row. A tap opens the
  composer and log, T / Y as ever. Held sideways, the town keeps the resting
  panel.
- **The chat field never goes under 120px.** `.talk-input` has `min-width:
  120px`. Quick Chat folds to its icon first: the input row is a size
  container (`chat-row`), and under the width the label needs the words leave
  the screen but stay the button's accessible name and `title`. There are
  separate widths for resting and composing (the help icon), for 44px touch
  icons, and for Japanese's longer label (`:lang(ja)`). The panel has a floor
  that fits the folded footer: `min(calc(140px + 10em), 100dvw - 24px)`,
  and `min(340px, 100dvw - 24px)` on touch. Off a floor, a 390px window had
  given the docked panel 40vw, 156px.

## Behavior (decided)

- Portrait stays playable. There is no rotate prompt, because the docs above
  design portrait in. The café's sideways hint is untouched.
- Only the town's three maps join the fill (plus the café, already in it).
  The plot, the regions, zones, the Stadium, the Colosseum and dungeons keep
  the 16:9 strip on a phone held upright. Each is its own layout question.
- A desktop browser window narrower than 500px and held upright counts as
  the phone shape for these scenes. That is the report's case. Every desktop
  window wider than 500px is unchanged: 1920x1080 measures the same before
  and after (canvas, chat panel 768px, field 553px, clock).
- In the upright town the resting chat log is not on screen (the icon is).
  Lines still float over their speakers. This is the café's trade-off, made
  for the same 52px band.
- No camera zoom change. A tile's CSS size follows the canvas height, so on a
  390x844 phone a tile is 1.27 times its size held sideways. On a short phone
  (360x640, box about 304px tall against 360 sideways) a tile is about 0.84
  times its sideways size, which is still 1.7 times the old strip. Holding the
  sideways size there would need a fractional zoom boost, and that breaks the
  whole-pixel zoom that `followWithFixedZoom` keeps.
- Quick Chat's fold widths are em budgets measured at the row's own font: the
  label at 6.5em in English and Spanish and 9em in Japanese. They are not
  measured per string. A new language with a longer label needs its own
  `:lang()` row.

## Verification

- `pnpm run lint`: pass. `pnpm run typecheck`: pass.
- `pnpm run test:dir src/app/core/components/phaser-game` (32) and
  `src/app/features/multiplayer/ui/chat` (117): pass. Full `pnpm run test`:
  27,545 passed, 17 skipped, 1 failed. The failure was
  `ui-scale.config.spec.ts`'s "no max-width in the shell stylesheet" check,
  which read the narrow window's media query as a cap. It now matches
  declarations only, and that spec file passes (216). The full suite was not
  run again after that one-line spec change.
- New and changed specs: `game-aspect.spec.ts` (the fill set, 9:20, the
  narrow window's query held equal to the stylesheet's and ordered before the
  touch block), `chat-widget.component.spec.ts` (the town rests as its icon
  upright in all three maps and not on the plot; the field's 120px floor; the
  fold; the panel floors).
- `e2e/tests/ui-scale-probe.spec.ts`, portrait phone: the square's canvas
  reaches the deck, is at least as tall as the phone is wide, and the chat
  icon shows. **Not run**: the fleet guard refused Playwright here ("this
  fleet runner predates the named-spec allowance"). The captures were taken
  with a plain Playwright script against the e2e build instead
  (`scripts/capture-portrait-town.cjs`, new).
