# Title intro capture

> **Since 2026-10-01 the title film is rendered by `../title-film/`** — a
> motion-graphics composition that shows this pipeline's captures inside
> frames and cards, and reads its counts from `capture/numbers.json`. This
> folder is now the FOOTAGE source: `capture.mjs` films the gameplay clips
> that film uses. `edit.json` / `stitch.sh` still cut the previous,
> capture-only film (the third cut) and are kept for reference; the app's
> contract for the film is checked against `../title-film/film.json` now.

The 19-second film the title screen played until 2026-10-01
(`video/title-intro.mp4` on the CDN), cut to the Blue Rescue Team intro song
and built from the real game by a reproducible pipeline:

| file | job |
|---|---|
| `capture.mjs` | drives the built game in headless Chromium, one sub-command per beat |
| `beats.mjs` / `multiplayer.mjs` | the beats themselves (single-player, and the four-client reveal) |
| `lib.mjs` / `virtual-clock.js` | serving the build, booting a client, rendering frames on a stepped clock |
| `edit.json` | **the edit list — the one place timings live**: timeline (clip, in/out, transition, zoom), the one word the film says, the song, the ending, per-shot capture parameters |
| `stitch-plan.mjs` + `stitch.sh` | edit list → ffmpeg: trims, crops, push-ins, crossfades and dips, the title, the song at one loudness, the fade to white, encodes |

The film's song and length are the app's contract: `duration` must equal
`TITLE_INTRO_SECONDS` (`src/app/shared/config/title-registry.ts`) and the
song must be `INTRO_BGM`'s track (`music-registry.ts`).
`src/app/shared/config/title-intro-edit.spec.ts` holds
`../title-film/film.json` to that now, not `edit.json`.

Nothing it produces is committed. Everything lands in
`apps/pmd-online/local-assets/video/` of the **top-level checkout** (gitignored)
— also when you run it from a fleet worktree under `.claude/worktrees/`, which
is deleted after the job.

## End to end

From `apps/pmd-online/`:

```bash
# 0. once: an ffmpeg with libx264, libvpx-vp9, libass and libfreetype.
#    A distro ffmpeg is fine; this box has none, so it uses the static build:
mkdir -p local-assets/tools && cd local-assets/tools
curl -sSL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz | tar xJ
ln -sf ffmpeg-*-static/ffmpeg ffmpeg && ln -sf ffmpeg-*-static/ffprobe ffprobe
cd ../..

# 1. the build the capture serves (debug hooks on, no ?debug needed)
pnpm run e2e:build

# 2. every beat the edit uses, one browser at a time (~30 min)
node scripts/title-capture/capture.mjs numbers hub dungeons stadium bosses multiplayer

# 3. the film
scripts/title-capture/stitch.sh
```

`stitch-plan.mjs` prints where every clip lands; `stitch.sh` prints the sizes
and the `ffprobe` of the mp4. Re-shoot one beat with `capture.mjs <beat>`
(`capture.mjs list` names them; `dungeons` and `bosses` film several clips
each, `dungeon-<id>.mp4` / `boss-<id>.mp4`). Changing a trim, a transition,
a push-in or the word's size is an `edit.json` edit and a re-stitch, never a
re-capture. `capture.mjs all` also films the beats the current edit does not
use (north, south, fishing, home, casino, coin, dojo, post — `shots` keeps
their parameters, so a later cut can take them back without re-tuning).
`dungeons` and `bosses` film all three floors and all four roars; this cut
uses one of each.

Outputs: `title-intro.mp4` (H.264 High, yuv420p, faststart, CRF 20 capped at
2.6 Mbit/s, ~6 MB for 19 s), `title-intro.webm` (VP9 + Opus),
`title-intro.jpg` (poster: the frame at `poster` seconds — not the first,
which is inside the fade-in). The intermediate clips stay in
`local-assets/video/capture/`.

Capture flags: `--out <dir>`, `--app <built-app-dir>`, `--url <running app>`
(instead of serving the build), `--headed`, `--retakes <n>`; for the
multiplayer beat while iterating, `--mp-players 2` and
`--mp-skip hub,dungeon` (a real take uses neither), and `TC_DEBUG_STORY=1`
to print every client's state while a cutscene is being clicked through.

## The cut, and the rules it keeps (owner reviews, 2026-09-22 and -23)

The first cut was 19 s of hard cuts over a 19 s song: a camera zooming while
it flew, 104 dungeon stills at a frame each, eight feature shots of half a
second, a subtitle on every one. Watched at full size it was jarring, and
the review set the rules the edit list now enforces:

- **Nothing on screen for under two seconds** (`minSeconds`; a boss roar is
  allowed one). The planner refuses a shorter clip.
