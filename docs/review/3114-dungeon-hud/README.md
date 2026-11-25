# Dungeon HUD, two layouts (#3114) — option captures

**Owner's call (2026-10-29): (B), one strip.** #3150 builds it from
`b.patch`. A's captures stay here as the record of the comparison; A's
patch was dropped.

Owner playtest 2026-10-27: the dungeon HUD "is very old and doesn't look
professional… combine the status and the B1F / health/belly HUD or make them
feel more like they belong". Two layouts, built on throwaway edits of
`src/app/shared/components/overlays/dungeon-hud-overlay/` and rendered in
game. Neither merged. `b.patch` (`git diff` against main, `git apply
--check` clean on origin/main 513ce099) seeds the build ticket.

Captured 2026-10-29 from the `e2e` build (headless Chromium, DPR 1) with
`scripts/capture-dungeon-hud.cjs`. Every shot is the whole page, so the chat
button (bottom-right, outside the HUD overlay) is in each one.

| file | what |
|---|---|
| `current-1920-bright.png`, `current-2560-bright.png` | **baseline**: the shipped HUD, bright floor, 1920x1080 and 2560x1440 |
| `a-1920-bright.png`, `a-1920-dark.png`, `a-2560-bright.png`, `a-2560-dark.png` | **(A) card column**: solo, Poison, the floor's own weather |
| `a-party.png` | (A) 1920x1080, bright floor: Snorunt as AI ally, Poison + Confusion + Reflect, Hail, two staged teammates (Mika 31/44, Jo 9/40), one job in this dungeon |
| `a-phone.png` | (A) portrait phone 390x844 (`isMobile`, `hasTouch`): the canvas is the 390x180 strip at the top |
| `b-1920-bright.png`, `b-1920-dark.png`, `b-2560-bright.png`, `b-2560-dark.png` | **(B) one strip**: same states as A |
| `b-party.png` | (B) the party state |
| `b-phone.png` | (B) portrait phone |
| `b.patch` | the mockup code for (B), the layout chosen |

## How the shots are staged

```bash
pnpm run e2e:build                             # debugHooks: __pmdTestApi
npx http-server ../../dist/apps/pmd-online-e2e/browser -p 4374 --silent --proxy 'http://localhost:4374?' &
node scripts/capture-dungeon-hud.cjs http://localhost:4374 docs/review/3114-dungeon-hud current   # or a / b
```

Build `libs/pmd-shared/pmd-capture` once in a fresh checkout. For B, `git apply
b.patch` first and build. A's patch is gone; its shots were taken the same
way, from the same script.

- **Bright floor**: `frosty-forest` (Frosty Forest, snow), seed **3114**. B1F
  rolls Hail and puts a Capsakid next to the leader, so the rail reads
  "in combat".
- **Dark floor**: `dark-crater` (Dark Crater, a lava-crater cave), seed
  **3114**. B1F rolls Sandstorm.
- Every floor: `applyStatusToPlayer('poison')`, then two waiting turns
  (Space), so HP is off full and a status chip shows.
- Party shot, on a fresh page: `recruitPartner('Snorunt')` (the AI ally),
  `acceptMission` (a find-item job here), then on the floor
  `applyStatusToPlayer('confusion')` and `('reflect')`, `setWeather('hail')`
  and `stagePeer` twice with the new card fields (`hp`, `maxHp`, `floor`,
  `rankTier`, `location: 'dungeon'`).
- The script spends the e2e suite's entry beats (`e2e/helpers/boot.ts`).
  The library's default still spends `square.chat`, a beat nothing reads,
  which leaves chat's Charter row shut and the dungeon without a chat button.

## What both layouts share

Both mockups carried the same panel family and the same rail, and `b.patch`
still does:

- **One set of dungeon-HUD tokens** (`--dhud-*`), declared once on
  `app-dungeon-hud-overlay`'s host and read by every panel under it: the
  status panel, the team cards or pills, the map plate, the rail's banner,
  actions and teammate cards, the job tracker, the floor-clock banner and the
  buffered-action chip. Panel `rgba(14, 20, 44, 0.9)`, a 2px
  `rgba(168, 192, 255, 0.55)` frame, 6px radius, one drop shadow. No text
  sits on the map: every label is on one of these panels.
- **One meter component**, `app-dungeon-hud-meter` (new file
  `dungeon-hud-meter.component.ts`): key, bar, number in three columns.
  The number is never on the colored fill. The leader's HP and belly, every
  AI ally's HP and every teammate's HP in the rail are this component, which
  is what makes the two team-bar looks one. It is `role="img"` with one
  label ("HP 14 of 19").
- **Status chips**: frame-0 icon plus the word, on a chip of the family.
  Weather is a chip as well, the word alone (Hail, Sandstorm).
- **The map plate**: the minimap sits on `rgba(14, 20, 44, 0.7)` with the
  family frame. Walls are unchanged.
- **The rail's Status buttons** stay `libGameBtn variant="secondary"` on the
  existing `.rail-actions` panel. Each now sets the game font: the shipped
  button renders in the browser's serif (see `current-1920-bright.png`),
  because a `<button>` does not inherit `font-family`. No focus or hover
  CSS was added anywhere.
- Design space throughout: raw 1920x1080 px, font sizes times
  `--ui-font-scale`, no `vh`/`vw`.

## Contrast (WCAG 2.2 AA), composited over pure white

The worst floor is pure white, where the panel composites to `#262b41`
(`rgb(38, 43, 65)`). A card header and a chip each lay 8–10% white over
that (`#373c50`, `#3c4154`). The shipped `--hud-panel-bg` (black at 0.8)
composites to `#333333`.

