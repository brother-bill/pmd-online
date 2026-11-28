# The link preview

`public/og-image.png` is the picture every shared link to the game shows
(Reddit, Discord, YouTube descriptions, chat apps, AI assistants), through
the `og:image` and `twitter:image` tags in `src/index.html`. It is 1200x630,
and it is shot from the game itself. No art is drawn for it.

- **The picture:** Pokémon Square at night (the town lighting pinned to
  21:30: lamps and windows lit, the night tint on). A crowd of twenty stands
  on the road, the plaza and the lawns: starters, fan favorites, and Suicune
  and Mew. The game draws them as party ghosts (`__pmdTestApi.stagePeer`),
  with shadows and no name labels. The square's own keepers and townsfolk
  stand where the story puts them.
- **The type:** the title screen's wordmark (`feature/ui/wordmark@2x.png`
  on the CDN, `BOOT_WORDMARK_2X`) centered in the upper third, and one line
  under it in the game's font with the title screen's byline treatment
  (cream on a heavy plum outline). A soft dark wash and an ellipse of the
  same dark sit behind them, so they read at thumbnail size. Nothing that
  has to be read comes within 60 px of an edge.
- **The pixels:** the square is drawn at camera zoom 2 on a 1920x1080
  canvas at device pixel ratio 1 and cut out 1:1, so every art pixel is a
  2x2 block of card pixels and nothing is resampled. Only the wordmark, a
  smooth render, is scaled. The card is then reduced to a 256-color PNG,
  Floyd-Steinberg dithered (`palette-png.mjs`), which keeps it under 300 KB
  (~270 KB; truecolor it was ~600 KB) without banding the lamp light.

`scripts/og-image/out/` also holds the second candidate, `og-fishing.png`:
Whiscash Pond's lake at night (the lake's palette pinned to its night stop),
the leader fishing off the jetty under the moon. The lake is 3D, so it is
rendered at device pixel ratio 2 and halved.

## Re-shooting it

From `apps/pmd-online/`:

```bash
pnpm run e2e:build                      # the build carries __pmdTestApi (debugHooks)
pnpm run og:image                       # → scripts/og-image/out/og-plaza.png, og-fishing.png
pnpm run og:image -- --publish plaza    # …and copy that card to public/og-image.png
```

`--only plaza` or `--only fishing` shoots one. It needs the CDN, since the
wordmark, the square's contract and the sprites come from it, and one
headless Chromium. Each card takes under a minute on the fleet box.
`out/*-shot.png` are the raw game shots before the type, kept for a look and
never committed. After publishing, look at the card at full size, at
600x315 and at 300x157 (the sizes Discord and Reddit show) before committing
it.

## What the script refuses

The capture stops, saying why, rather than shoot a card that breaks a rule:

- **a body on a collider, at a station or on another body.** `crowd.mjs`
  holds the crowd and checks it against the live square's contract
  (`feature/hub-world/square-v5/square-v5.json`): its colliders, with the
  walker's 16x16 feet box, and its stations (doors, counters, the board),
  within 36 px. Then it checks against the townsfolk the scene actually
  stood up (`__pmdTestApi.squareTownsfolk()`). A re-cut square or a new
  townsperson in the way fails the run.
- **a crowd off its spots.** Presence on the wire is in the shipped
  square's px, and square v5 maps it (`square-presence.ts`), so each ghost
  is staged, read back where it was drawn and moved by the difference. A
  ghost that does not settle within a quarter pixel fails.
- **a walk-up prompt in the frame.** The player's own walker is parked out
  of the frame on the south road. A ghost or a station within the walk-up
  radius would put an `[E]` over it.
- **a crop between pixels,** or a camera not at zoom 2.

To change who stands where, edit `CROWD` in `crowd.mjs` (`pnpm run
test:og-image` checks the table's own rules offline) and re-shoot. The frame
is `PLAZA_FRAME`, and the type's sizes and colors are `LAYOUT` in
`compose.mjs`.
