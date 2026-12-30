# Launch readiness: what a first visit downloads, and what can take the site down

_Provenance: written by fleet jobs on 2026-12-01 for the owner's question
before posting pmd-online.com on public forums, against live build
`2026.12.01+7b0234d`. **No number here comes from a browser.** A job may not
launch one, so every browser-side figure (bytes a player's browser actually
pulled, read-ahead, time to first interaction, the hub, the west road and
the 3D camp) is marked **not measured**, and the operator takes those with
the recipe in §6. What IS measured was measured on 2026-12-01 with `curl`
(headers and transfer sizes, one GET each) and `ffprobe` (the films' length,
bitrate and box layout). Everything else is read from the code and says so._

## 1. What a first-time visitor downloads

### pmd-online.com (the site image behind Cloudflare; measured with `curl`)

| What | Requests | Bytes on the wire | Edge |
|---|---|---|---|
| `index.html` | 1 | 27.7 kB raw (a 14 kB inline WebP poster included) | DYNAMIC, `no-cache`: **origin every visit** |
| The service worker's `shell` group, prefetched once the app is stable (`registerWhenStable:30000`) | 320 (301 of them `.js`) | **3.16 MB** compressed (sum of 319 GETs with `Accept-Encoding: br, gzip`) | HIT (`max-age=31536000, immutable`) |
| `i18n/en.json?v=<version>` | 1 | **258 kB gzip** (1.04 MB raw) | **DYNAMIC** on 2026-12-01, `public, max-age=0, must-revalidate`: origin every visit. Edge-cached for 2 hours since the owner's Cache Rule the same day (§4a; after: not measured) |
| `version.json` (the translation loader's stamp, then the update checks) | 1 + 1 per 15 min | 0.3 kB | DYNAMIC, `no-store`: origin |
| `ngsw.json?ngsw-cache-bust=<random>` (SW install and every update check) | 1 + 1 per check | 26.7 kB | origin (a random query is never a HIT) |
| `ngsw-worker.js` | 1 | 19 kB | `max-age=14400`, REVALIDATED: origin answers 304 |
| `site.webmanifest` | 1 | 0.2 kB | DYNAMIC, `no-cache` |

The page's own boot chunks are a subset of the shell group. The worker's
prefetch reads them from the HTTP cache: Angular's worker only adds a
cache-busting query when a file's hash does not match. So the shell is
downloaded once, not twice (from the worker's code; in a browser: **not
measured**). The 3.16 MB plus en.json and the fonts and images agrees with
the operator's 3.94 MB over 332 requests.

### assets.tahatime.com (R2 behind Cloudflare; measured with `curl` and `ffprobe`)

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

### The intro film for someone who skips (from the code)

- **When it is fetched.** The preloader builds the `<video>`
  (`TitleVideoService.prepare`, step `title.boot.video`) with
  `preload = 'auto'`, and the loading bar waits for `canplay`, at most
  `BALANCE.titleSequence.videoReadyCapMs` (5 s). A data-saver or 2G link
  skips the film entirely (`shouldSkipIntroForNetwork`). So the fetch starts
  under the loading screen, before the player can skip. That is what lets
  the film start without a stall, and it stays.
- **What a skip at 3 s leaves undownloaded: not measured.** The browser,
  not the game, decides how far ahead of the play head it reads. Chromium's
  media cache aims at about ten seconds of the file's bitrate ahead (at least
  2 MB), which for this file (254 kB/s) would put most or all of the
  4.83 MB in hand by second 3. That figure is an expectation from how
  Chromium is built, **not measured**. WebKit's is **not measured** either.
- **A skip already ends the download.** `IntroScene.leave` fades to white
  over `fadeToWhiteMs` (850 ms) while the film keeps playing under the
  plate, then `teardown()` pauses it, takes `src` off and calls `load()`.
  The spec's load algorithm aborts the fetch in flight. Stopping earlier
  would mean freezing or blanking the picture during the fade, which changes
  how the intro looks, so it was not done.
- **The intro song is no longer downloaded twice (changed 2026-12-01).**
  The film carries the intro song in its own audio track, and nothing ever
  plays `INTRO_BGM` (`sound/rescue_team_dx/1-1-intro.mp3`). The preloader
  still warmed it next to the title and menu songs, so every first visit
  downloaded the whole file, and the loading bar waited for its
  `canplaythrough`. `title.boot.music` now preloads `TITLE_BGM` and
  `MENU_BGM` only. Nothing the player sees or hears changes. The file's size
  and the time it held the loading bar: **not measured** (§6, step 1, a
  request for `1-1-intro.mp3` before: one; after: none).
