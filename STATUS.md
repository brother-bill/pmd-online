# PMD-Online — Project Status

Multiplayer Pokemon Mystery Dungeon game built with Angular 21 + Phaser 3.

---

## Architecture

| Layer | Tech | Purpose |
|-------|------|---------|
| UI / HUD | Angular 21 (signals, OnPush) | Overlays, menus, status panels |
| Game Engine | Phaser 3 | Sprites, animation, particles, camera |
| Pokemon Data | @pkmn/dex + @pkmn/data | Species, moves, types, abilities |
| Damage Calc | @smogon/calc/adaptable | Mainline damage engine, PMD-adjusted |
| State | NgRx Signal Store | Turn state, inventory, explored tiles |
| Dungeon Gen | PIGO-based generator | Floor layout, spawn placement |

**Key directories:**
- `src/app/core/scenes/dungeon/` — Phaser scene orchestration
- `src/app/shared/lib/dungeon/turn-system/` — Turn engine, combat, enemy AI
- `src/app/shared/lib/dungeon/dungeon-player/` — Sprite manager, animation driver
- `src/app/shared/lib/pokemon-data/` — PMD damage, moves, type effectiveness
- `src/app/shared/components/overlays/dungeon-hud-overlay/` — HUD, minimap, messages, menus

---

## What Works

### Turn System
- Full phase loop: Player → Ally → Enemy → World
- Turn counter, phase tracking via DungeonTurnStore
- Simultaneous movement (player + enemies animate in parallel)
- Run mode (hold B for 4x speed)

### Movement & Collision
- 8-directional grid movement (WASD / arrow keys)
- Body blocking — player can't walk through enemies, enemies can't share tiles
- Claimed-position system prevents two enemies targeting the same tile
- Smooth tweened movement with walk animation

### Combat
- @smogon/calc damage with PMD adjustments (1.4x super / 0.7x resist / 0.5x immune)
- PMD stat stages (0–20, neutral=10) converted to mainline boosts for calc
- Accuracy formula with PMD stage multipliers
- 12% crit rate, STAB detection
- Multi-target moves via RangeResolver (front-1, front-2, front-10-piercing, around-1/2, room, floor, self)
- PP tracking per move with Struggle fallback at 0 PP
- Combat messages show Pokemon levels (e.g. "Lv5 Bulbasaur used Tackle on Lv3 Charmander!")
- Type effectiveness and crit messages
- Defeat → faint animation → entity removal

### Particles
- 665 particle effects loaded from manifest
- Particle key resolution (Tackle → Tackle.None / Tackle.Dir8)
- Emitted during combat: melee particles at target, projectile particles travel attacker→target
- Modes: once, for (duration), to (trajectory), loop

### Animation System
- 950 Pokemon sprites with per-frame durations from AnimData.xml
- 8-directional animations with fallback direction resolution
- Dedicated Idle animation (falls back to Walk if Idle missing)
- Walk, Attack, Strike, Swing, Shoot, Charge, Sleep, Hurt, and more
- RushFrame / HitFrame / ReturnFrame markers for attack sequencing
- Variant support (shiny, mega, etc.)

### Enemy AI (PMD-faithful)
- Room/corridor detection (4+ adjacent walkable = room)
- Sight range: 2 tiles in corridors, 8 tiles in rooms
- Target memory: tracks player position for 4 turns after losing sight
- Diagonal-first pursuit toward target
- Corridor-following wander behavior
- A* pathfinding (8-dir, PMD corner-cutting rules, 200-node cap)
- Smart move selection (base power × type effectiveness scoring, PP-aware)
- Ranged attack awareness (checks non-melee moves before closing distance)
- Initial spawn: max 8 per floor; reinforcements every 36 turns up to 12 total
- Enemy levels: 2–6

### Dungeon Generation
- PIGO-based sync generation with configurable floor properties
- Layout, density settings (items, traps, enemies)
- Tile flags: walls, stairs, items, traps, monsters
- Player spawn + stair placement
- Floor advancement: step on stairs → message → cleanup → rebuild

### Items & Inventory
- Auto-pickup on tile step
- Inventory stored in DungeonTurnStore
- Usable items: Oran Berry (+100 HP), Sitrus Berry (+200 HP), Apple (+50 belly)
- Elixir / Max Elixir (restore PP)
- Throwable: Blast Seed (40 damage), Sleep Seed
- Ground menu (Tab key): Moves, Items, Throw, Wait tabs
- Keyboard navigation: arrows, Enter, Backspace/Escape

### Belly / Hunger
- Depletes 1 per 3 turns in world phase
- At 0 belly: 1 HP drain per turn + "You're starving!" message
- Warnings at belly 20 and 10
- Apple restores belly

### Traps (5 types)
- Hidden until stepped on, then revealed with sprite
- Warp (teleport to random walkable tile)
- Spin (skip turn)
- Poison (1 HP/turn for 5 turns)
- Trip (drop random inventory item)
- Hunger (deplete 10 belly)

