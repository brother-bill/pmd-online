# Title intro capture

The 19-second film the title screen plays (`video/title-intro.mp4` on the
CDN), built from the real game by a reproducible pipeline:

| file | job |
|---|---|
| `capture.mjs` | drives the built game in headless Chromium, one sub-command per beat |
| `beats.mjs` / `multiplayer.mjs` | the beats themselves (single-player, and the four-client reveal) |
| `lib.mjs` / `virtual-clock.js` | serving the build, booting a client, rendering frames on a stepped clock |
| `edit.json` | **the edit list — the one place timings live**: timeline (clip, in/out, start), subtitles, flip-book, per-shot capture parameters |
| `stitch-plan.mjs` + `stitch.sh` | edit list → ffmpeg: trims, crops, flip-book, burned subtitles, song, fade, encodes |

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

# 2. every beat, one browser at a time (~35 min; the flip-book is ~15 of it)
node scripts/title-capture/capture.mjs all

# 3. the film
scripts/title-capture/stitch.sh
```

`stitch.sh` prints the sizes and the `ffprobe` of the mp4. Re-shoot one beat
with `capture.mjs <beat>` (`capture.mjs list` names them); re-shoot some
flip-book stills with `capture.mjs dungeons --only sky-tower,mt-thunder`.
Changing a trim, a subtitle or which dungeons the flip-book holds is an
`edit.json` edit and a re-stitch, never a re-capture.

Outputs: `title-intro.mp4` (H.264 High, yuv420p, faststart, CRF 20 capped at
3 Mbit/s, which keeps 19 s under 8 MB), `title-intro.webm` (VP9 + Opus),
`title-intro.jpg` (poster: the first frame, the sky over the square). The
intermediate clips and stills stay in `local-assets/video/capture/`.

Capture flags: `--out <dir>`, `--app <built-app-dir>`, `--url <running app>`
(instead of serving the build), `--headed`, `--retakes <n>`; for the
multiplayer beat while iterating, `--mp-players 2` and
`--mp-skip hub,dungeon` (a real take uses neither), and `TC_DEBUG_STORY=1`
to print every client's state while a cutscene is being clicked through.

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

## The Trade Post shot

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
  Inside a dungeon the scene pins the zoom back every frame unless the leader
  holds Farsight Specs, so the dungeon shots equip them first.
- `jumpToFloor(n)` — land on floor `n` of the live run; past the last floor is
  the boss arena (what the `G` hotkey does, without `?debug`).
- `titleNumbers()` — dungeons, Pokémon, moves, items, IQ skills and the
  dungeon list, read from the registries the wiki reads. Subtitle `{moves}`
  etc. are filled from this at capture time (`capture/numbers.json`); nothing
  in `edit.json` is a hand-typed count.
- `setTeamName(name)` — the name over a peer's head.
- `setFishingAssists(patient, simpleReel)` — the settings-screen assists, so
  a catch lands on film without reading line tension.

## Uploading

Owner step — the capture machine has no bucket credentials. The bucket is
`pmd-online-images` behind `assets.tahatime.com` (`docs/asset-cdn.md`). The
`r2-prod` AWS profile is set up by `pipeline/bin/r2-auth.sh`
(`docs/handoffs/2026-09-15-districts-and-west.md` §4), and it carries the R2
endpoint itself (`aws configure set endpoint_url
https://<ACCOUNT_ID>.r2.cloudflarestorage.com --profile r2-prod`, per
`apps/fleet-runner/README.md`), so from `apps/pmd-online/local-assets/video/`:

```bash
for f in title-intro.mp4 title-intro.webm title-intro.jpg; do
  aws s3 cp "$f" "s3://pmd-online-images/video/$f" --profile r2-prod
done
```

Add `--endpoint-url https://<ACCOUNT_ID>.r2.cloudflarestorage.com` if your
profile does not set one. A **replaced** file keeps being served from the edge
until you purge its URL in the Cloudflare `tahatime.com` zone
(`docs/sprite-asset-authoring.md`: "Purge replaced URLs in the Cloudflare
`tahatime.com` zone after uploading").
