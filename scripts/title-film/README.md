# Title film

The title intro (`video/title-intro.mp4` on the CDN, played on every load —
doc 40 §3), the long trailer, and the wordmark the title screen draws. They
come from **one motion-graphics composition**, rendered frame by frame:

| file | job |
|---|---|
| `film.json` | the cuts: length, song (file, splice segments, loudness), ending, encode caps. **`cuts.intro` is the app's contract** — see below |
| `assets.mjs` | fetches everything the film draws into `local-assets/film-cache/` and writes its `manifest.json` |
| `page/` | the composition: a plain page the renderer drives (`engine.js` runtime, `kit.js` building blocks, `scenes.js` + `scenes2.js` shots, `art.js` drawn card art, `cuts.js` the two timelines) |
| `render.mjs` | page → frames → one encode: parallel workers, the song, mp4 + webm + poster; also stills, contact sheets and the logo |
| `audio.mjs` | the cut's song: spliced, one flat gain to the loudness target |

Nothing it produces is committed. Caches and outputs live in
`apps/pmd-online/local-assets/` of the owner's checkout (or
`$PMD_LOCAL_ASSETS`), which is also where the soundtrack mirror and
title-capture's gameplay clips already are.

## End to end

From `apps/pmd-online/`:

```bash
# 0. once: the gameplay clips the film shows in its panels and cards
#    (scripts/title-capture — see its README; ~30 min, sequential)
node scripts/title-capture/capture.mjs numbers hub dungeons stadium bosses multiplayer \
    fishing home casino dojo post

# 1. sprites, portraits, paintings, tilesets, particles, fonts, clip frames (~1 min, cached)
node scripts/title-film/assets.mjs

# 2. the films (~5 min for the intro, ~15 for the trailer, on this box)
node scripts/title-film/render.mjs intro
node scripts/title-film/render.mjs trailer

# 3. the wordmark (2× PNG, transparent)
node scripts/title-film/render.mjs --logo
```

Outputs, in `local-assets/video/film/`: `title-intro.{mp4,webm,jpg}`,
`trailer.{mp4,webm,jpg}`, `logo.png`.

While working on a shot:

```bash
node scripts/title-film/render.mjs intro --stills 3.7,8.5,16.2   # PNGs of single frames
node scripts/title-film/render.mjs trailer --sheet --step 1      # contact sheet, a frame a second
node scripts/title-film/render.mjs trailer --from 44 --to 52 --preview   # half-res, 30 fps, quick
```

## Why it is built like this

**Every frame is a pure function of its time.** The page has no CSS
transitions or animations and no animation loop: `film.seek(t)` sets every
style the frame needs from `t` alone, waits for that frame's images to
decode, and resolves; the renderer screenshots it. So the film can be split
across several browsers (`--workers`) and still be one film, and any single
frame can be rendered for review without playing up to it. A "random"
scatter uses the seeded `rng()`, never `Math.random`.

**The game's own art, composed.** Sprites and portraits are the CDN's
PMDCollab atlases; the 104 dungeon floors are generated rooms painted in
each dungeon's real tileset with the game's own 47-rule autotile table
(`kit.js`, ported from `dungeon-tile-selector.ts`); the Square's callouts
pin the real station coordinates (`square-stations.ts`); the counts on
screen (dungeons, moves, items, IQ skills) come from the registries
through title-capture's `numbers.json`, never typed. Gameplay is shown as
footage inside frames and cards — the captures title-capture already
films — so nothing is staged that the game does not do.

**Two cuts, one design.** `cuts.js` places the same shot factories on two
songs' beat grids:

- **intro** — Blue Rescue Team `1-1-intro`, 19.0 s, ~123 bpm: beats every
  0.488 s to 7.82, one silence at 7.9–8.0, the downbeat at 8.11 (the roar
  lands on it), final chord 15.84 (the logo lands on it), let go at 17.25
  (the wash to white starts). The owner's 2026-09-23 pacing rule holds: no
  shot under two seconds except a boss roar — the beat moves things INSIDE
  shots (callouts, counters, cards) instead of cutting.
- **trailer** — Explorers of Sky `1-1-pokemon-exploration-team-theme`,
  130 bpm exactly (beat 0.4615 s, bar 1.846 s, downbeats at 0.015 + 1.846n),
  spliced to 65.2 s by dropping one 8-bar repeat (47.55 → 62.32, both
  downbeats; the two sides were matched by self-similarity of chroma and
  band energy, score 0.95). Its big hit lands at 48.94 ("MULTIPLAYER").

**The intro's contract** (`title-intro-edit.spec.ts` holds it):
`cuts.intro.duration` = `TITLE_INTRO_SECONDS`, `cuts.intro.song.url` =
`INTRO_BGM`'s track, and it ends in white. Changing the length or the song
is a deliberate edit in both places.