- **No zoom in the engine.** A Phaser zoom that changes every frame re-snaps
  every pixel-art edge to a new device pixel and shimmers. Flyovers pan at
  ONE zoom on a straight line at a constant speed; the slow push-in is
  `zoom` in the edit, done by ffmpeg (`zoompan`) on the finished frames.
- **Every clip names its transition** — `xfade` between two views of one
  world, `dip` (through black) for a change of place, `cut` — and the film
  **ends in white**; the title screen fades in from the same white.
- **One word.** The subtitles are gone. "MULTIPLAYER" grows across the last
  three shots (`words` in the edit), comically large by the boss.
- **No flip-book.** A floor with a Monster House wave sprung so it is
  crowded, and real actions filmed.

The second cut kept those rules by making the film longer — 44.5 s over the
Explorers of Sky exploration-team theme — and that was the regression the
second review named: too long for something that plays on every page load,
and not the intro song. The first cut's fault was never the 19 s song; it
was the hundred-odd cuts in it. At two seconds a clip and half-second transitions the
Blue Rescue Team intro holds seven or eight clips, and that is this cut.

**The song** is `sound/blue_rescue_team/1-1-intro.mp3` — the track the app
calls the intro song (`INTRO_BGM`) — and the film is exactly its length,
19.0 s. It starts on its first note (~25 ms of silence, then the hit; no
`fadeIn`), is brought to one integrated loudness (`loudness`, −16 LUFS, one
flat gain measured in a first pass — the app also caps the film's gain at
`BALANCE.titleSequence.filmGainCap` and weights it by the player's sliders)
and does not fade itself: it plays at full level to its last chord. That
chord strikes at 15.84 s, holds to 17.25 s and rings out to silence by
~18.3 s; the rest is 0.7 s of nothing. So `ending` starts the white at
17.25 s, where the chord lets go, and it is complete on the film's last
frame, which is the song's last sample. The sound gets no fade with the
white — only `song.fadeOut`, 0.5 s over the silent tail, so the file ends
at zero rather than on the MP3's DC offset.

The cut hangs on the song's three landmarks:

| film | clip | on the song |
|---|---|---|
| 0.00 | the square (`hub`), pushing in — the game's face | the opening phrase |
| 3.20 | a crowded Mt. Thunder floor, dipped in, a Thunderbolt at 5.4 s | |
| 5.80 | the Stadium's rhythm game, mid-combo | |
| 7.80 | Rayquaza's roar (`boss-sky-tower`) | the dip's black sits on the song's one silence (7.9–8.0 s); the roar lands on the 8.1 s downbeat |
| 9.00 | four named players in the square | |
| 11.70 | the four on a floor | lands on the 12.2 s build |
| 15.57 | the four against a guardian | fully in on the final chord, 15.84 s |
| 17.25 | fade to white | the chord lets go |

Everything else the second cut filmed (Guild Grounds, the Landing, two more
floors, three more roars, the pier, the house) was dropped for length; the
captures and their `shots` are still there.

## Why frames are rendered, not recorded

This box renders WebGL in software. At 1920×1080 the game runs ~39 fps and a
CDP screencast delivers ~10, so a real-time recording (`recordVideo` or a
screencast) is a slideshow — worse whenever another job shares the CPU, which
is why the brief asked to refuse takes under ~50 fps. Here no take can run
slow: `virtual-clock.js` freezes the page's clock (`requestAnimationFrame`,
`setTimeout`/`setInterval`, `performance.now()` and `Date.now()` — Phaser's
TweenManager keeps its own wall clock off `Date.now()`), then each film frame
advances it exactly 1/30 s, lets the game draw, and screenshots. Setup
(booting, walking in, loading a map) runs on the real clock; only what is on
film is stepped. A frame costs ~115 ms of wall time.

The fps gate became a **frame-clock gate**: every frame reads the game loop's
raw delta (`__pmdTestApi.frameStats()`), and a take where the game's clock and
the film's disagreed on more than 3 frames is refused and re-shot
(`MAX_OFF_BEAT` in `capture.mjs`; `offBeat` in each `capture/<beat>.json`).
Phaser's own `actualFps` is an EMA that lags by seconds, so it is logged but
not judged.

The four multiplayer clients step in lockstep (only the camera is shot), or a
teammate walking in real time would cross the square five times too fast.

## The memory budget

The container caps memory at 8 GB, shared with other jobs, and a 1080p
software-GL renderer is the heaviest thing in it: running beats in parallel
put one renderer at 4.6 GB and got the job OOM-killed. So: one capture
process at a time, one browser per take, closed before the next;
`--disable-dev-shm-usage`; frames stream to a temp dir instead of the heap;
in the multiplayer beat only the camera client is 1920×1080 and the other
three are 960×540. The four-client take peaks at ~4.6 GB of Chromium.