| text color | on panel | on header | on chip |
|---|---|---|---|
| `--dhud-text` `#ffffff` (names, numbers, chips) | 13.9:1 | 10.8:1 | 10.2:1 |
| `--dhud-text-dim` `#c6d0e8` (Lv, HP/Belly keys, peer detail, weather chip) | 9.0:1 | 7.0:1 | 6.6:1 |
| `--dhud-accent` = `--pmd-gold` `#ffd76a` (floor plate) | 10.0:1 | 7.8:1 | 7.3:1 |
| `--pmd-gold-bright` `#ffd54f` (your-move banner, wait line) | 9.8:1 | 7.7:1 | 7.2:1 |
| `--pmd-info` `#80d8ff` (combat banner, Jobs title) | 8.7:1 | 6.8:1 | 6.4:1 |
| `--pmd-ok` `#a5d6a7` (exploring banner, a done job) | 8.4:1 | 6.6:1 | 6.2:1 |
| `--pmd-warn` `#ffcc80` (poor ping, reconnecting) | 9.4:1 | 7.3:1 | 6.9:1 |

The lowest pair is 6.2:1. Non-text (1.4.11, 3:1): HP fill `#4fd16b` 9.5:1
against its track, mid `#ffb733` 10.8:1, low `#ff5b4f` 6.1:1, belly
`#52aaff` 7.6:1. Map walls are 4.7:1 against the plate over white (the
plate composites to `#565b6b`). Today's HP number, white on `#4caf50`, is
2.78:1. In both layouts it moves beside its bar.

## How each layout folds on a phone

The phone's design box is about 1000x460 design px over a 390x180 canvas
strip. Both layouts read `PhoneLayoutService.phone` as a `.phone` class on
`.top-bar` and `.right-rail`, and the children compact themselves through
`:host-context(.phone)`. `hudFolded` (scripted scenes) is unchanged: both
corners still fade out.

- **A**: the leader card drops its species row (the level moves up into
  the header beside the floor), each ally folds to ONE row (name, then
  meter), and the map shows at 180px wide. The rail narrows to 200px and a
  teammate card drops its where/seal/ping line (the Party status dialog
  has it). In `a-phone.png` the leader card is about 85 of the strip's 180
  px, nearly half the strip's height.
- **B**: the strip drops the species name and keeps floor, level, both
  meters, weather and statuses on one line, wrapping to a second only when
  the chips need it. Ally pills narrow to 200px, the rail narrows to 200px
  and loses the same detail line. In `b-phone.png` the strip is about 30
  of the 180 px (one sixth) and the map plate sits under it.

## Element names

Neither layout renames or removes an element. `app-dungeon-status-panel`,
`app-dungeon-minimap` and `app-party-sidebar` all stay, so
`measureHudCovers` (`shared/lib/dungeon/cutscene/scene-covers.ts`) and
`e2e/tests/ui-scale-probe.spec.ts` keep working without edits. What changes
under them:

- one new element, `app-dungeon-hud-meter`, inside the status panel and the
  teammate cards;
- the status panel's inner classes (`.bar-fill`, `.bar-text`,
  `.floor-label`, `.weather-label`, `.ally-block`, `.status-badge`) are
  gone. `dungeon-status-panel.component.spec.ts` and
  `party-sidebar.component.spec.ts` query some of them, so the build ticket
  rewrites those specs. `b.patch` does not touch specs;
- **B only**: the minimap moves from beside the status panel to below it
  (still inside `.top-bar`). The status panel's box becomes the strip,
  which is wider and shorter, so `measureHudCovers`' left cover changes
  shape. The boss camera reads it live, so nothing needs a new number.

## Self-review log

Three passes over the shots (clipping, overlap, alignment, anything that
looks assembled rather than designed):

1. **Pass 1** (first A and B captures)
   - A, found: the weather chip read "Sky Hail", like a name. Fixed: the
     word alone.
   - A, found: the HP and Belly bars were about 80px, squeezed by a 3.4em key
     column and a 290px card. Fixed: key column 2.6em, card 320px.
   - Script, found: the party step died on a third floor in one page
     ("Target page, context or browser has been closed"). Fixed: the party
     shot gets its own page, and a renderer crash is logged.
   - B, found: in the strip the meter's key column left a dead gap and a
     short bar. Fixed: the strip's meters take an auto key column at 260px.
2. **Pass 2**
   - A, found: on the phone the leader card took more than half of the 180px
     canvas strip. Fixed: the species row folds into the header (level
     beside the floor).
   - Both, found: a teammate's detail line wrapped to three lines in the
     230/240px rail. Fixed in part: the rail is 260px in both, and the
     detail is flex rows instead of a float. It still takes three lines,
     because the ping chip's 8ch minimum plus the seal's word do not share
     one line at this font size. Left for the build ticket: move the ping
     to the name row, or give the seal a glyph-only mode with a label.