### Weather
- 5 types: Sunny, Rain, Sandstorm, Hail, Fog
- Tick-based duration
- Weather damage: 1 HP/turn to non-immune entities
- Immunity: Rock/Ground/Steel for sandstorm, Ice for hail
- Settable via weather moves (Sunny Day, Rain Dance, etc.)

### HUD / UI
- Status panel: floor number, species name, HP bar, belly bar, weather, status badges
- Message log: typewriter effect, skip with any key, auto-fade after 5s
- Minimap: 2px/tile canvas showing explored walls/floors/entities
- Ground menu: Tab-accessible with move/item/throw/wait tabs
- Result overlay: defeat/clear screen
- Pokemon selector (P key): browse sprites, preview all animations, switch variants

---

## What's Partially Done

### Status Effects
- Poison works (5 turns, 1 dmg/turn, tick system)
- Framework exists for more but none wired: paralysis, burn, sleep, freeze, confusion

### Move Effects
- Damage moves work fully
- No stat stage changes from moves (boost/lower)
- No secondary effect procs (e.g. 30% paralysis chance on Thunderbolt)
- No two-turn moves (Dig, Fly)
- No status/healing moves (only items heal)

### Player Move Selection
- Spacebar = first move in moveset
- Can select other moves from ground menu
- No move descriptions shown in menu

---

## What's Not Done Yet

### Phase 6: HUD & Angular Aria UI
- [ ] Angular Aria Retro theme integration
- [ ] HP bars above entities (Phaser graphics)
- [ ] Visual damage numbers floating above targets
- [ ] Critical hit flash/screen shake
- [ ] Move/item descriptions in menus
- [ ] Dungeon summary screens (floor transition, clear, fail)
- [ ] Hub world UI (team management, storage, bulletin board, shop)
- [ ] WCAG 2.1 AA accessibility (screen reader, colorblind modes)

### Phase 7: Progression & Persistence
- [ ] XP & leveling (base stats from @pkmn/data + PMD growth curves)
- [ ] Move learning at level thresholds
- [ ] Evolution at level thresholds
- [ ] RxDB save system (player data, team, inventory, dungeon progress)
- [ ] Auto-save between floors
- [ ] Hub world integration

### Phase 8: Multiplayer
- [ ] Session management (create/join, 2–4 player co-op)
- [ ] SSE relay sync (existing Redis pub/sub backend)
- [ ] Deterministic dungeon generation from shared seed
- [ ] Turn action serialization & conflict resolution
- [ ] Reconnection from last synced state
- [ ] Future: WebRTC P2P migration

### Remaining Dungeon Mechanics
- [ ] More trap types (sleep, explosion, sticky, seal, summon)
- [ ] Adjacent-tile traps (explosion radius)
- [ ] Trap reveal via ability/item (X-Ray Specs, Trapbust Orb)
- [ ] Kecleon shop (generation flag exists at 20%, not functional)
- [ ] Monster House (generation flag exists, no special behavior)
- [ ] Inventory bag slot limit
- [ ] Item throwing with projectile on grid
- [ ] Orb effects (room-wide), Seed effects (status), TMs (learn move)
- [ ] Reviver Seed auto-revive on KO
- [ ] Boss battles / special encounters

### Enemy AI Improvements
- [ ] Flee behavior at low HP
- [ ] Status move AI (when to buff/debuff)
- [ ] Path caching between turns
- [ ] Ally recruitment
- [ ] Enemy item drops on defeat
- [ ] Enemy leaders with boosted stats

### Audio
- [ ] Background music per dungeon
- [ ] Battle/move sound effects
- [ ] Ambient dungeon sounds
- (textSpeak sound exists for message log)

---

## Recent Session Work (Feb 2026)

### Combat Particles, Simultaneous Movement, Body Blocking (5-phase plan)
- **A**: Particle key resolution (short key → manifest key with suffix matching)
- **B**: PLAY_PARTICLE event coordinates (world position support)
- **C**: Emit particles during combat (melee at target, projectile attacker→target)
- **D**: Body blocking (player blocked by entities, enemy claimed positions)
- **E**: Simultaneous movement (player + enemies animate in parallel)

### Bug Fixes & Polish
- Fixed idle animation: uses dedicated "Idle" anim when available, Walk fallback with slowdown
- Fixed enemy idle stuttering: proper detection of idle-vs-walk state transition
- Fixed particles rendering 1 tile above target: origin corrected to (0.5, 0.5)
- Fixed traps rendering above Pokemon: sprite depth=10, shadow depth=9, traps at depth=0
- Fixed minimap: direct canvas sizing to prevent Angular signal clearing, explored walls in navy
- Fixed belly consumption rate: depletes every 3 turns instead of every turn
- Fixed message log: stopped working after 5 messages due to capped signal tracking
- Fixed menu accessibility: removed conditional rendering that destroyed Tab listener
- Fixed damage calculation: defender Pokemon was missing level (defaulted to 100)
- Fixed diagonal idle animation: animation existence check alongside frame check
- Added level info to combat messages
- Rewrote enemy AI with PMD-faithful room/corridor awareness and target memory
- Changed starter Pokemon from Test (0000) to Bulbasaur (0001)