## The Trade Post shot (not in the current cut)

Signed out, the Post shows its offline face — the last Market page the server
served — and a fresh browser profile has never been served one, so the shot
would be an empty table. `shots.post.staged` (on) seeds that cache with six
listings of real registry items under the multiplayer players' names. They are
invented listings on the real UI. Set `staged: false` and re-shoot `post` to
film the Post exactly as a signed-out player sees it.

## Test-API hooks this uses

All in `src/app/core/services/test-api/test-api.service.ts`, behind the same
dev / `environment.debugHooks` / `?debug` gate as the rest:

- `cameraFly({ fromX, fromY, toX, toY, zoom, fromZoom, ms, ease, refollow })`
  — the only free camera; tweens centre and zoom (zoom geometrically), then
  hands the camera back to what it followed (`refollow: false` parks it).
  The flyovers pass `fromZoom === zoom` and `ease: 'Linear'`. Inside a
  dungeon the scene pins the zoom back every frame unless the leader holds
  Farsight Specs, so the dungeon shots equip them first.
- `jumpToFloor(n)` — land on floor `n` of the live run; past the last floor is
  the boss arena (what the `G` hotkey does, without `?debug`).
- `forceMonsterHouse(radius)` — spring a real Monster House wave around the
  leader, which is how a floor gets a crowd to film.
- `startRhythmRun()` — the Stadium's rhythm game, from the club floor.
- `homeEditor.swatch(id)` — re-skin the room from an owned swatch; the house
  shot uses the animated ones (`swatch_wall_updraft`, `swatch_floor_signal`).
- `titleNumbers()` — dungeons, Pokémon, moves, items, IQ skills and the
  dungeon list, read from the registries the wiki reads. A `{placeholder}`
  in `words` is filled from this at capture time (`capture/numbers.json`);
  nothing in `edit.json` is a hand-typed count.
- `setTeamName(name)` — the name over a peer's head.
- `openHubStation('pond')` — opens the lake; fishing starts automatically,
  and one `fishingPress()` during the bite lands the catch.

## Uploading

Owner step — the capture machine has no bucket credentials. **Then bump `TITLE_INTRO_VIDEO_VERSION` in `src/app/shared/config/title-registry.ts`** (a date; `.2`, `.3` for a second cut the same day): the file is cached for a year and the version query is its cache key, so the bump is what makes clients fetch the new cut (the 2026-09-23 upload sat behind the old cut for hours without it). The bucket is
`pmd-online-images` behind `assets.tahatime.com` (`docs/asset-cdn.md`). The
`r2-prod` AWS profile is set up by `pipeline/bin/r2-auth.sh`
(`docs/handoffs/2026-09-15-districts-and-west.md` §4), and it carries the R2
endpoint itself (`aws configure set endpoint_url
https://<ACCOUNT_ID>.r2.cloudflarestorage.com --profile r2-prod`, per
`apps/fleet-runner/README.md`), so from `apps/pmd-online/local-assets/video/`:

```bash
CC="public, max-age=31536000, immutable"
aws s3 cp title-intro.mp4  s3://pmd-online-images/video/title-intro.mp4  --profile r2-prod --content-type video/mp4  --cache-control "$CC"
aws s3 cp title-intro.webm s3://pmd-online-images/video/title-intro.webm --profile r2-prod --content-type video/webm --cache-control "$CC"
aws s3 cp title-intro.jpg  s3://pmd-online-images/video/title-intro.jpg  --profile r2-prod --content-type image/jpeg --cache-control "$CC"
```

## Caching, in one paragraph

The same cut is meant to be cached — at the edge and in the browser — for as
long as possible, which is why the upload sets a year and `immutable`: a
returning player never re-fetches 6 MB. A NEW cut must not be served from
that cache, and the version query is what guarantees it: the app requests
`video/title-intro.mp4?v=<TITLE_INTRO_VIDEO_VERSION>`, the query string is
part of both Cloudflare's and the browser's cache key, so bumping the
version is a new URL nobody has cached. Upload, bump, ship; never purge.

Add `--endpoint-url https://<ACCOUNT_ID>.r2.cloudflarestorage.com` if your
profile does not set one. A **replaced** file keeps being served from the edge
until you purge its URL in the Cloudflare `tahatime.com` zone
(`docs/sprite-asset-authoring.md`: "Purge replaced URLs in the Cloudflare
`tahatime.com` zone after uploading").
