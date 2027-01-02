# Developer tools: how to open them

Every developer tool is in one place, the **Dev tools hub** (F3), behind
one flag and one gate (owner 2026-11-14: "combine dev/debug flags so its
more manageable"). Settings has no developer rows. A player never meets
any of it; the performance overlay (below) is not one of them, and is for
everyone.

## The flag and the gate

`?dev` is the flag. `?debug` is an alias that means exactly the same thing
(old bookmarks, docs and scripts keep working); both are read in one
function, `devFlag()` (`src/app/shared/lib/util/debug-query.ts`).

The gate is one rule, `DebugToolsService.canUseDevTools()`
(`src/app/features/dev-tools/services/`):

> the dev server's build (`ng serve`), with or without the flag; otherwise
> the flag is in the URL **AND** (a non-production build, i.e. the e2e
> build, **OR** a signed-in admin)

| Build | No flag | `?dev` / `?debug` |
|---|---|---|
| `ng serve` (dev) | open | open |
| e2e build | shut | open |
| production, player | shut | shut |
| production, signed-in admin | shut | open |

"Admin" is api-time's `admin:access` permission, as api-time answers it on
`GET /pmd/dev-tools` (`{ devTools: boolean }`, `DevToolsAccessSchema` in
`@singularity/pmd-contracts`, api-time ticket #4454), which is only asked in
a production build opened with the flag. The game never calls an admin
route: api-time admits cookie admin requests only from the admin console's
own host and refuses every one from pmd-online.com with a 403, which is why
the old admin-role read never opened the hub in production (owner report
2026-11-20). A player with the flag and no admin role gets nothing: no hub, no
hotkeys, no switches, and no test-API chunk download.

Opening the gate turns **no** noisy tool on. Everything that changes how the
game plays or looks is a switch in the hub, off by default and remembered in
this browser (`localStorage` key `pmd.devTools.toggles.v1`; a browser that
refuses storage keeps the choice for the session). A stored switch reads as
off whenever the gate is shut.

## Opening the hub

**Locally** (from `apps/pmd-online/`, `ng serve --port 4201`): open
`http://localhost:4201/` (no flag needed on the dev server), then:

- **keyboard:** press **F3** anywhere (F3, Escape or the hub's Close button
  close it);
- **touch or pad:** the **Dev tools** row of the main menu, of the town's
  Tab / START menu, or of the dungeon's ground menu.

**In production:** sign in with an admin account and add `?dev` to the
address (`https://pmd-online.com/?dev`), then the same ways in. The main
menu's row is decided when the menu is built, so if the admin grant lands
after that, use F3 or the town menu's row.

The flag is the one the page loaded with, and it lasts the page
(`DebugToolsService.flagGiven`, owner report 2026-11-20): a router
navigation or anything else that rewrites the address bar without it keeps
the gate open, and signing in after a `?dev` load asks for the grant then.
A reload without it is a page without it. A flag put on the address bar
with `history.replaceState` after boot (the e2e specs about the hub do) is
read live, so it shuts again when taken off.

If the hub still will not open for an admin, open the browser console: a
refused, malformed or unanswered `GET /pmd/dev-tools` is one `[dev-tools]`
warning naming why (the status and api-time's error `code` for a refusal),
and nothing on screen. A plain `devTools: false` warns nothing: that account
does not hold `admin:access`.

Inside the hub the d-pad or the arrow keys walk the controls, A / Enter /
Space press one, and B / Escape / F3 close it. While it is up the walker and
the menus underneath stay still, and it is drawn over every other piece of
the HUD, the chat log included (`--pmd-z-dev-tools`).

The hub's **Panel width** row (owner playtest 2026-11-21: "dev tools is so
tiny width wise") picks Narrow, Wide (the default) or Wider: 26, 38 or 54 of
the hub's own `em`, so 351, 513 or 729 px at 1080p, never wider than the
screen less its margins. The choice is remembered in this browser
(`localStorage` key `pmd.devTools.hubWidth.v1`). **Minimize** folds the hub
to a small **Dev tools** tab on the left edge (top right on a phone held
upright) and hands the keys and the pad back to the game; the tab, or F3,
opens it again. **Close** takes the tab away too.

### The move cards on a phone on its side, on trial

`?dev&sideways-moves=b` draws the layout on trial for a floor of a phone on
its side with the touch buttons up, behind the same gate
(`SidewaysTrialService`): one-line move cards at the very foot, and !, the
log's button and START at the top, beside the party panel. Without the query,
or behind a shut gate, nothing changes.

To look at it, hold a phone on its side (or emulate a touch screen of 794x305,
the size of the player report) on any floor, and open and close the party panel
with the arrow on its edge. Nothing may cover anything else at the HUD sizes 1,
1.5 and 2, from 640 px wide, but for the ring of a queued move, which reaches
over L on the shortest screens with or without the trial.

### The map browser and its banner

Dev tools → Maps → Map browser lists every non-dungeon map by kind: town,
base camps, Friend Areas, interiors, cutscene stages, boss arenas, quest
maps and other zone paintings. Pressing a row previews it (nothing saved, no
story, no fight). While a preview is up, a banner at the top of the screen
names the map and where it stands in its kind ("Base camps 7 of 31"), and
carries:

- **Previous** / **Next** (keys `[` and `]`): the previous or next map of
  the same kind that can be previewed, wrapping at the ends;
- **Category**: folds out the kinds; picking one goes to the map last
  previewed there, or its first;
- **Maps**: the browser again, opened scrolled to and focused on the map on
  screen (after a Return, on the map last previewed);
- **Return to where you were**: the save put back as it was, and the place
  the first preview started from.

On a pad, L3 opens the browser and R3 returns; the d-pad then walks the list
from the current map. The pad has no step pair of its own: every shoulder,
trigger and face button already means something in town and in the 3D camp.

## Every tool

| Tool | Where | Hotkey |
|---|---|---|
| The hub itself | F3; the Dev tools row of the main menu, the town menu, the dungeon ground menu | F3 |
| **Story browser**: every story point by act and plot line; Play one, then Back / Replay / Next from its banner; a throwaway dev save slot, Restore gives the save back | Dev tools → Story (first entry) | — |
| **Play the outro** (story browser, on every point fought on a boss floor: a story boss, a guardian clear, a boss beat such as the Act 1 finale; R78): a boss's post-battle scene plays only after the win, and the next point's jump writes the save past it. This is Play, then the win: the save written to just before the point, the boss floor entered with its intro read in the real box, and on the leader's first turn **Defeat every enemy on this floor** pressed for you, so the real outro plays and records what a win records. A boss fought in phases (Deoxys at Meteor Cave) is felled whole, every forme in turn, as the button below does. Press it again (on the row or the banner) to replay it from the same save | Dev tools → Story → Story browser → Story tab, or the dev-slot banner | — |
| Story script, dialogs, story flags, game overview and coverage (the browser's other tabs) | Dev tools → Story | — |
| Reset story (everything / Act 1), reset missions | Dev tools → Story → Resets | — |
| Map browser (preview any town, camp, Friend Area, interior, story stage, arena; then Previous / Next / Category from its banner) | Dev tools → Maps | `[` / `]` step while previewing |
| Zone browser (dev and e2e builds only) | Dev tools → Maps | — |
| Collider markers: physics bodies, district outlines and placeholders, the click logger (switch; next map entry) | Dev tools → Maps | — |
| **Music page** (owner R19): every track of the owner's listening pass by the owner's number, then the tracks the game plays from outside it (the quiz, a café fanfare). Each row shows the owner's tags, favorite and how many places play it; opening it gives Play / Stop (through `MusicService`; closing the page gives the scene its music back), Favorite, tag toggles and a new tag, the vibe, the scene uses the game picks from and the operator's note, and **where it plays** (`musicUsage`: the town's places, camps and zones, every dungeon, story-score rows with why, Keeper cues, ambient beds, the café radio, screens and fights). Filters: favorites, flagged for review (the tracks at the six story points the owner named in R20, with the owner's words), no notes yet, plays in the game, not used yet, edited here; search matches number, title, tags, vibe and place. Edits stay in this browser (`pmd.devTools.musicNotes.v1`); **Export JSON** downloads and copies every track as `{ n, id, title, tags, vibe, favorite }`, **Import JSON** reads that shape, the owner's listening page's, or the pass file back | Dev tools → Music; or the asset map's Music tab | — |
| **Sprite viewer**: any species, coat and animation, portraits, and on a floor the leader swap, animations and particles on the leader, and the tileset | Dev tools → Pokémon | V on a dungeon floor |
| Dungeon progression reset, mark next / every dungeon cleared, max rank | Dev tools → Progress and economy | — |
| Team levels (reset to 5, +10, Lv 50), rest the team, +1,000 / +100,000 Poké | Dev tools → Progress and economy | — |
| Plot, every home deed, furniture, swatches | Dev tools → Home and garden | — |
| **Grant a test set of exclusive items** (doc 88 §8 EX-1g, #7091): one item per EX-1 effect kind, the Grass family (Grass Silk, Grass Dust, Grass Gem, Soothe Globe) and Scizor's line, one of each, read from the registry's `exclusive` rows (`exclusiveGrantSet`, `features/dev-tools/lib/exclusive-grant/`), so an item with no row yet (today the Gem, the Globe and Strike Ruff) is left out until its row lands. Storage first, then the bag, as the furniture grant; the line says how many and where they went. Players have no source for these until EX-2 to EX-5 | Dev tools → Home and garden | — |
| Garden kit, starter garden, advance a day, sleep a night, live garden controls | Dev tools → Home and garden | — |
| **Garden (live) → Grow +6 h** (#4607): every growing bed with a `plantedAt` is planted six hours earlier, then the garden settles (`GardenService.debugGrowHours`, owner only, refused on a visit; the day pointer, wilting and breeding do not move). "Grow to next stage" and "Grow to bloom" shift by the readout's own hours. The readout lists each bed's hours to its next stage and to bloom, or "not planted yet" for a bed waiting for a trusted clock | Dev tools → Home and garden → Garden (live) | — |
| **Garden (live) → Reset garden**: every flower and crop bed back to an unwatered mound planted now on the server clock (`debugResetGarden`; genes, weeds and the Ledger kept; on an untrusted clock it is planted at the first trusted settle) | Dev tools → Home and garden → Garden (live) | — |
| **Furniture in 3D**: every furniture row by name and how the 3D views draw it in a room and in a yard (a shipped model and whether it is tiered, a placeholder slot and the picture meanwhile, a box / turnaround / card / floor or wall decal, a flower or crop bed's stages shipped of total, a night glow), with a "Missing a model only" filter and a count line; press a row for its `models/<id>.glb` slots. The list is `furniture3dCoverage()` (`features/home/lib/furniture-3d-coverage.ts`), resolved through the views' own functions | Dev tools → Home and garden → Furniture in 3D | — |
| **Model viewer**: any one of the registry's 3D models (`MODEL_REGISTRY`), by name, grouped by kind (yard and room furniture, houses, crops, flowers, signs, pickups, scenery) with a text filter. Opening it loads names only; choosing a row fetches the stage chunk once (three.js, `model-viewer-stage.ts`) and that one model through `PmdModelLibrary` (manifest tiers, HEAD on an unlisted file), freeing the last model. The first view and Reset view frame the whole model (`modelViewerFrame`: the sphere round it, at any turn, fitted to the narrower field of view). Turntable left / right in eighths, zoom (buttons or the wheel), reset; tier (phone / desktop / high, each with its size from `models/manifest.json`, or, for a model the manifest does not list, from a HEAD of each tier file's Content-Length, "missing" only on a HEAD miss); noon / dusk / night light (the camp look's rows, and a light-giving piece's own light); the registry row's size and base, the file URL, triangles and texture sizes. A missing file is named (HEAD or GET miss), a placeholder row says it has no file. For a furniture id, **As placed** stands the yard copy at its registry size beside the room's fit (`home3dStandModel`: the footprint, capped by the picture height) on a 0.5 grid, with the 2D sprite (`objects/<sheet>.png`) beside them. Under a staging server (`?assets=`) placeholder rows are asked for too | Dev tools → Previews → Models; or a row of Furniture in 3D → View model | — |
| **Furnished rooms**: the rooms of the bought furniture packs (twenty long ones whose doors and drawers move, 160 square ones that were made as one mesh a piece), two homes joined from them, and, only to look at, the itch.io packs laid out on display floors with a camp in each season built from the nature pack, from the game's own models recolored, and from both (`pack-room-extras.ts`). A search finds a room by name. All are drawn by the home's own 3D scene (its graphics preset and Pokémon billboards) under a light, a tone curve and a corner shading of their own (`pack-room-look.ts`), the same on every preset. Walk a Pokémon with the keys or by pressing the floor, turn the camera all the way round (walls stay solid; following close, they open in a circle round the Pokémon and the lens never moves for them), and use what is there by a click or Enter: open doors, drawers and lids, turn knobs and taps, switch lamps, sit (the arrows then look round) and lie down. In the joined homes a window of each shared wall is cut down into a doorway (`pack-room-doorway.ts`). A click on a room the furniture closes off puts the Pokémon there. Noon / dusk / night, four species. **Decorate** moves the furniture: a click chooses a piece and shows its name, set and size with its buttons over it (four at a time; the arrows bring the rest) and handles to drag it along an axis, in a plane or round (`pack-room-gizmo.ts`); dragging the chosen piece moves it by the point it was grabbed at, onto the floor, a table, a shelf or a wall (what stands on it comes along). It is outlined in red where it does not fit. Any piece of the pack comes in from the paged list, and **Decorate for me** furnishes the room anew from the pack's rooms of its kind (`pack-room-arrange.ts`). **My design room 1 and 2** are one square each with every piece free to try. **My big home** is built a square at a time on its **Plan** tab, up to 4 by 3 squares of 5 m, each with its own walls and floor, and each wall between two squares whole, a doorway, a wide arch or gone (`home-plan.ts`). **Track** marks a piece to find again in Sudowoodo Wares. Nothing is kept until **Save** (in this browser, `pmd:pack-room:<room>`), and leaving a changed room asks first. Dev build only, and only on the computer that holds the pack: the files come from its local preview server (`PACKS_URL`), never the CDN | Dev tools → Previews → Rooms | — |
| **Sudowoodo Wares (preview)**: how the pack could be sold. Flip through the packs' furnished rooms, or find one by name, choose anything for its name, set, size and price, and browse this room's pieces, everything by department (`wares-departments.ts`) or by name, or the pieces the player tracks, counted on their tab; a piece from another room is shown in its own. Prices are the game's furniture bands by size (`pack-room-wares.ts`). Nothing can be bought. Needs the same preview server | Dev tools → Previews → Rooms → Open Sudowoodo Wares | — |
| **Café: unlock everything**: top café level by stars, every dish, layout, radio record and cosmetic owned (`unlockEverything` in `restaurant-records.ts`, through `RestaurantRecordsService.devUnlockEverything`) | Dev tools → Spinda's Café (listed only while the café is the live scene) | — |
| **Café: start a run on day N** (1–10) with every upgrade bought: the crew bot wins day 1 (`debugPlantRun`'s planting), the checkpoint moves to day N's planning, is kept on the save (it is the title card's Continue too) and starts; the days before N are day 1's row again | Dev tools → Spinda's Café, in the café lobby (not mid-service) | — |
| Café: wear any owned cosmetic (awning, tablecloth, sign) through `wearCosmetic`; the tablecloth redraws at once, the awning and sign show on the Guild Grounds | Dev tools → Spinda's Café | — |
| **Café: spawn a customer group** of one or two, each with a picked dish from today's cook menu (or the kitchen's own pick): the host input `devSpawn`, in the host's frames so a party sees the same group; refused outside a service, at a full door, or for a dish not cooked today (`devSpawnBlocked`) | Dev tools → Spinda's Café → Service, in a running service, from the kitchen's host | — |
| **Café: end the service now**: the host input `devClose`, which closes it on that tick through `closeService` (a run's day is settled and its results come up) | Dev tools → Spinda's Café → Service, in a running service, from the kitchen's host | — |
| Next floor / boss floor (buttons; on a floor) | Dev tools → Dungeon | N / G, while the Floor-skip keys switch is on |
| Dungeon generator (button; on a floor) | Dev tools → Dungeon | Esc on a floor, while the Generator on Esc switch is on |
| **Arrange HUD** (doc 116 §7; the dungeon menu's row is off until `BALANCE.hudPieces.offered` is on): move and size every piece of the HUD on the floor you are on, with an arrangement of its own for larger text. Kept in this browser, with the player's other HUD choices; Reset all there puts everything back | Dev tools → World → Dungeon → Arrange HUD | — |
| **Defeat every enemy on this floor** (button; R79, for a boss the team is too low to beat): every enemy but a calm Kecleon shopkeeper faints through the real defeat path, credited to the leader (`TurnEngine.debugDefeatAllEnemies`), so the log, EXP, the recruit offer, Collector drops and a boss floor's clear and outro all run as in play. A boss fought in phases (`BossDef.phases`, Deoxys's three formes) is felled whole: each phase that rises falls in turn the same way, and only the last fall wins, once (owner playtest 2026-11-29). The phase changes rise without their scenes unless the Boss phase scenes switch is on. It acts on the leader's open prompt only (otherwise it says to wait for your turn) and closes the hub so the faints play. In a party only the floor's host may press it, and its defeats reach every guest as ordinary kills; a guest is told why it is refused. `__pmdTestApi.clearEnemies` is the other one: it removes enemies with no faint and no EXP | Dev tools → Dungeon | — |
| Tile grid and hovered tile's coordinates (switch) | Dev tools → Dungeon | `` ` `` flips the switch |
| Offset points overlay on the leader (switch) | Dev tools → Dungeon | O flips the switch |
| Damage trace (switch) | Dev tools → Dungeon | — |
| Boss phase scenes (switch): Defeat every enemy, and Play the outro through it, play a phased boss's forme-change scenes on the way to the last fall; off, they are skipped | Dev tools → Dungeon | — |
| HUD bar, phone on its side: moves in sight (switch): the four moves always in one slim row between the stick and the buttons, on trial (`docs/reference/hud-small-screens/index.md`) | Dev tools → Dungeon | — |
| Time of day (pin the town's light to an hour) | Dev tools → Time and previews | — |
| **Square weather** (R16): Story / Rain day / Sun day. Pins Movement 3's two weathers over the square, and the Two weathers scene (A2-3a), whatever the game day's parity and the story (`StoryDirectorService.pinSquareWeather`); the square redraws at once. Story follows the save again; not saved | Dev tools → Time and previews | — |
| Netcode log (switch; `window.__mpDebug` in the console overrides it) | Dev tools → Network and assets | — |
| Sprite load meter (read-out; on at boot in a dev build or with the flag) | Dev tools → Network and assets | — |
| Asset base and the `?assets=<url>` staging override (stated at the top while one is in force) | Dev tools → Network and assets | — |
| Asset map (its **Catalog** tab is the item manifest, doc 43 M1: every obtainable item, furniture piece, swatch, wardrobe piece and emote with every place it comes from, filtered by kind, by source, "no source" or "missing art", and in its Export JSON; its Music tab opens the Music page), asset gallery, render graph (to the console and clipboard) | Dev tools → Network and assets | — |
| Reload, wipe save | Dev tools → Session | — |
| `?square-v5-base=<url>` (a local square v5 export) | URL, behind the gate | — |
| Colosseum preview (Marowak's Colosseum before it opens to players) | open behind the gate | — |

The dungeon hotkeys only listen behind the flag or the open gate, and each
only acts while its switch is on (V needs no switch: it opens a tool and
changes nothing on the floor). Every hotkey's action is also a button, so a
pad or a touch screen reaches all of them.

## The performance overlay (every player)

Not a developer tool, and behind no flag: any player can turn it on, in
production too (owner 2026-12-21), and be asked to when they report a slow
game.

- **Open it:** **Ctrl+Shift+F** anywhere (the Control key on a Mac too;
  remappable, key or pad button, in Settings → Change controls), or
  **Settings → Video → Show performance**, which a pad or a finger reaches.
  Remembered on the device (`localStorage` key `pmd:performance-overlay`),
  never in the save.
- **In a 3D view** (the camp, the home, the lake, the Colosseum): the frame
  rate over the last second and its 1% low over the last five, the frame
  time, the triangles and draw calls of a whole frame (the picture, the
  shadow map, ambient occlusion and bloom together), the quality and whether
  Auto chose it, the size the view is drawn at, and the graphics card where
  the browser names it. Frames are the ones the view drew, so a frame rate
  cap reads as the cap.
- **In a 2D scene:** the frame rate and frame time, and "No 3D view here".
- **How it counts:** a 3D view puts its renderer in `LIVE_RENDERERS`
  (`shared/lib/graphics/graphics-settings.ts`) while it is up; a new one must
  too (`ThreeStage` does it for its owners). `PerformanceSampler`
  (`features/settings/ui/performance-overlay/`) turns off `info.autoReset`
  and clears the counters once a frame while the overlay is on. A view's
  `bench()` reads the same counters, so take its draw calls with the overlay
  off. While off, the overlay runs nothing.

## What is not behind the gate

`__pmdTestApi` and the e2e hooks are opened by a separate switch,
`isDevMode() || environment.debugHooks` (a dev build, or the e2e build),
which needs no flag; in production the test API loads only behind the gate.
The asset gallery panel also renders under that switch, because the e2e
suite opens it through `__pmdTestApi.gallery`. The square's dev zoom keys
and the texture-sweep log stay `isDevMode()` only.

## What changed on 2026-11-14

- `?dev` and `?debug` are one flag, and `canUseDebugTools`,
  `canUseDevSettings` and `canUseSpriteViewer` are one method,
  `canUseDevTools`. The dev server opens it with no flag; the e2e build and
  production need the flag, as before.
- Settings has no developer section. Its rows (time of day, map browser,
  story browser, sprite viewer, save slot) are in the hub, and the hub has
  menu rows for touch and pad.
- The tile grid, offset points, floor skips, the generator on Esc, collider
  markers (and Phaser's arcade body outlines, which every dev build drew),
  the netcode log and the damage trace were on whenever their flag or a dev
  build was; each is now a switch, off by default.
- The hub was inside the HUD overlay, whose stacking context let the chat
  log paint over it. It is a sibling of the canvas now, over everything.
- **Deleted** as duplicates or dead: the old `?debug` Pokémon picker
  (`pokemon-selector-dialog`; everything it did that the sprite viewer did
  not, portraits, particles and the tileset, moved into the viewer, and V
  opens the viewer); the species picker's O hotkey (O also flipped the
  offset overlay, so one press did both); the damage trace's F3 binding (F3
  also opened the debug menu) and the store's `damageTraceEnabled` flag that
  only F3 set; the netcode log's own `?debug` URL test; the Settings rows;
  and the map browser's note about a "Square v3 preview" row that no longer
  exists. The tile grid also stopped adding one more pointer listener every
  time it was switched on.

## Music page

Owner R19: "give me the list of songs or somewhere I can view them all so I
can tell you the vibes/emotions the songs portray." The page starts from the
owner's listening pass (`src/app/shared/config/music-vibes.data.json`, 298
tracks, 264 described on 2026-11-28) and never writes to it.

**Open it:** Dev tools → Music → **Music page**, or the asset map's Music
tab. It is a lazy chunk (`openMusicPage`); `music-page-chunk.spec.ts` holds
the pass and the page out of the hub and the boot path.

- **Where edits live:** this browser's localStorage, key
  `pmd.devTools.musicNotes.v1`, as only what differs from the pass (tags,
  vibe, favorite) per track id. They are not in the save and not synced. A
  track put back to the pass's words stops being an edit, and **Back to the
  listening pass** drops one.
- **Getting them to the operator:** **Export JSON** downloads
  `pmd-music-notes.json` and copies it: every track as
  `{ n, id, title, tags, vibe, favorite }`, the owner's listening page's
  shape with `favorite` beside it. The operator folds it into
  `music-vibes.data.json` and runs `pnpm run generate:music-catalog`
  (`docs/design/music-catalog.md`). **Import JSON** reads that shape, the
  listening page's own export (matched by id, else by number, taking only
  the fields a row has) or the pass file itself.
- **Scene uses** are shown, not edited: they are the operator's, derived
  from the tags.
- **The asset map's old moods** (`pmd-debug-music-moods`) are folded into
  the vibes the first time the page opens: a mood becomes the vibe when
  there is none and joins it after "; " otherwise. The old key is removed;
  moods for tracks outside the pass stay under it.
- **Flagged for review:** the tracks now playing at the story points the
  owner named as wrong or weak in R20 (`STORY_SCORE_OWNER_FLAGGED` in
  `story-score.config.ts`): the Clash, the stash, Nib, the last Lantern
  Festival, the lighthouse lit forever and Alakazam on the summit.
- **Where it plays** is `musicUsage()` (`features/dev-tools/lib/music-page/`),
  built from the tables the game plays from; `music-usage.spec.ts` fails on
  a track `music-registry.ts` names that it never lists.

The page's own words are English, as the story browser's; its hub label is
in all three packs (`devTools.music.*`).

## Sprite viewer

Pick any species and play any of its animations, drawn by the game's own
sprite code (`PokemonSpriteManager` and `PMDAnimationDriver`, the same pair
every scene uses), so a bug in either shows up here too.

**Open it:** Dev tools → Pokémon → **Sprite viewer (any species)**, or V
on a dungeon floor.

**Layout** (owner 2026-11-14: the lists were below the stage and had to be
scrolled to): the stage, the frame buttons and the direction compass are a
column that never scrolls. Beside it are tabs, each with a count where it
has one: **Animations**, **Variants**, **Spots** (Spinda only), **Species**, **Playback** (loop,
shadow, overlay, speed, Use as leader), **Numbers** (sizes, durations, the
sheet check), **Portraits** and **Floor**. Only the open tab's panel
scrolls, so picking never moves the stage. On a pane taller than it is
wide, the stage column sits on top and the tabs under it.

**What it does:**

- **Species:** search by name (`pikachu`, `mr mime`) or dex number (`25`,
  `#025`), page through the results, or step one dex number with ◀ / ▶.
  The list is every species the game names (`allPokemonList`, 0000 to 1025).
  A species the last CDN audit found no sprite folder for is marked and stays
  pickable, so its 404 can be seen.
- **Variants:** every coat and form the species' manifest has (base, shiny,
  female, mega, forms such as Libre).
- **Spots** (only for a species with a spot pattern, `hasSpotPattern`:
  Spinda): paint it from a spot seed, by the painter the game uses, in every
  animation, facing and coat. **Stock** is SpriteCollab's own art. Type a seed
  (decimal, or hex after `0x`, 1 to 4294967295; anything else says so on the
  field), press **Random**, or step to the previous or next number. Under it
  is a gallery of 24 random seeds, facing down, in the coat on the stage:
  press one to select it, or **Roll new seeds**. The seed is never saved, and
  picking another species drops it.
- **Animations:** every animation the variant's manifest declares, with its
  frame count. Play, pause, previous and next frame (pauses and steps,
  wrapping), Loop (a one-shot replays; with Loop off a looping Idle stops
  after one cycle), speed (0.25x to 2x), and the eight directions. A
  direction the animation has no row for is said out loud, and the driver
  draws the nearest one, as in the game.
- **Shadow** and **Overlay** toggles. The overlay draws the frame box, the
  anchor (the point the game places the sprite on) and the offset points
  the O overlay reads: head (black), body (green), left hand (red), right
  hand (blue).
- **Numbers:** frame size, frame count, directions, durations in ticks of
  1/60 s with their total, the current frame, the sheet file, and the loaded
  sheet's size against frame size x frames x directions. A mismatch is
  flagged, and **Check every sheet** loads the whole variant and lists every
  sheet that is off. Durations that disagree with the frame count are flagged
  too.
- **Missing files:** a manifest or atlas that fails to load is named with its
  status (`404: sprites/0514/manifest.json`).
- **Use as leader:** in a dungeon, swaps the leader to the species and coat
  shown (`POKEMON_CHANGED`) and closes the viewer, so walking and attacking
  can be tried. Outside a dungeon the button is off and says why. A Spinda
  leader keeps the seed shown (or the stock spots) from floor to floor, until
  the next swap, a leader switch or a new run.
- **Portraits:** every portrait (emotion) the species has for the coat
  shown, or the base coat's when it has none of its own (said so). A Spinda's
  are painted from the seed on the Spots tab.
- **Floor** (on a dungeon floor): play the animation on the leader, play any
  particle on the leader (once, for 2 s, or 3 tiles toward the facing), and
  redraw the floor on another dungeon tileset, checked against the CDN
  first. These came from the old `?debug` Pokémon picker.

The viewer is its own small Phaser game inside the dialog (input off, so it
never captures the walker's keys), and the load is narrowed to Idle and
widened on demand per animation, the same path a driver's upgrade takes.
Code: `src/app/features/dev-tools/lib/sprite-viewer/` (the model and the stage),
`src/app/features/dev-tools/ui/dialog/sprite-viewer-dialog/` (the dialog).