**The film hands over to the title screen.** The intro's last shot is the
title screen: the same night sky and ray strength, the same three hills
(`TITLE_GROUND` here = `TITLE_SKY.hills` in `title-sky.ts`; `title-sky.spec.ts`
compares them), the rescue team on the ridge, and the wordmark at
`TITLE_LOGO_POSITION`. The title screen draws `logo.png` — which this
pipeline renders from the same DOM as the film's logo — so the white wash
between them hides the cut.

## Rendering, memory, speed

This box renders in software. A 1080p frame costs ~0.5–1 s per worker; the
default is `cpus / 3` workers (8 here). Each worker streams PNGs into its
own near-lossless x264 segment, and the segments are joined and encoded
once. Gameplay frames are decoded uncached (a 1080p frame is ~8 MB; caching
them grew a worker by gigabytes over the trailer and timed a screenshot
out). A frame over 4 s is logged as slow; a failed frame is retried twice.

Encodes: mp4 is H.264 High, yuv420p, faststart, CRF and `maxrate` per cut
(`film.json`); webm is VP9 with a 3 Mbit/s target; the poster is the frame
at `poster`.

## Uploading (the owner's step)

The app asks for `video/title-intro.mp4?v=<TITLE_INTRO_VIDEO_VERSION>` and
`feature/title/logo.png?v=<TITLE_LOGO_VERSION>` (`title-registry.ts`). The
query is part of Cloudflare's and the browser's cache key, so **bump the
version string with every new upload** — upload, bump, ship; never purge.
Bucket, profile and endpoint are as in `scripts/title-capture/README.md`
("Uploading"). From `apps/pmd-online/local-assets/video/film/`:

```bash
CC="public, max-age=31536000, immutable"
aws s3 cp title-intro.mp4  s3://pmd-online-images/video/title-intro.mp4  --profile r2-prod --content-type video/mp4  --cache-control "$CC"
aws s3 cp title-intro.webm s3://pmd-online-images/video/title-intro.webm --profile r2-prod --content-type video/webm --cache-control "$CC"
aws s3 cp title-intro.jpg  s3://pmd-online-images/video/title-intro.jpg  --profile r2-prod --content-type image/jpeg --cache-control "$CC"
aws s3 cp logo.png         s3://pmd-online-images/feature/title/logo.png --profile r2-prod --content-type image/png  --cache-control "$CC"
```

Order does not break anything. Uploaded before the app change deploys, the
old build keeps asking for its old `?v=` (served from the edge while it is
cached, the new file once it is not — either film ends in white, which the
old title screen fades in from). Deployed before the upload, the new title
screen draws its text logo and plays no film until the files land.

The trailer (`trailer.mp4`) is not played by the app and is not uploaded
with these.

## The boot wordmark

The loading screen draws the film's wordmark on its own (doc 40 §1.1). It
is cut from a 4x render of the same logo, so the 2x file is a downscale.
The mark is type alone, so it needs the fonts and none of the gameplay
capture (a minute, not half an hour):

```bash
node scripts/title-film/assets.mjs --fonts                                 # film-cache/fonts only
node scripts/title-film/render.mjs v-town-final --logo town-final --dpr 4   # logo-town-final@4x.png
bash scripts/export-boot-wordmark.sh   # local-assets/ui/wordmark{,@2x}.png + index.html's inline copy
```

