# Launch readiness: what a first visit downloads, and what can take the site down

_Provenance: written by a fleet job on 2026-12-01 for the owner's question
before posting pmd-online.com on public forums. Measured against live build
`2026.12.01+7b0234d`. **Every number here comes from `curl`, `ffprobe` or the
code. None comes from a browser run.** The fleet runner does not let a job
launch browsers of its own, so the browser table the ticket asked for (§5) is
still to be measured, by the recipe given there._

## 1. What a first-time visitor downloads

### pmd-online.com (the site image behind Cloudflare)

| What | Requests | Bytes on the wire | Edge |
|---|---|---|---|
| `index.html` | 1 | 27.7 kB raw (a 14 kB inline WebP poster included) | DYNAMIC, `no-cache`: **origin every visit** |
| The service worker's `shell` group, prefetched once the app is stable (`registerWhenStable:30000`) | 320 (301 of them `.js`) | **3.16 MB** compressed (sum of 319 GETs with `Accept-Encoding: br, gzip`) | HIT (`max-age=31536000, immutable`) |
| `i18n/en.json?v=<version>` | 1 | **258 kB gzip** (1.04 MB raw) | **DYNAMIC**, `public, max-age=0, must-revalidate`: **origin every visit** |
| `version.json` (the translation loader's stamp, then the update checks) | 1 + 1 per 15 min | 0.3 kB | DYNAMIC, `no-store`: origin |
| `ngsw.json?ngsw-cache-bust=<random>` (SW install and every update check) | 1 + 1 per check | 26.7 kB | origin (a random query is never a HIT) |
| `ngsw-worker.js` | 1 | 19 kB | `max-age=14400`, REVALIDATED: origin answers 304 |
| `site.webmanifest` | 1 | 0.2 kB | DYNAMIC, `no-cache` |

The page's own boot chunks are a subset of the shell group. The worker's
prefetch reads them from the HTTP cache: Angular's worker only adds a
cache-busting query when a file's hash does not match. So the shell is
downloaded once, not twice. The 3.16 MB plus en.json and the fonts and
images is the operator's 3.94 MB over 332 requests.

### assets.tahatime.com (R2 behind Cloudflare)

| File | Size | Bitrate | Layout | Edge on GET |
|---|---|---|---|---|
| `video/title-intro-2026-11-30.1.mp4` (19.0 s, with sound) | 4.83 MB | 2.04 Mbit/s (254 kB/s) | `ftyp moov mdat`: **fast start** | HIT, `max-age=31536000, immutable`, accepts ranges |
| `video/title-screen-2026-11-27.1.mp4` (34.48 s loop, silent) | 4.94 MB | 1.14 Mbit/s (143 kB/s) | `ftyp free mdat`, **`moov` at the END** | MISS then HIT, same header |
| `video/title-screen-2026-11-27.1.jpg` (the poster) | 282 kB | — | — | HIT, immutable |
| `*/manifest.json` (objects 287 kB, particle 282 kB, sound, models, bg, beam, zone) | 10–287 kB | — | — | HIT, `max-age=3600, stale-while-revalidate=86400, stale-if-error=86400` |

A HEAD answers DYNAMIC even for a file the edge holds; only GET is cached.
That is why the ticket's first look saw DYNAMIC on the mp4. **No asset I
fetched answered without a long cache-control, or DYNAMIC/BYPASS, on GET.**
Paths checked: both videos, the poster, and the seven manifests above. A
404 is cached only briefly: a second GET of a missing path came back
`EXPIRED`, so each one reaches R2 again.

### When the two films are fetched (from the code)

- **The intro** is built in the preloader (`TitleVideoService.prepare`, step
  `title.boot.video`), with `preload = 'auto'`, and the loading bar waits
  for `canplay` up to `BALANCE.titleSequence.videoReadyCapMs`. A data-saver
  or 2G link skips it (`shouldSkipIntroForNetwork`). Chrome reads ahead of
  the play head by about ten seconds of bitrate (≈2.5 MB here, at least 2 MB)
  plus slack. So at 254 kB/s someone who skips at 3 s has most of the file
  already, probably all of it on a fast link: the read-ahead window reaches
  past the end of a 19 s film by about second 8. That is an estimate, not a
  measurement (§5).
- **A skip already aborts the download.** `IntroScene.leave` fades to white
  (`fadeToWhiteMs`), then `teardown()` removes `src` and calls `load()`,
  which cancels the request. What is left to save is the read-ahead the
  browser took before the skip.
- **The title loop is NOT fetched before it is needed.** Only the poster is
  queued in the preloader; `TitleScene.drawPicture` calls `loadURL` when the
  title screen is created, after the intro. It loops, so anyone who stays
  on the title screen for one loop downloads all of it. That is the cost of
  the look, and it is not trimmable without changing the film.
- **Leaving the title screen did NOT stop the loop's download (fixed
  2026-12-01).** Phaser's `Video.destroy` takes `src` off the element and
  does nothing more. The HTML spec says removing `src` does not run the load
  algorithm, so the fetch went on, on an element Phaser had made
  `preload="auto"`. A player who pressed Start in the loop's first seconds
  kept downloading up to the rest of its 4.94 MB behind the main menu, as
  far as Chrome's read-ahead window for a paused element reaches. On
  shutdown `TitleScene` now calls `abortMediaFetch` (`shared/lib/video/`),
  which also runs `load()`: the same idiom `TitleVideoService.teardown`
  uses for the intro. The bytes this saves are not measured yet (§5, step
  1 then Start); the expected result is that the loop's transfer stops at
  the moment the title scene shuts down.