3. **Pass 3** (final captures). No new defects in the HUD. Found, not
   fixed, because the mockups are not where they belong:
   - Both: early in a floor the map plate is mostly empty, since the canvas
     is the whole floor's size (336x192 here) and only one room is
     explored. A build ticket could fit the plate to the explored bounds.
   - Both: on Frosty Forest the chat pill (`.dungeon-chat-open`, outside
     this overlay) is a bare 💬 glyph on a white wash over snow. Nothing
     covers it in any shot. Its legibility belongs to the sibling dock
     ticket.
   - The message log (the chat widget's resting transcript) ends about 30px
     under the job tracker in the party shots. A longer rail (three
     teammates and two jobs) would meet it. The dock ticket should give
     the log a top limit tied to the rail.

## Recommendation: B (chosen by the owner, 2026-10-29)

- **It does what the owner asked, literally.** "Combine the status and the
  B1F / health/belly HUD": B puts floor, leader, level, HP, belly, sky and
  statuses in ONE frame, read left to right in the order a player checks
  them. A makes the parts belong together, but it is still a stack of
  cards.
- **It costs the least map.** The strip is 64px tall and runs along the top
  edge, where the map is mostly wall anyway. A's column is about 260px tall
  before any ally, in the corner beside the leader.
- **It folds best on a phone**: one sixth of the canvas strip against
  nearly half for A, with nothing dropped but the species name.
- **What B costs**: the strip grows sideways with statuses and wraps when
  there are many, and the allies sit in a tray under the strip rather than
  inside it. A is the safer choice if the owner wants allies and leader to
  read as one roster first, at the price of the phone.

## The shell (built 2026-10-29)

The first build ticket of B is the skeleton the leader, rail, minimap and
banner tickets build inside. `after-shell/` holds its shots, taken the same
way (`node scripts/capture-dungeon-hud.cjs <base> docs/review/3114-dungeon-hud/after-shell shell`).
Only the placement changes in them: the map now sits under the leader card,
the rail is 260px wide, and the corner where the chat's resting log and
button sit is clear. No panel is restyled yet.

- **Regions** (`dungeon-hud-overlay.component.ts`): one grid inside a 16px
  gutter (8px on a phone), `leader leader rail / map banner rail`.
  `.leader-region` runs to the rail, so the strip wraps rather than
  meeting it. `.map-slot` is as wide as the map. `.banner-slot` holds the
  floor banner between the map and the rail; the banner's host no longer
  places itself. `.rail-region` is 260px (200px on a phone). The frame stops
  above the HUD dock's reach (`--hud-dock-block-size` over `--ui-scale`),
  and the rail clips at that edge: the job tracker gives way first, then the
  party's last cards. On a touch screen held sideways the dock sits
  top-right, so the rail starts under its reach. `.phone` sits on
  `.hud-frame` for `:host-context(.phone)`. `hudFolded` fades the leader,
  map and rail, never the banner. No element was renamed, so
  `measureHudCovers` still reads the three pieces, not their regions.
- **Chrome** (`dungeon-hud-overlay/_dungeon-hud-chrome.scss`, taken with
  `@use './dungeon-hud-chrome' as chrome;`): `panel-frame($fill: panel | plate)`,
  `header-strip($font-px, $edge: top | left | none)`, `bar-track($height-px)`,
  `bar-fill($tone)` with `bar-tone($tone)` for a modifier class (tones `ok`,
  `warn`, `low`, `belly`), and `condition-chip($font-px)`.
- **Tokens** are in `styles.scss`, not on the overlay's host, and some names
  differ from `b.patch`:

  | `b.patch` | now |
  |---|---|
  | `--dhud-bg` | `--dhud-panel-bg` |
  | `--dhud-plate` | `--dhud-plate-bg` |
  | `--dhud-edge` (color) | `--dhud-frame` (color; the border is the mixin's) |
  | `--dhud-frame` (shorthand), `--dhud-radius`, `--dhud-drop` | `chrome.panel-frame` |
  | `--dhud-head` | `--dhud-header-bg` |
  | `--dhud-accent` | `--dhud-header-text` |
  | `--dhud-hp`, `--dhud-hp-mid`, `--dhud-hp-low` | `--dhud-hp-ok`, `--dhud-hp-warn`, `--dhud-hp-low` |
  | (white) | `--dhud-chip-text` |

  `--dhud-text`, `--dhud-text-dim`, `--dhud-track`, `--dhud-track-edge`,
  `--dhud-belly`, `--dhud-chip-bg` and `--dhud-chip-edge` keep their names.
  `ui-colours.config.spec.ts` holds every text pair to 4.5:1 over pure
  white, and every fill to 3:1 against its track.
- **Labels**: B needs no new visible label outside the leader panel, so no
  locale file changed.

## The leader panel (built 2026-10-30)

`app-dungeon-status-panel` is the leader strip now, on the shell's chrome
and tokens. `after-leader/` holds its shots, taken the same way (`node
scripts/capture-dungeon-hud.cjs <base> docs/review/3114-dungeon-hud/after-leader leader`).
The party shot now carries a fourth status (Light Screen) and is taken at
both sizes (`leader-party.png`, `leader-party-2560.png`).

- **One strip**: the floor plate (`<h2>`, `dungeon.hud.floor`, a header
  strip in `--dhud-header-text`), the name row, HP, Belly, and one chip list
  (`<ul>`, named "Weather and conditions") holding the weather chip (dashed
  edge, dim word) and the status chips. No number is on a fill. The chip
  cell has a zero flex basis: it stays on the strip's first line and wraps
  its own chips, and the whole cell wraps under the meters only when its
  widest chip does not fit (a phone). The element name is unchanged.
- **Sub-pieces** in `dungeon-hud-overlay/leader-panel/`, imported by the
  panel only: `app-dungeon-hud-meter` (key, track, number; `role="img"`
  with one translated label; `data-tone` ok / warn / low / belly),
  `app-dungeon-hud-name-row` (shiny mark as a named image, name, MEGA,
  Capped, level) and `weather-name.ts`. The rail ticket can take the meter
  for a teammate's HP from there.
- **HP states without color**: ok is a solid fill, warn is hatched (135deg
  stripes), low is cut into segments (90deg notches).
  `leader-probe-hp-tones.png` shows the leader at warn and the ally at low,
  staged by setting the fills' classes in the DOM (the test API has no HP
  setter), so its numbers do not match its bars.
- **New keys** under `dungeon.hud.*` in en, es and ja: `floor`, `level`,
  `mega`, `hp`, `belly`, `hp_aria`, `belly_aria`, `ally_hp_aria`,
  `conditions`, `weather.<type>` (registered in `i18n-keys.spec.ts`).
  Status words come from `statusNameKey`, not `STATUS_META.label`.
- **One new token**, `--dhud-mega-bg` (`#7b1fa2`), for the MEGA tag, with
  its white-text pair in `ui-colours.config.spec.ts`. The old tag's
  gradient ended on `#e040fb`, where white text was 3.0:1.
- **Phone**: the leader's species name folds away and the meters are 200px,
  so floor, level, both meters, the weather and a status share one line
  (`leader-phone.png`). The 390x180 pin in `ui-scale.config.spec.ts` now
  reads `.leader-strip`'s `min-width` (320px).

### Self-review log

1. **Pass 1**
   - Found: the ally pill's bar was about 55px, after a dead gap that the
     meter's fixed 2.6em key column left behind "HP". Fixed: the key column
     defaults to `auto` (`--dhud-meter-key` still sets one width for a
     stack).
   - Found: on the phone the chip cell wrapped under the meters, so the
     strip was two lines. Fixed: the phone's meters are 200px, not 230px.
   - Found while fixing: the panel's `.seg` flex outranked the meter's own
     `:host` grid. The cell says `display: grid` again.
   - Not visible in any shot: HP's warn and low fills. Probed (above); the
     three fills read apart.
2. **Pass 2** (recaptured). No new defects. The ally bar fills its pill,
   and the phone strip is one line.
3. **Pass 3**: a probe with the four chip words lengthened to about
   Spanish length at 1920x1080 (`leader-probe-chip-wrap.png`). Nothing
   overflowed the strip, and the strip stopped 10px short of the rail.
   - Found: the chip cell dropped to a row of its own (the strip was 142px
     tall), with its divider against the frame, while its CSS comment said
     it shrank first. Fixed: `flex: 1 1 0` on the cell. It now wraps
     inside the first line, the strip is 104px tall, and a short chip list
     still leaves the strip at its content's width (recaptured
     `leader-1920-dark.png`).
