# Title and intro films: recapture for the current game (partial)

Fleet job 6605, 2026-11-21. Review cuts only: nothing went to the CDN, and
`title-registry.ts` is untouched (`TITLE_FILM_CUT` / `TITLE_SCREEN_FILM_CUT`
are still `v-town-v5*`).

## Where it stopped, and why

**The two films are not rendered.** `render.mjs` draws every frame in
Playwright's Chromium, and so does `title-capture`. Midway through the intro
render the fleet runner killed the process tree and ruled out any further
Playwright-driven run in a fleet job. Everything up to the render is done and
committed. What is left is two commands, on a box that is not a fleet job
(the operator's shell, from `apps/pmd-online/`):

```bash
export PMD_LOCAL_ASSETS=/workspace/apps/pmd-online/local-assets   # the captures and songs below live there
node scripts/title-film/render.mjs v-town-v6 --workers 3          # ~45-60 min on a 4-CPU box (blur 10)
node scripts/title-film/render.mjs v-town-v6-title --workers 3    # ~20 min (blur 2)
node scripts/title-film/render.mjs v-town-v6 --sheet --step 0.5   # contact sheet of the intro
```

Outputs: `local-assets/video/film/title-intro-v6.{mp4,webm,jpg}` and
`title-screen-v6.*`, with the same songs, lengths and encodes as the live v5
cuts (film.json copies them). Measured here: one intro frame at blur 10 costs
~7 s per worker.

E2E was left to CI. No e2e suite was run.

## What there is to look at now

In `docs/handoffs/2026-11-21-title-films/`:

- `board-v6-11.6s.jpg`: the intro at 11.6 s, all eight new notices pinned up,
  rendered from the real composition with the re-shot clips (frame 696 of
  the film).
- `title-loop-v6-12s.jpg`: the title loop at 12 s on today's square.
- `captures-2026-11-21.jpg`: three frames from each clip re-shot on
  2026-11-21: `camp3d`, `colosseum`, `cafe`, `fishing`, `stadium`, `post`
  and `boss-tiny-woods`.

The clips themselves are in `/workspace/apps/pmd-online/local-assets/video/capture/`.

## The shipped cuts are v5, not "final"

The ticket names `v-town-final` / `-title` (2026-10-03). The live cuts are
`v-town-v5` and `v-town-v5-title` (`2026-10-27.1`), on the Rescue Team DX
songs (the intro is 19.0 s; the loop is 2069 frames, 34.483 s). "Keep the
songs" is read as the DX songs, and "the same length class" as 2069 frames.
v6 keeps both.

## Shot list: intro `v-town-v6` (19.0 s) against the live v5

| time | shot | v6 against v5 |
|---|---|---|
| 0.00–3.40 | the square by day, Pelipper's letter, Chikorita and Totodile on the bridge | unchanged code; the square, keepers and light are read from today's CDN square-v5 contract |
| 3.30–5.90 | 100+ DUNGEONS, numerals filled with rooms | unchanged; still true (104 dungeons, `numbers.json` re-read) |
| 5.85–7.07 | Bidoof, "You have come here to destroy me" | **re-shot**: today's boss scene, the portrait standing beside the story box |
| 6.95–7.95 | Rayquaza over Sky Tower | unchanged (drawn from the sprite atlas) |
| 7.88–9.75 | Groudon in Magma Cavern | unchanged (the dungeon's own lava) |
| 9.15–12.62 | the Job Board, eight notices | **re-cast**, table below |
| 12.0–19.0 | evening, dusk, lamps, the wordmark, night, white | unchanged |

| slot | v6 notice | source | live v5 notice |
|---|---|---|---|
| 1 | BUILD | `camp3d`: a decorated yard on the Forest camp in 3D (campfire, lantern post, picnic blanket, market stall, fountain, flower bed, Pikachu statue, bench) | PARTY UP |
| 2 | PARTY UP | drawn panel (real sprites and tileset) | FISH |
| 3 | FISH | `fishing`: the bite and the new reel-in meter on Whiscash Pond | DANCE |
| 4 | COLOSSEUM | `colosseum`: Marowak's 30-a-side Final | BUILD (2D garden room) |
| 5 | COOK | `cafe`: a real shift in Spinda's Café | COOK (drawn card art) |
| 6 | DANCE | `stadium`, re-shot | SPAR (drawn) |
| 7 | TRADE | `post`: the Trade Post's whole market panel, re-shot | TRADE |
| 8 | SPAR | drawn panel | RAID (four-client P2P capture) |

The title loop `v-town-v6-title` is the v5 loop's code. Its square comes
from the contract, and `town-v5/check-crowd.mjs` passed against today's
contract (17 standing, 12 walkers clear). The keepers' species match
`square-stations.ts`.

## Behavior (decided)

- **BUILD goes first on the board**: it is the headline change, and the top
  left slot is the first one read and the first one pinned.
- **RAID is dropped and SPAR (drawn) takes the slot.** The raid clip needs
  four real clients pairing over the public Nostr relays (the
  `multiplayer` beat), which this box could not afford next to the 3D
  captures, and the old clip was not on this box.
- **The 3D captures use the High video preset** (`pmd:graphics`), what Auto
  gives a player with a GPU. On SwiftShader, Auto picks the `software` row.
- **The Colosseum shows its 2D view.** The beat leaves the renderer on its
  3D default, but under SwiftShader the arena drew in 2D. 2D is a player
  option, and the Final reads clearly in it.
- **Crops** went through three review passes on rendered stills. The board
  showed clipped text twice (the café's title, a Trade Post line), and both
  are reframed so no word or sprite is cut at a notice's edge.
- **The intro's choreography is unchanged.** The owner's "remade better,
  smooth animation first" (2026-11-01) is not attempted here: without a
  render, motion cannot be reviewed. Everything the board animates (drop,
  settle, shrink back into the town) is the live cut's.

## Pipeline fixes and findings

- `pnpm run e2e:build` needed `pnpm run generate:contracts` and
  `pnpm exec turbo run build --filter=@singularity/pmd-capture` first, in a
  fresh worktree.
- `capture.mjs home` (the 2026-10-03 garden room) hangs in setup on the
  current build. v6 does not use it; `camp3d` replaces it.
- Decorate over the 3D camp (the editor docked beside the camp view) crashed
  the page, or failed the view with "3D view failed (timeout)", under
  SwiftShader. `camp3d` stages the yard in the 2D editor, then reloads onto
  the 3D camp.
- From inside the house, `__pmdTestApi.openPlot()` returns false, and after
  the yard editor closed the walker did not respond to the arrow keys.
- The "The 3D view stopped working" notice rendered in a serif fallback font
  in the e2e build (seen once, in a probe).

## Files

- `scripts/title-capture/beats-v6.mjs`: the `camp3d`, `colosseum` and
  `cafe` beats, registered in `capture.mjs`; their parameters are in
  `edit.json` `shots`.
- `scripts/title-film/page/variants/town-v6.js`: the review variant (board
  notices and crops).
- `scripts/title-film/film.json`: cuts `v-town-v6` and `v-town-v6-title`.
- `scripts/title-film/README.md`: the "Recapture for the current game"
  section.
