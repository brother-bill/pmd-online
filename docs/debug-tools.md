# Developer tools: how to open them

Every developer tool is in one place, the **Dev tools hub**, behind one
flag and one gate (owner 2026-11-14: "combine dev/debug flags so its more
manageable"). A player never meets any of it.

## The flag and the gate

`?dev` is the flag. `?debug` is an alias that means exactly the same thing
(old bookmarks, docs and scripts keep working); both are read in one
function, `devFlag()` (`src/app/shared/lib/debug/debug-query.ts`).

The gate is one rule, `DebugToolsService.canUseDevTools()`
(`src/app/core/services/debug-tools/`):

> the flag is in the URL **AND** (this is a non-production build **OR** the
> player is a signed-in admin)

"Admin" is api-time's `admin:access` permission, read from
`GET /admin/rbac/me`, which is only asked in a production build opened with
the flag. A player with the flag and no admin role gets nothing: no hub, no
hotkeys, no switches, and no test-API chunk download.

Opening the flag turns **no** noisy tool on. Everything that changes how the
game plays or looks is a switch in the hub, off by default and remembered in
this browser (`localStorage` key `pmd.devTools.toggles.v1`; a browser that
refuses storage keeps the choice for the session). A stored switch is read
as off whenever the gate is shut.

## Opening the hub

**Locally** (from `apps/pmd-online/`, `ng serve --port 4201`): open
`http://localhost:4201/?dev`, then any of:

- press **F3** anywhere;
- the main menu's **Dev tools** button, top right (a pad presses
  **Select** on the main menu);