## The message log (built 2026-10-29)

The dungeon's message log is the chat widget's resting transcript
(`shared/components/overlays/chat/chat-widget.component.ts`), in screen space
in the HUD dock. On a floor its rows are now panels of the family. In the
town they are not, and nothing there changed. `after-log/` holds the shots,
taken with `node scripts/capture-dungeon-hud.cjs <base> docs/review/3114-dungeon-hud/after-log log`.

| file | what |
|---|---|
| `log-1920-bright.png`, `log-2560-bright.png` | Frosty Forest B1F (seed 3114): six turns beside a Capsakid, then a Quick Chat and a Team Talk line |
| `log-1920-dark.png`, `log-2560-dark.png` | Dark Crater B1F (seed 3114): the two entry turns, then the same lines |
| `log-phone.png` | portrait phone 390x844, the bright floor; the log sits under the canvas strip |
| `log-hub.png` | the square after the runs, same lines: the town log, unchanged |
| `*-crop.png` | the log's corner of each, 48px of floor round it |

- **Scrim**: `--dhud-log-bg`, `rgba(14, 20, 44, 0.8)`, a new token beside
  the plate's. The rows were near-black `rgb(6, 6, 12)` at 0.72. The plate's
  0.7 would leave a peer's `--pmd-info` name at 4.3:1, and the panel's 0.9
  hides more floor than the owner's "much more transparent" (2026-09-21)
  allows. Over pure white it composites to `rgb(62, 67, 86)`: body copy
  9.8:1, `--pmd-info` 6.2:1, a muted line's 0.62 text 4.9:1, all held in
  `ui-colours.config.spec.ts`.
- **Frame, radius, drop**: the chrome partial's own `$frame-width`,
  `$radius` and `$drop-y` / `$drop-colour` (newly split out of `$drop`),
  turned into the widget's units. One design px is exactly 1/36em there (a
  12px × magnification font against a magnification/3 `--ui-scale`), so the
  rows match the HUD panels at every size. The frame is an inset shadow, not
  a border, so no row's box (and nothing the dock lays out) moved.
- **Type**: `--dhud-text`, no text-shadow, the family's unsmoothed face.
  Names keep `--pmd-info`.
- **Unchanged**: `pointer-events: none` at rest, `.dungeon-chat-open` the one
  control (a `libGameBtn`, 44px floor), and the composing panel. The class is
  `.in-dungeon` on `.chat-panel`, bound to `DungeonTurnStore.dungeonActive()`.

### Self-review log

1. **Pass 1**: the dark floor showed the defeat dialog: poison plus four
   more swings fainted the Lv5 leader, which ends the dungeon log. Fixed in
   the script: no Poison in this mode. The square also had a "Later" prompt
   over the log; the script dismisses it.
2. **Pass 2**: still defeated on Dark Crater. A Flareon one-shots the leader
   within six turns. Fixed: the dark floor takes no extra swings. The 2560
   dark crop then showed the log mid idle fade (5s, `BALANCE.chatIdleFadeMs`),
   because it was the second shot of that floor. Fixed: one more Quick Chat
   line before each second size.
3. **Pass 3** (final): rows read as the family on both floors at both sizes
   and on the phone. Frame and radius match the leader panel's. Found, not
   this ticket's:
   - On snow, the chat button's word ("Chat", white) vanishes into the floor
     and only the glyph and its badge show. Pass 3 of the layout captures
     saw the same. It is the dock ticket's.
   - A chat row's team name wraps to two lines ("Rescue / Team") under
     `.name`'s 35% cap, in the town too.
   - In `log-1920-bright.png` the newest row's bottom edge sits under the
     log's scroll edge: the line arrived on the frame before the shot.

