# The title sequence

<!-- doc-followups-baseline: 1 -->

_Provenance: **written by an automated job**, implementing an owner-written ticket (automated job #1022, 2026-09-22). The sequence, the autoplay gate and the `title=0` bypass are the ticket's; the title ART is explicitly a placeholder and an open question (§7)._

Every page load of pmd-online — the first visit and every refresh after it —
now goes:

```
BootScene → PreloaderScene ──┬─► IntroScene ─► TitleScene ─► MainMenuScene
      (loading screen)       │   (19s film)    (Press START)
                             └─────────────────────►  (no film: straight to Title)
                             └─────────────────────────────────────────►  (?title=0)
```

Before this, `PreloaderScene` drew a 468px white outline at `(512, 384)` —
the upper-left quadrant of a 1920×1080 design space, which is where Phaser's
1024×768 template puts it — waited only for the UI blips, and handed
straight to the menu. Everything the first screen actually needs (the font,
the translations, the menu painting, any music) loaded afterwards, in front
of the player: the DOM menu overlay appeared seconds after the canvas
because `uiOverlayReady$` gated the overlay and nothing gated the canvas.

---

## §1 The loading screen

`PreloaderScene`, centered in the design space: the game's wordmark, a progress
bar, and a status line naming the thing currently being waited for. Text is
rasterized through `addWorldText()` at the 16px grid the Pokémon-MD face is
the only size it shapes cleanly at, and scaled — see
`shared/lib/canvas-text/canvas-text.ts`.

The bar reflects real work. `BootSequence`
(`src/app/core/boot/boot-sequence.ts`) runs these in order and publishes one
monotonic 0..1:

| Step | i18n key | What it waits for |
|---|---|---|
| Assets | `title.boot.assets` | The scene's own Phaser loader: every UI blip (`queueUiSfx`) **and the main-menu painting** |
| Text | `title.boot.text` | The translation pack really being resolvable |
| Font | `title.boot.font` | `UiOverlayAssetLoaderService.fontLoaded$` |
| Music | `title.boot.music` | `canplaythrough` on `TITLE_BGM`, `MENU_BGM` (not `INTRO_BGM` since 2026-12-01: see below) |
| Film | `title.boot.video` | The intro `<video>` reaching `canplay` |

Three notes on that table, each of which is a thing somebody will otherwise
get wrong a second time:

- **The painting is picked HERE**, not in `MainMenuScene.onPreload`. One
  texture key (`MENU_BACKGROUND_KEY`) is loaded once and used by both the
  title screen and the menu, so the menu's first paint is not a cold CDN
  fetch. `MainMenuScene` keeps a fetch for the one path that skips this
  (a scene restart after the texture was evicted) and short-circuits when
  the texture already exists.
- **Translations are not read off `TranslationService.loaded$`.** That
  subject flips *synchronously* inside `init()`, before the HTTP fetch —
  it answers "did anyone call init", not "are the strings here". The real
  guarantee is ngx-utils' `provideAppInitializer`, which blocks bootstrap
  on the default language file, so `instant()` is already safe by the time
  a scene exists; the step is a capped probe so the bar cannot lie and so
  a pack that went missing shows as a wait rather than a screen of raw
  keys. **ngx-utils is a shared lib and was not touched.**
- **Every wait is capped** (`BALANCE.titleSequence.*`): 8s for the film, 8s
  for font/text, 6s for the three tracks. A step that times out or rejects
  is recorded and skipped — boot never stalls on one, and the film missing
  its cap simply means the title screen comes next.

### §1.1 The wordmark, the splash and the menus' frame (2026-10-13)

Owner, 2026-10-13: the loading screen "looks tacky compared to the rest of
the high quality material we use for our other menus". It was the name in
80px type (in the fallback face, because the font was still loading), a
1px gold outline for a bar, and a page that stayed blank white until
Phaser had booted. Now:

- **Pre-boot splash** (`src/index.html`). Plain DOM and CSS, no scripts,
  drawn with the page: the letterbox (`#212121`) around a 16:9 stage
  (`BOOT_BACKGROUND`, `#0b0d1c`), a soft indigo glow, and the wordmark as
  an inline WebP data URI (~19 KB, under the 20 KB the spec allows). Its
  numbers are the preloader's (`BOOT_WORDMARK_Y`, `_WIDTH`,
  `BOOT_GLOW_RADIUS`, `BOOT_GLOW_STOPS` in `title-registry.ts`; a design
  px is a 1920th of the stage), and `boot-splash.spec.ts` fails if either
  side moves alone. It sits beside `<app-root>`, not in it, so bootstrap
  does not wipe it; z-index 999 keeps it under the CDK overlay and the
  password gate.
