# Darkness floors — which of the 104 to darken (2026-09-21)

Doc 30 §1.3 lists "darkness / visibility radius" as **missing**, and §5 parks
it with the owner. The mechanic is now **built and switched OFF**: every one
of the 104 registry rows ships without a `darkness` field, and
`visible-tiles.spec.ts` has a guard that fails if one appears by accident.
This file is the proposal for turning them on.

## What a row looks like

Wrap the row in `darkened(…)`. It takes either a level for the whole dungeon
or per-floor bands (first matching band wins; a floor in no band is lit):

```ts
// Whole dungeon:
darkened(def(70, 'Murky Cave', 'MurkyCave', 'Guzzlord', 799, ['cave', 'poison']), 'dark'),

// Deep end only — the EoS shape, and the one this proposal uses:
darkened(def(70, …), [{ floors: [48, 70], level: 'dark' }]),

// A gloomy run-up into a black bottom:
darkened(def(70, …), [
    { floors: [60, 70], level: 'dark' },
    { floors: [48, 59], level: 'dim' },
]),
```

Levels: `dim` = 4-tile hall sight, `dark` = EoS's canon 2. A room you are
standing in is lit whole at either level, and a Luminous Orb lifts both for
the rest of the floor. All three numbers are in `balance.config.ts`
(`darknessSightTiles`, `darknessEdgeTiles`, `darknessAlpha`).

## See it before deciding

Darkness needs no registry edit to look at. With `?debug`:

```js
__pmdTestApi.setFloorDarkness('dark');   // or 'dim' / 'none'
__pmdTestApi.visibility();               // { darkness, lit, masked, radius, room, visibleTiles }
```

The scene polls that signal, so the mask appears (or comes down) on the next
frame, on the floor you are already standing on. Targeting follows at once;
the minimap's memory follows from the next step, because what is already
remembered stays remembered.

## The proposal — dex-order bands

Three principles, in this order:

1. **Nothing in the first tier.** Dungeons 1–12 are where a player learns to
   read a floor. A 2-tile radius there teaches "I am lost", not "this dungeon
   is dangerous".
2. **Theme first, tier second.** Darkness belongs to `cave`, `spooky` and
   `ruin`. A meadow at dungeon 92 has no business being dark, and a cave at
   22 has every business.
3. **Deep floors only, and never the whole dungeon.** EoS darkens the bottom
   of a dungeon, so the run-up teaches the floor plan and the last stretch
   takes it away. Every band below is the last third of the dungeon's floors,
   and `floorsForDungeon(index)` is what those numbers come from.

| # | Dungeon | Themes | Floors | Proposed band |
| --- | --- | --- | --- | --- |
| 22 | Meteor Cave | space, cave | 25 | 18–25 `dim` |
| 29 | Concealed Ruins | ruin, spooky | 30 | 21–30 `dim` |
| 30 | World Abyss | spooky, cave | 30 | 21–30 `dark` |
| 31 | The Nightmare | spooky, space | 35 | 24–35 `dark` |
| 34 | Dark Crater | fire, spooky | 35 | 24–35 `dim` |
| 37 | Final Maze | cave, ruin | 40 | 28–40 `dark` |
| 49 | Darknight Relic | ruin, spooky | 50 | 35–50 `dark` |
| 51 | Dark Wasteland | spooky, desert | 55 | 38–55 `dim` |
| 52 | Southern Cavern | cave | 55 | 38–55 `dim` |
| 54 | Deep Sealed Ruin | ruin, spooky | 55 | 38–55 `dark` |
| 63 | Moonlit Courtyard | ruin, space | 65 | 45–65 `dim` |
| 70 | Murky Cave | cave, poison | 70 | 48–70 `dark` |
| 71 | Dark Hill | spooky | 75 | 50–75 `dark` |
| 73 | Murky Forest | forest, spooky | 75 | 50–75 `dim` |
| 74 | Chasm Cave | cave, poison | 75 | 50–75 `dim` |
| 75 | Chasm Cave Depths | cave, poison | 75 | 50–75 `dark` |
| 77 | Dark Hill Summit | spooky | 80 | 55–80 `dark` |
| 82 | Howling Forest Depths | forest, spooky | 85 | 58–85 `dim` |
| 88 | Southern Cavern Pit | cave | 90 | 60–90 `dark` |
| 90 | Dusk Forest | spooky, forest | 90 | 60–90 `dim` |
| 93 | Deep Dusk Forest | spooky, forest | 95 | 64–95 `dark` |
| 104 | Silent Chasm | spooky, poison | 100 | 67–100 `dark` |