## The map plate (built 2026-10-30)

`after-minimap/` holds its shots (`node scripts/capture-dungeon-hud.cjs <base>
docs/review/3114-dungeon-hud/after-minimap minimap`), each beside a crop of
the map element alone (`*-map.png`).

- **The plate is the concept's**: `chrome.panel-frame(plate)`, the lighter
  translucent fill with the family frame, at the canvas's own size (the
  whole floor). Not fitted to the explored bounds: that would move every
  marker's origin as the floor is walked, which is a reveal change, not a
  restyle. It is a wrapper round the canvas, because panel-frame is
  border-box and a border on the canvas would squeeze its bitmap.
- **Every wall and marker has a one-pixel dark ring** (`--dhud-map-outline`,
  four chained hard `drop-shadow`s on the canvas). Over a white floor the
  plate composites to `#565b6b`, where the enemy red (2.0:1), the item blue
  (2.5:1) and the trap orange (2.9:1) fail 1.4.11 against the plate. Against
  the ring each is 5:1 or better. It is a filter, not a canvas pass, so the
  draw calls are the same ones (the spec's frozen oracle still matches call
  for call). The cost is that a wall's 25% transparency now shows its own
  ring, so walls read light gray rather than white: 3.75:1 against the
  plate over white, held in the spec.
- **The X-Ray Specs and Blinder notice** is its own panel of the family
  under the plate (`panel-frame`, gold, no text shadow), still
  `role="status"`.
- **Marker colors** are `MARKER_COLOURS` in the component (same values as
  before), and the spec holds each to 3:1 against the ring, and against the
  plate over a black floor.

How the shots are staged: Farsight Specs held and the camera wheeled out a
step (zoom 4) and parked inside the floor nearest the leader, because seed
3114's bright floor starts the leader at the left edge, which had left the
shell's map over the void. A Luminous Orb reveals the floor, and wild
Pokemon within six tiles are cleared (Dark Crater's Flareon ended a Lv 5 run
in one hit mid-capture). Then, on a fresh page, X-Ray Specs on both floors
(no orb: the walked room plus what the Specs reveal), and the Blinder on the
bright floor.

Self-review, three passes:

1. **1920, both floors, X-Ray and Blinder.** The plate reads over snow and
   over the crater. Red, blue and cyan marks are distinct on both, and both
   notices sit on a panel. Found: in the X-Ray shot the notice covers the
   leader. That comes from the parked camera; in play the camera centers the
   leader. Not changed.
2. **2560 crops.** The 1.33 px ring stays a clean edge, and the player,
   items, foes and stairs separate. With the orb's reveal the plate is
   mostly wall: a light gray card with the rooms cut out. That is the same
   drawing as before (the reveal is untouched), now legible rather than a
   white sheet over snow.
3. **Full pages.** The plate sits under the leader strip on the shell's row
   gap, clear of the rail and the chat corner at both sizes. Found, not
   fixed: the strip is still the old black panel beside the new frame.
   That is the leader ticket's.

## The floor banner and the job tracker (built 2026-10-30)

`app-dungeon-floor-banner` (the floor-clock warnings) and
`app-dungeon-mission-tracker` (accepted jobs) are panels of the family now,
in the slots the shell gave them. `after-banner/` holds the shots (`node
scripts/capture-dungeon-hud.cjs <base> docs/review/3114-dungeon-hud/after-banner banner`).

| file | what |
|---|---|
| `banner-1920-bright.png`, `banner-2560-bright.png` | Frosty Forest B1F (seed 3114), Poison, two jobs, the last wind warning up |
| `banner-1920-dark.png`, `banner-2560-dark.png` | Dark Crater B1F (seed 3114), the same jobs and warning |
| `banner-phone.png` | portrait phone 390x844, the bright floor |
| `*-top.png` | the HUD's upper band of each: strip, map, banner, rail and tracker |
| `banner-1920-bright-probe-top.png`, `banner-phone-probe-top.png` | the longest banner line (es `story.dungeon.specs.zoom-locked`, 88 characters) in the slot |

- **Banner**: `chrome.panel-frame`, its line in `--dhud-header-text` (the
  floor plate's gold: a wind warning is a fact about the floor), no text
  shadow, `chrome.$line-height`. It stays in `.banner-slot`, the grid cell
  under the leader strip between the map and the rail, so the strip, map
  and rail are in other cells and the banner cannot meet them. It is at
  most `min(100%, 720px)` wide and balances its lines; on a phone it drops
  to 14px with less padding. The capture logs each banner's box against
  the strip, map and rail, and warns if they meet: none did, at either
  size on either floor or on the phone, the long probe included (1920:
  10px clear of the map and the rail; phone: 3px clear of each, inside the
  180px strip).
- **Tracker**: `chrome.panel-frame`, the "Jobs" title on
  `chrome.header-strip(11px, top)`, rows in `--dhud-text`, a done row in
  `--pmd-ok` at full strength (the old 0.8 opacity is gone, so the pair
  drawn is the pair `ui-colours.config.spec.ts` measures). A done row and
  an open one differ by three cues besides color: the mark (`✓` against
  `○`, `OBJECTIVE_MARK`), the strike-through on the label, and the visually
  hidden "Completed:" for a screen reader. The open mark was `•`, and the
  game font's bullet is one pixel at HUD size. The mark has a column of its
  own, so a wrapped label lines up under its first word.
- **Keys**: `dungeon.hud.tracker.*` and the banner's own, unchanged. No
  locale file changed, and no token was added: every pair was already held.
- **Staging**: the second job's row is marked done in the DOM (the class
  and the mark the component renders for a done row) because nothing in the
  test API marks a job done mid-run. The unit spec pins the real done row.
  The warning is the real clock's: `setTurnsOnFloor(limit - 51)` and one
  turn, before each shot, since the banner holds for 2.6s. Both floors'
  jobs are accepted up front, because leaving a floor parks an expedition
  and a parked expedition refuses a new job.