- **Hand-over.** `BootScene` lifts the splash's decoded `<img>` into a
  texture (`BOOT_WORDMARK_INLINE_KEY`, no fetch) and loads the CDN copy
  (`BOOT_WORDMARK_KEY`, 1x or 2x by device density) and the menus' frame
  (`MENU_BORDER_KEY`), each bounded by `bootArtTimeoutMs`. The preloader
  draws the same picture and, after its first rendered frame, retires the
  splash: a 250ms fade, or an instant removal under reduced motion
  (`boot-splash.ts`). A first page that is not the game (the wiki) has
  `AppComponent` retire it instead, keyed off the game route's
  `OWNS_BOOT_SPLASH` data flag.
- **The wordmark**, in order of preference: the CDN file, the inline copy,
  then `title.game` in type. The CDN files are `feature/ui/wordmark.png`
  (560 px) and `wordmark@2x.png` (1120 px), cut by
  `scripts/export-boot-wordmark.sh` from a 4x render of the film's own
  logo (`render.mjs v-town-final --logo town-final --dpr 4`). They are
  sampled LINEAR; the game's nearest-neighbor default would stair-step
  painted curves.
  Every fallback above is silent to a player, so a missing CDN file is
  caught by CI instead: `scripts/validate-boot-assets.ts` (in
  `validate:content`) HEAD-checks both wordmarks, the frame and the rest of
  the boot's files (2026-10-28: the wordmarks had 404'd on every load since
  this section shipped).
- **The bar** is a menu panel: the `#242424` fill at 0.9, the green
  `MenuBorder-0` ring nine-sliced over it at a whole 2x (16px corners), and
  a `--pmd-gold` fill (`PMD_GOLD`) with a cream top light. Without the
  frame texture it falls back to a gold rule.
- **The status line** is Pokémon-MD at 32, re-rasterized once the font
  step resolves. Spanish and Japanese lines borrow the glyphs the face
  lacks from the fallback face, as every dialog does.
- **Motion.** The glow breathes (alpha 1 to 0.7 over 2.4s) unless the
  player prefers reduced motion; the splash then cuts rather than fades.
  The bar fill steps with real progress and is never tweened.

Screenshots: `records/handoffs/2026-10-13-boot-*.jpg`.

## §2 The autoplay gate — why there is a "press anything" screen

**Browsers refuse `play()` with sound before the page has been gestured
at.** Chrome's autoplay policy rejects with a `NotAllowedError`; Safari has
historically used `SecurityError`. So "the intro song plays on page load" is
not something the app can simply do — it is something it *attempts*, and
for a first-time visitor in a fresh profile the attempt fails by design.

When loading finishes, the preloader attempts playback **unmuted** and
classifies the result (`AudioUnlockGate`):

- **resolved** → straight into the intro (or, with no film, the title
  screen with its music already up). A returning visitor Chrome has decided
  to trust lands here and sees no prompt at all;
- **`NotAllowedError` / `SecurityError`** → the loading screen stays up and
  grows a blinking prompt, worded from `InputDeviceService`: *Press any key*
  / *Press START* / *Tap to begin*. The first keydown, pointerdown or
  gamepad button is the gesture, and the retry is issued from inside that
  handler so the browser's transient activation still covers it;
- **anything else** (a 404, a codec refusal) → a gesture cannot fix it.
  The film is dropped and the chain falls through to the title screen's own
  music, which gets its own gate attempt.

**The intro is never played muted as a workaround.** The film's entire
soundtrack is the intro song; a silent intro is worse than no intro.

This gate also retires a standing bug for the rest of the session: music
was silent on a cold load because `MusicService.play()` parked the track on
a rejected autoplay promise and retried on the first gesture *with no UI
asking for one* — so on the main menu the theme started on the keypress that
left it. By the time `MainMenuScene` starts `MENU_BGM`, audio is unlocked.

Two supporting changes in `MusicService`:

- `preload()` now returns one promise per track (resolving on
  `canplaythrough`, and also on `error` — a 404 track is silence, not a
  reason to hang a loading screen). Warm-cache behavior is unchanged.
- `play()` now resolves with `'playing' | 'blocked' | 'failed'`. Almost
  every caller ignores it and should; the gate passes `parkOnBlock: false`
  so the service's own gesture retry and the gate's do not both fire on one
  keypress. `stop()` also cancels a running fade-IN first — the title screen
  is confirmed inside its own 400ms fade often enough that two timers
  fighting over one element's volume was the ordinary case.