That is 22 of 104 — a fifth, weighted to the back half, and no two
consecutive unlocks are both `dark` except the Chasm Cave pair (74/75), where
the depths being darker than the cave above them is the point.

### Deliberately NOT proposed

- **Deep Dark Crater (8)** and **Dark Crater (34)**, despite the names: 8 is
  inside the learning tier, and 34 is on the list at `dim` only because it is
  a fire dungeon — a lava floor you cannot see is a lava floor you step into.
- **Aegis Cave (13–15)**, **Wish Cave (21)**, **Crystal** anything: puzzle
  and showpiece tilesets. Darkness hides the art.
- **Every boss arena, dojo mat and secret room**, at any setting — the scene
  forces `none` on all three. A fight whose opponent is off-screen is a
  different fight, and a one-room floor has nothing for a radius to do.

## Questions for the owner

Every call this work made without you. Each one is a default picked from
canon Explorers of Sky (or, where EoS has nothing to say, from the design
doc), and each one is one line to change.

**Numbers** — all in `balance.config.ts`:

1. **`dim` = 4 tiles.** EoS really has one darkness setting, not two; `dark`
   is its 2. `dim` is invented here so a dungeon can be gloomy without being
   blind, and 4 is a guess that reads well. Delete the level if you do not
   want it — nothing else depends on there being two.
2. **`darknessAlpha` = 0.92, not 1.** A floor you cannot see AT ALL is a
   floor nobody can screenshot a bug on, and PMD's own darkness leaves the
   ground faintly legible. Raising it only ever helps the HUD's contrast.
3. **`darknessEdgeTiles` = 1.** The fade past the sight radius. It has a
   floor, not just a taste: the tiles you may act on are the chebyshev BOX
   and the lit core is a CIRCLE, so the fade must cover the box's diagonal
   corner or a corner tile would be targetable while drawn black.

**Behaviour:**

4. **The Wonder Orb lights a floor too.** It shares the `reveal-map` effect
   with the Luminous Orb in the registry, so it inherits the lamp. Split the
   effect in two if the Wonder Orb should only hand you the map.
5. **`reveal-map` now reveals WALLS.** This is a change on EVERY floor, not
   just dark ones: the glass minimap draws explored walls and nothing else,
   so the old "walkable tiles only" filter revealed a floor onto a map that
   then drew none of it. Both orbs now actually draw a map.
6. **A red enemy dot still shows on the minimap in a corridor you remember
   but cannot currently see.** The minimap's rule is "walked-to ground shows
   what is on it" and darkness did not change it. Gating live foes on
   current visibility instead is a small change in one predicate — say so
   and it is done.
7. **Map Surveyor and Stair Sensor (doc 16 IQ) are unaffected.** They hand
   you the map, not the light: a Map Surveyor on a dark floor knows the
   layout and still cannot see two tiles ahead.
8. **Boss arenas, dojo mats and secret rooms are forced lit**, whatever the
   registry says.
9. **The mask repaints on the tile you stand on, not on the pixel.** It does
   not slide during a step tween. At radius 2 the lit core is wide enough
   that the walker never reaches its edge mid-step, and this is what keeps
   the cost at one render-texture pass per STEP on a phone.
10. **Enemies are not affected and allies have no sight of their own** —
    both EoS, both as the ticket specified. Party visibility is computed
    once, from the leader.
11. **Nothing replicates.** Each client masks its own view from its own
    leader; darkness never goes on the wire.