### Self-review log

1. **Pass 1** (first captures)
   - Found: the open mark `•` was a single pixel in the game font, so done
     and open read apart by color and strike-through alone. Fixed: `○`,
     from the same fallback face as `✓`, so the two are the same weight.
   - Found: at line-height 1.4 a wrapped label ("Find Oran Berry — B3F /
     (keep it to the exit)") read as two rows. Fixed: the label is
     line-height 1, and the rows are 8px apart.
   - Script, found: the dark floor's jobs were refused (`expedition`).
     Fixed: both floors' jobs are accepted before the first floor.
2. **Pass 2** (recaptured, geometry read before the shot). A wrapped job
   holds together and the rows stand apart, on both floors at both sizes.
   The banner is clear of the strip, map and rail everywhere.
3. **Pass 3**: the 88-character Spanish Specs notice swapped into the
   banner (`PMD_CAPTURE_BANNER_TEXT`).
   - Found: at 1920 the panel ran the whole column, map edge to rail edge,
     with one word ("vista.") on its second line. Fixed: a 720px cap and
     `text-wrap: balance`; it is now a centered block of two even lines.
   - Phone: three lines between the map and the rail, inside the strip.
   - Found, not this ticket's: the rail's turn banner and the Status
     button are still the old black panels, and the button's word is in
     the browser's serif. That is the rail ticket's. The jobs' labels are
     English sentences built in `dungeon.scene.ts`
     (`missionObjectiveLabel`), not keys; keying them would add locale
     rows, which this ticket does not.

## The rail (built 2026-10-30)

`app-party-sidebar` and the buffered-action chip are panels of the family
now. `after-rail/` holds the shots (`node scripts/capture-dungeon-hud.cjs
<base> docs/review/3114-dungeon-hud/after-rail rail`), each beside the rail
element alone (`*-rail.png`, whose top edge cuts the sync chip: the chip
rides above the element's box, into the rail's reserved margin).

| file | what |
|---|---|
| `rail-solo-{1920,2560}-{bright,dark}.png` | solo: the combat banner and the Status button on its panel |
| `rail-party-{1920,2560}-bright.png` | two staged teammates (`stagePeer`: Mika 31/44, Jo 9/40) staged after the floor started, so no floor sync: actions panel and two cards |
| `rail-party-{2560,1920}-dark.png` | the same two, staged BEFORE the floor, so the floor syncs and we host it: the round banner, the Syncing chip on its edge, the wait line, the danger and round chips, Jo as floor host, and Jo muted from the rail's own toggle |
| `rail-party-phone.png` | the 200px phone rail: name row and HP only |

A spar is not stageable (the match is floor-sync state a second client
owns), so the sparring cues have no shot; their CSS and markup are
unchanged and pinned in `party-sidebar.component.spec.ts`. Neither is a
teammate down (the host orders it). In `rail-party-1920-dark.png` the
floor did not paint: the page had spent its turn clocks waiting on two
teammates who never act. The rail is the subject, and the 2560 shot of the
same floor shows it over the crater.

- **Chrome**: the turn banner, the wait line, the host line, the actions
  panel and each teammate card take `chrome.panel-frame`. The banner keeps
  its state color on the frame (`--pmd-info` in a fight, `--pmd-gold-bright`
  on our move, `--pmd-ok` exploring), and it and the wait line put
  `box-sizing: content-box` back after the mixin, so the two-line banner and
  the one-line reserved slot are the heights they were. The sync chip is on
  `--dhud-panel-bg`. No color literal is left in the styles (spec).
- **Teammate cards** are the AI ally's pill: the name row (team mark, rank
  badge, name, crown, mute, chips), where they are with the ping beside it,
  the seal, then `app-dungeon-hud-meter` (`dungeon.hud.hp` for its key,
  `story.party.hp` for its spoken label). The number is beside the bar, and
  low HP is the meter's notched fill as well as red. The detail is a two-row
  grid now: the seal's word and the ping's 8ch did not share one row of the
  260px rail (pass 2 of the layout captures). A long place wraps in its
  column rather than being cut.
- **Chips** are words in accents, not boxed chips: a round chip comes and
  goes every round, and a box taller than the name would grow the row.
  Danger `--pmd-warn`, done `--pmd-ok`, down `--dhud-hp-low` (4.6:1 on the
  panel over white, now in `ui-colours.config.spec.ts`).
- **Mute** is `<button libGameBtn variant="ghost">` with `aria-pressed`; its
  `.active` rule is gone, and muted reads as ngx-ui's selected state (a gold
  fill and border). The party sidebar's `pmd/no-raw-interactive` allowance
  is deleted.
- **Buttons**: every one sits on a panel. Status and Co-op Status share a
  row while their labels fit and wrap one to a row when not (Spanish), and
  set the game font. The buffered-action chip paints the panel itself, its
  frame dashed gold.
- **Phone**: a card keeps its name row and HP and drops the detail rows
  (the Party status dialog has them).

### Self-review log