Upload from `apps/pmd-online/local-assets/ui/` (owner's step):

```bash
CC="public, max-age=31536000, immutable"
aws s3 cp wordmark.png    s3://pmd-online-images/feature/ui/wordmark.png    --profile r2-prod --content-type image/png --cache-control "$CC"
aws s3 cp wordmark@2x.png s3://pmd-online-images/feature/ui/wordmark@2x.png --profile r2-prod --content-type image/png --cache-control "$CC"
```

The render is deterministic: the export leaves `index.html`'s inline copy
byte-identical when the mark has not changed. A missing file is not
quiet: the app falls back to that inline copy, but `pnpm run
validate:boot-assets` (in `validate:content`, so every PR and deploy)
fails until both are on the CDN at the current version. A re-cut bumps
`BOOT_WORDMARK_VERSION` (`title-registry.ts`), re-runs the export (which
rewrites the inline copy too), and uploads before the PR can go green.

## Round 3 (2026-10-02): `page/variants/town-r3/`

The owner picked round 2's **town-diorama** and asked for fixes and
additions. Round 3 lives in `page/variants/town-r3/`, which the final and
v5 cuts below are built on. The four rejected round-2 variants
(`storybook`, `editorial`, `town-diorama`, `descent`) and round 3's own
review cuts (`v-town-r3`, `-cards`, `-descent`, `-full`, `-title`) were
deleted on 2026-11-14 with their `film.json` cuts; git history has them.

| file | job |
|---|---|
| `town-r3/core.js` | the diorama, fixed: `DEFAULT_PLAN` (the town's own clock), `makeIntro(M, { plan, inserts })`, `makeTitle(M, { plan, crowd })` |
| `town-r3/cards.js` | the Job Board insert: the board grows out of the town's Job Board prop and eight notices (gameplay captures) pin onto it, one per beat |
| `town-r3/magma.js` | the Magma Cavern insert: the dungeon's real animated lava (DTEF frames from the atlas, at 60 / ticks fps), Groudon's roar on 8.11 |
| `town-r3/crowd.js` | the title screen's crowd: walkers, a chase, standing groups, chat bubbles and emotes, all loop-safe |

What changed, and why:

- **Dusk falls earlier, and Ampharos waits for it.** Round 2 lit his lamp at
  12.46 with the dusk grade at 6 %, so he glowed in daylight. Each cut's
  `PLAN` sets `dusk` [from, to], `amph`, and one `build` time per building.
- **Windows without black rims.** `windowBlobs` fills pixels under 0.2
  luminance (was 0.16) and collects two rim rings of dark frame pixels next
  to each opening, which `litCanvas` paints a darker amber; the soft glow
  per opening is wider (7–16 map px). The black ring round every lit window
  at dusk is gone.
- **Inserts cover the town; they do not stop it.** The town scene runs the
  whole 19 s underneath, so the afternoon passes behind the notices and the
  cut back lands later in the day.
- **The title loops.** Round 3's title is exactly 1859 frames (30.983 s)
  of the 30.99 s title song with no fade. Every periodic motion is snapped to
  a whole number of cycles per loop (`Town.update`'s `q`), every sprite
  animation is time-scaled to fit whole cycles (`Actor.draw`'s loop remap),
  walkers wrap off screen, and no bubble straddles the seam. Play it with
  `loop` and the last frame runs into the first.
- **One loudness.** The intro and the title are both mastered to −16 LUFS,
  the title song's own level (the game plays that file unaltered). Round 2's
  titles were −18, so its intros sounded 2 dB louder.

**Porting note (the app, not the film):** in the game the intro is still
much louder than the title music at the same sliders. `filmGain()`
(title-video.service.ts) caps the film at 0.3 × the player's music gain over
0.21, while `MusicService` plays the title song at 0.35 × music gain. At the
default sliders that is 0.3 against 0.0735, about 12 dB. When the chosen
intro ships, make `filmGain` follow the music service's own level
(0.35 × musicGain) so the two match by construction.

## Final (2026-10-03): `v-town-final`, `v-town-final-title`

The owner's last pass on round 3. Outputs `title-intro-final.*` and
`title-screen-final.*` in `local-assets/video/film/`.

```bash
node scripts/title-film/page/variants/town-r3/check-crowd.mjs   # the crowd vs the square's colliders
node scripts/title-film/render.mjs v-town-final
node scripts/title-film/render.mjs v-town-final-title
```

The intro (`variants/town-final.js` has the timeline): the Square in the
morning → **100+ DUNGEONS** (numerals filled with dungeon rooms; "100+" so it
stays true as dungeons are added; the 1 opens into Tiny Woods) → **Bidoof**
in that room, "You have come here to destroy me!" → a whip up to **Rayquaza**
over Sky Tower (strike on 7.32) → **Groudon** in Magma Cavern (roar on 8.11)
→ seven features on a sliding carousel (Party Up and Spar are drawn; Fish is
the new 3D lake and Build a re-filmed garden room — see below) whose last
slot is a window onto the town → evening → dusk → **night** (`PLAN.night`,
a cool multiply after the dusk grade) → Ampharos at 15.6, once it is dark →
the lamp-dot on the chord → the windows.

Both films now animate the Square the way the game does: the river's
shimmer (district-water-mask/-shimmer ported) and the flower beds and
signpost of HUB_AMBIENT_PROPS. The Xatu-side dome's top-left window lights.
Neither film carries "Press Enter", the footer or "by brotherbill": the
title screen draws those in code, for the player's input device.

The title's crowd lives in `town-r3/crowd-data.js`: standing groups,
walkers, fliers (Dragonite, Chatot, the Lati twins, the three birds),
apparitions (Darkrai in a mist, Mew in sparkles) and the purple Kecleon at
the TM counter (`Kecleon@0001`, fetched by `assets.mjs`'s VARIANT_SPRITES).
`check-crowd.mjs` fails on any spot or path that touches a collider or the
canopy in `public/maps/square.json` (copied to `square-collide.js`).

Re-filmed in title-capture (2026-10-03): `fishing` (the 3D lake no longer
casts on open; the beat casts) and `home` (a garden room: Tiny Woods walls,
Tiny Meadow floor, flower beds, a tea table). Captures land in the
TOP checkout's `local-assets/video/capture/`; copy them to the film's
`$PMD_LOCAL_ASSETS/video/capture/` and re-run `assets.mjs`.

### Final, second pass (2026-10-03)

- **Bidoof is the game's own scene.** title-capture `bosses` now films
  `boss-tiny-woods` (BOSSES_ONLY=tiny-woods; `skip: 3` clicks past the
  guardian's three "……" so filming starts on "NO! I don't believe you! You
  have come here to destroy me!"). The 1 of 100+ is filled with that clip's
  first frame, screen-fixed, so the 1 opens straight into the real arena.
- **The board is back, not the carousel.** Eight notices (Party Up, Fish,
  Dance, Build, Cook, Spar, Trade, Raid) drop onto their pins one per
  half-beat from 9.57, all up by 11.28 so they can be read together; on the
  12.01 beat the board shrinks back into the town's own Job Board
  (`makeCards({ settle: true })`).
- **Sunset before dusk** (`PLAN.sunset`): the town is orange when the board
  hands back to it, then dusk cools it violet, then night.
- The purple Kecleon is a keeper in core.js, so the intro has him too; no
  "MAGMA CAVERN" caption.
- Title: fliers are species whose Walk is a flight cycle (Butterfree,
  Wingull, Swablu, Togekiss — fetched by assets.mjs); the Lati twins pass at
  3 s, the birds at 17 s, Darkrai at 9 s, Mew at 12.6 s off the middle lane;
  Riolu, Torchic and Fennekin cross top ↔ bottom on the lanes the colliders
  leave open (the plaza's middle north of the road; x 390–410 and 574–578
  south of it).

### Encoding the finals (2026-10-03)

The first final renders were 8.7 MB (intro) and 11.3 MB (title loop) at
CRF 20. Re-encoded from the near-lossless segments at x264 `veryslow`,
CRF 29, AAC 96k they are **4.7 MB and 4.6 MB** (SSIM 0.946 / 0.968 against
the masters; no visible difference at 1:1 on the town, the lava, the board
or the bubble text). `film.json` carries that (`preset`, `crf`,
`audioBitrate`, and `webmBitrate: '0'` + `webmCrf: 47` for VP9 constant
quality, 4.6 / 4.0 MB), so a re-render produces them directly. The app
loads only the mp4. 30 fps was tried and rejected: the camera's whole-pixel
pans judder at half the rate.

### Encoding the v5 cuts (2026-10-25)

The owner found the v5 videos (`2026-10-24.2`) softer than the old ones.
What it was, measured on the title loop's frame 0:

- **Not the render.** K = 3 and the camera translate are whole pixels, every
  art canvas is a nearest ×3 copy (`crispOf`), and in the lossless stills
  88–95 % of the horizontal and vertical edge energy falls on one phase of the
  3 px grid (intro at 1.5, 12.6 under the sunset filter, 13.5 mid-pan, 16.0;
  the title at 0 and 10). The near-lossless master (x264 4:4:4 CRF 8) keeps
  83 % and 44 dB against the still. The smooth light map and its dither sit
  inside the blocks (|dx| inside a block 0.43, the same as the r3 town).
- **The final encode.** CRF 29 kept 67 % on the grid and 33.9 dB against the
  still; the 10-03 r3 town at the same CRF kept 35.8 dB, because v5 has more
  fine detail and more red and dark edges, which 4:2:0 and a high CRF smear
  together. At 4× nearest the CRF 29 frame visibly bleeds the reds and
  rounds the grass.
- **The fix, under the owner's 5.0 MB cap per mp4.** A CRF 21 build
  (11.8 MB) was sharp but was turned down for size. So both cuts are two-pass
  ABR aimed at the cap (`bitrate`, which render.mjs runs as pass 1 + pass 2,
  instead of `crf`), leaving ~1 % headroom (x264 lands within a few % of a
  two-pass target). `--encode-only` re-encodes the last render's segments, so
  tuning the encode does not need a re-render. The x264 settings that spend that budget well
  (`x264Params`) were measured against the master and against the lossless
  stills at matched frames: the title at 0, 10.25 and 20.5 s; the intro at
  1.5, 2, 3, 13.3, 14 and 16 s. "Grid" is the share of edge energy on the
  3 px block grid, in the town half.
  - **What ate the title's budget: keyframes.** At CRF 29, 16 I-frames (one
    every 2 s, `-g 120`) were 55 % of the file, on a loop where ~4 % of the
    pixels change from frame to frame. One keyframe for the whole loop
    (`keyint=1859:min-keyint=1859:scenecut=0`) frees it. Seeking never
    happens, and `loop` restarts on that keyframe. `qcomp=0.2` keeps the
    quality nearly constant, which suits a near-static picture, and
    chroma −4 keeps the reds.
  - **The intro** gains less: its keyframes were 22 % of the file, and its
    scene cuts and moving camera cost bits in every frame. `keyint=1140`
    (one keyframe; x264 codes the scene cuts as intra-heavy P-frames),
    `qcomp=0.2` and chroma −2 give it a little. The camera snap (below) is
    most of its gain.
  - **No help:** deblock −2/−3 or off, `psy-rd=1.0`, `aq-mode=3`, and
    `rc-lookahead=250` each moved SSIM by under 0.005 and were dropped.
  - There is no per-frame grain to remove. The light map's dither is static
    per texel, and walkers sit on whole screen pixels (as `roundPixels` does
    in the game at zoom 3).

| title loop | size | SSIM / PSNR vs master | grid | PSNR vs stills |
|---|---|---|---|---|
| CRF 29, `-g 120` (shipped `.2`) | 4.98 MB | 0.964 / 39.9 | 0.69 | 34.1 |
| 1265k, `-g 120` | 4.95 MB | 0.964 / 40.2 | 0.70 | 34.3 |
| 1265k, keyint = loop | 4.88 MB | 0.974 / 42.0 | 0.74 | 35.6 |
| 1265k, keyint = loop, qcomp 0.4, chroma −4 | 4.83 MB | 0.980 / 42.7 | 0.75 | 36.1 |
| **1320k, keyint = loop, qcomp 0.2, chroma −4 (shipped)** | **4.96 MB** | **0.981 / 42.8** | **0.77** | **36.3** |
| CRF 21, chroma −4 (the rejected 11.8 MB) | 11.8 MB | 0.982 / 43.3 | 0.77 | 36.4 |

| intro (video; + 96k audio ≈ 0.23 MB) | size | SSIM / PSNR vs master | grid | PSNR vs stills |
|---|---|---|---|---|
| shipped `.2` (CRF 29, camera NOT snapped) | 4.76 MB | — | 0.48 | 29.3 |
| CRF 29, camera snapped | 4.52 MB | 0.956 / 36.4 | 0.73 | 31.9 |
| 1930k, keyint = cut | 4.61 MB | 0.959 / 36.7 | 0.74 | 31.8 |
| 1995k, keyint = cut, qcomp 0.2, chroma −2 | 4.65 MB | 0.965 / 36.9 | 0.76 | 32.3 |
| **2040k, the same (shipped; 4.95 MB with audio)** | **4.71 MB** | **0.965 / 36.8** | **0.75** | **32.2** |
| CRF 21, chroma −4 (the rejected 11.6 MB) | 11.3 MB | 0.976 / 37.9 | 0.80 | 34.0 |

  "vs master" is ffmpeg's ssim/psnr, which pairs frames by timestamp. Against
  the masters' 1 ms timebase it pairs a few moving frames with a neighbor,
  the same for every row; frame-by-index luma PSNR (min / median) is title
  39.4 / 43.5 dB (`.2`: 36.5 / 38.6) and intro 31.2 / 38.6 dB, with no frame
  dropping more than 1.5 dB from the one before outside the scene cuts.

  The title under the cap matches the 11.8 MB build. The intro gets most of
  the way: the camera snap is worth more than the bitrate. The 1.7 dB still
  left to the 11.6 MB build sits in the opening drift, where every pixel
  moves every frame. The VP9 step's `-maxrate` is dropped for constant
  quality (`webmBitrate: '0'`), which newer libvpx refused, so the WebM is
  written again; the app loads only the mp4.

- **The intro's moving camera (a second cause, intro only).** `camAt` rounded
  the camera per motion-blur sub-frame, so during the opening drift
  (~1–2 screen px a frame) and the 13–14 s pan each output frame averaged two
  whole-pixel positions: a half-weight ghost one pixel over, before the
  encode touched it. Mid-move only 43–48 % of the edge energy stayed on the
  grid (10-03 intro: 61–74 %). `camAt` now snaps t to the 60 fps frame before
  rounding, so all sub-frames of a frame share one camera; the crowd still
  blurs. Mid-move it is now 75–88 %. The camera still steps 0/1/2 px a frame
  on the drift and 2–5 px on the pan, monotone, like the 10-03 drift.

## Square v5 title loop (2026-10-23): `v-town-v5-title`

The title loop re-shot on hub-world **square v5** at night, the way the game
lights it. `variants/town-v5.js` keeps the intro (`town-final.js`) and builds
the title from `town-v5/core.js`. Output `title-screen-v5.*`.

```bash
node scripts/title-film/assets.mjs                              # fetches square-v5.json + every sheet it names
node scripts/title-film/page/variants/town-v5/check-crowd.mjs   # the crowd vs v5 colliders, keepers, the sleeper, occluding objects
node scripts/title-film/render.mjs v-town-v5-title
```

- **The square is v5, forced**: `assets.mjs` copies
  `feature/hub-world/square-v5/` (contract, base, objects, windows, plants,
  water frames) and fails if any sheet is missing; the page never asks the
  game which square is current.
- **The game's night, not a grade**: a native-resolution light-map canvas
  multiplied over the town (ambient = night tint × actor tint × violet, the
  game's banded lamp and window stamps, lamp-head glows, lamp flicker and
  window breath), plus the plants' shear sway and gusts and the river's
  frames, all from `square-v5.json`.
- **Depth is the game's y-sort**: objects, windows, plants, shadows and actors
  share one `footY` z order, so the crowd walks behind the domes and lamps.
- **The camera** sits at (504, 332) ×3, high enough that the two lamp finials
  behind the wordmark stay hidden.
- **Cast**: the round-3 crowd moved onto v5's open ground
  (`town-v5/crowd-data.js`), the keepers at their v5 stalls, Snorlax asleep
  under the tree with its Z loop, Pelipper's pass once a loop.
- **Seamless**: every period is snapped to the loop length, so frame 1859 is
  frame 0 (probe: no style or canvas differs between t and t + L).
- Bubbles use the game's own font (`pokemon-mystery-dungeon.otf`, CC BY-SA);
  the restricted ttf the 2026-10-03 cut used was removed 2026-10-13.

## Square v5 intro (2026-10-24): `v-town-v5`

The intro re-shot on v5 so the film and the title loop are one town.
`variants/town-v5.js` now exports both cuts: `intro` is
`town-v5/intro.js` under town-final.js's inserts (`finalInserts()`: the
same 100+, Bidoof, Rayquaza, Groudon and Job Board, on the same beats), and
`title` is unchanged. Output `title-intro-v5.*`.

```bash
node scripts/title-film/assets.mjs                     # v5 contract + the captures the notices show
node scripts/title-film/render.mjs v-town-v5           # the intro (~25 min at blur 10)
node scripts/title-film/render.mjs v-town-v5-title     # the loop, with the smooth lamp glow
```

Both songs must be in the soundtrack mirror first
(`$PMD_LOCAL_ASSETS/sound/blue_rescue_team/1-1-intro.mp3` and
`1-2-title-screen.mp3`, from `https://assets.tahatime.com/sound/...`). On
2026-10-24 the WebM step failed on that box's ffmpeg (libvpx-vp9: "Rate
control parameters set without a bitrate"), after the mp4 was written. The
app loads only the mp4, so no WebM was made, and the poster was taken by hand.

- **One day, forward only** (owner 2026-10-24; it opened at dusk before,
  and read as dim). `DAY` in intro.js grades the light map's ambient through
  the game's tints (`lighting.keyframes`, `lightMapAmbient`): clear day
  (white, the art as painted) at 0 s, the faintest warmth by 3.4, a sunset
  when the board hands back at 12.0, already early dusk (0.72 of the way to
  the 1140 grade) at 12.94 so the first lamps are seen to come on, dusk at
  14.4, and the title's night exactly from 16.3. The sunset's color is a
  color matrix over the town (`SUNSET`, an feColorMatrix filter, film
  only, at most `SUNSET_PEAK` 0.85, faded in under the inserts and out into
  dusk by 14.6): green feeds red so the grass goes ochre, not yellow-green,
  the highlights go amber, and a red-down/blue-up offset keeps the darks
  cool. Each channel is a monotone cubic through
  those keys, so every return to the town is later in the day than the
  last and the light never steps back. The night vignettes follow the same
  grade (light by day, the title's by night).
- **The lamps light on the build**, half a beat apart from 12.94, outward
  from the plaza: a soft ease-in of intensity and radius over 0.34–0.56 s
  with one small warm-up dip (core.js `LAMP_IGNITION`), so they come on as
  the dusk falls rather than strobing. The windows after the chord, building
  by building, a plain 0.4 s ease-in.
- **The lamp flicker is one slow, smooth noise** (core.js `LAMP_FLICKER`,
  shared by both v5 cuts and meant to match the game's): three sines per
  lamp with their own whole cycle counts per loop (5–9, 11–17, 23–31 cycles
  per 30.983 s, weights 0.55/0.3/0.15) and phases, moving intensity ±3.5 %
  and the light's radius ±3 % (the radius 0.15 of a cycle behind). Whole
  cycles keep the title loop seamless. The old flicker (1.3–2.9 Hz wavers
  and random 35 % dips) is gone.
- **The camera**: the west of the square (the bridge) at the open, drifting
  east as Pelipper flies the letter in and Chikorita and Totodile walk over
  the bridge; v5's Job Board (by the gate, x 839–889) when the notices
  shrink back into it at 12.01 (`TownV5Intro.boardScreenRect`, which
  cards.js now asks the town for); a pan west to the title's resting frame,
  12.55 → 14.3.
- **The handover is the loop itself.** The town runs on the title loop's
  clock, `t − 19`, so the film's last frame is loop frame 1858 and the title
  screen's frame 0 follows it: camera, light map, flames, water, plants,
  keepers, sleeper, standing crowd, wordmark breath. The crowd runs the
  whole film on that clock under the roaming camera: walkers and fliers run
  240 map px past their path ends (crowd.js `roll`, wider than any view), so
  they enter and leave off frame; one whose path ends inside the title's own
  view is shown only for passes begun after the camera rests (`since`), so
  nobody pops in; a bubble fades with its speaker across the frame's outer
  60 px instead of being clamped to the edge. Snivy and Oshawott walk at 24
  px/s, not 21, so their pass fits their period and no longer pops at the
  wrap (this also touches the title loop's crowd). What only
  the film has (Pelipper, Chikorita and Totodile at the board) is out of
  frame by then; the white from 17.25 does the rest.
- **The lamp glow is smooth, in both v5 cuts.** The film draws its own
  light map (a port, not the game's code): falloff `1 − smoothstep(x^1.3)`
  instead of the game's 8 bands, composed in floats, 8 bits through a static
  triangular dither, shown with bilinear filtering; the lantern heads are a
  smooth screen-resolution gradient instead of 5 bands. No ring anywhere.
- The notices' gameplay was re-captured on 2026-10-24 (`stadium`, `post`,
  `multiplayer`, `numbers`) because the cached captures were not on this box.

## Recapture for the current game (2026-11-21): `v-town-v6`, `v-town-v6-title`

Review cuts, not live (fleet job 6605): `TITLE_FILM_CUT` and
`TITLE_SCREEN_FILM_CUT` stay `v-town-v5*` until the owner approves, and
nothing is uploaded. `variants/town-v6.js` is the v5 intro (same day, song,
beats and inserts) with every gameplay capture re-shot on the current build
and the Job Board re-cast:

| notice | clip | was |
|---|---|---|
| BUILD | `camp3d`: a decorated yard on the Forest camp in 3D | `home`, the 2D garden room |
| PARTY UP | drawn panel | the same |
| FISH | `fishing`: the bite and the reel-in meter on Whiscash Pond | the same beat, before the meter |
| COLOSSEUM | `colosseum`: the 30-a-side Final | SPAR, a drawn dojo panel |
| COOK | `cafe`: Spinda's Café, a real service | drawn card art |
| DANCE | `stadium` | the same |
| TRADE | `post`: the Trade Post's whole market panel | the same beat, cropped tighter |
| SPAR | drawn panel | RAID (`mp-boss`, four real P2P clients; not re-shot) |

The title loop's code is unchanged: the square, keepers and light map are
read from the CDN's square-v5 contract at render time, and
`town-v5/check-crowd.mjs` passed against today's contract (17 standing,
12 walkers clear).

```bash
pnpm run e2e:build                                   # after: pnpm run generate:contracts, turbo build of pmd-capture, if stale
node scripts/title-capture/capture.mjs numbers fishing stadium post camp3d colosseum cafe
BOSSES_ONLY=tiny-woods node scripts/title-capture/capture.mjs bosses
node scripts/title-film/assets.mjs
node scripts/title-film/render.mjs v-town-v6 --workers 3
node scripts/title-film/render.mjs v-town-v6-title --workers 3
```

- **The 3D beats store the High video preset** (`pmd:graphics` =
  `{ v: 1, mode: 'high' }`). On Auto, SwiftShader gets the `software` row
  (no shadows, AO or bloom, thin grass). Capture steps frames, so the cost
  only shows as wall time: the camp films at ~5.5 s a frame.
- **The camp's yard is staged in 2D.** Decorate over the 3D camp (the editor
  docked beside the camp view) crashed the page or failed the view under
  SwiftShader ("3D view failed (timeout)"). `camp3d` stores both renderers
  as 2D for the staging visit, places the pieces in the yard editor, lets
  the save land, reloads with `pmd:camp-renderer-v2` = `3d`, and films the
  3D walk. `openPlot` refuses from inside the room, and the walker did not
  answer the arrow keys after the editor closed; that is why there is a reload.
- **The Colosseum drew in 2D** under SwiftShader although the beat clears the
  renderer choice (3D is the default). The 2D arena is a player's option too.
- `capture.mjs home` (the 2026-10-03 garden room) hung in setup on the
  current build; v6 does not use it.

## Shipped (2026-10-03)

Uploaded to `pmd-online-images/video/` (versions in `title-registry.ts`,
`TITLE_INTRO_VIDEO_VERSION` / `TITLE_SCREEN_VIDEO_VERSION` = `2026-10-03.1`):

| CDN file | from | notes |
|---|---|---|
| `title-intro.mp4` | `title-intro-final.mp4` | 4.7 MB, audio muxed in |
| `title-intro.jpg` | `title-intro-final.jpg` | poster |
| `title-screen.mp4` | `title-screen-final.mp4`, `-map 0:v -c:v copy -an` | 4.2 MB, NO audio: the game plays `TITLE_BGM` itself |
| `title-screen.jpg` | frame 0 of `title-screen.mp4` (`-q:v 2`) | the poster `TitleScene` shows first; frame 0 so the fade-in is invisible |

```bash
cd local-assets/video/film/upload   # the four files above
CC="public, max-age=31536000, immutable"
aws s3 cp title-intro.mp4  s3://pmd-online-images/video/title-intro.mp4  --profile r2-prod --content-type video/mp4  --cache-control "$CC"
aws s3 cp title-intro.jpg  s3://pmd-online-images/video/title-intro.jpg  --profile r2-prod --content-type image/jpeg --cache-control "$CC"
aws s3 cp title-screen.mp4 s3://pmd-online-images/video/title-screen.mp4 --profile r2-prod --content-type video/mp4  --cache-control "$CC"
aws s3 cp title-screen.jpg s3://pmd-online-images/video/title-screen.jpg --profile r2-prod --content-type image/jpeg --cache-control "$CC"
```

A new upload bumps both versions; never purge.

**2026-10-23**: the title loop is replaced by `title-screen-v5.mp4`
(`-map 0:v -c:v copy -an`, 5.2 MB) and its frame 0 (`-q:v 4`, ~250 KB), same
two keys; `TITLE_SCREEN_VIDEO_VERSION` = `2026-10-23.1`,
`TITLE_SCREEN_FILM_CUT` = `v-town-v5-title`. The intro is unchanged. The logo PNG is no longer
used — the wordmark is in the picture.

**2026-10-24**: both replaced on v5 — `title-intro.mp4` / `.jpg` from
`title-intro-v5.*` (`TITLE_FILM_CUT` = `v-town-v5`), and `title-screen.mp4`
/ `.jpg` re-rendered from `v-town-v5-title` with the smooth lamp glow (same
`-map 0:v -c:v copy -an` and frame-0 poster). Both versions =
`2026-10-24.1`.

**2026-10-24 (.2)**: both re-rendered after the owner's notes on `.1`: the
intro goes through one day (clear day → golden evening → dusk → night)
instead of opening at dusk, the lamps light with a soft ease-in, and the
flicker (both cuts) is the slow `LAMP_FLICKER` noise. Same keys, same
encode; both versions = `2026-10-24.2`. Before upload the intro's evening was re-graded (the `SUNSET`
matrix, dusk sooner); the title loop is the same file.

**2026-10-25**: both re-encoded sharper inside 5.0 MB each (two-pass, one
keyframe per title loop; see "Encoding the v5 cuts"), the intro camera
snapped to the frame, and the head emotes' glyphs centered on their ink. Both
versions = `2026-10-25.1`.

**2026-10-27**: the Rescue Team DX songs (owner). The intro (`v-town-v5`)
is re-mixed with `rescue_team_dx/1-1-intro.mp3` and keeps its 19.0 s edit:
DX plays the Blue Rescue Team intro beat for beat (onset cross-correlation
peaks at 0 ms lag) and its file's last 2.1 s is reverb, −52 dB under the music by 19.0. The
title loop (`v-town-v5-title`) is re-rendered at 2069 frames (34.483 s, the
DX title song's 34.4816 s; `TITLE_SCREEN_LOOP_FRAMES`), its crowd's lines,
emotes and apparitions stretched with it. Both versions = `2026-10-27.1`,
and from this cut **the keys carry the version** (`title-registry.ts`), so
the upload lands beside the live files and the deploy is the switch:

```bash
cd local-assets/video/film/upload
CC="public, max-age=31536000, immutable"
aws s3 cp title-intro-2026-10-27.1.mp4  s3://pmd-online-images/video/title-intro-2026-10-27.1.mp4  --profile r2-prod --content-type video/mp4  --cache-control "$CC"
aws s3 cp title-screen-2026-10-27.1.mp4 s3://pmd-online-images/video/title-screen-2026-10-27.1.mp4 --profile r2-prod --content-type video/mp4  --cache-control "$CC"
aws s3 cp title-screen-2026-10-27.1.jpg s3://pmd-online-images/video/title-screen-2026-10-27.1.jpg --profile r2-prod --content-type image/jpeg --cache-control "$CC"
```
