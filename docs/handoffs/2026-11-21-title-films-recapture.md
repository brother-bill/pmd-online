# Title and intro films: recapture for the current game (in progress)

Fleet job 6605, 2026-11-21. Review cuts only: nothing goes to the CDN, and
`title-registry.ts` is not touched.

## What the ticket got wrong about the shipped cuts

The ticket names `v-town-final` / `v-town-final-title` (2026-10-03). The live
cuts are `v-town-v5` (`TITLE_FILM_CUT`) and `v-town-v5-title`
(`TITLE_SCREEN_FILM_CUT`), version `2026-10-27.1`. They use the Rescue Team DX
songs (`rescue_team_dx/1-1-intro`, 19.0 s, and `1-2-title-screen`), and the
loop is 2069 frames (34.483 s, `TITLE_SCREEN_LOOP_FRAMES`). "Keep the songs"
therefore means the DX songs, and "the same length class" means 2069 frames.

## Step 1: does the pipeline still run (verified)

- `pnpm run e2e:build` needed two stale prerequisites rebuilt first:
  `pnpm run generate:contracts` (repository root) and
  `pnpm exec turbo run build --filter=@singularity/pmd-capture`. After that it
  builds.
- `title-capture` runs against that build: `numbers` (104 dungeons, 1025
  Pokémon, 835 moves, 842 items, 62 IQ skills), `bosses` (Tiny Woods only:
  `BOSSES_ONLY=tiny-woods`), `fishing`, `stadium` and `post` all filmed
  cleanly on 2026-11-21.
- `home` (the 2026-10-03 garden room beat) hangs in setup. It films the 2D
  room the 3D camp has replaced, so it is being replaced, not repaired.
- Outputs land in the top checkout's `local-assets/`
  (`/workspace/apps/pmd-online/local-assets/video/capture/`), which was empty:
  no old captures, no soundtrack mirror.

## Step 2: what the shipped intro shows that is out of date

| shot | in the 2026-10-27 cut | today |
|---|---|---|
| Bidoof (`boss-tiny-woods`) | the arena with the old story box | portrait sits beside the box (cutscene staging), re-shot |
| FISH notice (`fishing`) | one press lands the catch | Whiscash Pond has a reel-in meter ("Hold to reel") and a new HUD bar (Log, Rods & Prizes, Leave) |
| BUILD notice (`home`) | the 2D garden room | bases stand on the seven 3D camps, 3D by default |
| COOK notice | drawn card art (`art.js`) | Spinda's Café is a real, playable kitchen |
| SPAR notice | a drawn Riolu-vs-Machop panel | Marowak's Colosseum: an army run in a 3D arena |
| TRADE notice (`post`) | the Post's market | the Trade Post now has Market, Sell, Vault, Imports, Parcels tabs |
| DANCE notice (`stadium`) | Stadium Rave | still current, re-shot |
| PARTY UP | drawn panel | still drawn (no capture) |
| RAID (`mp-boss`) | four real clients | needs the four-client P2P beat |

The square (v5) keepers are read from the CDN contract's `stations`, and they
match `square-stations.ts` today.

## The 3D camp, captured headless (findings)

- SwiftShader gives WebGL2, so the camp draws. On Auto it picks the
  `software` row; the capture stores `pmd:graphics` = `{ v: 1, mode: 'high' }`
  instead (shadows, AO, bloom, dense grass), which a player with a GPU sees,
  and it still loads in under a minute because capture steps frames.
- Decorate over the 3D camp (F walks into the house and opens the yard editor
  over the camp) crashed the page or failed the view ("3D view failed
  (timeout)") under SwiftShader. So the yard is staged in the 2D editor (camp
  and home renderers stored as 2D), saved, the page reloaded with
  `pmd:camp-renderer-v2` = `3d`, and the camp is filmed in its 3D walk.

## Status

Captures and the render are still in progress; this note is updated as each
step lands.