- **Settings → Developer → Dev tools** (the square's Tab menu or the main
  menu's Settings), which is the way in with a pad or a touch screen
  anywhere in the game.

**In production:** sign in with an admin account, add `?dev` to the address
(`https://pmd-online.com/?dev`), and open the hub the same three ways.

Inside the hub the d-pad or the arrow keys walk the controls, A / Enter /
Space press one, and B / Escape / F3 close it. While it is up the walker and
the town menus underneath stay still.

## Every tool

| Tool | Where | Hotkey |
|---|---|---|
| The hub itself | F3, main menu corner, Settings → Developer | F3 (pad: Select on the main menu) |
| Story browser (play, jump to any point, edit flags, coverage) | Dev tools → Story | — |
| Reset story (everything / Act 1), reset missions | Dev tools → Story | — |
| Map browser (preview any town, camp, interior, story stage, arena) | Dev tools → Maps | — |
| Zone browser (dev and e2e builds only) | Dev tools → Maps | — |
| Collider markers: district outlines, placeholders, click logger (switch; applies on the next map entry) | Dev tools → Maps | — |
| Sprite viewer | Dev tools → Pokémon | — |
| Species picker (prototype leader swap; on a floor) | Dev tools → Pokémon | — |
| Dungeon progression reset, mark next / every dungeon cleared, max rank | Dev tools → Progress and economy | — |
| Team levels (reset to 5, +10, Lv 50), rest the team, +1,000 / +100,000 Poké | Dev tools → Progress and economy | — |
| Plot, every home deed, furniture, swatches | Dev tools → Home and garden | — |
| Garden kit, starter garden, advance a day, sleep a night, live garden controls | Dev tools → Home and garden | — |
| Next floor / boss floor (buttons; on a floor) | Dev tools → Dungeon | N / G, while the Floor-skip keys switch is on |
| Dungeon generator (button; on a floor) | Dev tools → Dungeon | Esc on a floor, while the Generator on Esc switch is on |
| Tile grid and hovered tile's coordinates (switch) | Dev tools → Dungeon | `` ` `` flips the switch |
| Offset points overlay (switch) | Dev tools → Dungeon | O flips the switch |
| Damage trace (switch) | Dev tools → Dungeon | — |
| Time of day (pin the town's light to an hour) | Dev tools → Time and previews | — |
| Open Slot 2 now (second save slot) | Dev tools → Time and previews | — |
| Netcode log (switch; `window.__mpDebug` in the console overrides it) | Dev tools → Network and assets | — |
| Sprite load meter (read-out; on at boot in a dev build or with the flag) | Dev tools → Network and assets | — |
| Asset base and the `?assets=<url>` staging override (stated at the top while one is in force) | Dev tools → Network and assets | — |
| Asset map, asset gallery, render graph (to the console and clipboard) | Dev tools → Network and assets | — |
| Reload, wipe save | Dev tools → Session | — |
| `?square-v5-base=<url>` (a local square v5 export) | URL, behind the gate | — |
| Colosseum preview (Marowak's Colosseum before it opens to players) | open behind the gate | — |

The hotkeys only listen with the flag in the URL, and each only acts while
its switch is on and the gate is open. Every hotkey's action is also a
button, so a pad or a touch screen reaches all of them.

## What is not behind the flag

`__pmdTestApi` and the e2e hooks are opened by a separate switch,
`isDevMode() || environment.debugHooks` (a dev build, or the e2e build),
which needs no flag; in production the test API loads only behind the gate.
The asset gallery panel also renders under that switch, because the e2e
suite opens it through `__pmdTestApi.gallery`. The hub's dev zoom keys, the
Phaser arcade debug bodies and the texture-sweep log stay `isDevMode()`
only.

## What changed on 2026-11-14

- `?dev` and `?debug` are one flag, and `canUseDebugTools`,
  `canUseDevSettings` and `canUseSpriteViewer` are one method,
  `canUseDevTools`. The sprite viewer no longer opens in a dev build without
  the flag; it follows the gate like everything else. So does F3, which a
  dev or e2e build used to open with no flag.
- Settings → Developer is one button into the hub. Its rows (time of day,
  map browser, story browser, sprite viewer, save slot) are in the hub.
- The tile grid, offset points, floor skips, the generator on Esc, collider
  markers, the netcode log and the damage trace were on whenever their
  flag (or, for the outlines, the click logger and the damage trace, a dev
  build) was; each is now a switch, off by default.
- Deleted as duplicates or dead: the species picker's O hotkey (O also
  flipped the offset overlay, so one press did both; the picker is a hub
  button), the damage trace's F3 binding (F3 also opened the debug menu),
  the store's `damageTraceEnabled` flag that only F3 set, the
  netcode log's own `?debug` URL test, the Settings rows that the hub now
  holds, and the map browser's note about a "Square v3 preview" row that
  no longer exists. The tile grid also stopped adding one more pointer
  listener every time it was switched on.

## Sprite viewer

Pick any species and play any of its animations, drawn by the game's own
sprite code (`PokemonSpriteManager` and `PMDAnimationDriver`, the same pair
every scene uses), so a bug in either shows up here too.

**Open it:** Dev tools → Pokémon → **Sprite viewer (any species)** (see
"Opening the hub" above).

**What it does:**

- **Species:** search by name (`pikachu`, `mr mime`) or dex number (`25`,
  `#025`), page through the results, or step one dex number with ◀ / ▶.
  The list is every species the game names (`allPokemonList`, 0000 to 1025).
  A species the last CDN audit found no sprite folder for is marked and stays
  pickable, so its 404 can be seen.
- **Variants:** every coat and form the species' manifest has (base, shiny,
  female, mega, forms such as Libre).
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
  shown (the O swap's own event) and closes the viewer, so walking and
  attacking can be tried. Outside a dungeon the button is off and says why.

The viewer is its own small Phaser game inside the dialog (input off, so it
never captures the walker's keys), and the load is narrowed to Idle and
widened on demand per animation, the same path a driver's upgrade takes.
Code: `src/app/shared/lib/debug/sprite-viewer/` (the model and the stage),
`src/app/shared/components/dialog/sprite-viewer-dialog/` (the dialog).