1. **Pass 1**
   - Found: a teammate's detail still took three rows (where, seal, ping),
     as in the layout captures. Fixed in pass 2.
   - Looked into: the solo banner looks tall for its one line. Measured: it
     is the box it was (`--ui-font-scale` 3, the game font's glyphs small in
     a 1.3 line), two lines held whatever it says. Not changed.
2. **Pass 2** (recaptured)
   - Found: at 1920x1080 with the floor syncing (banner, wait slot, host
     line, two buttons, two cards) the rail clipped Jo's card at the dock's
     edge, HP included; each card was 183px. Fixed: the actions share one
     row (66px, not 118), and the cards' gap and padding are tighter.
     Probed: the whole rail fits that window with a pixel to spare.
3. **Pass 3** (final): both floors, both sizes and the phone. Nothing clips,
   and the frames match the leader strip's and the map plate's. The pressed
   mute's gold reads apart from the speaker glyph, and the low bar's notches
   are visible at both sizes. Found, not fixed: with three teammates (or a
   job list) at 1920 the rail still gives way at its bottom edge, which is
   the shell's documented order (the tracker first, then the last cards).
   _Status 2026-11-18: fixed by the integration pass below (2026-11-06):
   the party panel takes the pointer and scrolls, the party column spans
   the grid down to the log, and the busiest party (an ally and two peers)
   fits at 1920x1080 with the last card's HP showing._

## After: the whole revamped HUD (integration pass, 2026-11-06)

Every piece of doc 69 is in (the party panel, the floor pill and banner,
the minimap, the requests card, the Face strip, the bottom bar, the log in
the bottom-left corner), so this pass captures the finished HUD over the
full matrix, reviews it three times against the owner's bar and fixes what
it found. `after-final/` holds the shots, taken with the script's `final`
mode on the e2e build, served by `pnpm run e2e:serve` (GET and HEAD only:
the bare `http-server --proxy` this README used to name loops on the
game's POSTs, see the app's CLAUDE.md):

```bash
pnpm run e2e:build && pnpm run e2e:serve &
node scripts/capture-dungeon-hud.cjs http://localhost:4201 docs/review/3114-dungeon-hud/after-final final
# PMD_CAPTURE_ONLY=desktop | phone | focus | boss re-takes one part
```

`after-final/capture.log` is the final run's log: each shot's boxes for the
party panel, its tab, the pill, the banner, the map, the requests card, the
Face strip, the bar, the log and (where there is one) the chat button, with
an `[overlap]` or `[clipped]` line for any two that meet or any box that
leaves the viewport. The focus walk logs each focused control, whether a
ring is painted on it, and a `[pad]` line if the pad reaches fewer controls
than Tab. The final run has none of those lines.

### Shot table

Every matrix shot carries two to four statuses beside the weather, two
accepted jobs and the floor clock's last wind warning ("It's getting
windy…"), raised through the real clock right before the shot.

| file | what |
|---|---|
| `final-{1920,2560}-{bright,dark}-solo.png` | solo: Poison and Confusion, the floor's own weather (Hail on Frosty Forest, Sandstorm on Dark Crater) |
| `final-{1920,2560}-{bright,dark}-ally.png` | Snorunt as an AI ally, plus Reflect |
| `final-{1920,2560}-{bright,dark}-party.png` | the ally and two staged peers (Mika 31/44, Jo 9/40), plus Light Screen: four statuses and the weather |
| `final-phone-{bright,dark}-{solo,ally,party}.png` | the same three teams on a 390x844 portrait phone (`isMobile`, `hasTouch`); the party panel starts collapsed there |
| `final-phone-boss-folded.png` | the `hudFolded` state: Frosty Forest's boss floor (seed 2960) on the phone, Articuno's greeting up, the party panel, map, requests and bar folded (opacity 0, logged), the pill left |
| `final-{1920,2560}-boss.png` | the same greeting on a desktop: the boss camera frames Articuno and the hero between the party panel, the requests card and the story box |
| `final-1920-{solo,party}[-collapsed]-focus-key-N.png` | the party panel's crop with focus on its Nth control, by keyboard: F6 to the party group, then Tab |
| `final-1920-{solo,party}[-collapsed]-focus-pad-N.png` | the same by pad: R3 steps the groups, the d-pad moves within one (an emulated standard pad, `FAKE_PAD`) |
| `pass1/` | three pass-1 shots of what the fixes changed (below) |
| `capture.log` | the final run's geometry and focus log |

The staged peers read "offline": `stagePeer` draws a presence, not a
connection. Teammates staged before a floor make it sync and wait on their
turn clocks, so the party shots stage them after the floor starts, and each
floor of the party gets its own page.

### Review log

The bar, from the ticket: nothing clipped or overlapping, the chat button
never covered, aligned edges and consistent frames, no bare text on the
map, AA on every text color, status chips readable in grayscale, and a
visible focus ring on every rail button by keyboard and pad.