### §2.1 The gate also starts the mixer

There is a second permission the gate asks for, and it is not the browser's.
**`HTMLMediaElement.volume` is read-only on iOS** — Safari, Chrome and every
other iOS browser (all WebKit) accept `el.volume = 0.3`, report it back as
`1`, and change nothing. Music was a bare `<audio>` element whose level was
written that way, so on an iPhone the Audio settings sliders moved and
nothing happened, and every fade was a no-op (bug, 2026-09-22).

Music therefore runs through WebAudio: `AudioGraphService` holds one
`AudioContext`, taps each element with `createMediaElementSource()`, and
puts a `GainNode` between it and the destination. The element still streams,
still loops natively and still reports `currentTime` for the rhythm
minigame — only the *level* moved, onto a node iOS honors. SFX already
worked: Phaser's default sound manager is the WebAudio one, and
`game.sound.volume` writes its master gain.

Two ways that goes silent if rushed, both of which this gate is the fix for:

- **A suspended context swallows everything.** A context created before the
  page is gestured at starts `suspended`, and an element routed into one
  plays into nothing while its `play()` resolves happily. So an element is
  routed only once the context is `running`; until then its level sits on
  the `el.volume` fallback and `AudioGraphService.unlock()` upgrades
  everything waiting the moment a gesture arrives. The gate calls `unlock()`
  from inside the same gesture it retries playback with — *fired, not
  awaited*, because an `await` before `play()` would spend the transient
  activation `play()` needs. A window listener is the backstop for loads
  that never need the gate.
- **A tainted element outputs zeroes.** `createMediaElementSource` on a
  cross-origin resource fetched without CORS emits silence rather than
  throwing. Every media element must set `crossOrigin = 'anonymous'` **before**
  its `src` — the attribute is read when resource selection starts. The film
  is the one file whose CORS headers we cannot check (it is a 404 until it
  is uploaded), so `TitleVideoService` retries once without the header and
  then keeps that element off the graph: a film that will not fade on iOS
  beats one nobody can hear anywhere.

## §3 The film

`IntroScene` (`Scenes.Intro`). The picture is a **DOM `<video>` above the
canvas**, not Phaser's video object, owned by `TitleVideoService`. Three
things come free that way and all three are load-bearing: `canplay` (so §1
can honestly wait for it), the `NotAllowedError` from `play()` (which *is*
the gate — Phaser swallows it), and `object-fit: contain` letterboxing at
any viewport with no scaling math.

The element's layer is declared in `phaser-game.component.html` (one place
to read what sits above the canvas) and styled globally in `styles.scss` —
the `<video>` is created at runtime, so Angular's emulated encapsulation
would never match a component rule. The layer is `pointer-events: none`
throughout: skipping is a window/canvas gesture, and a layer that swallowed
`pointerdown` would make tapping the picture — the most obvious way to skip
on a phone — the one place that does nothing.

The scene is a **service**, not a component, because the element's lifetime
spans three scenes: the preloader builds and buffers it, the preloader's
gate calls `play()`, and `IntroScene` reveals it and listens for the end.

**Skipping** is deliberately generous — Enter, Space, Escape, gamepad Ⓐ or
START, or a tap anywhere. A 19-second film that plays on *every* load has to
be trivially escapable. The pad is read with `padButtonPressed` from
`shared/lib/input/gamepad-poll.ts`, because Phaser's gamepad plugin never
sees a pad on this app's boot path (that file's header explains why). A
small `Skip ▸` hint appears one second in.

Skip, `ended` and a mid-playback `error` all want to start the same
transition, and they can land on the same frame; `OneShot` is the latch that
lets exactly one of them win. The end is a **fade to white on the DOM layer**
(`fadeToWhiteMs`): a white plate comes up over the picture while the sound
fades, the intro camera is painted white, the layer comes down, and the
title screen fades in from the same white (`titleFadeInMs`) — one continuous
wash, not a cut to black and a second picture popping in. A camera fade
alone could not do it: the canvas is behind the film, where nobody can see
it.

**Loudness.** The film is the one sound with no `BASE_VOLUME` under it, and
at gain 1 it played at ~13× the title theme that follows. It is now capped
at `BALANCE.titleSequence.filmGainCap` (30 %) and, under the cap, follows
the player's master×music sliders the way every BGM does (`filmGain` in
`title-video.service.ts`; the cap is calibrated so the default sliders sit
on it). The file itself is also mastered to one integrated loudness by the
capture pipeline.