- **What would actually trim the film for a skipper is content, not code,
  and it is the owner's call.** (a) A lower bitrate: the film is 2.04 Mbit/s
  for 1080p, and a two-pass encode at about 1.2 Mbit/s would roughly halve
  every viewer's bytes, at a visible cost the owner has to judge. (b) Two
  files: the first 4 s as its own small mp4, and the rest fetched only once
  the player has watched past 3 s. That needs an upload and a seam that has
  to be invisible, so it is not "cheap and safe", and it was not built.

### The title-screen film (from the code)

- **It is NOT fetched before it is needed.** Only its poster is queued in
  the preloader; `TitleScene.drawPicture` calls `loadURL` when the title
  screen is created, after the intro. It loops, so anyone who stays on the
  title screen for one loop downloads all of it. That is the cost of the
  look, and it is not trimmable without changing the film.
- **Leaving the title screen did NOT stop its download (fixed
  2026-12-01).** Phaser's `Video.destroy` takes `src` off the element and
  does nothing more. The HTML spec says removing `src` does not run the load
  algorithm, so the fetch went on, on an element Phaser had made
  `preload="auto"`, behind the main menu. On shutdown `TitleScene` now calls
  `abortMediaFetch` (`shared/lib/video/`): pause, take `src` off, `load()`,
  the idiom `TitleVideoService.teardown` uses for the intro. The bytes this
  saves a player who presses Start early: **not measured** (§6, step 1 then
  Start: the loop's transfer should stop when the title scene shuts down).
- **It is not fast start (measured with `ffprobe`).** Its `moov` sits after
  4.9 MB of `mdat`, so a browser needs a second ranged request for the
  file's tail before the first frame. The poster covers the wait, so nobody
  sees a stall, but the loop fades in later than it could. How much later:
  **not measured**. Fixing it needs a re-upload, which is the owner's (§4c).

### Origin requests per visitor

Counted from the headers above and the code (in a browser: **not
measured**). A visitor's first load reaches the pmd-online.com origin about
**5 times**:
index.html, en.json, version.json, ngsw.json and the ngsw-worker.js
revalidation. site.webmanifest makes six where the browser fetches it.
After that, a visible tab adds one `ngsw.json` and one `version.json`
every 15 minutes (`BALANCE.appUpdate.checkIntervalMs`). Everything else is
an edge HIT. **en.json was the one that cost bandwidth: 258 kB of the
origin's ~315 kB per visit.** Since the owner's Cache Rule (§4a,
2026-12-01) it reaches the origin about once per two hours per Cloudflare
data center instead, which leaves about **4 origin requests and ~55 kB per
first visit** (index.html, version.json, ngsw.json, the worker's 304).
That is arithmetic on the rule, **not measured**.

### api-time per guest (from the code; nobody needs to sign in)

| Call | When |
|---|---|
| The session restore (ngx-auth, `PmdAuthService.start`) | once at boot; a guest gets "no session" |
| `POST /pmd/installs` (install id, once per device) and `POST /pmd/presence/heartbeat` | once after the title screen, then a heartbeat every 60 s (`BALANCE.presence.heartbeatIntervalMs`) while the tab is visible, stopping 2 min after it is hidden |
| `GET /pmd/population` (title footer, square badge) | once, then every 60 s while it is on screen |
| `GET /pmd/daily` (server clock) | at boot, then every 30 min |
| `POST /pmd/play-numbers` (how runs ended, the last hit, common items used; how a visit to a minigame ended, and its rounds) | once after a dungeon run, from town or the title, and once as a player leaves a minigame they played, up to 10 messages a request; never during a run, and not at all with "Share play data" off |
| `/api/pmd/issues` (Sentry tunnel) | only on a crash report |

That makes **about 2 api calls a minute per idle guest** (heartbeat +
count), plus ~4 at boot. Nothing in solo play waits on any of them. The
daily board, the Guild Register, the Post Vault, rescues and cloud saves
do, and each of those says so when it fails.

## 2. A burst of visitors

For 10,000 first visits in an hour. This is arithmetic on §1, an
illustration and not a load test; nothing here was measured under load.

| Where | Per visitor | 10,000 visitors |
|---|---|---|
| pmd-online.com origin, requests | ~5 on load before the §4a rule, ~4 after; +2 per 15 min | 50,000 before, ~40,000 after, + ~1,300 a minute while they play |
| pmd-online.com origin, bytes | ~315 kB before the §4a rule (en.json 258 kB), ~55 kB after | **~3.2 GB before, ~0.6 GB after** |
| Cloudflare edge (shell, from cache) | 3.16 MB | 31.6 GB (free, edge) |
| assets.tahatime.com, edge | 5.1 MB (intro + poster), +4.9 MB (title loop), plus the hub's, the west road's and the camp's files (**not measured**) | ~100 GB+ from cache |
| R2 class B (reads) on a cold edge | one per file per Cloudflare data center, not per visitor; every 404 again; manifests revalidate hourly. Count per visit: **not measured** | small. R2 egress through Cloudflare is free, and class B is billed per million |
| api-time | ~4 on boot, ~2 a minute | ~330 requests a second at 10,000 concurrent |

The edge absorbs the bytes. The origin's load is small but it is **per
visitor and unconditional**: index.html and ngsw.json (and en.json until the §4a rule) have no
cached copy anywhere in front of the origin. api-time's presence and count
polls grow with concurrency, not visits.

## 3. Single points that make the site unusable

| Failure | What the player sees | Smallest protection (not built) |
|---|---|---|
| **The site origin down** (the nginx image behind pmd-online.com) | A first visitor: Cloudflare's 5xx page, no game. A returning one: the service worker serves the cached shell, and the game boots offline. | Always Online (§4b) for `index.html`; `en.json` is edge-cached since 2026-12-01 (§4a). Or finish moving the bundle to Cloudflare Pages (`deploy/pages/pmd-online/_headers` exists), which has no origin to lose. |
| **en.json unreachable** | Bootstrap blocks on the default language pack (`BALANCE.bootWatch.packTimeoutMs`, then retries), so a first visitor sits on the boot notice. | Cached at the edge since 2026-12-01 (§4a, 2 hours): an edge that holds the pack serves it with the origin down. |
| **api-time down** | A guest still plays: solo dungeons, the hub, the café, P2P parties. The player counter is missing, the daily board says it cannot load, and sign-in, cloud save, the Post Vault, the Register and rescues fail with their own messages. A signed-in player stays signed in on the last-user hint and keeps the local save. | Nothing needed for play. A `stale-if-error` on `/pmd/daily` and the population count would only hide two empty labels. |
| **The asset CDN or R2 down** | The boot watchdog's "slow connection" notice, then a game with missing sprites, tiles and sound. Nothing renders right. A returning player has the front door (`cdn-front-door` data group) and nothing else. | The edge already holds every file for a year (`immutable`). R2 being down only hurts files the edge evicted. Cloudflare's Tiered Cache keeps one upper-tier copy, so a cold data center never reaches R2. |
| **R2 class B quota or rate** | Same as the CDN down, for MISSes only. | Tiered Cache (above). Cache 404s longer (they come back `EXPIRED` today), so a bad path cannot hammer R2. |
| **The public signaling relays refuse** (Trystero over Nostr, `PARTY_SIGNALING_RELAYS`) | Solo play is unaffected. A party never forms: the invite waits, then says it could not connect. Zosma (the world relay) keeps presence and chat. | Already six relays. `pnpm run probe:signaling` (`docs/audit/probe-signaling-relays.mjs`) checks them; run it before posting. |
| **The world relay down** (`world.pmd-online.com`) | Zosma's row says the world is unreachable; everything else plays, parties included. | None needed for launch. |

## 4. Changes for the owner

These are Cloudflare and infrastructure changes, so they are the owner's.
They are written out exactly. **(a) was applied by the owner on 2026-12-01**
(with a 2-hour edge TTL, the free plan's minimum); (b) to (d) are not
applied.

**a. Cache the versioned language packs at the edge (APPLIED 2026-12-01).** Where the header
comes from: the site image's nginx config, which singularity's
`scripts/deploy/site-image.mjs` renders from singularity's
`deploy/pages/pmd-online/_headers`. That file gives a long lifetime only to
`.jpg … .eot` (images, css, js, fonts), so `/i18n/*.json` falls to the
default `public, max-age=0, must-revalidate`. Cloudflare does not cache
`.json` by extension anyway, so a header alone would not make it a HIT.
**A Cloudflare Cache Rule is the whole fix, and no image change is needed.**
The client always asks for `/i18n/<lang>.json?v=<version.json version>`
(`build-stamped-translate-loader.ts`), and the query is part of the cache
key.

Cloudflare, zone pmd-online.com → Caching → Cache Rules → Create rule,
named "i18n packs by version":

- When incoming requests match (expression):
  `(http.host in {"pmd-online.com" "www.pmd-online.com"} and starts_with(http.request.uri.path, "/i18n/") and ends_with(http.request.uri.path, ".json") and http.request.uri.query contains "v=")`
- Then: Cache eligibility **Eligible for cache**. Edge TTL **Ignore
  cache-control header and use this TTL: 2 hours** (proposed as 1 hour;
  2 hours is the free plan's minimum, and that is what the owner set). Browser TTL **Respect
  origin TTL** (the browser keeps revalidating). Cache key: leave the
  default, which keeps the query string. Leave "Serve stale content while
  revalidating" on.

Why hours and not a year: during a rollout the old and new pods overlap
(site-image.mjs says so for its 404s), so a client that already has the new
`version.json` can ask for `en.json?v=<new>` and get the OLD pack from an
old pod. With a year at the edge, that stale pack would stay under the new
key until a purge, which is the raw-keys bug of 2026-09-27 again. Two hours
bounds it, and still turns one origin request per visitor into one per two
hours per data center. Requests that do not carry `v=` (none today) keep
going to the origin.

**If a deploy ever shows raw translation keys**, this rule is the first
suspect: the edge may hold an old pack under the new version for up to two
hours. Purging `https://pmd-online.com/i18n/*` (Caching → Configuration →
Purge Cache → Custom Purge, by prefix where the plan allows it, else by the
three URLs with the live `?v=`) ends it at once; waiting two hours ends it
too.

Check after: a second GET of `https://pmd-online.com/i18n/en.json?v=<version>`
answers `cf-cache-status: HIT`. On 2026-12-01, before the rule, it was
DYNAMIC on every GET. After the rule: **not measured** (this job may not
probe the live site; the operator's next measurement reads it).

**b. A stale copy of the front door.** Caching → Configuration → **Always
Online** on. When the origin is down or answering 5xx, Cloudflare then
serves the last copy it crawled of `index.html` instead of an error page,
so a first visitor still boots, from the edge's cached chunks. It is free
and changes nothing while the origin is up.

Do NOT put `index.html` or `ngsw.json` under an edge-TTL Cache Rule on the
free plan. (This replaces the 60 s TTL proposed earlier; the free plan's
minimum is 2 hours.) A cached `index.html` names that build's chunk hashes,
so for up to two hours after a deploy a first visitor would get the old
page. Once the old chunks are gone from the origin, any of them the edge
does not still hold would 404, and the boot would fail. Taking origin load
off `index.html` for real needs a paid plan's short TTL, or moving the
bundle to Cloudflare Pages (`deploy/pages/pmd-online/_headers` exists),
where there is no origin to lose.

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

## 5. The browser table (for the operator to fill)

Each row is to be taken in Chrome (the `chrome` channel, which plays
H.264) and WebKit, cold cache, on a phone and a desktop viewport, and again
on a throttled 4G profile. What is known without a browser is filled in;
every other cell is **not measured**.

| Point | pmd-online.com (req / bytes / cache) | assets.tahatime.com (req / bytes / cache) | api-time (req) | 4G: time to first interaction |
|---|---|---|---|---|
| Title screen, idle | not measured (the shell alone is 320 req, 3.16 MB, HIT; en.json 258 kB, DYNAMIC) | not measured (poster 282 kB HIT; the loop is 4.94 MB, HIT) | not measured (~4 at boot, from the code) | not measured |
| Intro watched to the end | not measured | not measured (the file is 4.83 MB, HIT) | not measured | not measured |
| Intro skipped after 3 s | not measured | not measured: the number to read is the intro's bytes at teardown, against 4.83 MB | not measured | — |
| New game to the square | not measured | not measured | not measured | not measured |
| The west road | not measured | not measured | not measured | not measured |
| 3D camp, Low | not measured | not measured | not measured | not measured |
| 3D camp, High | not measured | not measured | not measured | not measured |

Before and after for the two changes on this branch, on the same rows:

| Change | What to read | Before | After |
|---|---|---|---|
| `INTRO_BGM` no longer preloaded | requests for `sound/rescue_team_dx/1-1-intro.mp3` on a first load, and its bytes | 1 request, size not measured | 0 (from the code) |
| The title loop's download stops on leaving | the loop's bytes when Start is pressed 2 s into the title screen, and 30 s later | not measured | not measured (expected: no growth after Start) |

## 6. How to measure it

The points, in order:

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
