# Connection banner: styled, dismissible, clear of the HUD

The operator's capture (2026-11-23, an e2e build with no API, ~6 minutes
in): the "can't reach / slow" banner over the 3D camp drew in the browser's
default serif, black text, no background and a 1px box, across the camera
bar. Code: `src/app/features/multiplayer/ui/connection-banner/`, and in
ngx-ui `components/game/lib-game-notice/` and
`services/connection-health/connection-health-banner.component.ts`.

## Why it was unstyled

It was not the 3D camp, a lazy chunk or encapsulation. ngx-ui's banner is
`lib-alert-banner`, which colors itself from the `--ui-*` palette. ngx-ui's
retro look declares that palette only under `html.look-retro.light|dark`,
and this page never gets that class (styles.scss already says so for
`--pmd-button-text`). `<body>` sets no font either. So the banner was
unstyled in every scene. The probe reproduced it in the square, the dungeon
and the camp: computed `font-family: "Times New Roman"`, background
`rgba(0,0,0,0)`, color black. It also lay across the dungeon's floor pill
and the camp's camera bar.

## What changed

- **ngx-ui `lib-game-notice`** (new primitive, with a spec and a story): a
  game-styled notice strip with title, description and action slots, a
  catch-all slot, a tone (`info` / `warn` / `error`: icon, edge stripe,
  `role` and `aria-live`) and an optional dismiss `libGameBtn` that emits
  `dismissed`. It states its own panel, text color and font
  (`--lib-game-notice-*` tokens, with dark defaults whose accents hold
  4.5:1). Its box lets clicks through, and its actions take them, with a
  24px floor.
- **ngx-ui `lib-connection-health-banner`**: `look="game"` renders the
  notice, `dismissible` / `dismissLabel` add the dismiss, and placement is
  tokens (`--lib-connection-health-banner-top|bottom|left|right|max-width|align|z`).
  The default look and placement are unchanged. `lib-alert-banner`'s
  dismiss button now sets `pointer-events: auto`, so it can be clicked
  inside the banner's click-through host.
- **pmd `ConnectionBannerComponent`**: `look="game" dismissible`, with the
  dungeon HUD's panel family (the gradient, the soft frame, the game font,
  `--pmd-warn` / `--pmd-info`). It is a canvas sibling with one magnified
  font size, `max(--pmd-hud-text-floor, 12px × --ui-magnification)`, so it
  is off the `NOT_MAGNIFIED_HERE` exemption in `ui-scale.config.spec.ts`.
  New key `connection_health.dismiss` (en, es, ja). It is passed to the
  notice as a key, and the notice resolves it through ngx-ui's optional
  translate pipe. An ngx-translate pipe in this component broke
  `app.component.spec.ts`, which renders the banner without
  `TranslateModule`.
- **Stacking**: a new rung, `--pmd-z-connection: 910`, over every scene and
  full view and under the dev tools and CDK's dialogs. The lib's default
  (2147483000) drew the notice over a modal's Resume and Abandon buttons on
  an 844x390 phone.

## Behavior (decided)

- **Placement on a pointer screen**: top center, `3.3em` down and at most
  `30em` wide. Measured on the e2e build: the camp's camera bar ends 2.95em
  down (it is em off the same magnified size), the dungeon's floor pill
  2.2em. At 1920x1080 the notice is 420–1500 x, 119–286 y; at 1280x720 it
  is 280–1000 x, 79–191 y. That keeps it between the dungeon's status panel
  and its map, and clear of the square's clock.
- **Placement on a touch screen**: the band the touch deck already
  publishes for the story box (`--pmd-story-inset-*`, touch-deck-band.ts).
  Sideways it takes the top of the middle column, under the chat dock.
  Upright it takes the bottom of the band, above the stick and the
  diamond. Measured: 844x390 at 180–664 x, 147–225 y; 390x844 at 546–624 y
  in the dungeon and the camp, and 428–506 y in the square, where the deck
  has no band and the story fallback is the canvas above the shoulder row.
- **Dismissal** holds while the state holds. The notice shows again when
  the state changes (slow to unreachable, or clear and then slow again),
  because the player has read that notice, not every later one. Once it is
  dismissed, Y is the game's again: `padReaches` reads the lib banner's
  `visible()`.
- **The link's focus ring** is the app's game ring (`a[href]:focus`): 2px
  gold `#ffd76a`, inset 3px, on the navy panel. It was measured focused in
  the probe and is visible in the capture.
- The 2560x1440 and other scenes (café, Colosseum, pond) were not measured.

## Verification

- ngx-ui: `ng test --include` over lib-game-notice, connection-health and
  lib-alert-banner passed (25 tests). eslint, the four lib lint scripts,
  `typecheck`, and the storybook tsconfig for the two story files are clean.
- pmd: `pnpm run lint` and `pnpm run typecheck` are clean. `test:dir` over
  the connection-banner folder (13 tests) and `src/app/shared/config` passed.
  Full `pnpm run test`, the second run after the translate fix: 28,915
  passed, 1 failed, 17 skipped. The failure was `tutorial-floor.spec.ts`'s
  50-seed test, which timed out at its 5s limit under the full run's load.
  It passes alone (`test:dir`, 12 of 12) and passed in the first full run,
  and this change does not touch it. The first full run's 8 failures (7 in
  `app.component.spec.ts`, which has no `TranslateStore`, and 1 in this
  spec's CSS regex against AOT output) are fixed; both files pass.
- The probe captures predate two changes: the z rung and the dismiss label
  moving to a key. Neither moves the notice, and the specs cover both. I
  did not rebuild and re-probe after them.
- Runtime: an ad-hoc Playwright probe (not committed) on the e2e build,
  with `/api` answering 503, in the square, Tiny Woods and the forest camp
  in 3D at 1920x1080, 1280x720, 844x390 and 390x844 (the last two with
  touch emulated). It found no overlap with any HUD control in any of the
  twelve frames. The one overlap it found, the dialog buttons at 844, is
  what led to the z rung above.
- No e2e spec was added or run. This runner sets no `FLEET_E2E_STATE_DIR`,
  so the guard refuses every Playwright test run here. The layout facts are
  in unit specs instead.