- **The title loop is not fast start.** Its `moov` sits after 4.9 MB of
  `mdat`, so a browser needs a second ranged request for the file's tail
  before the first frame. Safari is the known bad case here. The poster
  covers the wait, so nobody sees a stall, but the loop fades in later than
  it could. Fixing it needs a re-upload, which is the owner's (§4).

### Origin requests per visitor

A visitor's first load reaches the pmd-online.com origin about **5 times**:
index.html, en.json, version.json, ngsw.json and the ngsw-worker.js
revalidation. site.webmanifest makes six where the browser fetches it.
After that, a visible tab adds one `ngsw.json` and one `version.json`
every 15 minutes (`BALANCE.appUpdate.checkIntervalMs`). Everything else is
an edge HIT. **en.json is the one that costs bandwidth: 258 kB of the
origin's ~315 kB per visit.**

### api-time per guest (from the code; nobody needs to sign in)

| Call | When |
|---|---|
| The session restore (ngx-auth, `PmdAuthService.start`) | once at boot; a guest gets "no session" |
| `POST /pmd/installs` (install id, once per device) and `POST /pmd/presence/heartbeat` | once after the title screen, then a heartbeat every 60 s (`BALANCE.presence.heartbeatIntervalMs`) while the tab is visible, stopping 2 min after it is hidden |
| `GET /pmd/population` (title footer, square badge) | once, then every 60 s while it is on screen |
| `GET /pmd/daily` (server clock) | at boot, then every 30 min |
| `/api/pmd/issues` (Sentry tunnel) | only on a crash report |

That makes **about 2 api calls a minute per idle guest** (heartbeat +
count), plus ~4 at boot. Nothing in solo play waits on any of them. The
daily board, the Guild Register, the Post Vault, rescues and cloud saves
do, and each of those says so when it fails.

## 2. A burst of visitors

For 10,000 first visits in an hour (illustrative, numbers from §1):

| Where | Per visitor | 10,000 visitors |
|---|---|---|
| pmd-online.com origin, requests | ~5 on load, +2 per 15 min | 50,000 + ~1,300 a minute while they play |
| pmd-online.com origin, bytes | ~315 kB (en.json 258 kB) | **~3.2 GB** |
| Cloudflare edge (shell, from cache) | 3.16 MB | 31.6 GB (free, edge) |
| assets.tahatime.com, edge | 5.2 MB (intro + poster), +4.9 MB (title loop), plus the hub's atlases | ~100 GB+ from cache |
| R2 class B (reads) on a cold edge | one per file per Cloudflare data center, not per visitor; every 404 again; manifests revalidate hourly | small. R2 egress through Cloudflare is free, and class B is billed per million |
| api-time | ~4 on boot, ~2 a minute | ~330 requests a second at 10,000 concurrent |

The edge absorbs the bytes. The origin's load is small but it is **per
visitor and unconditional**: index.html, en.json and ngsw.json have no
cached copy anywhere in front of the origin. api-time's presence and count
polls grow with concurrency, not visits.

## 3. Single points that make the site unusable

| Failure | What the player sees | Smallest protection (not built) |
|---|---|---|
| **The site origin down** (the nginx image behind pmd-online.com) | A first visitor: Cloudflare's 5xx page, no game. A returning one: the service worker serves the cached shell, and the game boots offline. | A Cloudflare Cache Rule that serves a stale `index.html`, `en.json` and `ngsw.json` when the origin errors (`stale-if-error`, or Cache Rule "Serve stale content while revalidating" plus Always Online). Or finish moving the bundle to Cloudflare Pages (`deploy/pages/pmd-online/_headers` exists), which has no origin to lose. |
| **en.json unreachable** | Bootstrap blocks on the default language pack (`BALANCE.bootWatch.packTimeoutMs`, then retries), so a first visitor sits on the boot notice. | Caching it at the edge (§4) turns this into the same case as a chunk: served from cache. |
| **api-time down** | A guest still plays: solo dungeons, the hub, the café, P2P parties. The player counter is missing, the daily board says it cannot load, and sign-in, cloud save, the Post Vault, the Register and rescues fail with their own messages. A signed-in player stays signed in on the last-user hint and keeps the local save. | Nothing needed for play. A `stale-if-error` on `/pmd/daily` and the population count would only hide two empty labels. |
| **The asset CDN or R2 down** | The boot watchdog's "slow connection" notice, then a game with missing sprites, tiles and sound. Nothing renders right. A returning player has the front door (`cdn-front-door` data group) and nothing else. | The edge already holds every file for a year (`immutable`). R2 being down only hurts files the edge evicted. Cloudflare's Tiered Cache keeps one upper-tier copy, so a cold data center never reaches R2. |
| **R2 class B quota or rate** | Same as the CDN down, for MISSes only. | Tiered Cache (above). Cache 404s longer (they come back `EXPIRED` today), so a bad path cannot hammer R2. |
| **The public signaling relays refuse** (Trystero over Nostr, `PARTY_SIGNALING_RELAYS`) | Solo play is unaffected. A party never forms: the invite waits, then says it could not connect. Zosma (the world relay) keeps presence and chat. | Already six relays. `pnpm run probe:signaling` (`docs/audit/probe-signaling-relays.mjs`) checks them; run it before posting. |
| **The world relay down** (`world.pmd-online.com`) | Zosma's row says the world is unreachable; everything else plays, parties included. | None needed for launch. |