1. **Pass 1** (`pass1/`, first full run)
   - Found: with peers on another floor (no floor sync) the party panel had
     no state line at all: the co-op branch drew its round banner only while
     syncing (`pass1/final-1920-bright-party.png`, which opens on the
     chips). Fixed: that case draws solo's line from the local engine
     (Exploring, In combat or Down), one line tall.
   - Found: at 1920x1080 the busiest party (an ally, two peers, four
     statuses, the weather) cut Jo's card off below the seal: no HP. The
     panel is a scroll region (headless Chromium draws no scrollbars, so
     no shot shows one), but it was `pointer-events: none`, so neither a
     wheel nor a finger could scroll it. Fixed in three parts: the panel
     takes the pointer (it is opaque, so nothing under it was ever a
     target) and contains its overscroll; a peer's guild seal moved from a
     row of its own to the name row (fixed in pass 2, below); the column
     reaches the log (fixed in pass 2).
   - Found: every weather chip drew the sun, Hail and Sandstorm included
     (`pass1/final-1920-dark-solo.png`). Fixed: one drawing a sky
     (`WEATHER_ICONS` in `leader-panel/weather-name.ts`): sun, cloud, rain,
     hail (snow too), sand streaks, fog bands. The word still names it.
   - Found: on the phone the requests card was cut off at its slot's
     edge, frame and all, by the Face strip's row
     (`pass1/final-phone-bright-party.png`). Fixed: the card shrinks to
     its slot and scrolls its own list, which takes the pointer, so its
     frame stays whole.
   - Found: on the phone the collapsed party column stopped above the bar
     row and lost both peers' faces, though held upright the bar is only
     Bag and Menu at the right edge (same shot). Fixed in pass 2.
   - Found by the focus walk: every party control painted the gold ring
     (the `game-focus-ring()` inset ring, 3px `--pmd-gold` outline) by
     keyboard, but the pad reached only the first one, Status: the d-pad
     sends arrow keys, and the party panel is buttons, not a roving
     widget, so nothing answered them (`[pad]` in that run's log: 1 of 2
     solo, 1 of 5 in the party). Fixed: an arrow nobody answered steps to
     the group's next or previous control in Tab order
     (`stepInHudGroup`). A roving toolbar still answers its own.
   - Looked for, not found: no HUD box met another or left the viewport at
     any size (the geometry log); no bare text on the map (every label is
     on a panel of the family); the bottom corners line up (log and bar
     tops 908 and bottoms 1064 at 1920, 1241 and 1422 at 2560). On a
     desktop floor there is no chat button: the log's own input row is the
     way into chat (doc 69 §3 [F]), and nothing covers it.
2. **Pass 2** (rebuilt, recaptured)
   - Found: the state line, back in the party panel, took the room the
     seal's row had given, so Jo's HP was below the fold again at 1920.
     The column still stopped above the whole bar row, though on a
     desktop the bar starts right of the log, and the corner under the
     panel was empty down to the log (80px at 1920). Fixed: the party
     column spans the grid's full height and keeps clear of the bar row
     only where the bar's left edge, which the overlay already publishes
     (`--hud-bar-inline-start`), comes in under it. Otherwise it stops 8px
     over the log. That also gives the portrait phone its full-height
     column (it replaced a portrait-only rule added in pass 1).
   - Checked: the pad now reaches every party control the keyboard does
     (2 of 2 solo, 5 of 5 in the party, 3 of 3 collapsed), each with the
     ring (`*-focus-pad-N.png`).
3. **Pass 3** (final shots, `capture.log`)
   - The busiest party fits at 1920x1080 with Jo's low HP showing (red,
     and cut into notches, so it reads low in grayscale too), and the
     panel ends 27px over the log. Both floors, both desktop sizes and the
     phone: no overlap, nothing leaves the viewport, the frames are one
     family, and the pad and keyboard walks match.
   - AA: no text color was added or changed in this pass. Every text pair
     on the panel, header, chip and log fills is already held to 4.5:1 over
     a white floor in `ui-colours.config.spec.ts` (doc 69 §6.3). Status
     chips read in grayscale by their word and their icon; the weather chip
     is dashed; HP states differ by solid, hatched or notched fills.
   - Not fixed, outside the HUD folder (proposed as tickets in the job's
     handoff):
     - The log's top row is cut through mid-line under its "LOG" tab on
       every floor (the chat widget's transcript scrolls under the tab).
     - The Face strip draws a "Z" key cap on a touch phone until the first
       tap: `InputDeviceService` starts as `keyboard`.
     - On the phone the requests card has room for one row; folding it by
       default there (as the party panel and log already are) is a
       `DungeonHudPrefs` default in `UiSettingsService`.
   - Noted, left as it is: at 2560x1440 the log ends 146px short of the
     bar (16px at 1920), because the log is sized in screen space and the
     bar in design space. Nothing meets and both corners share their top
     and bottom lines. On the phone the busiest party's collapsed column
     still scrolls for Jo's face: the canvas strip is 180px tall.

### Before and after

The before shots are the HUD as shipped before #3114 (`current-*`, the
baseline, solo with Poison on the bright floor). No phone shot of that HUD
was taken, so the phone's before is the earliest phone capture in this
folder, the #3114 shell under the restyled log rows.

| size | before | after |
|---|---|---|
| 1920x1080 | `current-1920-bright.png` | `after-final/final-1920-bright-solo.png` |
| 2560x1440 | `current-2560-bright.png` | `after-final/final-2560-bright-solo.png` |
| 390x844 | `after-log/log-phone.png` (#3114 shell) | `after-final/final-phone-bright-solo.png` |

### What changed in code

- `party-sidebar.component.ts`: the local state line for a party off this
  floor (`#localState`, shared with solo); the guild seal is a glyph on
  the name row (a filled rosette or a dashed ring, its word in a
  `title` and for a screen reader, and printed in the Co-op status
  screen); the weather chip's drawing by sky.
- `dungeon-hud-overlay.component.ts`: the party panel takes the pointer and
  scrolls; the party column spans the grid and gives way to the log, and to
  the bar row only where the bar reaches under it; the requests slot is a
  flex column; the pad's arrow falls back to `stepInHudGroup`.
- `dungeon-mission-tracker.component.ts`: the card shrinks to its slot and
  its list scrolls.
- `hud-focus.ts`: `stepInHudGroup`. `hud-icon.component.ts`: five weather
  drawings. `leader-panel/weather-name.ts`: `WEATHER_ICONS`.
- No token, color, key or locale row changed.
