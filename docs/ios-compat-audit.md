# iPhone and Safari compatibility audit (2026-12-02)

The tracking document for older iPhones and Safari on the game's critical
paths. On launch day the owner asked whether other files had the Ogg problem,
and for one ticket to track that and the same risk in other critical parts.
The background:

- Safari on iOS before 18.4 cannot decode Ogg.
- So the UI click sound never loaded, and the personality quiz froze on its
  first question. #2113 fixed the freeze (`UiSfxService`), and #2118 gave the
  four menu sounds MP3 twins.
- Ticket 5288 (PR #2122) gave the same twins to the battle sounds, the three
  fanfares and the quiz music, and #2125 recorded their 311 MP3s as uploaded
  (all answer 200 on the CDN). Both landed while this audit ran; this document
  does not redo that work, and its tables below describe the game with them.
- Later the same day the twins became the only source (owner: "ideally we
  consolidate"): every one of those sounds now loads its MP3 alone on every
  browser, and the Ogg pairs, the source picker (`playable-source.ts`) and
  the quiz element's `canPlayType` choice are gone. `cdn-upload/README.md`
  has the measurements (start delay, the quiz loop, bytes); the audio table
  below is updated to match.

The audit asked three questions:

1. Which media and asset formats does the game request, and which Safari
   versions decode them?
2. Which browser APIs on a critical path are missing, late or quirky on iOS?
3. Where can a flow stop the way the quiz did: awaiting a file or a sound that
   is missing, undecodable or never arrives?

Each finding gives who is affected, what the player sees, a severity and the
fix:

- **blocks play**: the player cannot go on without reloading.
- **degrades**: a feature is lost or worse, but play goes on.
- **cosmetic**: looks or sounds wrong, nothing else.

"Fixed here" means this pull request. "Ticket" means a follow-up with its own
scope (section 5).

## Versions covered

| Label | Safari | Notes |
|---|---|---|
| iOS 16 | 16.0–16.7 | 16.4 is the large step: class static blocks, OffscreenCanvas 2D, Wake Lock, Web Push for Home Screen apps |
| iOS 17 | 17.0–17.7 | Popover, Ed25519 in WebCrypto; Vorbis only inside WebM (17.4) |
| iOS 18.0–18.3 | 18.0–18.3 | still no Ogg container |
| current | 18.4 and later, then 26.x and 27.x (Apple renumbered Safari in 2025) | Ogg (Vorbis and Opus) decodes; Sentry already reports Mobile Safari 27.2 |

Every browser on iOS (Chrome, Edge, Firefox for iOS) is WebKit with the same
limits; "Edge Mobile on iOS" in the launch-night reports is this table.

**Android Chrome and Firefox** decode every format the game uses and have
every API below. They differ from iOS only where a row says so.

## Evidence, and what it cannot show

- **Support data.** Version numbers come from WebKit's release notes and
  caniuse-level facts I am sure of. The Ogg row is the one the launch proved
  on devices (PMD-ONLINE-11), and it is why every game sound is MP3 now
  (`cdn-upload/README.md`). Rows I could not settle are marked **device check**: they are
  section 6's list for whoever holds an iPhone.
- **The build was scanned, not guessed.** `pnpm run e2e:build` uses the same
  browser targets as the production build (`.browserslistrc`). I parsed all
  474 output JavaScript files with acorn, walked them for syntax newer than
  iOS 16.0, and traced which chunks reach the hits through static imports.
  The CSS bundle was grepped for features newer than iOS 16.0.
- **The rest is code reading.** Every finding below cites the file and line
  it was read from.
- **No browser runs; the WebKit part of the brief was dropped.** The brief
  asked for Playwright WebKit runs of the boot, the quiz, a dungeon floor,
  the 3D camp and a party join. There are none, by direction:
  - The repository's Playwright config has no WebKit project (it is
    commented out at `e2e/playwright.config.ts:141`).
  - A fleet job may run only one to three named spec files through that
    config, and a hand-written browser harness is not allowed.

  So every claim about a Safari version rests on documented support data,
  and every claim about the game rests on its code. No e2e spec ran for this
  audit: the suite runs in CI at deploy, which gates it.
- **Playwright WebKit on Linux would not have been iOS anyway.** It is the WPE/GTK
  MiniBrowser on GStreamer. It decodes Ogg, so it would not have reproduced
  the quiz freeze. It also has none of the following:
  - iOS's autoplay and gesture rules
  - Intelligent Tracking Prevention's 7-day storage cap
  - the background tab suspension that closes IndexedDB
  - iOS's per-tab memory kill or its WebGL context cap
  - safe areas, the visual viewport and the toolbar's effect on `vh`

  A pass there is no evidence for an iPhone. Section 6 is what settles those
  rows.

## Summary

| ID | Finding | Who | Severity | Status |
|---|---|---|---|---|
| F1 | One item icon that failed to load stopped every floor build | every player on a failing link or with a missing icon | blocks play | **fixed here** |
| F2 | The guardian's golden chest had no request bound; the victory cutscene waits for it | a hung request after a boss | blocks play | **fixed here** |
| F3 | A battle sound on the scene's loader had no request bound and shares that loader's COMPLETE with the floor build | a hung sound request in a dungeon | blocks play | **fixed here** |
| F3b | Another file's load error marked a downloading sound as missing for the session; a scene shut down mid-load left it "in flight" for good | any player | degrades (silent sounds) | **fixed here** |
| F4 | Hub menu, move wheel, move cards, emote wheel played blips raw (try/catch, no late load) | iOS before 18.4 until the twins load, any failed blip | degrades (silent for the session) | **fixed here** |
| F5 | The tileset's HEAD probe and atlas batch have no bound, and a failed tileset throws out of `buildDungeon` | a degraded link at a floor change | blocks play | ticket T1 |
| F6 | Front-door gesture gate: an awaited `play()` that never settles keeps "press anything" up for good | a film stream that stalls after `canplay` | blocks play (stall only) | ticket T2 |
| A1 | The 3D chunk (three.js core) uses class static blocks; iOS 16.0–16.3 cannot parse it | iOS 16.0–16.3 | degrades (every 3D view falls back to 2D) | ticket T3 |
| A2 | Nothing asks for persistent storage; Add to Home Screen opens a Safari tab, so a guest's save is deleted after 7 days of Safari use without a visit | iOS Safari guests (not signed in) | degrades (save lost) | **fixed** (T4, T5, ticket 5293) |
| A3 | Music's gesture retry listens to `pointerdown`/`keydown` only, and re-parks a track that failed to decode or load | iPhones (device check); any track whose file fails | degrades (silence, refetch per tap) | ticket T6 |
| A4 | The 3D post chain renders to a half-float MSAA target without checking that the GPU can | 3D camp and room with AO or bloom on (device check) | degrades (black view, then 2D) | ticket T7 |
| Ogg | 307 battle sound keys (the kitchen's 10 among them), 3 fanfares, the quiz music were Ogg only | iOS 16 through 18.3 | degrades (silent) | fixed by #2122, files uploaded (#2125); MP3 only since 2026-12-02 |

The rest of this document is the detail behind each row, then everything that
was checked and found fine.

## 1. Formats the game requests

Counted from `scripts/assets/cdn-keys.json` (668 static CDN keys, checked
2026-11-30), the generated music catalog, the model registry and the code
that builds paths at run time. Static keys by extension: png 571, json 62,
glb 18, ogg 8, mp3 6, mp4 2, jpg 1.

### Audio

Only one format is requested anywhere: MP3 (the Ogg twins were retired on
2026-12-02, after this audit ran). There is no WAV, M4A, Opus, WebM, FLAC or
audio sprite. The game has no Pokémon cries.

| Group | Format | Count | Loaded by | iOS 16 / 17 / 18.0–18.3 | current, Android |
|---|---|---|---|---|---|
| UI blips (Select, Confirm, Cancel, Speak; `menuClick` reuses Confirm) | MP3 | 5 keys, 4 files | `UI_SFX_ASSETS` (`ui-sfx.config.ts`), preloader, `UiSfxService` late load | plays | plays |
| Battle, cutscene, pickup and gray-patch sounds | MP3 | 307 keys the game can ask for (`src/app/shared/config/battle-sfx-keys.ts`); the rip's 759 files under `sound/battle/` are Ogg | `BattleSfxService.ensureLoaded` over `battleSfxPath` (`sfx-paths.config.ts`) | plays | plays |
| Café kitchen sounds | the same `sound/battle` MP3s | 10 keys | `kitchenSfxPath` (`kitchen-sfx.config.ts`) | plays | plays |
| Fanfares Item, NewArea, LevelUp | MP3 | 3 | `FANFARE_PATHS` (`sfx-paths.config.ts`) | plays | plays |
| Personality quiz music | MP3 | 1 | `QUIZ_BGM` (`music-registry.ts`), an `HTMLAudioElement` | plays | plays |
| Music library (BGM, title, menu, stings, café radio, rhythm song) | MP3 | 300 catalog tracks | `MusicService` (`HTMLAudioElement`) | plays | plays |
| Fanfare jingles | MP3 | 2 static plus the café's lost sting | `BattleSfxService.playAsset`, `MusicService` | plays | plays |
| Ambience (sea, pond) | MP3 | 2 shipped | `AmbienceService` | plays | plays |
| Intro film's song | AAC inside the MP4 | 1 | the intro `<video>` | plays | plays |

How silence happened, and why it no longer does: Phaser's loader picks the
first URL the device can play (`AudioFile.getAudioURL` over
`game.device.audio`, whose flags come from `canPlayType`). Given one Ogg URL
on iOS before 18.4, it warned "No audio URLs for … can play on this device"
and added no file, so the key never reached the cache, and every Ogg-only row
was silent on those iPhones. None of them is awaited (section 3), so the loss
was the sound, not the flow. #2122 named each one's MP3 second, and since
2026-12-02 the MP3 is the only file, on every browser. **No Ogg is left on
any path the game requests** (`asset-refs.spec.ts` fails one); a new sound is
encoded with `scripts/audio/encode-mp3.ts`, a new battle key is found by
`scripts/audio/list-battle-sfx-keys.ts`, and a key the CDN lacks is a 404
that `BattleSfxService` negative-caches.

`.ogg` names in the Tiled maps (`public/maps/*.json`, e.g. `Base Town.ogg`)
are labels that `music-registry.ts:89` translates to MP3 library tracks. They
are never fetched.

### Video

| File | Codec | Played by | All versions |
|---|---|---|---|
| `video/title-intro-2026-11-30.1.mp4` | H.264 High, AAC | a plain `<video>` (`title-video.service.ts:126`), `playsInline`, sound through a GainNode | plays |
| `video/title-screen-2026-11-27.1.mp4` | H.264, no audio track | Phaser `add.video` (`title.scene.ts:317`), muted | plays; dropped for the poster on `VIDEO_ERROR`/`VIDEO_UNSUPPORTED` |
| `video/title-screen-2026-11-27.1.jpg` | JPEG poster | Phaser `load.image` | shows |

The film pipeline also renders VP9 WebM (`scripts/title-film/render.mjs:301`).
The client never requests it, and no HEVC or AV1 is requested either.

On an iPhone in **Low Power Mode**, iOS refuses to autoplay even muted video.
The title loop then stays on its poster (cosmetic). The intro film plays from
the boot gate's gesture.

### Images, fonts, WebAssembly, models

| Group | Format | Count | iOS 16 and later |
|---|---|---|---|
| Sprites, portraits, tiles, items, zones, UI | PNG | 571 static keys plus run-time paths (`sprites/`, `portraits/`, `tilesets/<map>/dungeon-atlas.png`, `item/<texture>.png`, particles) | decodes |
| Title poster | JPEG | 1 | decodes |
| Sign-in button logo | SVG | 1 | decodes |
| Textures inside GLB tiers | WebP (`EXT_texture_webp`) and KTX2/Basis (ETC1S for color, UASTC for normals) | per model tier | WebP since iOS 14. Basis is transcoded in WebAssembly to what the GPU takes; `KTX2Loader.detectSupport` picks it (`pmd-model-library.ts:91`) |
| Fonts | OTF (Pokemon-MD), TTF (PixelOperator) | 2, by CSS `@font-face` and `document.fonts.load` | loads |
| WebAssembly | `draco_decoder.wasm`, `basis_transcoder.wasm`, lazy, only when a shipped model parses | 2 | runs |
| 3D models | GLB only, Draco attached, no meshopt at run time | ~407 registry rows, tiered phone/desktop/high | parses; memory is the iPhone's limit (A4 and section 6) |

No AVIF, APNG, animated GIF or animated WebP is requested. The `.gif` names
in `zone-registry.generated.ts` are provenance; the CDN serves frames as PNG.

### The shipped JavaScript and CSS (finding A1)

The browser targets are `.browserslistrc`'s:

- last 2 Chrome, Firefox and Edge versions
- last 2 Safari major versions
- Firefox ESR

That list has **no iOS entry**. Today it resolves to Safari 26.0 and later,
so esbuild, which lowers syntax (never APIs) to the targets, lowers nothing
for an older iPhone.

The scan of the e2e build found:

- **Class static blocks** (Safari 16.4): six, all in one chunk, three.js core
  (`Vector2`, `Vector3`, `Matrix3`, `Matrix4`, `Vector4`, `Matrix2`, which
  declare `static { …prototype.isVector2 = true }`). No other syntax newer
  than iOS 16.0 was found: no regex lookbehind, no `v` flag, no import
  attributes, no `using`.
- **The chunk is not in the boot closure.** The closure is main and the three
  chunks it `import()`s, and none of them reach it statically. 34 of the 85
  lazy roots do, and every one is 3D:
  - the four views (home room, camp, lake and the Colosseum's optional 3D)
  - their scenery, post passes and three.js loaders (GLTF, Draco, KTX2)
  - the developers' model viewer

  So the boot, the quiz, the square and dungeon floors parse on iOS
  16.0–16.3.
- **Who:** iOS 16.0–16.3. **What they see:** the "3D view could not load"
  notice, then the 2D view, every time. The 3D view's chunk import rejects
  with a SyntaxError, and each view's `@defer … @error` falls back to 2D
  (`camp-3d-walk-host.component.ts:95`, `home-3d-overlay.component.ts:152`,
  `pond-overlay.component.ts:138`). **Severity:** degrades. The home room,
  camp and lake are "the way to play" those places in 3D, but their 2D
  scenes still work.
- **Fix:** add an iOS floor (for example `iOS >= 16`) to the browser targets,
  so esbuild lowers static blocks. The app's `.browserslistrc` is a
  byte-for-byte copy of the superproject's
  (`scripts/config-copies/check-copies.mjs:52`), so this changes every app's
  build targets and is ticket T3, not a change here.
- **CSS:** `color-mix()` appears 4 times in the global stylesheet and 13 times
  in component styles. It needs Safari 16.2, so iOS 16.0 and 16.1 drop those
  declarations (cosmetic: a tint falls back). `:has()`, container queries and
  `dvh` are supported from iOS 16.0. No `light-dark()`, `@starting-style`,
  `@property` or anchor positioning ships.

## 2. Browser APIs on a critical path

### IndexedDB closed or evicted in the background

- **What iOS does:** it closes a backgrounded tab's IndexedDB connection (an
  app switch, a locked phone, memory pressure). Sentry PMD-ONLINE-G on launch
  night was 9 iPhones out of 10 events.
- **In flight:**
  - #2120 reopens the save in place when the tab is visible again.
  - A read or write that meets Dexie's `DatabaseClosedError` with no
    `close` event heard (Dexie's own reopen failed; PMD-ONLINE-G at
    `playtime/read`, 102 a day on 2026.12.08) starts that same reopen and is
    made once more after it (`closedSaveGuard`). The save is called lost only
    when the reopen fails or the retry meets a closed connection again.
  - #2116 handles a newer build's migration deleting the old database.
  - #2117 is the e2e reproduction for a save deleted mid-open (ticket 5282).
- **What they leave open:**
  - **The device-key database** (`device-key.store.ts:74`). It handles
    `versionchange` but not a browser `close`. A closed connection's next
    transaction throws, the store answers "no key", and that device signs
    nothing for the Guild Register until a reload. Degrades; it belongs with
    #2120's reopen once that lands, so it is not ticketed separately.
  - **No flush on `pagehide`** for writes still in flight. RxDB writes as it
    goes, so the window is one write. This is the "what can be lost" #2120
    must state.
  - **A page the browser keeps** (the back/forward cache; measured 2026-12-24
    in Chromium 148 and WebKit 26.4). Dexie closes its connections and its
    `BroadcastChannel` on a kept `pagehide`. With the save open, a write made
    while the page is away waits and lands after the player comes back. With
    the save still opening, the open failed and "Your save couldn't be
    opened" went up; the page now reloads instead
    (`save-open-put-away.ts`). A write started on `pagehide` never reached
    the database when the player did not come back, kept page or not. For
    playtime that was up to `BALANCE.playtime.flushIntervalMs`; those seconds
    now go to localStorage on `pagehide` and into the save at the next boot
    (`unsaved-playtime.ts`).

### Storage persistence and the 7-day cap (finding A2)

- **The rule:** since Safari 13.1 (iOS 13.4), Intelligent Tracking Prevention
  deletes ALL script-writable storage of a site that has had no user
  interaction in 7 days of Safari use. That is IndexedDB (the save and the
  device keys), localStorage, service-worker registrations and the Cache API.
  Home Screen web apps are exempt and keep their own count.
- **What the app does today:**
  - It never calls `navigator.storage.persist()`, `persisted()` or
    `estimate()`.
  - The manifest (`public/site.webmanifest`) has no `"display"`, and
    `index.html` has no `apple-mobile-web-app-capable`. So Add to Home Screen
    makes a bookmark that opens in Safari, which is not the exempt app.
- **Who:** an iOS Safari guest (not signed in) who is away 7 days of Safari
  use. A signed-in player's cloud save restores (`SyncService`).
- **What they see:** the next visit opens on the quiz, as a new player.
  Nothing says why.
- **Severity:** degrades (data loss, not a freeze).
- **Fix:** ticket T4 makes the Home Screen icon a standalone app. Ticket T5
  asks for persistence after the first save. WebKit's 2023 storage-policy
  update (Safari 17) describes `persist()` as protecting an origin from
  eviction. Whether a granted `persist()` also lifts the ITP 7-day rule in a
  Safari tab is **device check**: T5 records `persisted()` in the device
  report, so it is measured, not assumed.
- **Done (ticket 5293):**
  - T4: `site.webmanifest` has `display: standalone`, `start_url`, `scope`
    and `id` (all `/`), and `index.html` has `apple-mobile-web-app-capable`
    (with `mobile-web-app-capable` and the Home Screen title). The status bar
    is `black`, so the page starts below it as in a Safari tab: the portrait
    canvas strip and the band sheet keep their geometry, and the insets the
    overlays already read stay what they were. Sign-in returns to a path of
    this origin, inside the scope, so it comes back into the app window.
    `src/home-screen-app.spec.ts` pins it.
  - T5: `StoragePersistenceService` calls `navigator.storage.persist()` once
    a page load, after the first save (the first profile with a finished
    quiz), unless `persisted()` already says yes. The device report carries
    `persisted()` as `persist=1|0`. api-time skips a key it does not read,
    so it is stored from the day api-time reads it.
  - A guest on iOS or iPadOS in a browser tab sees one line under Settings →
    Account's "saved on this device only": signing in or adding the game to
    the Home Screen keeps the save (`story.settings.account.keepSaveIos`,
    en/es/ja; `HOME_SCREEN_SAVE_HINT`).
  - Still **device check**: the Home Screen app's status bar and safe areas
    on a notched iPhone, Google's sign-in button (a popup) inside the
    standalone window, and `persisted()` in a tab and from the icon
    (section 6, item 5).

### Web Audio unlock on first touch (finding A3)

- **What is right:**
  - `AudioGraphService` creates `AudioContext` or `webkitAudioContext` in a
    try/catch, because Safari caps contexts.
  - Its unlock listens to `pointerdown`, `keydown` and `touchend` in capture
    phase, and re-arms after iOS's `interrupted` state
    (`audio-graph.service.ts:227`).
  - Levels go through GainNodes because `el.volume` is read-only on iOS.
  - The boot gate (`playWithGestureGate`) runs its attempt inside the
    gesture.
- **Open:** `MusicService.hookGestureRetry` (`music.service.ts:593`) re-arms
  a refused track on `pointerdown` and `keydown` only. By the HTML spec a
  touch `pointerdown` is not an activation-triggering event (`pointerup` and
  `touchend` are). Whether WebKit lets a media element's `play()` through
  from a touch `pointerdown` is **device check**. If it does not, in-game
  music after an autoplay refusal waits for a second tap.
- **Open:** the same function parks every failed `play()`, not only an
  autoplay refusal. So a track whose file 404s or will not decode is rebuilt
  and re-requested on every tap and key. Before #2122 that was the quiz's
  Ogg on every iPhone before 18.4; #2122's `canPlayType` pick removed that
  case (and the MP3-only switch the pick), and the rule is still there for
  the next broken file.
- **Severity and fix:** degrades; ticket T6.

### WebRTC for parties

- **Support:** WebRTC data channels are in every version covered.
- **What the code handles:**
  - Trystero 0.26 over the pinned Nostr relays, with a TURN relay appended.
  - Trickle off, a bounded ICE gathering, and #2119 waiting for a routable
    candidate.
  - Safari's mDNS host candidates and its stats layout
    (`observed-peer-connection.ts:24`, `connection-diagnostics.ts:114`).
- **The iOS-specific risk:** iOS closes a backgrounded tab's sockets.
  `PartyRejoinService` rejoins on `pageshow`/`visibilitychange`
  (`party-rejoin.service.ts:528`).
- **Device check:** a party join on cellular, where a symmetric NAT forces
  the TURN relay (`e2e/network/` proves the topology, not WebKit).

### OffscreenCanvas, createImageBitmap, idle callbacks

- **OffscreenCanvas** (2D from 16.4) is feature-detected with an HTML canvas
  fallback (`ink-bounds.ts:200`, `dungeon-minimap.component.ts:83`).
- **`requestIdleCallback`** (not in Safari) falls back to `setTimeout`
  (`when-idle.ts:7`).
- **`device-pixel-content-box`** (not in Safari) is caught, with a CSS box ×
  DPR fallback (`device-pixel-canvas.ts:208`).
- **The camp's heightmap** decodes with `createImageBitmap(…, {
  colorSpaceConversion: 'none', premultiplyAlpha: 'none' })`
  (`camp-3d-heightmap.ts:34`). A rejection falls back to 2D. Whether WebKit
  honors `colorSpaceConversion: 'none'`, so the terrain heights are the
  PNG's raw values, is **device check** (cosmetic if not: a slightly
  different terrain).

### WebGL2 and the 3D camp (finding A4)

- **The gate:** WebGL2 has been in Safari since 15, and three r185 needs it.
  `webgl2Capable()` requires a real context and `MAX_TEXTURE_SIZE >= 2048`.
  It releases its trial context at once, because iOS caps live contexts
  (`three-view-capability.ts:48`).
- **Context loss:** handled by falling back to 2D (`three-stage.ts:282`,
  `camp-3d-scene.ts:1941`). There is no restore, by design. On an iPhone the
  usual cause is memory: iOS kills a tab that grows too large, and the
  desktop and high model tiers are the risk.
- **Open (A4):** `createStagePost` builds a `HalfFloatType` render target with
  4× MSAA (`stage-post.ts:163`, `camp-3d.config.ts:395`) without checking
  `EXT_color_buffer_half_float` or `EXT_color_buffer_float`. Without one of
  them, WebGL2 cannot render to that target. The night sky does check
  (`star-field.ts:1166`).
- **Who:** the camp and the room wherever AO or bloom is on.
- **What they see:** if the framebuffer is incomplete, a black 3D view. The
  view never reports ready, so the mount deadline falls back to 2D.
- **Severity and fix:** degrades, **device check** (Apple GPUs are expected
  to expose half-float color buffers, but nothing measures it); ticket T7.

### Fullscreen, wake lock, orientation, vibration

None of these is used, so none can fail.

- **Fullscreen:** an iPhone has no element fullscreen (an iPad has the
  prefixed API). The Home Screen app of T4 is the one way to hide Safari's
  toolbars.
- **Wake Lock** (Safari 16.4): not requested. A long story scene read
  without a touch can reach the phone's auto-lock, and a locked phone closes
  the save database (#2120's case). Worth one line in T4's brief, not a
  ticket of its own.
- **Orientation lock and vibration:** neither exists on iOS. Android has
  both, and the game uses neither.

### Gamepad, clipboard, service worker

- **Gamepad:** the Gamepad API (MFi, Xbox, PlayStation pads) works on iOS.
  `getGamepads` is guarded (`gamepad-poll.ts:32`). Haptics swallow the
  rejection Safari gives (`lib-gamepad-haptics.service.ts:129`).
- **Clipboard:** `writeText` is called straight from the click, inside
  Safari's gesture requirement, and never rejects
  (`libs/kit/ngx-ui/…/copy-text.ts:18`). There are no clipboard reads.
- **Service worker:** supported in every version. `AppUpdateService`
  recognizes Safari's "Importing a module script failed" as a stale chunk
  (`app-update.service.ts:10`). The 7-day rule above also deletes the
  worker's registration and caches, so a returning guest downloads the shell
  again.

### Viewport units, safe areas, pointer and touch

- **Safe areas:** `viewport-fit=cover` is set (`index.html:7`), with about 119
  `env(safe-area-inset-*)` uses. The 177 `dvh`/`dvw` uses are supported from
  15.4.
- **Bare `100vh`:**
  - The boot splash (`index.html:118`). On iOS Safari `100vh` is the LARGE
    viewport, so the splash's bottom edge sits under the toolbar while it is
    shown (cosmetic).
  - The dev tool's dungeon generator dialog (cosmetic, developers only).
- **Touch:**
  - `touch-action: none` on the game, `pan-x pan-y` on overlays, and
    `-webkit-touch-callout`, `user-select` and the tap highlight are off on
    coarse pointers (`styles.scss:1088`).
  - The dungeon's touch pad cancels `touchstart`, because Safari ignores a
    canceled `pointerdown` for compatibility mouse events
    (`touch-controls.component.ts:53`).
  - There is no `gesturestart` handler, and iOS ignores `user-scalable=no`.
    A pinch that starts on a dialog rather than the canvas zooms the page
    (cosmetic; a pinch back restores it).
  - A focused text field under 16px zoomed the page in (2026-12-10, Discord
    #bugs). Every field is 16px or more on a coarse pointer now, and
    `provideFocusZoomReset` undoes a zoom a field made anyway
    (`docs/ui-accessibility.md`, "Text fields on a touch screen").
- **CSS `zoom`** on dialog panes (`styles.scss:360`): WebKit resolves `cq*`
  units inside a zoom differently from Chromium, which the home editor
  already works around (`home-editor.component.ts:455`).

### JavaScript APIs newer than iOS 16

`tsconfig.json`'s `lib: es2022` keeps ES2023-and-later APIs out at compile
time, and none of the 17.0+ ones were found. These are used:

| API | Safari | Use | iOS 16 |
|---|---|---|---|
| `Array.prototype.at`, `Object.hasOwn`, `structuredClone` | 15.4 | many, one on the dungeon generator | fine |
| `AbortSignal.timeout` | 16.0 | the save's Web Lock wait (`open-save-database.ts:71`), `UiSfxService` | fine; Safari 15 would fail to open the save, below this audit's floor |
| Web Locks | 15.4 | the save and the playtime counter, both feature-detected | fine |
| Ed25519 in WebCrypto | 17.0 | the Guild Register's device key (`device-key.store.ts:221`) | answers "no key". On iOS 16 the device cannot sign a Register attestation (the dojo seat seal) (degrades, iOS 16 only) |
| Popover | 17.0 | CDK overlays | feature-detected by the CDK (`'showPopover' in body`), falls back to the overlay container |

On Android, Chrome and Firefox have all of them.

## 3. The freeze class

The pattern: a flow awaits, or calls something that can throw on, a file that
is missing, undecodable or never arrives. The quiz froze on a throw. The other
shape is a wait that never ends. The search covered:

- every Phaser `sound.play`
- every awaited sound or video event
- every mid-scene `load.start()` (20 call sites)
- every `once('complete')`
- the `fetch`es on the boot, quiz and dungeon paths
- cache gets
- the music and ambience players

No flow awaits a sound's or a video's END except the intro film, which also
ends on Skip, a tap, a key or the pad. Every sound effect is fire-and-forget.
So the risk that remains is the Phaser loader, and two awaited `play()`s.

**Background (Phaser 4.2.1):**

- A scene's `preload()` files get a per-file request bound
  (`BaseScene.preload`, `capQueuedFileTimeouts`).
- A file queued LATER has `timeout: 0`, no bound at all.
- A scene's loader emits COMPLETE only when every file on it has settled,
  failures included.
- `LoaderPlugin.shutdown()` drops every listener.

So one unbounded file on a shared loader holds every other waiter on that
loader.

| ID | Where | Flow | A bad file did | Guard now | Severity | Status |
|---|---|---|---|---|---|---|
| — | `personality-quiz.scene.ts:135` (#2113) | the quiz | threw "Audio key not found in cache" between saving an answer and showing the next question | `UiSfxService.play` | blocks play | fixed (#2113) |
| F1 | `dungeon-item-manager.ts`, `ensureItemTexturesLoaded`, awaited by `buildDungeon` (`dungeon.scene.ts:6828`, `:7009`) | every floor build, floor 1 included | rejected on the first `loaderror`; `buildDungeon` stopped before the stairs, the leader and the turn system (`advanceFloor` had already torn the last floor down) | resolves on COMPLETE; an icon that still fails draws as Phaser's missing texture; queued requests bounded | blocks play | **fixed here**, `dungeon-item-manager.spec.ts` |
| F2 | `boss-floor.ts`, `placeGoldenChest`, awaited by `boss-cutscene.ts:345` | the guardian's victory | the chest request had no bound; a hung one held the cutscene | bounded with `BALANCE.sceneLoading.fileTimeoutMs`; a chest that never loads is skipped | blocks play (hung request) | **fixed here**, `boss-floor-chest.spec.ts` |
| F3 | `battle-sfx.service.ts`, `ensureLoaded` | any sound in a dungeon or town scene, e.g. `DUN_Stairs_Down` just before `advanceFloor` (`dungeon.scene.ts:4427`) | its request had no bound and sat on the scene's loader, so a hung sound held that loader's COMPLETE, which F1's and the tileset's waits need | bounded | blocks play (hung request) | **fixed here**, `battle-sfx.service.spec.ts` |
| F3b | same | same | settled on ANY file's `loaderror` and marked a still-downloading key missing for the session; a scene shut down mid-load left the key "in flight" forever | settles on its own key's error or COMPLETE; a shutdown settles without marking it missing, so the next live scene asks again | degrades (silent sounds) | **fixed here** |
| F4 | `hub-menu.component.ts:1255`, `dungeon-move-wheel.component.ts:601`, `dungeon-move-cards.component.ts:574`, `emote-wheel.component.ts:775` | menus and wheels | raw `scene.sound.play` in a try/catch: no throw, but a blip that missed the boot stayed silent for the session | `UiSfxService.play` (late load) | degrades | **fixed here**, `hub-menu.component.spec.ts`, `dungeon-move-cards.component.spec.ts` |
| F5 | `dungeon-loader.service.ts:40` (HEAD probe, `fetch` with no timeout), `:107` (atlas batch via `SceneLoadVisit.start`, unbounded), `dungeon.scene.ts:6697` (`throw new Error('Tileset not found')`) | dungeon entry and every floor change | a hung HEAD or atlas request holds the floor at camera alpha 0 (black); a missing or failed tileset throws out of `buildDungeon` | none | blocks play | ticket T1 |
| F6 | `boot-sequence.ts:252`, `playWithGestureGate`; `title-video.service.ts:217` | the front door | a 404 or an undecodable film rejects and falls through to the title (fine); a stream that stalls after `canplay` leaves `play()` pending, the gate shows "press anything", and each tap retries the same pending `play()` | none | blocks play (stall only) | ticket T2 |
| F7 | `music.service.ts:407`, `seekAndPlay` | a mid-song rhythm join | an unbounded `el.play()` keeps the join on "loading"; Escape and START still leave | none | degrades | in T2 (same bound) |
| — | `preloader.scene.ts:420` boot loader | the boot | per-file 30 s bound, retries at 1, 3 and 9 s, a `create()` backstop | yes | — | fine |
| — | `title-video.service.ts:183`, film prepare | the boot | capped at `videoReadyCapMs` | yes | — | fine |
| — | `music.service.ts:145`, `preload` | the boot | capped at `bgmReadyCapMs` | yes | — | fine |
| — | `title.scene.ts:317` title loop | the title | `VIDEO_ERROR`/`VIDEO_UNSUPPORTED` keep the poster | yes | — | fine |
| — | `story-backdrops.ts:96`, `vignette-bell-cutscene.ts:70`, `summit-blizzard.ts:270` | cutscenes | their own-key error and a scene-clock timeout | yes | — | fine |
| — | `zone.scene.ts:297`, `boss-arena-backdrop.ts:282`, `sheet-loader.service.ts:300`, `district-anim-layer.ts:91`, `particle-loader.service.ts:214`, `ambient-anim-layer.ts`, `plant-sway-layer.ts` | visuals | own-key error plus shutdown, no request bound; nothing waits on them but the picture | partial | cosmetic | T1 bounds `SceneLoadVisit.start`, which the last two share |
| — | `cache.json.get` / `textures.get` callers | — | return `undefined` / `__MISSING`, and each caller checked guards it | yes | — | fine |
| — | `decodeAudioData` | — | only in `UiSfxService`, caught | yes | — | fine |

### Behavior (decided)

- **A floor's item icons:** the floor build waits for the icon pass to END,
  not to succeed. An icon that never loads draws as Phaser's missing texture
  rather than stopping the floor.
- **One request bound for mid-scene loads:** a mid-scene load this PR touches
  uses the bound a scene's preload already uses
  (`BALANCE.sceneLoading.fileTimeoutMs`, 20 s). A timed-out file is a load
  error, as it is in preload.
- **A battle sound that times out or 404s** is marked missing for the session,
  as a 404 always was. One cut off by a scene change is not.
- **Every UI blip goes through `UiSfxService`;** no component plays one on the
  scene directly.

## 4. Fixed in this pull request

| Finding | Files | Spec |
|---|---|---|
| F1 | `features/dungeon/lib/dungeon-item-manager/dungeon-item-manager.ts` | `dungeon-item-manager.spec.ts` (new; fails on the old code) |
| F2 | `features/dungeon/scenes/boss-floor.ts` | `boss-floor-chest.spec.ts` (new) |
| F3, F3b | `core/services/battle-sfx/battle-sfx.service.ts` | `battle-sfx.service.spec.ts` (+4; three fail on the old code); `shared/lib/audio/ios-mp3-twins.spec.ts` (deleted with the Ogg twins; its 404 case now lives in `battle-sfx.service.spec.ts`), whose fake loader got `on`/`off` and names the failed file in its `loaderror`, as Phaser does |
| F4 | `hub-menu.component.ts`, `dungeon-move-wheel.component.ts`, `dungeon-move-cards.component.ts`, `emote-wheel.component.ts` | `hub-menu.component.spec.ts` (+1), `dungeon-move-cards.component.spec.ts` (now asserts through `UiSfxService`) |

#2122 landed first and changed one line inside the promise in
`BattleSfxService.ensureLoaded` (`load.audio(key, sources.map(…))`). This PR
was rebased onto it and keeps that `sources` argument inside its own promise
body.

## 5. Tickets

- **T1. Dungeon tileset: bound its loads and fall back instead of throwing.**
  Bound `DungeonLoaderService.exists`'s HEAD probe (an AbortController with a
  timer; `AbortSignal.any` is Safari 17.4), bound `SceneLoadVisit.start`'s
  batch with `capQueuedFileTimeouts`, and make a tileset that fails a retry
  and then a stand-in rather than `throw new Error('Tileset not found')`
  (F5).
- **T2. Bound every awaited `HTMLMediaElement.play()`.** The boot gate's
  attempts (`playWithGestureGate`) and `MusicService.seekAndPlay`. A `play()`
  that has not settled by the bound is a failure, so the gate falls through
  to the title and the rhythm join to its status (F6, F7).
- **T3. Add an iOS floor to the browser targets.** For example `iOS >= 16` in
  the superproject's `.browserslistrc` and its pmd-online copy, so esbuild
  lowers three.js's class static blocks for iOS 16.0–16.3 (A1). Re-run the
  syntax scan (section 1) on the build to prove the chunk is clean.
- **T4. Make Add to Home Screen a standalone app.** `"display": "standalone"`
  (or `"fullscreen"`), `start_url` and `scope` in `site.webmanifest`, plus
  `apple-mobile-web-app-capable` for iOS 16.0–16.3, so the icon opens the
  app that is exempt from the 7-day rule and has no Safari toolbars (A2).
- **T5. Ask for persistent storage after the first save**, and put
  `navigator.storage.persisted()` in the device report, so the 7-day
  question is measured on real iPhones (A2).
- **T6. MusicService's gesture retry.** Re-arm on `touchend`/`pointerup` as
  well, removing the other listeners when one fires, and park a track only
  on an autoplay refusal (`isAutoplayBlocked`), not on a decode or network
  failure (A3).
- **T7. 3D post chain: check the half-float color buffer before building it.**
  Read `EXT_color_buffer_half_float`/`EXT_color_buffer_float` in
  `createStagePost`, and draw straight (no post) when neither is there (A4).

## 6. For a real iPhone

What only a device can settle, in the order worth doing. Test on iOS 16.x,
17.x, 18.0–18.3 and the current release where one is at hand.

1. **The quiz, the square, a floor, a boss.** On iOS before 18.4: UI blips,
   battle sounds, fanfares and the quiz music all play (one MP3 each since
   2026-12-02, uploaded with #2118 and #2122).
2. **The 3D camp and room on iOS 16.0–16.3:** today the fallback notice
   (A1). On 16.4 and later: the 3D view, with AO and bloom on (A4).
3. **Music after the first tap:** does it start on one tap or need two (A3)?
4. **A party join on cellular,** and the party after the phone is locked and
   unlocked.
5. **`navigator.storage.persisted()`** in a Safari tab and from a Home Screen
   icon (A2, T4, T5).
6. **The camp's terrain:** compare to desktop (`createImageBitmap` color
   conversion).
7. **Low Power Mode:** the title loop stays a poster, and nothing else
   changes.
8. **The killed-tab report** (section 7): the steps are under "Checking the
   killed-tab report on an iPhone" there.

## 7. Memory from the quiz to the first arrival home (2026-12-24)

A player's Safari ended the tab over and over after the starter quiz ("A
problem repeatedly occurred"). Measured with
`e2e/perf/first-run-memory.spec.ts`: a new save at 390×844, DPR 3, an iPhone's
user agent and GPU name, in Chromium on software GL. **It was not reproduced:
nothing here ran on an iPhone.** What follows is the one step of the first run
that holds far more than the rest, and WebKit's own rule for why.

Composited layers, MiB, one buffer each:

| At | Live 705654a80, upright | Before, upright | Now, upright | Live, sideways | Before, sideways | Now, sideways |
|---|---|---|---|---|---|---|
| Quiz answered | 120 | 107 | 47 | 328 | 343 | 117 |
| Starter choice | 140 | 127 | 67 | not measured | 362 | 136 |
| Partner pick | 164 | 130 | 70 | not measured | 367 | 141 |
| Beach, first line | 52 | 17 | same | not measured | 32 | same |

- **What it was.** The quiz's moving background is four layers (two scrolling,
  hue-turning strips, a blur and a glow), each laid out at the full design box.
  Safari sizes a layer by layout × pixel ratio and leaves out a transform
  around it (`GraphicsLayerCA::updateContentsScale`; the scale-aware path is
  switched off in WebKit's source), so on its side a phone held four
  5844×2700 surfaces, 241 MiB. The strips repaint every frame, and a layer that
  repaints keeps at least a second buffer: about 120 MiB more, by that rule,
  not measured. The background stays up behind the reveal, the starter choice
  and the partner pick.
- **What changed.** The four are laid out at a quarter of the size and scaled
  back up: 15 MiB sideways. Screenshots at three moments of the animation match
  to within 9 levels of 255, on a desktop and a phone held both ways.
- **The rest of the way to the first dungeon is small.** Textures: 0 at the end
  of the quiz, 7–10 MiB on the beach, 52–80 in Tiny Woods, 29–48 home in 2D.
  The JS heap goes from 41 to 71 MiB. The front door's art is released on
  entering the quiz.
- **The next heaviest is the 3D camp, after the first dungeon.** Everything
  counted but the layers peaked at 203 MiB home in 2D on its side and at 368 in
  3D, 165 of it the bloom's multisampled buffers. Auto starts an iPhone at
  Medium, which has bloom: Safari does not say how much memory a device has,
  and `GRAPHICS.auto.defaultMemoryGb` counts that as 8 GB. Upright, where Auto
  had stepped down to Low, the peak was 184 and those buffers 22.
- **Held longer than needed, and small:** the beach's painting, its sea and
  their lit copies (about 7 MiB of textures) and Tiny Woods' tiles (5 MiB) are
  still there at home.
- **Not measured:** the intro film and the title's loop (H.264, which this
  Chromium cannot decode), and Safari's own buffers.
- **A killed tab is reported after the reload**
  (`core/services/crash-report/tab-crash-marker.ts`). A marker in
  `sessionStorage`, set while the page is visible and cleared on `pagehide`
  and when it is hidden, is still set only when the page ended without either.
  The next boot sends one report, `where: tab-crash`, with the scene, the
  orientation, the pixel ratio and the build of the page that died, how the new
  page was reached (`navigation`), and no player id.
- **Checked by killing the page's process** (2026-12-24). The game in Chromium
  148: one report after the kill, none after a normal reload before or after
  it. A small test page in WebKit 26.4 on Linux: `sessionStorage` was still
  there after the kill, and empty after a normal reload. **Not checked on an
  iPhone.**
- **The count is a ceiling.** A crash of the whole browser counts when the
  browser restores the tab. So does a tab opened with a copy of
  `sessionStorage` while the first is on screen: in Chromium that one says
  `navigation: navigate`, and a killed tab that was reloaded says `reload`.
  Safari differs (the first reports, below).
- **For a real iPhone:** take the quiz to the partner pick with the phone on
  its side, on a build before this and on one after.

### The first reports: what was real, and what a dungeon holds (2026-12-27)

Sentry PMD-ONLINE-HA, the 21 reports from 2026-12-27 02:39 to 15:50 UTC. The
marker first shipped in the release of 02:38 UTC, 29 seconds before the first
one, so the start date is the marker's, not the crash's.

| Reports | Browser | `navigation` | Scene | What they are |
|---|---|---|---|---|
| 10 | Safari 26.4, iPhone, upright | `navigate` | dungeon 9, plot 1 | Most likely real: always play, never the menu. Not proven: `navigate` is not what WebKit's own reload says, so the player may have opened the game again by hand. All ten share one language and time zone, so they may be one phone; from 12:59 UTC they came 20 to 32 minutes apart |
| 1 | Safari 27.2, iPhone, upright | `back_forward` | dungeon | Probably real: see below |
| 1 | Safari 27.0, Mac | `navigate` | square | Unknown |
| 9 | Chrome 5, Firefox 4, desktop | `back_forward` | none 4, square 3, dungeon 2 | False: a closed browser that brought its tabs back |

- **The false ones, measured.** A small page with the same marker, the browser
  closed the normal way and opened again: Chromium 148 never sent `pagehide`;
  Firefox ESR sent it, and restored the `sessionStorage` it had saved before.
  Both came back with the marker and said `back_forward`. These are no longer
  reported.
- **Safari is not filtered.** WebKit's source reloads a killed page as a
  back/forward load (`WebPageProxy::launchProcessForReload`), so there a real
  one may say `back_forward`. New tags sort them: `ran` (how long the page had
  been up) and `away` (how long it was gone; a killed page is back in seconds).
- **What a dungeon holds** (`e2e/perf/dungeon-floors-memory.spec.ts`, Temporal
  Tower floors 1 to 16, 390×844, DPR 3, Chromium with an iPhone's user agent),
  MiB:

| Floor | Pokémon sheets, before | Now | All counted at its peak, before | Now |
|---|---|---|---|---|
| 1 | 63 | 67 | 185 | 193 |
| 2 | 210 | 103 | 480 | 266 |
| 11 | 257 | 118 | 577 | 351 |
| 16 | 372 | 100 | 804 | 322 |

- **Two causes.** Every floor loaded its whole spawn pool ahead of any
  reinforcement, up to 28 species at about 11 MiB each, and nothing was freed
  until the run ended (`unloadAllExcept` leaves a running scene alone). Each
  sheet also has a decoded image beside it, which doubles it in this count.
- **What changed.** A phone loads the 6 likeliest species ahead
  (`BALANCE.phoneSpawnPrewarm`); another is fetched as it arrives, within the
  4 seconds a turn already allowed. On every device, a floor gives back what
  the floors before it loaded and it did not ask for
  (`PokemonLoaderService.sweepStretch`).
- **Flat from floor to floor, so not the cause:** the canvas's own buffers (22),
  composited layers (128), sounds (1.5), GL buffers (5.5). The JS heap went
  from 74 to 99 before and to 86 now. The 128 of layers is the largest thing
  left that is not a Pokémon.
- **Not shown:** that memory is what ends the tab. Nothing here ran on an
  iPhone. The reports after the release say: fewer from dungeons, and `ran`
  no longer bunched at 10 to 30 minutes, would confirm it.

### The Colosseum: one visit, bout by bout (2026-12-28)

Sentry PMD-ONLINE-HA again: three reports from `ColosseumScene` inside 15
minutes on 2026-12-27, Safari 27.2, on its side, `navigation: back_forward`.
They share a language and time zone, so they may be one phone.

Measured with `e2e/perf/colosseum-memory.spec.ts`: 844×390, DPR 3, Chromium on
software GL with an iPhone's user agent and GPU name. One visit, nine bouts (a
whole card of six, then three of the next), then back to the square. A phone
can reach both views, and one that never chose gets 3D. MiB, everything
counted but composited layers, at its peak since the row above:

| At | 3D, before | 3D, now | 2D, before | 2D, now |
|---|---|---|---|---|
| Arena, on entry | 230 | 215 | 136 | 122 |
| Bout 1 | 319 | 281 | 209 | 180 |
| Bout 2 | 475 | 395 | 347 | 232 |
| Bout 3 | 658 | 433 | 515 | 313 |
| Bout 4 | 993 | 620 | 850 | 477 |
| Bout 5 | 1313 | 685 | 1179 | 463 |
| Bout 6, the Final | 1625 | 630 | 1447 | 627 |
| Bout 7, a new card | 1657 | 476 | 1492 | 344 |
| Bout 8 | 1773 | 450 | 1603 | 300 |
| Bout 9 | 1986 | 556 | 1828 | 391 |
| Square, after | 363 | 184 | 247 | 133 |

- **It grew bout by bout; the entry was not the problem.** The entry row did
  not really change: this code read 215 in one 3D run and 242 in another. The
  Pokémon sheets Phaser held went from 11 MiB on entry to 784 after nine
  bouts, 86 species, with a decoded image beside each. They now follow the
  bout on the sand: 167 at the most (bout 5), 45 on bout 7.
- **What was never freed, and is now:**
  - The fighters of every bout before, and the guests who had left the stands
    (`ColosseumScene.freeLeftSheets`, on the dungeon's `sweepStretch`). It runs
    as a line-up asks for its own sheets, when the last one is already off the
    sand, so nothing on screen loses its picture. The hosts and the seated
    crowd stay.
  - The 3D view's own copies of both.
  - One unused texture for every render texture made: Phaser 4.2.1 makes two
    and forgets the first. The stands make eight a seating
    (`withoutStrayTexture`).
  - The painted ground of every pit size seen, 2.7 to 4.2 MiB each and as much
    again in its canvas. A pit is painted again when it comes back.
  - On leaving, the 3D view's WebGL context, with 45 MiB of drawing buffer and
    32 of shadow map.
- **The square afterwards.** Textures held: 24 before the visit; after it, 168
  in 3D and 120 in 2D, now 56 and 38. Every fighter, host and spectator goes.
  Still there: the move effects' sheets and the sounds (11 MiB), which the
  whole game keeps once loaded, and the Guild Grounds' art, which has a budget
  of its own.
- **Flat from bout to bout:** composited layers (182 in 3D, 171 in 2D) and the
  drawing buffers (79 and 34). The JS heap went from 65 to 149 in 3D before and
  from 64 to 103 now.
- **What is left is the bout itself.** The heaviest held row is bout 5 in 3D:
  274 of textures and 199 of images. Half of every fighter's sheets were its
  `Shadow` sheets, which are let go since 2026-12-29 (next section).
- **The stands look the same.** 375 bodies, 8 shinies and the same two legends
  in both builds, after three bouts, in 2D and in 3D.
- **Not in the count:** the recruit and stall panels between bouts, and the
  walk-out before each one. WebGL draw calls were skipped while a bout played,
  because software GL draws a late one for over a minute; a draw call allocates
  nothing.
- **Not shown:** that memory is what ends the tab. Nothing here ran on an
  iPhone. Reports from `ColosseumScene` stopping after the release would
  confirm it. The two single reports of the same evening, from the square and a
  plot, are not explained by this.

### Every Pokémon's `Shadow` sheets (2026-12-29)

A `Shadow` sheet is as big as its body's (634 pairs measured, 400 MiB each
way) and is never drawn: the game only reads where the shadow stands in each
frame. Those places are now read once, as the sheet arrives, and its texture
and decoded image are let go (`keepShadowMarks`, `shadow-art.ts`). This is
every Phaser scene, on every device. The 3D views load their own sheets.

Same two probes, same settings, held after a garbage collection, in MiB:

| At | Pokémon sheets | Textures | Images | Counted, at its peak |
|---|---|---|---|---|
| Temporal Tower, floor 1 | 75 → 36 | 90 → 51 | 92 → 75 | 211 → 164 |
| Floor 5, the heaviest of eight | 110 → 55 | 125 → 70 | 127 → 70 | 313 → 202 |
| Floor 8 | 78 → 39 | 93 → 54 | 95 → 54 | 268 → 163 |
| Colosseum in 3D, bout 1 | 39 → 19 | 112 → 91 | 58 → 38 | 287 → 268 |
| Bout 4 | 149 → 75 | 251 → 179 | 175 → 100 | 608 → 486 |
| Bout 5, the heaviest held | 167 → 83 | 276 → 187 | 197 → 111 | 682 → 560 |

- **The shadows did not move.** 644 sheets of 35 species, 32,838 frames, drawn
  by the old code and the new in one browser: the same oval at the same origin
  in every one.
- **What it costs:** reading a sheet took 3 ms on average and 19 at the most
  (Chromium on software GL), once as it lands. Before, each frame was read as
  it was first shown.
- **Still downloaded:** the sheets themselves. Only their memory is saved.

### The town and a home: visit by visit (2026-12-28)

Sentry PMD-ONLINE-HA, up to 2026-12-28 14:16 UTC: four reports on iOS from
`HubWorldScene` and two from `PlotScene`, on different devices. The scene is
where the tab was last seen, not what filled it.

Measured with `e2e/perf/town-home-memory.spec.ts`: 390×844 and 844×390, DPR 3,
Chromium on software GL with an iPhone's user agent and GPU name, the 3D views
at Low (an iPhone's start). MiB. "Counted" is everything but composited layers,
the JS heap and typed arrays, at its peak since the row above.

**Players passing through the square, twenty at a time, each another species:**

| At | Counted, before | Now |
|---|---|---|
| Square, on arrival | 74 | 75 |
| Twenty players | 401 | 386 |
| The next twenty | 743 | 434 |
| The next twenty | 1,074 | 434 |
| The next twenty | 1,381 | 414 |
| Everybody gone, held | 1,380 | 81 |

On its side the same: 1,395 before, 448 now.

**Twenty trips out of the square and back** (the plot in 3D, the Guild Grounds,
a dungeon, the Landing, a zone, and around again), held in the square, before →
now. On its side every figure from the first trip on is within 3 of these. The
arrival differs only by whether the title's art had gone yet.

| After | JS heap | Typed arrays | Textures |
|---|---|---|---|
| Arrival | 51 → 53 | 21 → 22 | 25 → 20 |
| 1 trip | 61 → 61 | 32 → 26 | 32 → 27 |
| 5 trips | 88 → 80 | 35 → 29 | 63 → 48 |
| 10 trips | 100 → 84 | 42 → 29 | 89 → 60 |
| 20 trips | 112 → 85 | 54 → 29 | 112 → 57 |

**What grew, whose it was, and what frees it now:**

- **Everybody who had stood in the square** (the square's ghosts and the other
  town rooms', `PeerGhostLayer`). Their sheets stayed in the sprite loader's
  cache until the player left the map. A ghost now gives its sheets back
  (`PokemonLoaderService.giveBack`), and they go once nobody who asked for them
  is left. This is the one that reaches a dungeon's old numbers on its own.
- **Every closed 3D view** (camp, room, lake, Colosseum), whole: its geometry,
  its renderer and its canvas. three.js shares two objects between all
  renderers, and each renderer leaves a listener on both
  (`releaseSharedThreeObjects`). About 6 MiB of typed arrays and 1 of heap a
  trip home. Six trips home took typed arrays from 21 to 64; now 26.
- **The light map of every town map entered** (`LightMapLayer`), 2.5 MiB in the
  square each time: the unused texture Phaser makes beside a render texture,
  as in the Colosseum's stands. The player card's picture left a small one too.
- **Every animation removed with its sheets.** Phaser forgets the key and keeps
  two listeners, and with them the frames (`removeAnimation`): about 1 MiB of
  heap a trip, in dungeons and the Colosseum as well.

**What is only large, and does not grow** (counted at its peak):

| Where | Upright | Sideways | Mostly |
|---|---|---|---|
| Square, on arrival | 81 | 93 | its atlas, painting and water; the leader's attack sheets |
| Plot in 3D | 125 | 166 | the camp's textures and shadow map; on its side, 42 of drawing buffers |
| Plot in 3D, full yard (16 pieces) | 148 | not measured | 21 more of model textures than an empty yard |
| Someone else's home | 112 | not measured | as our own, a little less |
| Dungeon, floor 1 | 281 | 272 | Pokémon sheets and their images |
| Square after 20 trips | 174 | 175 | below |

- The square after 20 trips holds about 30 more of textures than after one: 12
  are the last dungeon's tiles and Tiny Woods', kept on purpose so that a new
  run on a slow link does not fetch them again; the rest is the art of maps
  visited before, held to a budget (`BALANCE.districtTextureBudget`), and
  their evening copies. It is level from the tenth trip.
- **Twenty different players at once is still the town's peak**, 386 to 448.
  Most of it is their sheets. Of those, 87% are `Attack`, `Shoot` and
  `Charge` (20 species measured), loaded so that a stranger's move flourish
  plays at once. Loading them on the first flourish would show it late the
  first time, so it is a proposal and not done here.
- **Typed arrays are in no other table in this section.** The Colosseum's and
  the dungeon's were measured without them.
- **A measuring fault, fixed:** the meter itself held a closed view's textures,
  and through them the view. The Colosseum's JS heap figures above include
  that.
- **Not shown:** that memory is what ends the tab. Nothing here ran on an
  iPhone. Players were staged in the page, standing still, with no relay.
  Reports from `HubWorldScene` and `PlotScene` stopping after the release would
  confirm it.

### Checking the killed-tab report on an iPhone

An iPhone has no button that kills a tab, so a Shortcut fills the page's memory
until Safari ends it. None of this has been run on a device. With a Mac, the
same lines can go in Web Inspector's console instead, without `completion`.

**Set up.** In the Settings app, open Shortcuts → Advanced and turn on Allow
Running Scripts. In the Shortcuts app make a shortcut that shows in the share
sheet and takes Safari web pages, with two actions: "Run JavaScript on Web
Page" with the script below, then "Show Result".

```js
const key = 'kill-test';
if (sessionStorage.getItem(key)) {
    sessionStorage.removeItem(key);
    completion('SURVIVED. Marker now: ' + sessionStorage.getItem('pmd-tab-on-screen'));
} else {
    sessionStorage.setItem(key, '1');
    completion('Filling memory. Close this and wait.');
    const hold = [];
    setInterval(() => hold.push(new Uint8Array(64 * 1024 * 1024).fill(1)), 100);
}
```

1. **Does `sessionStorage` survive?** This needs no new build. Open the game in
   Safari, run the shortcut from the share sheet, close its message and wait
   for Safari to reload the page by itself. Run the shortcut again. "SURVIVED"
   is a yes. "Filling memory" again is a no, and then the report can never be
   sent from an iPhone.
2. **Is it reported?** On a build with the marker, note the scene and how the
   phone is held, and run the shortcut (again, if it answers "SURVIVED"). After the reload, wait for the
   title screen. The `pmd-online` Sentry project should have one new event
   under `where:tab-crash` with that scene, orientation, pixel ratio and build.
   Note its `navigation` tag: what Safari says there is not known.
3. **Is it quiet otherwise?** Do each of these and come back to the game: the
   reload button, the Home gesture, locking the phone, closing the tab, and
   swiping Safari away in the app switcher. None should add an event. The last
   is the one in doubt.
4. **From a Home Screen icon,** repeat step 2. Whether the app keeps
   `sessionStorage` when its page is killed is not known either.