## 4. Changes for the owner (not applied)

These are Cloudflare and infrastructure changes, so they are the owner's.
They are written out exactly.

**a. Cache the versioned language packs at the edge.** The header comes from
the site image's nginx config, generated by the superproject's
`scripts/deploy/site-image.mjs`. Only the asset extensions get `expires 1y`
there, and every other file keeps `public, max-age=0, must-revalidate`.
Cloudflare does not cache `.json` by default anyway. The client always asks
for `/i18n/<lang>.json?v=<version.json version>`
(`build-stamped-translate-loader.ts`), and the query is part of
Cloudflare's cache key, so a long lifetime is safe for that URL. Two ways,
either one is enough:

- Cloudflare, zone pmd-online.com → Caching → Cache Rules → Create rule
  "i18n packs by version":
  - When: `(http.host in {"pmd-online.com" "www.pmd-online.com"} and starts_with(http.request.uri.path, "/i18n/") and ends_with(http.request.uri.path, ".json") and http.request.uri.query contains "v=")`
  - Then: Eligible for cache. Edge TTL: ignore cache-control header, use
    this TTL, 1 year. Browser TTL: respect origin. Cache key: default
    (keeps the query string).
- Or in `site-image.mjs` (singularity), a location ahead of `location /`:
  `location ^~ /i18n/ { if ($arg_v) { add_header Cache-Control "public, max-age=31536000, immutable"; } … }`,
  with the server's security headers repeated inside it (nginx drops them
  in any location that sets its own, as the file's own comment says), and
  the Cache Rule above still needed for `.json`.

After the change, the expected result is `cf-cache-status: HIT` on the
second GET of `https://pmd-online.com/i18n/en.json?v=<version>`. Before
the change it is DYNAMIC on every GET.

**b. A stale copy of the front door.** A Cache Rule for
`http.request.uri.path in {"/" "/index.html" "/ngsw.json"}` with "Serve
stale content while revalidating" on and an Edge TTL of 60 s, plus
Caching → Configuration → Always Online on. The origin then gets one
request a minute per data center instead of one per visitor, and an origin
outage serves the last copy. `index.html` must stay `no-cache` for the
browser (Browser TTL: respect origin), or a deploy reaches players late.

**c. Make the title loop fast start.** Re-mux it and upload it as a new
version beside the old one, then bump `TITLE_SCREEN_VIDEO` and
`TITLE_SCREEN_VIDEO_VERSION` in `title-registry.ts` (the deploy is the
switch, as for every cut):
`ffmpeg -i title-screen-2026-11-27.1.mp4 -c copy -movflags +faststart title-screen-2026-11-27.2.mp4`.
The picture is bit-identical; only the box order changes. Also set
`-movflags +faststart` in `scripts/title-film`'s encode, so the next cut
gets it too.

**d. Turn on Tiered Cache** for assets.tahatime.com (Caching → Tiered
Cache → Smart Tiered Caching), so a cold data center fills from Cloudflare's
upper tier, not R2.

## 5. Still to measure: the browser table

The ticket asked for bytes and request counts by host, type and
cf-cache-status at each of these points. Each should be measured in Chrome
(the `chrome` channel, which plays H.264) and in WebKit, cold cache, phone
and desktop, and again on a throttled 4G profile with time to first
interaction:

1. the title screen, idle
2. the intro watched to the end
3. the intro skipped after 3 s
4. a new game through to the square
5. the west road
6. the 3D camp at Low and at High

Chrome's DevTools (Network, "Disable cache", throttling "Fast 4G") or a
Playwright script outside the fleet with `channel: 'chrome'` and a
`page.on('response')` tally, grouped by host, `content-type` and the
`cf-cache-status` header, gives every column. Sum the bytes from
`response.request().sizes()`, never from `content-length`: a ranged video
GET reports the whole file there. For step 3, the number to record is the
intro's bytes at the skip and at teardown, against 4.83 MB.
