# Chat widget styles back under the 12 kB component budget

Job 7032 saw singularity's `test:build-sites-ci-sequence` fail on
pmd-online's production build at 1b188edab: `anyComponentStyle` over its
12 kB error budget by 336 bytes in
`src/app/features/multiplayer/ui/chat/chat-widget.component.ts`.

## Confirmed on main first

`ng build` (production) at ef5261250: `Budget 12.00 kB was not met by 336
bytes with a total of 12.34 kB`, a build error. The builder counts 1 kB as
1,000 bytes, and its number is the esbuild-minified CSS before view
encapsulation (12,336 bytes, reproduced exactly from the component's SCSS).

## What changed

Only removed weight, no values changed. The budget in `angular.json` is
untouched. Minified styles: 12,336 bytes to 11,203 (the build reports
11.20 kB).

- The local `.sr-only` rule is gone. `styles.scss` has the one global
  `.sr-only` with the same nine declarations, all `!important`, so the
  local copy could never win.
- The Quick Chat fold mixin (emitted eight times: four container queries,
  four more for touch) lost `white-space: nowrap`, which the label
  inherits from `.quick-btn`, and `.quick-btn { gap: 0 }`, which spaced
  nothing: an absolutely positioned label is not a flex item, so the icon
  is the button's only item.
- The HUD panel chrome (frame, gradient, drop) is one Sass placeholder,
  `%hud-panel-chrome`, extended by `.chat-panel`, `.chat-icon.lib-game-btn`
  and `.chat-help`, so it is emitted once under a grouped selector. Each
  selector keeps its own specificity. The flat `background:
  var(--dhud-panel-bg)` fallback written before each gradient is gone:
  every browser in `.browserslistrc` draws gradients, so it never applied.
- `.chat-panel .lib-game-btn` and `.chat-help .lib-game-btn` share one rule
  for their em box (padding, radius, border width). The help keeps its own
  `font-size: 1em`.

## Behavior (decided)

- Grouping the chrome moves `.chat-icon`'s and `.chat-help`'s frame earlier
  in the sheet. No rule between the old and new spots sets a border,
  background or shadow on either: `.chat-icon` is the alternative to the
  panel (`iconOnly()`), never inside it.
- The 4 kB `anyComponentStyle` WARNING is still printed for this component
  (11.20 kB), as it is for about 25 other components and ngx-ui files in
  the same build. Getting under 4 kB means cutting two thirds of the sheet,
  which no amount of dead or duplicate weight covers. The rest is the
  widget's real layout (dock, touch and container queries). The error
  budget, the one that fails the deploy, now has 797 bytes of headroom.
- I did not touch `--lib-game-btn-display`-driven declarations (`display:
  inline-flex` and centering on the chat's buttons) even though ngx-ui's
  `.lib-game-btn` states them. The generated theme sets the token to
  `inline-block` in one scope, so they are not provably redundant.

## Verification

- Production `ng build`: no budget error for this component (warning only,
  above).
- `pnpm run lint`, `pnpm run typecheck`: pass.
- `pnpm run test:dir src/app/features/multiplayer/ui/chat`: 3 files, 122
  tests pass. The other specs that read this file pass too
  (`ui-scale.config.spec`, `ui-colours.config.spec`, `hud-dock`,
  `hub-solo-chat`). Full `pnpm run test`: 1,683 files, 31,602 passed,
  17 skipped.
- Before/after in the e2e build, the square through
  `@singularity/pmd-capture`'s `bootToHub`, at 390x844 touch, 844x390
  touch, a 390x844 window and 1920x1080, each resting, composing and with
  the help open (12 states). Every element under the widget, the docked
  panel and the help pane had the same rect and the same computed style
  before and after. The single exception is the folded Quick Chat button's
  `column-gap`/`row-gap`, now the ngx-ui token instead of 0, with no rect
  moving. Pixels inside the chat panel match. The only differing pixels
  are on its rounded corners, the strip above it where the "CHAT" tab
  rides, and its translucent drop, where the animated town shows through.
  The phone and desktop composing captures are in
  `docs/review/chat-widget-style-budget/`.

## Still blocking `pnpm run build`

With the budget error gone, `pnpm run build` now reaches
`scripts/boot-js.mjs`, which fails: the boot closure is 11,923 KB against
`BOOT_JS_BUDGET` 11,776 KB (147 KB over). The largest chunks are
`@pkmn/dex` (1,780 KB), Phaser and the generated contracts catalogs. This
change only deletes CSS, so main is over too, and the budget error was
hiding it. It is outside this ticket and is filed as a follow-up.
