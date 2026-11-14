# Developer tools: how to open them

How to reach the game's developer tools on a local run. The gates are
`DebugToolsService` (`src/app/core/services/debug-tools/`); a player never
meets any of them.

## The two flags

| Flag | Opens | Production build |
|---|---|---|
| `?debug` | The dungeon hotkeys (ESC generator, N/G floor skips, O species swap, the O offset overlay), the F3 menu, district collider markers | Only for a signed-in admin |
| `?dev` | Settings → Developer (time of day, map browser, story browser, save slots, sprite viewer) | Only for a signed-in admin |

A dev build (`ng serve`) and the e2e build open the F3 menu with no flag at
all. `?debug` is still needed there for the dungeon hotkeys, and `?dev` for
the Developer section of Settings. Both flags can be given at once:
`http://localhost:4201/?debug&dev`.

## Sprite viewer

Pick any species and play any of its animations, drawn by the game's own
sprite code (`PokemonSpriteManager` and `PMDAnimationDriver`, the same pair
every scene uses), so a bug in either shows up here too.

**Open it** (from `apps/pmd-online/`, `ng serve --port 4201`):

- **F3 menu:** open `http://localhost:4201/`, press **F3** anywhere, then
  **Sprite viewer (any species)** under Assets.
- **Settings:** open `http://localhost:4201/?dev`, open Settings (the hub
  menu's Settings, or the main menu's), scroll to **Developer** and press
  **Open** beside **Sprite viewer**. This is the way in with a pad or a touch
  screen, which have no F3.
- **Production:** sign in with an admin account and add `?debug` (then F3)
  or `?dev` (then Settings).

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

**For whoever merges the flags into one Dev tools hub:** the viewer has one
gate, `DebugToolsService.canUseSpriteViewer()` (`spriteViewerAllowed`), and
one entry, `SpriteViewerEntryComponent` with its `SPRITE_VIEWER_TOOL`
descriptor (`sprite-viewer-dialog/sprite-viewer-entry.component.ts`). The F3
menu and Settings both just mount `<app-sprite-viewer-entry>`; a hub lists it
the same way and changes the gate in that one function.
