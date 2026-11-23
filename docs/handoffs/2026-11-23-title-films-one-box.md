# Title films: one box for the intro and the title loop, Skip inside the picture

Owner 2026-11-23, watching production: the title loop was stretched while the
intro was letterboxed, and the intro's Skip sat half in the black bar.

## What brought the stretch back

The title screen's painting was cover-scaled from the start (25625aac5,
`Math.max(camera.width / bg.width, camera.height / bg.height)`). #577
(de592d6fd, 2026-10-03) replaced it with the film's poster and loop drawn at
`setDisplaySize(camera.width, camera.height)`. That was exact while the game
was always 1920x1080. #1184 (929aa0dda, 2026-10-29) widened the game to the
window, up to 22:9, and from then the same line stretched the 16:9 loop
across the wider camera. The intro's `<video>` kept `object-fit: contain`
over the same box, so the two films stopped matching at every window that
is not 16:9.

## Behavior (decided)

- **Contain for both films**, never stretched. The brief's rule was "cover
  unless it crops the wordmark or the menu on a portrait phone", and it
  does. A touch phone's game is long side over short side, a 2.16:1 strip.
  Cover would lose 96 of the 1080 rows top and bottom there and 129 at 21:9,
  which grazes "PMD" (it stands from about row 90) on the phone, cuts it at
  21:9, and drops the intro's burned-in caption (row 992 and down) on both.

  | window | game box | contain (shipped) | cover |
  |---|---|---|---|
  | 16:9 | 16:9 | whole frame, no bars | the same |
  | 16:10 | 16:9, page bands outside the canvas | whole frame, no bars | the same |
  | 4:3 | 16:9, page bands outside the canvas | whole frame, no bars | the same |
  | 21:9 | 21:9 | side bars, 11.9% each | 129 rows lost top and bottom |
  | portrait phone (touch) | 2.16:1 strip | side bars, 8.9% each | 96 rows lost top and bottom |

- One function, `filmRect` (`src/app/shared/lib/video/film-fit.ts`), places
  both films. `TitleVideoService` sizes the `<video>` element to it (a
  ResizeObserver on the layer) and publishes it as `picture`. `TitleScene`
  places the poster and the loop with it (re-fit on every Phaser resize),
  over a black rectangle for the bars. The menu's painting fallback keeps its
  cover scale, because it is a backdrop, not the film.
- **Skip** is now `app-intro-skip` (`features/story/ui/intro-skip/`), an
  ngx-ui `libGameBtn` (secondary) with a `lib-game-glyph`: Enter on a
  keyboard, A on a pad, nothing on touch. It is mounted in the intro layer's
  host, one step above the film (`--pmd-z-intro-skip`, new in the stacking
  scale), inside a frame laid over `picture`, at the picture's bottom-right
  corner (2.5% / 5% inset). It has a 44px minimum target, the game focus
  ring, and a 70% black plate under its fill for contrast over any frame. A
  press skips through `TitleVideoService.onSkip`. Every other way to skip
  (Enter, Space, Escape, A, START, a tap anywhere) is unchanged. It fades
  with the picture as the old hint did. The font is magnified off
  `--ui-magnification` (30px at 1080p, the old size).
- `teardown()` now also forgets `prepare()`'s promise, so the test API can
  raise the layer again. Production still prepares once per load.
- Which cut plays and the `?v=` strings are untouched.

## Tests

- Unit: `film-fit.spec.ts` (the math, every named window through
  `gameWidthForViewport`), `title-film-fit.spec.ts` (the poster contained,
  the bars, the re-fit), `title-video.service.spec.ts` (the element sized to
  the picture, the Skip state and its listeners, teardown),
  `intro-skip.component.spec.ts` (the frame, the button, the press, the
  fade).
- e2e: a new desktop test in `ui-scale-probe.spec.ts` (not @smoke). At 1680x1050
  and 2520x1080 it holds the intro's `<video>`, the Skip frame and the title
  poster (and the loop when it plays) equal to `filmRect` of the canvas, and
  Skip's rect inside the picture. New test API hooks: `showIntroFilm`,
  `hideIntroFilm`, `titleFilmRects`.
  - **NOT RUN through Playwright test**: this runner predates the named-spec
    allowance, and the fleet guard refused it ("FLEET_E2E_STATE_DIR is
    unset").
  - Instead, a standalone Playwright probe script against the e2e build, with
    the same hooks and the same reads, measured:

    | window | canvas | intro video | title poster and loop | Skip |
    |---|---|---|---|---|
    | 1920x1080 | 1920x1080@0,0 | 1920x1080@0,0 | the same | inside |
    | 1680x1050 | 1680x945@0,52.5 | 1680x945@0,52.5 | the same | inside |
    | 1600x1200 | 1600x900@0,150 | 1600x900@0,150 | the same | inside |
    | 2520x1080 | 2520x1080@0,0 | 1920x1080@300,0 | the same | inside |

    The loop decoded in that browser too.
  - Not probed in a browser: a touch phone. Its box is covered by the unit
    math.