**Every load. No "seen it" flag, no localStorage.**

### The video contract

| | |
|---|---|
| Path | `video/title-intro-<TITLE_INTRO_VIDEO_VERSION>.mp4?v=<TITLE_INTRO_VIDEO_VERSION>` (until 2026-10-27 `video/title-intro.mp4?v=…`; a new cut now uploads beside the live one and the deploy is the switch), under the CDN root — `titleIntroVideoPath()` in `shared/config/title-registry.ts`. The file is uploaded cacheable for a year (`immutable`) and the query is part of both the edge's and the browser's cache key, so **bump the version with every new cut**; that is the purge |
| Aspect | 16:9 |
| Length | 19.0 seconds, the length of its song (since 2026-10-27 the Rescue Team DX intro, `sound/rescue_team_dx/1-1-intro.mp3` — the track `INTRO_BGM` names; it is the Blue Rescue Team intro beat for beat, and its 2.1 s past 19.0 is reverb tail, −52 dB under the music by 19.0); ends in white (the last 1.75 s fade to `#fff`, from where the song's last chord lets go) |
| Audio | **Muxed in** — the song is part of the file, normalized to −16 LUFS. The game plays no separate BGM during it |
| Text | One word, "MULTIPLAYER", burned into the last three shots. No sidecar track, no `<track>` element, nothing for a caption menu to toggle |
| Accessibility | `aria-label` from `title.intro.aria`; `playsinline`, `preload="auto"`, no controls, no picture-in-picture |

Serve it with `Access-Control-Allow-Origin` (the R2 bucket sends `*` for
`sound/`, so this is the default and not something the upload has to do).
Without it the element is tainted and its audio cannot go through the gain
node — see §2.1 for what the service does instead.

The file is produced by `scripts/title-capture/` (its README is the cut's
rulebook) and uploaded by the owner. The sequence is fully testable without
it: a 404 resolves the prepare step `false`, the gate falls through to the
title screen's music, and the player sees loading → title (from black).

## §4 The title screen

> **2026-10-27 — Rescue Team DX songs.** `INTRO_BGM` and `TITLE_BGM` are the
> DX intro and title themes. The intro film keeps its 19.0 s edit (the DX
> intro's beats land within 9 ms of Blue Rescue Team's); its sound is the DX
> intro. The title loop is re-rendered at **2069 frames** (34.483 s, the DX
> title song's length; `TITLE_SCREEN_LOOP_FRAMES`). Both video versions
> `2026-10-27.1`.

> **2026-10-03 — the title film's final cuts ship.** The intro is
> `scripts/title-film` cut `v-town-final` (19.0 s, Blue Rescue Team intro,
> ends in white; `title-intro-edit.spec.ts` holds `film.json` to
> `TITLE_INTRO_SECONDS` / `INTRO_BGM`). The title screen's picture is now
> the cut `v-town-final-title`: a **seamless 1859-frame loop** (30.983 s, the
> title song's length) of the Square at night, the wordmark baked in, with
> **no audio track** — `TITLE_BGM` still plays through MusicService. The
> preloader loads its **poster** (the loop's first frame); `TitleScene`
> draws the poster at once and fades a Phaser video over it on `VIDEO_PLAY`,
> so the screen never waits on the stream, and reduced motion keeps the
> poster. The byline, the device-aware prompt and the footer are drawn in
> code, not baked into the picture. Both files are H.264 CRF 29 (~4.7 and
> ~4.2 MB). The film's sound now follows the music service's own level
> (`filmGain` = `MUSIC_BASE_VOLUME` × master × music) instead of a 0.3 cap
> that left it ~12 dB over the title theme; the loading screen's film wait
> is 5 s (was 8), and data-saver / 2G links skip the film
> (`shouldSkipIntroForNetwork`). The painting and the drawn logo below
> describe the screen before this change.


`TitleScene` (`Scenes.Title`). Its **own** painting — one of the six, never
the one the menu will show next (`pickTitleBackground`, preloaded alongside
the menu's), drifting very slowly over its spare cover and darkened 50 % so
the prompt clears 4.5:1 over any of them; the game's name as **title art**
rather than a line of text — a gradient face on a seven-layer extruded
body, a shine that sweeps the letters every few seconds, a gentle bob, and
`title.by` ("by brotherbill") beneath it (since 2026-10-13 the byline is
`title.byline`, "by brotherbill and friends", with the name from
`GAME_AUTHOR`; the full credits stay in Settings → Credits); one blinking prompt; a small legal
line. It opens from white after the film and from black after the loading
screen (`fadeFrom` in the scene's init data). Under
`prefers-reduced-motion` nothing moves: no drift, no bob, no shine, no
blink.

`TITLE_BGM = 'rescue_team_dx/1-2-title-screen'` (34.5 s, already on the CDN; Blue Rescue Team's 31 s theme until 2026-10-27)
loops through `MusicService.play(..., { loop: true, fadeInMs: 400 })`.
`INTRO_BGM = 'rescue_team_dx/1-1-intro'` is in the registry too, and it is
**never played**, because the film carries its own audio. It was preloaded
until 2026-12-01 "so the boot sequence holds the whole front door in cache".
That bought nothing: every first visit downloaded a song it never heard, and
the loading bar waited on its `canplaythrough`. It names the film's song for
`title-intro-edit.spec.ts` and the music page, and nothing loads it
(`docs/launch-readiness.md`).

The prompt's wording is not decoration: *Press Enter* / *Press START* /
*Tap to start*, off `InputDeviceService`, re-read every frame so plugging a
pad in while the screen is up changes it. A screen telling a phone player to
press Enter is a screen that looks broken.

Blink is an alpha tween 0.25↔1 over 800ms, **nothing moves**, and under
`prefers-reduced-motion` it is steady at full alpha.

Confirm on Enter, Space, gamepad START or Ⓐ, or pointerdown: the title music
fades out over 400ms while the camera fades to black over the same 400ms,
then `MainMenuScene` brings `MENU_BGM` up over 400ms. The two **cross**;
they do not stack — `stop()` detaches the outgoing element, so the menu's
`play()` builds a fresh one and neither fade fights the other.

## §5 Where the logic lives

Phaser scenes are hard to unit test and a DOM `<video>` harder still, so the
scenes hold drawing and wiring only. Everything that has to be *right* is in
`src/app/core/boot/boot-sequence.ts` as plain classes, with
`boot-sequence.spec.ts` holding them:

- `BootSequence` — ordered steps, monotonic progress, a rejecting step
  recorded and skipped;
- `settleWithin` — the caps;
- `AudioUnlockGate` + `isAutoplayBlocked` — blocked (a gesture fixes it)
  versus failed (it does not);
- `OneShot` — the skip/ended/error latch;
- `shouldShowTitle` — the bypass flag;
- `bootDestination` — intro / title / menu.

## §6 The bypass: `?title=0`

`/?title=0` sends the preloader straight to `MainMenuScene`, exactly as
before this change. The loading screen still draws and the painting is still
warmed — those are strictly better and assert-neutral — but the film step is
not even queued (an 8-second cap on every spec's first navigation is not a
trade worth making), and there is no gate.

**`?debug` alone does NOT skip the title**, deliberately: capturing or
probing the title screen is exactly the kind of thing the debug hooks exist
for.

Every shared boot recipe passes it:

- `e2e/helpers/app-url.ts` (since moved to `@singularity/pmd-capture/automation`) — `APP_URL` / `appUrl({...})`, the one URL specs
  boot on. All 53 specs that navigated now import it; none of them changed
  what they assert;
- `scripts/probe-*.cjs` — `?debug&title=0`;
- `scripts/mp-two-clients.mjs` — `?debug=1&title=0`.

`grep -rn "goto(" e2e/ scripts/` should return nothing that is not
`APP_URL`, `appUrl` or `&title=0`.

## §7 Open questions

1. **Title art.** Resolved 2026-09-22 with rendered type, then 2026-10-03
   with the film's painted wordmark (baked into the title loop), which the
   loading screen also draws since 2026-10-13 (§1.1).
2. **The game's displayed name.** `title.game` is `"PMD Online"`, which is
   the repo's name rather than a decision. If the project has a title, that
   key is where it goes (and the loading screen picks it up for free).
3. **Skipping the film on repeat visits.** The ticket is explicit — every
   load, no flag — and that is what shipped. Worth revisiting only with
   real playtest reaction to seeing it on the tenth refresh of a session.

## §8 Open items

- none (owner's call, no work until the project has a name) The game's displayed name: `title.game` is still the placeholder `"PMD Online"` (§7.2).
- none (idea, not approved: the ticket asked for the film on every load) Skipping the film on repeat visits, to revisit only with playtest reaction (§7.3).
