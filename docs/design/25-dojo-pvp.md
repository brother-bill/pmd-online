# 25 — The Marowak Dojo: solo mazes, and sparring with friends

_Provenance: **written by the owner** (PR #18, 2026-09-11). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09. One of the six feature documents under
[doc 19](19-town-features.md), whose §1 (the three rules), §5 (authority
buckets), §5.1 (why P2P results are cosmetic) and §7 (offline faces) bind
this document. Doc 10 §2.1's authority-bucket checklist binds every mechanic
below. Doc 19 milestones **T5a** (solo) and **T5b** (sparring)._

**The owner's ask:** "pokemon battling friends (dungeon style format, just do
a random boss room with maybe some randomized fairly traps/terrain in a room,
then have people just be able to take turns in dungeon turn based tile
movement system and battle in multiplayer, must be an option in hub world
somewhere, dojo?)"

**What this document decides, in one paragraph.** The dojo is a hub station
with two doors. The first — solo *mazes* against NPC teams drawn from the
doc 20 cast — is the RPG path: it hands out belts, tickets and prizes, it
works offline, and it never touches progression. The second — *sparring*
with party peers in a seeded, mirror-symmetric arena — reuses the shipped
floor-sync spine almost whole, adds a team map and two events, and pays out
exactly what the solo door pays, capped identically, because a P2P result is
a claim (doc 19 MP-1). There is no ranked mode and this document says so
rather than hinting at one.

---

> **2026-09-09 addendum — only registered Pokémon spar ([doc 28](28-guild-register.md)).**
> The owner decided that battles between players admit only *verified*
> (server-minted) Pokémon: starters, partners, raid prizes, market/parcel
> transfers. §4.3's `dojoStart` exchange carries each player's signed
> **attestation** (doc 28 §5); a seat whose Pokémon is not in its owner's
> attestation, or whose level/moves disagree with the attested mirror, is
> refused with Chansey's keyed line. Solo mazes take any Pokémon. Guests and
> offline players without a cached attestation get solo only.

## §1 Fiction: the Marowak Dojo

PMD canon has a dojo in every generation — Makuhita's in *Rescue Team*,
Marowak's in *Explorers*. The *Rescue Team* theme is already on the CDN
(`blue_rescue_team/1-24-makuhita-dojo`; `music-registry.ts` gets a
`DOJO_BGM` entry — **not present in `music-registry.ts` as of 2026-09-21**; the registry has `HUB_BGM`, `PLOT_BGM`, the eight camp-terrain themes and `THEME_BGM`/`DUNGEON_BGM_OVERRIDES`, but no dojo entry), so the dojo has its music before it has a door. The
master is **Marowak**: in the Silence premise, the dojo is a place the town
forgot it had — the mats are still there, the students' names are on the
wall, and half of them render ▯▯▯.

**Cast row** (doc 20 §4's contract: disposition, want, grudge, register):

| NPC | Station | Disposition | Wants | Dislikes | Register |
|---|---|---|---|---|---|
| **Marowak** — dojo master | `dojo` | Terse, exacting, secretly sentimental | His old students' names back. They are on the wall. Six of them are ▯▯▯. He stands in front of the wall so visitors do not read it. | **Munchlax**, who once called sparring "a game" and has never been corrected to Marowak's satisfaction | "Again." · "…That was better. Don't say anything. Again." · *(of Munchlax)* "He plays *games*. On my mats. He calls it *training* when I'm listening and a *game* when I'm not. I am always listening." |

Marowak obeys doc 20 §3's four appended rules by construction: the want is
five words, the grudge is petty and reciprocal (Munchlax, doc 20 §4.1, "loves
everyone — that is the joke", which makes Marowak's grudge one-sided and
funnier), and his one aphorism — about names being the only thing a student
leaves on a wall — is budgeted for the `square.dojo` scene and nowhere else.

**Unlock** (doc 19 §3.1, row 5; all local, OFF-1):

```ts
// shared/config/town/town-features.ts
{ id: 'dojo', station: 'dojo', keeper: 'marowak', beat: 'square.dojo',
  keyBase: 'story.square.dojo',
  unlock: { kind: 'all', of: [
    { kind: 'beat', beat: 'act1.lugia' },        // Act 1 complete
    { kind: 'beat', beat: 'square.dojo-maze-1' }, // Marowak's own maze cleared
  ] },
  slowPath: { kind: 'rank', tier: 3 } }
```

The staging: once `act1.lugia` is set, Marowak appears as a doc 20 §8
**regular** in the daily-visitor rotation, standing where the dojo's boarded
door is, and offers one bout on the spot ("You. Again — no. *First.*"). Win it
(`square.dojo-maze-1`) and he stays: the boards come off, the station opens,
the board posts the notice. Silver rank opens it without the bout, per the
chore-lock rule in doc 21 §4.1. **The story team may re-anchor the row by
editing `unlock` alone.**

**The grandmaster tier.** Doc 13 §6's Kubfu/Urshifu arc (dungeons 84–85,
"the master's scroll of secrets is a grocery list") is not the dojo's unlock;
it is its top belt. Clearing that thread sets `square.dojo-grandmaster`,
which opens the last rulesets (§4.2: mega, terrain+traps, 8-player free-for-
all) and Kubfu as a maze opponent. The arc keeps its comedy; the dojo gains
an endgame.

---

## §2 Solo mazes — the RPG path (T5a)

A **maze** is one arena bout against an NPC team, under a ruleset, for a
reward. It is the offline face of the whole feature (doc 19 §7) and the
*only* path that grants anything durable. The word is PMD's; the shape is a
ladder.

### 2.1 The ladder

Opponents are the doc 20 cast, because the cast already has sprites, lines
and grudges. Data lives in `shared/config/dojo/dojo.config.ts`:

```ts
export interface DojoTeamMember {
  species: string;           // registry name, sprite-coverage-checked
  level: number;             // ABSOLUTE — never scaled from the player
  moves: readonly string[];  // 1–4, getPMDMove-resolvable
  heldItem?: string;
  shiny?: boolean;
}
export interface DojoMazeDef {
  id: string;                        // 'bidoof-gang', 'alakazam' …
  keyBase: string;                   // story.dojo.maze.<id>.{intro,win,lose}
  belt: number;                      // 0..6 — which belt this maze belongs to
  unlock: Gate;                      // local; usually { kind: 'beat', beat: 'square.dojo-belt-N' }
  ruleset: string;                   // DojoRuleset id (§4.2)
  team: readonly DojoTeamMember[];
  arenaSeed?: number;                // NOT BUILT (2026-09-21): the shipped
                                     // DojoBout has no arenaSeed; the arena
                                     // seed is passed to buildDojoArena() by
                                     // the caller instead
  firstClearItem?: string;
  /** Freed-Keeper cameo bouts: only listed when the Keeper's dungeon is cleared. */
  requiresCleared?: string;          // NOT BUILT: the shipped DojoBout gates
                                     // on `requiresBelt` only
}
```

| Belt | Maze | Opponents | Ruleset | Note |
|---|---|---|---|---|
| 0 | `marowak-first` | Marowak (L12) | `basics` | the visitor bout; fixed seed |
| 1 | `bidoof-gang` | Bidoof ×4 (L8) | `basics` | the Act 1 callback; they announce a plan mid-fight |
| 1 | `magnemite-patrol` | Magnemite ×3 (L14) | `basics` | "BZZT. Inspection." |
| 2 | `kecleon-dispute` | Kecleon (green, L20), Kecleon (purple, L20) | `no-items` | they spend the intro arguing about berry prices; whoever the player KOs first, the other one wins the argument in the outro |
| 2 | `team-rascal` | Sableye, Croagunk, Zangoose (L22) | `no-items` | Bimble's plan is bad; Doss executes it perfectly |
| 3 | `alakazam` | Alakazam, Charizard, Tyranitar (L35) | `traps` | the celebrity team; Charizard complains about the mats |
| 3 | `magnemite-inspection` | Magneton ×2, Magnezone (L32) | `terrain` | water pools; Magnezone floats |
| 4 | `marowak` | Marowak (L45) | `hazards` | "Again." |
| 5 | `keeper-<id>` ×N | any freed Keeper, alone, at its arena level | `hazards` | cameo bouts (doc 20 §8): "they behave completely differently outside their arena" |
| 6 | `kubfu` | Kubfu (L70) → Urshifu on a second bout | `grandmaster` | after `square.dojo-grandmaster` |

Belts are beats (`square.dojo-belt-1` … `-6`), set when every maze of the
belt below is won. Belts are `Gate`s that open rulesets in §4.2, so the
ladder is legible on the Charter page (doc 19 §2.1) with no extra UI.

**Levels are absolute, not scaled.** The maze is a ladder the player climbs
by getting stronger, the way a dojo is. A level-5 team loses to the Kecleon
brothers and should. Level *sync* (§5.1) exists for sparring, where two real
players are the variable; against authored teams it would erase the ladder.

### 2.2 The reward table

Everything a maze pays goes through one function so the cap is one number:

| Reward | Source | Key (balance.config) | Cap |
|---|---|---|---|
| Dojo tickets | any win; a loss or draw pays less (§5.3) | `dojoTicketsPerWin: 3` (first clear ×2) — shipped as 2, no first-clear multiplier; `dojoTicketsPerLoss: 1` | `dojoTicketCapPerDay: 12` per day key, **shared with sparring** (§4.6) |
| Belt | all mazes of a belt won | — (beat) | once |
| First-clear item | `firstClearItem` | — | once per maze |
| Prize wall | tickets → cosmetics: the Dojo Headband (a wardrobe hat, 24) and the Training Dummy (`dojo_dummy`, 12), an existing craftable piece (its recipe is off where the old furniture is converted, as in production). Titles were planned here and dropped by the owner | `DOJO_PRIZES` in `dojo.config.ts` | once per prize |

**Buying (2026-12-27).** `DojoPrizeService` (`features/town/services/`) pays
in one town-records write (`claimDojoPrize`), then delivers: furniture through
`ItemGrantService` under a fixed grant id, the headband through
`WardrobeOwnershipService`. An owned, unknown or too expensive prize is refused
and nothing is charged. A purchase never changes the day's earn count. What was
paid for is `PmdDojoRecord.prizes`, and `reconcile()` delivers it again if a
tab closed in between. In a home of the art packs the dummy arrives as
`nature/adventure-training-dummy` (`FURNITURE_SWAPS`).

Tickets and records live in `pmdTownRecords.dojo` (doc 19 §8):
`{ tickets, ticketsEarnedDayKey, ticketsEarnedToday, mazesWon: Record<id, {count, best: turns}>, sparring: {wins, losses, draws} }`.
The day key comes from `DailyCycleService`
(`core/services/daily-cycle/daily-cycle.service.ts`, shipped — doc 21 M-F, client
half) and from `localDayKey()` otherwise. **Names corrected 2026-09-21:** the
class is `DailyCycleService`, not `DayCycleService`, and the pure function is
`localDayKey` / `utcDayKey` in `libs/pmd-shared/pmd-contracts/src/day-key.ts`, not
`todayUtcKey`. A ticket CAP is paced per player, so it stamps `localDayKey` —
either way local, either way identical offline.

### 2.3 The dojo is a mode, and the mode never writes progression

The Pit already proves the rule this section needs (`dungeon.scene.ts:1557`:
"recruitment off — a recruit would write the REAL roster from inside a mode
that must never touch pokemon progression"). The dojo is stricter than the
Pit, because the Pit still awards XP and the dojo awards none:

| State | In a maze / spar |
|---|---|
| XP, level-ups, move learning | **off** — `CombatResolver`'s XP-per-damage path (`combat-resolver.ts:871`) is gated on `!run.isDojo()` |
| Wild / boss recruits | off (same hook as the Pit, `dungeon.scene.ts:1559`) |
| Belly | frozen at max; no hunger tick |
| Bag | not carried. `items: 'none'` rulesets give nothing; `items: 'kit'` rulesets give a fixed dojo kit that is discarded on exit and never enters `pmdBag`. **Decided and built (owner's call, 2026-09-28):** `DOJO_KIT` is 2 Oran Berries + 1 Reviver Seed (`dojo.config.ts:106`); a spar whose lobby chose `kit` (`spar-lobby.component.ts:427`) gets it from `DungeonRunService.dojoArenaRules()` (`dungeon-run.service.ts:394`), and `stockDojoBag` (`carry-bag.ts:71`, called at `dungeon.scene.ts:2484`) puts it in each fighter's RUN inventory at bout start — made from nothing, the home bag only ever read. Every solo maze ruleset keeps `kit: []`. `dojo-kit.spec.ts` pins the contents, `kit`-only, gone after the bout and absent from `pmdBag`; `dojo-writes-nothing.spec.ts` audits that `stockDojoBag` and the spar exits have no bag write |
| Held items | per ruleset (§4.2); the roster entry is read, never written |
| HP / PP / statuses / stat stages | restored to entry values on exit — the bout runs on a *copy* of the party's `EntityStats` |
| Money | nothing dropped, nothing lost |
| Run state | never written to `pmdRunState`; a dojo bout cannot be parked or resumed, and a reload lands you in the hub |
| Story beats | only the `square.dojo-*` beats, written in the **hub** on return, never inside the scene |

**How the scene knows.** `DungeonRunService` gains a third sentinel beside
`PIT_ID` (`pit-config.ts:16`) and `RAID_ID` (`raid-config.ts:38`):
`DOJO_ID = 'the-dojo'`, an `_dojoBout = signal<DojoBoutSpec | null>(null)`,
`isDojo = computed(() => this._dojoBout() !== null)`, and
`startDojoBout(spec)`, which clears `_pitFloor` and `_raidWeekKey` exactly as
`startPitRun` (`dungeon-run.service.ts:111`) clears its siblings.
`DojoBoutSpec = { mazeId?, ruleset, seed, teams, playerCount }` is the same
object the sparring opener broadcasts (§4.3), so solo and sparring enter
`dungeon.scene` through one door.

The bout is **launched from the dojo station dialog**, not through
`dungeon-select`. The Pit and raid go through the gate because they *are*
expeditions; a bout is not, and adding a third sentinel row to the gate would
put the dojo in two places on the Charter page. `HubWorldScene` gets a
`launchDojoBout(spec)` beside `launchPit`/`launchRaid` (`hub-world.scene.ts`
~L1780) and `changeScene()` carries it; `dungeon.scene` reads `run.isDojo()`
at the same sites that read `isPit()` — the eleven listed by
`grep -n isPit dungeon.scene.ts` — and `initTurnSystem` builds the arena
(§3) instead of calling the generator, on the `enterBossFloor` pattern
(`dungeon.scene.ts:4351`: `buildBossArena` → `SimpleDungeonRenderer` →
`renderTiles` → `processGenerationResult` → `resolveMpSpawn` →
`initTurnSystem`).

**Tileset.** Every bout uses one atlas — `DOJO_TILESET = 'MtSteel'` unless
an asset ticket delivers mats; the wall/floor variant sets exist for all 104
(doc 22 §4's free wallpaper observation applies here too). A maze's
`arenaSeed` may name a tileset for flavor (Alakazam on `TinyWoods`).

---

## §3 The arena builder

`buildBossArena` (`boss-arena-builder.ts:24`) is pure, seedless and
golden-tested: a 21×17 grid with 4/3 margins → a 13×11 room, walls outside,
no stairs, items or traps. The dojo builder is its sibling, and the one rule
that makes it fair is **mirror symmetry**: whatever one team stands in, the
other team stands in reflected. Randomness decides *what* the terrain is;
symmetry decides that nobody drew the short straw.

```ts
// features/dungeon/lib/dojo/dojo-arena-builder.ts
export interface DojoArena {
  tiles: Tile[][];
  /** One spawn ring seed per team, on opposite edges. */
  teamSpawns: readonly GridPosition[];
  /** Tiles carrying f_trap; identity is resolved by the shared trap salt. */
  trapTiles: readonly GridPosition[];
  /** Diagnostics for goldens: how many layouts were rejected before this one. */
  attempts: number;
}
export function buildDojoArena(seed: number, playerCount: number, ruleset: DojoRuleset): DojoArena;
```

### 3.1 Size by head-count

| Players | Grid | Room | Mirror axis |
|---|---|---|---|
| 1v1 / 2 | 21 × 17 | 13 × 11 (the boss arena, unchanged) | vertical, x = 10 |
| 3–4 | 25 × 19 | 17 × 13 | vertical |
| 5–8 | 29 × 21 | 21 × 15 | vertical **and** horizontal (four quadrants for FFA) |

Rooms are odd-width so the axis is a tile column, and that column is always
floor — the "center line" where fights actually happen. `DOJO_ARENA_SIZES`
in `dojo.config.ts` holds the table.

### 3.2 Fair randomness

All rolls come from one seeded stream: `rng = createRng(floorSeedFrom(seed,
0xd0j0))` (`rng.ts:45` — the same derivation the generator uses for retries,
so every client reaches the same layout from the same broadcast seed; doc 10
bucket 1). Each pass draws from `chance()/randInt()/pick()` exactly once per
decision, and every decision is made on the *left half* and reflected:

1. **Pillars** — `randInt(0, DOJO_PILLARS_MAX[size])` 1×1 or 2×1 wall blocks
   (`TERRAIN_WALL`, not `f_impassable_wall`, so they render as rock, not
   void), never adjacent to a spawn cell, never on the axis.
2. **Pools** (`hazards: 'terrain' | 'both'`) — `randInt(0, DOJO_POOLS_MAX)`
   blobs of `TERRAIN_SECONDARY` grown by a 2–5 step random walk. The scene
   already derives the pool *kind* from theme tags (`dungeon.scene.ts:1435`,
   fire → lava); the dojo forces `water` unless the maze's tileset is a
   fire theme. `terrain-traversal.ts:30` decides who may enter — Water,
   Flying, Levitate, Ghost — which is the whole point: a Magnezone maze on
   water is a puzzle. Note that dungeons never generate water today
   (`f_secondary_terrain_generation: false`, `dungeon-generator.ts:133`);
   the builder writes `terrain_type` directly, so it is unaffected and is
   the first place players will *see* secondary terrain.
3. **Traps** (`hazards: 'traps' | 'both'`) — `randInt(2, DOJO_TRAPS_MAX)`
   floor tiles get `spawn_or_visibility_flags.f_trap = true`, reflected.
   Identity is **not** chosen here: `DungeonStateManager.setTrapSalt(seed)`
   (`dungeon-state.ts:215`) is called with the match seed and the type is
   `TRAP_TYPES[hash(salt, x, y) % 5]` on reveal (`:228–233`), the same
   mechanism that made trap identities agree across clients in July.
   Mirrored tiles hash differently, so a Warp trap on the left may face a
   Spin trap on the right — *positions* are fair, identities are a
   surprise, and both are identical on every screen. The dojo restricts
   the pool to `Warp | Spin | Trip` (`DOJO_TRAP_POOL`): Poison and Hunger
   are attrition, and attrition in a 30-turn bout is dead weight. Since
   `TRAP_TYPES` is a local list at `:228`, the dojo passes its pool in
   through a second `setTrapSalt(salt, pool?)` argument — a two-line change.
4. **Nothing else.** No stairs, no items, no money, no monster house, no
   Kecleon carpet, no hidden anything.

### 3.3 Spawns

Teams spawn on opposite edges: team 0's ring seed is `(roomLeft + 1,
centreY)`, team 1's is its reflection; in the four-quadrant layout the
seeds are the four corners inset by one. Within a team,
`assignSpawnTiles(peerIds, seed, walkable)` (`mp-spawn.ts:14`) hands out the
ring exactly as it does on floor entry — sorted peer ids, fixed neighbor
order, identical on every client. Solo: the player's team is team 0, the NPC
team is team 1, and NPC members take the ring in `team[]` order.

### 3.4 Reachability and retries

A pool can wall a spawn off. After the reflect pass the builder asserts
`isReachableOnFoot(tiles, spawnA, spawnB)` (`floor-reachability.ts:35`) for
every pair of team seeds; on failure it bumps `attempts`, reseeds with
`floorSeedFrom(seed, 0xd0j0 + attempts)` and rebuilds, up to
`DOJO_BUILD_ATTEMPTS: 8`, then falls back to the plain boss-arena room
(pillars only). `attempts` rides the `DojoArena` result so the golden can
pin it: a fixed seed must produce a fixed layout *and* a fixed retry count.

### 3.5 An example (2 players, `hazards: 'both'`, seed 0x2a)

```
#####################
#####################
#####################
####...........######      . floor    # wall
####.....P.....######      ~ water    P pillar
####.A.~~...~~.B.####      T trap (identity from the salt)
####...~~.T.~~...####      A team 0 ring seed
####.....P.....######      B team 1 ring seed
####...T.....T...####
####.A.....P...B.####
####...........######
#####################
#####################
#####################
#####################
#####################
#####################
```

Everything left of column 10 is drawn; everything right of it is the
reflection. The middle column is open. Both spawn rings see the same
pillars, the same pools, and a trap at the same distance.

---

## §4 Sparring — the protocol (T5b)

### 4.1 What already exists, and is reused whole

The floor-sync spine was built for co-op and turns out to be most of a duel
server. From the code as of this document:

| Piece | Where | Reused as |
|---|---|---|
| Intent → host → ordered events, seq gap → snapshot, 5 s hash check, host election (lowest peer id), host migration | `floor-host.ts`, `floor-sync.service.ts` | unchanged |
| `RemotePeerEntity` on the local grid with the peer's **real** stats, statuses, stages and mega forme from presence | `remote-peer-entity.ts:21–34`, `applyPeerPresenceToMirror` | the opponent |
| Owner-authoritative peer damage: attacker resolves against the mirror, `attackHitPeer` → host orders `peerAttackApplied` → **only the target's client** applies it | `turn-engine.ts:2240` `reportPeerFriendlyFire`, `floor-host.ts:222`, `protocol.ts:71/124` | the hit |
| `itemHitPeer` → `peerItemApplied` (supportive allowlist) | `item-use-handler.ts:29` | kit items on teammates |
| `reviveTeammate` → `peerRevived` | `floor-host.ts:214` | 2v2 revives |
| Round lockstep with per-peer `allowance` (1, or 2 at travel speed 2), 60 s AFK auto-wait, never a drop | `floor-state.ts:9–18`, `protocol.ts:227` | the turn |
| Presence sweep: 2 strikes gone / 4 in hub / 2 on another floor → `peerLeftFloor` | `protocol.ts:229–240`, `floor-sync.service.ts:742` | forfeit detection |
| Deterministic multi-peer spawns | `mp-spawn.ts:14` | §3.3 |
| `[MPSync]` debug logging, two-sim in-memory tests | `mp-debug.ts`, `floor-sim.spec.ts` | the test bed |

### 4.2 Rulesets

```ts
// shared/config/dojo/dojo.config.ts
export interface DojoRuleset {
  id: string;                                  // 'basics' | 'no-items' | 'traps' | 'terrain' | 'hazards' | 'grandmaster' | custom
  mode: '1v1' | '2v2' | 'ffa';
  maxPlayers: 2 | 4 | 8;
  /** Temporary level cap (doc 13 session-3 decision: level sync = cap). null = uncapped. */
  levelCap: number | null;
  items: 'none' | 'kit';
  heldItems: boolean;
  mega: boolean;                               // grandmaster only
  hazards: 'none' | 'traps' | 'terrain' | 'both';
  /** Rounds before HP% decides (§5.3). */
  turnLimit: number;
  bestOf: 1 | 3;
  unlock: Gate;                                // belt beats; every ruleset has a slow path through belts
}
```

The shipped set: `basics` (1v1, cap 30, no items, no hazards, 30 turns),
`no-items` (cap 50), `traps`, `terrain`, `hazards` (both, cap 70, kit, held
items, best of 3), `grandmaster` (cap null, mega, 8-player FFA allowed).
Numbers are `dojo.config.ts` data; the caps are the only "balance" a duel
has and they are named there, not scattered.

### 4.3 The lobby and the opener

The sparring desk opens a **table** (doc 26 §3's protocol: seats,
spectators, host, snapshot) on the party layer — a party is the only place
peers exist (doc 19 §4), so sparring needs no new room. Seats are teams:
1v1 has two seats, 2v2 four in two pairs, FFA up to eight. The opener
(seat 0) picks the ruleset and presses *Spar*; that broadcasts a
`RunStartPayload`-shaped `dojoStart`:

```ts
{ kind: 'dojoStart', seed: number, ruleset: string,
  teams: Record<peerId, number>, spectators: string[] }
```

Before `dojoStart` is honored, every seated client attaches its **register
attestation** (doc 28 §5: `{ payload, sig }`, Ed25519-signed by api-time,
cached ≤ 24 h) to its seat, and every peer verifies every other seat: the
signature, the expiry, and that the seated Pokémon's id, species, shiny,
level and moves match the attested mirror. Any failure refuses that seat
with `story.dojo.spar.unfiled.*` and the lobby stays open; the level cap
then applies on top of the attested level.

Every seated client calls `run.startDojoBout(spec)` and enters
`dungeon.scene` on the `followPartyRun` path (`hub-world.scene.ts`,
`session.onRunStart`) — the same handoff a party uses to follow a dungeon
run, with `DialogService.closeAll()` before the transition for the same
reason. Spectators enter too, unseated (§4.5h).

### 4.4 What is missing, and the shape of each addition

**(a) A hostility map.** Today every peer mirror is an ally by declaration
(`remote-peer-entity.ts:24`, `readonly isAlly = true`), and the engine's
team test is `entity.isPlayer || entity.isAlly` at eleven sites
(`combat-resolver.ts:508, 520, 546, 549, 561, 687, 728, 871, 880, 1304`;
`enemy-ai.ts:132, 143, 228, 443, 503, 561`; `dungeon.scene.ts:1525, 2072`).
The change is one field and one derivation, not eleven edits:

- `FloorSimState.teams?: Record<string, number>` — set by the host from
  `dojoStart`, carried in snapshots, hashed. Missing reads as "everyone on
  team 0" so co-op state is unchanged (the same back-compat shape as
  `enemies?` and `freeMoves?`, `floor-state.ts:44–61`).
- `RemotePeerEntity.isAlly` becomes a getter over
  `teamOf(peerId) === teamOf(selfId)`; NPC maze members are ordinary
  `DungeonEntity`s with `isAlly = false` and `isEnemy` true — the engine
  already fights those. Nothing else changes: the eleven sites keep reading
  `isAlly`, and a hostile peer is now an "enemy" to every one of them,
  including the friendly-fire confirm (`FriendlyFireGuardService`), which
  stays exactly right — it warns on same-team hits only.
- The one site that needs a real edit is `enemy-ai.ts`: NPC maze teams use
  the shipped enemy AI (A\*, LOS, move scoring), and it must target the
  nearest *hostile* entity, which today means "not ally". With the getter
  that is already true. **Host-only** as today (doc 10 §2): puppets replay
  `enemyActed.hits`.

**(b) Everyone is engaged.** `peersInDanger` (`floor-state.ts:135`) reads
`state.enemies` only; in a peer-only arena nobody is ever in danger,
everyone free-roams and `freeMoves` ticks the world — the wrong model for a
duel. Two options were weighed:

| Option | Behavior | Verdict |
|---|---|---|
| Proximity to hostile peers (≤ `DANGER_RANGE_TILES`) | rounds are free until fighters close; ranged spam is caught by the existing "attacking engages you" rule | rejected — a player can kite forever on a 21-wide arena, and the danger radius (5) vs move range (10) mismatch doc 10 §2.1 already notes becomes the whole game |
| **Arena mode: every seated peer is engaged every round** | strict lockstep from round 1; `roundComplete` waits for all seats every round | **recommended** — deterministic, four lines: `if (state.teams) return new Set(seatedPeerIds(state))` at the top of `engagedPeers` |

Spectators are not in `state.teams` and are never engaged.

**(c) Two new events.** The host already sees every seat's HP through
presence (`hp`, `maxHp` in `PresencePayload`) and already sweeps departures:

```ts
| { kind: 'peerFainted'; peerId: string; byPeerId?: string; round: number }
| { kind: 'matchEnded'; winnerTeam: number | null; reason: 'ko' | 'forfeit' | 'turnLimit' | 'draw';
    standings: Array<{ team: number; hpPct: number }>; round: number }
```

`peerFainted` is emitted once per seat when the host observes `hp <= 0` on
a presence tick *and* the last `peerAttackApplied` naming that peer is
within the current round (the validation: a faint with no ordered hit
behind it is ignored, which is also what stops a stale presence packet from
KO-ing someone). `matchEnded` follows when one team has no standing seat,
when `round >= ruleset.turnLimit`, or on forfeit (f). Both are seq'd, both
apply in the reducer (`fainted: string[]`, `ended?: MatchResult` on
`FloorSimState`), both are hashed. Only the **host** emits; puppets never
infer a faint locally.

**(d) VFX on peer hits.** `peerActed` carries `vfx?: PeerVfxHit[]`
(`protocol.ts:113`) so observers replay the attacker's real particles;
`peerAttackApplied` (`protocol.ts:124`) does not. It gains the same optional
field, filled from `engine.consumeLastAttackVfx()` on the attacker — the
2026-07-19 parity fix, extended to the one event it missed.

Since 2026-12-26 `attackHitPeer` and `peerAttackApplied` also carry what a
status move does (`PeerHit`: stat stages, heals, cures and the rest of a
`ReplicatedHit`'s effects), so a teammate's Life Dew and an opponent's Growl
land on the body they are aimed at. An older client drops the fields.

**(e) Turn order.** The round model is simultaneous: every seat spends its
allowance in a round, the host orders intents as they arrive, and the world
ticks on `roundAdvanced`. A duel could instead alternate initiative, but the
simultaneous model is kept, for three reasons: it is what the engine, HUD
and sim tests already do; PMD itself resolves same-turn actions by speed
(`travelSpeed` → `allowance` 2 is the shipped expression of that); and
first-arrival ordering inside a round is a 200 ms race that the 60 s timer
makes irrelevant. What *is* added: within a round, the host orders two
intents targeting each other by the attackers' `spe` stat (present in the
mirror stats), ties by sorted peer id, so the faster Pokémon's hit lands
first — the PMD rule, and deterministic.

**(f) Forfeit and disconnect.** A seat that leaves — `peerLeftFloor` from
the sweep (`SWEEP_STRIKES_GONE = 2`, ~6 s; hub `= 4`, ~12 s) — forfeits;
the host emits `matchEnded { reason: 'forfeit' }` if that empties a team.
A deliberate forfeit is an intent (`{ kind: 'forfeit' }`) the host turns
into the same event. Host drop mid-match: migration as today; the new host
re-emits nothing (state carries `teams`/`fainted`), and if the *departed*
host was a seat, the sweep forfeits it a few seconds later.

**(g) Rematch.** `matchEnded` returns everyone to the table (not the hub);
the opener may re-press *Spar* with a fresh seed. Best-of-3 is three
`dojoStart`s from one table with a `series: { n, wins }` field.

**(h) Spectators.** Party peers who are not seated enter the arena with
`location: 'dojo'` presence, are rendered as dimmed ghosts on the edge
ring, hold no grid mirror, are never engaged, and see everything through
the ordinary event stream. They can chat (doc 23) and use quick chat.

### 4.5 Honesty about cheating

Damage numbers are attacker-computed and owner-applied, and the host
validates only that the target is seated (`floor-host.ts:227`). A modified
client can report `damage: 9999` or never apply a hit it receives. This
document does not pretend otherwise, and it does not add host-side
re-resolution to fix it, for the reason doc 19 §5.1 gives: sparring is
between people who exchanged a six-character code, its result writes
nothing durable that the solo path does not also write at the same capped
rate, and there is no server in the loop to arbitrate. A cheater in a
friends' spar wins a cosmetic record line that says *claimed*. **There is no ranked mode, no
ladder, and no server-side sparring result**, and the UI never uses the
word "rank" for sparring.

### 4.6 What a spar pays

Exactly what §2.2 pays a maze win — `dojoTicketsPerWin`, into the same
`dojoTicketCapPerDay`, with losses paying `dojoTicketsPerLoss: 1` so nobody
throws to farm and nobody is punished for losing to a friend. Records
(`sparring.wins/losses/draws`) are local and cosmetic.

**As built (2026-09-28).** Each client pays ITSELF per game, when the
host's `matchEnded` reaches it: `DungeonScene.paySparGame`
(`dungeon.scene.ts:2125`) reads the result from our side with `sparOutcome`
and calls `TownRecordsService.recordSparOutcome`, once per `seed:game`. A
spectator is paid nothing, and the result sheet shows what the ledger
granted (or what the cap withheld) with the same
`story.dojo.results.tickets*` lines the maze results use. A lost maze pays
through `recordDojoOutcome` instead, which counts no spar game.

**The record (2026-11-18).** `recordSparOutcome` pays the tickets and counts
the game in the same `mutateTownRecords` write: `PmdDojoRecord.spar`
(`{ wins, losses, draws }`, `shared/lib/records/dojo-tickets.ts`,
`recordSparGame`). The tally counts every game played, including one the
daily cap paid nothing for. It lives in `pmdTownRecords.dojo`, an opaque
object in the RxDB schema, so no schema version moved, and it rides the
save blob's opaque `townRecords` to the other devices. A save from before
it has no `spar`, and `sparTally` reads that, or any count that is not a
whole number, as 0. A forfeit counts nothing for the fighter who walked
out, since that fighter's callback is dropped first. The dojo dialog's Spar
tab shows it (§6). Nothing here is a `Gate` input; the Charter page shows
belts, never spar records.

---

## §5 Fairness and balance

### 5.1 Level sync

Doc 13's session-3 decision: level sync is a **temporary level cap; real
moves and items retained**. It is cheap because `pmd-damage.ts` takes level
as a plain input (`attackerLevel ?? 50`, `defenderLevel`, `:35/:42`) and
`createEntityStats(species, level)` (`entity-stats-factory.ts:54`) rebuilds
stats from species + level. At bout entry each seat's party is copied with
`level = min(level, ruleset.levelCap)`, stats regenerated, HP set to the
regenerated max, PP to max, statuses cleared, **stat stages reset to
neutral**, IQ skills retained (they are earned, not leveled), mega only
under `ruleset.mega`, held items only under `ruleset.heldItems`. Presence
then carries the capped `level`/`atk`/`def`/`spa`/`spd`, so mirrors are
capped too — no separate sync of the cap is needed. The copy is discarded
on exit (§2.3).

**Resolved 2026-09-12 (owner call), after a playtest reported "it's changing
the movesets I have".** It was: the shipped code dropped an over-cap copy to
the cap *and* re-derived its moveset from the species learnset there
(`getDefaultMoveset`), which is this section's "real moves retained"
inverted for precisely the players it applied to. That derivation is gone.
`level-sync.ts` (`applyLevelSync`, which `dungeon.scene.ts#dojoCopyOf`
delegates to) now caps the LEVEL and nothing else — own moves, own held
item, own IQ. The rule the owner gave: **what the mat measures is the team
the player built**, so the effort in a build survives the door.

Two consequences this accepts. An over-cap veteran arrives at the cap
holding moves a player legitimately at that level could not have — level-
fair, moveset-asymmetric. And the derived-set weakness that made the old
behavior feel like a punishment (Chikorita at cap 40 derived to Sweet
Scent + Body Slam; 86 of 2495 species/cap pairs derive a set with no
damaging move at all, and 74 derive one with a duplicate move in it) stops
mattering on this path entirely. The duplicate-move defect still affects
every OTHER `getDefaultMoveset` consumer (enemy spawns, the pit) and is
logged as its own job: fixing it moves combat goldens.

**The open mat.** The same fights with sync switched off: real levels, real
moves, your own bag (a COPY — the home bag is never touched, so a Seed spent
there costs nothing), and, because it proves nothing, **no belt, no tickets,
no first-clear prize**. `DungeonRunService.startDojoBout(id, seed,
unrestricted)` carries it, `dojoLevelCap()` returns null for it, the Mazes
tab toggles it (default off — the ladder is what the tab is for), and both
the pre-bout brief and the results dialog state its terms.

For sparring the same two terms are on the wire: `DojoRuleset.levelSync`
(absent or true = synced, the safer reading of a stale payload) and
`items: 'bag'`, with `DOJO_UNRESTRICTED_RULESET` as the named preset and the
lobby able to set both. Nothing consumes
`DojoSessionService.consumePendingStart()` yet (T5b), so no PvP match
*executes* under either ruleset today — this is the contract T5b builds
against, not a shipped PvP mode.

**Legibility, either way.** `level-sync-dialog` opens before every bout: the
cap being applied, each member's level change, the moves each one actually
fights with, and on the open mat what the win will not pay. The Mazes tab
states the rule before a bout is even picked. A player should never learn a
rule of the fight by noticing its effects mid-fight.

### 5.2 Player-vs-player damage is player damage

`applyEnemyDamageTuning` (`balance.config.ts:266`) scales **enemy → player**
hits by `enemyDamageScalar: 0.8` (boss/raid scalars, ranged penalty, enrage)
and floors at `enemyMinDamage`. It is called on the enemy-attacker path
only; a player's swing at a `RemotePeerEntity` goes through the player-side
calc untouched, as doc 01 promised ("player damage untouched"). So a spar is
two untuned player calcs facing each other — the symmetric case the scalar
was never meant to touch. NPC maze teams *are* enemies and *do* get the
scalar, which is why maze levels in §2.1 run a little above the belt's
expected party level.

One PvP-specific floor: `dojoMinDamage: 1`, applied on the *receiving*
client to a `peerAttackApplied` with `damage > 0` that resolves below 1
after any local modifier — the same reason `enemyMinDamage` exists (a
zero-damage hit reads as a desync).

### 5.3 First move, turn limit, ties

*First move.* Both teams spawn at equal distance from the axis (§3.3), the
round is simultaneous (§4.4e), and speed decides same-round order. There is
no coin-flip initiative to be unfair about.

*Turn limit.* At `round >= turnLimit` the host emits `matchEnded { reason:
'turnLimit' }` with standings by **team HP%** (sum of current HP over sum of
max HP, capped copies); the higher percentage wins. The HUD shows the round
counter from round 1 so a stall is visible.

*Ties.* Equal HP% at the limit, or a double KO in one round, is `draw`
(`winnerTeam: null`); a draw pays `dojoTicketsPerLoss` to both.

> **Decided (owner's call, 2026-09-28), resolving the 2026-09-21 flag.**
> Losing earns. `BALANCE.dojoTicketsPerLoss: 1` (`balance.config.ts:503`);
> a loss and a draw each pay it, a win stays at the shipped
> `dojoTicketsPerWin: 2` (not the 3 proposed here — the challenge stays in
> winning), and all three earn into the one `dojoTicketCapPerDay: 12`.
> `dojoTicketsFor(outcome)` (`dojo-tickets.ts:42`) is the single
> outcome → amount rule; a lost maze pays through
> `recordDojoOutcome('loss')` in `finishDojoBout` (`dungeon.scene.ts:9256`),
> a spar game as in §4.6. Pinned by `dojo-tickets.spec.ts` (win 2, loss 1,
> draw 1, a mixed day stops at the cap) and `dojo-writes-nothing.spec.ts`
> (the service pays tickets and writes nothing else; a capped day pays 0).
>
> **Decided (owner's call via the operator, 2026-09-28): a forfeit is not
> a loss.** Only a bout actually fought and lost (or drawn) pays
> `dojoTicketsPerLoss`. Walking off the mat — Rest in a maze (`dojoWalkedOut`,
> `dungeon.scene.ts:4221`), Leave in a spar (`leaveSparArena` drops the
> result callback before it forfeits) — pays nothing. Otherwise a loss would
> cost one click, and twelve clicks would fill the day's cap faster than six
> wins. The open mat still pays nothing either way (§5.1).

### 5.4 Balance keys

All in `balance.config.ts`, per house rule:

```ts
dojoTicketsPerWin: 3, dojoTicketsPerLoss: 1, dojoTicketCapPerDay: 12,
// ^ AS SHIPPED: dojoTicketsPerWin is 2, not 3 (kept, owner 2026-09-28);
//   dojoTicketsPerLoss is 1 (added 2026-09-28, §5.3's decision);
//   dojoTicketCapPerDay is 12 and `dojo-tickets.spec.ts` pins it at
//   6 x dojoTicketsPerWin.
dojoFirstClearMultiplier: 2, dojoMinDamage: 1,
dojoRoundTimerMs: 60_000,       // reuse ROUND_TIMER_MS unless tuned separately
dojoSoloRoundTimerMs: 0,        // solo: no timer (§8)
```

Arena geometry (`DOJO_ARENA_SIZES`, `DOJO_PILLARS_MAX`, `DOJO_POOLS_MAX`,
`DOJO_TRAPS_MAX`, `DOJO_BUILD_ATTEMPTS`, `DOJO_TRAP_POOL`) and rulesets are

> **As shipped (corrected 2026-09-21).** Only `DOJO_TRAP_POOL` kept its name.
> The arena builder is `features/dungeon/lib/dojo/dojo-arena-builder.ts` and it
> is **probabilistic per tile, not max-counts per size**: `dojoArenaSize()`
> derives width/height from the head count (no `DOJO_ARENA_SIZES` table), and
> the features roll off `BALANCE.dojoArenaPillarChance` (0.12),
> `dojoArenaWaterChance` (0.1) and `dojoArenaTrapChance` (0.06) rather than
> `randInt(0, DOJO_*_MAX)`. `DOJO_BUILD_ATTEMPTS: 8` shipped as
> `BALANCE.dojoArenaMaxAttempts: 8`. The mat is **mirror-symmetric about its
> vertical center line** and every spawn must reach every other on foot, or
> the build is retried and finally the center lane is carved
> (`carved: true`) — a guarantee this section does not mention and which is
> the more important property. `dojo.config.ts` really does hold
> `DOJO_RULESETS`, `DOJO_BOUTS`, `DOJO_BELTS`, `DOJO_TRAP_POOL`, `DOJO_ID`,
> `DOJO_TILESET` (the door's Silver-rank slow path, once `DOJO_RANK_TIER`
> here, is the dojo row of `town-features.ts` since 2026-09-28).
`dojo.config.ts` data, because they shape a place rather than tune a number.

---

## §6 UI

**The dojo dialog** (`features/town/ui/dialog/dojo-dialog/`, opened from
station `dojo`, registered in `HUB_STATION_DIALOGS` for e2e) is the bulletin
board's shape: `PmdDialogFrameComponent`, a `role="tablist"` header slot,
four panels:

- **Mazes** — the ladder as a list grouped by belt; locked mazes render with
  the `[class.locked]` + `Locked` band pattern from `dungeon-select-dialog`
  and their hint text ("Beat the gang first."); each row shows opponents,
  levels, ruleset, best turns, and tickets on offer today
  (`ticketsToday/cap`). *Enter* → intro lines (`StoryTextDialog`) →
  `launchDojoBout`.
- **Spar** — the table: seat list with team labels, ruleset picker (a
  listbox; locked rulesets say which belt opens them), *Spar* for the
  opener, *Sit out* to spectate, the party code for people who came here
  first. Guests can spar — it is the party layer — and the panel says
  nothing about signing in.
- **Belts** — belts as a progress list, and the first-clear prizes. A
  reading page: nothing on it can be pressed.
- **Prizes** — the prize wall (`DOJO_PRIZES`) with ticket costs (§2.2).

**As built (2026-11-18).** The seat list, ruleset picker and *Spar* button
shipped in Play Together's Spar tab (`app-spar-lobby` in
`features/multiplayer/ui/dialog/party-dialog/`), not here: sparring needs
the party that dialog gathers, and the town feature does not import the
multiplayer one (`pmd/feature-order`). The dojo's Spar tab, which had said
only "The mats are empty." since T5a, now shows this save's spar record
(§4.6) as three labeled counts, wins, losses and draws, under one line that
sends the player to Play Together's Spar tab, plus a note that the record
is *claimed*, not ranked (`story.dojo.spar.*`). A save with no games says
so in one line. The tab holds nothing pressable, so focus stays on the tab
strip. Belts lists the belts and the first-clear prizes.

**The Prizes tab (2026-12-27).** `DojoPrizeWallComponent` is a cursor list
over `DOJO_PRIZES` on the pattern of the Play Yard's wall. A row has the
prize's name, one line about it, and its price with "already yours" or how
many tickets are missing. Its button keeps focus when it cannot buy, and
every press is answered in a live region, which says where the prize went:
the bag, the storeroom, the home, or the Wardrobe for the headband. Opening
the tab calls `DojoPrizeService.reconcile()`. A new row in `DOJO_PRIZES`
shows by itself and needs only its line, `story.dojo.prizes.about.<id>`, in
the three packs. It is a tab of its own because Belts has nothing to press,
and a cursor on a row that selects nothing is what doc 29 §8 fences.

**In-match HUD.** `party-sidebar.component.ts` already renders per-peer
chips with HP and round state; in arena mode it groups chips under **team
labels** ("Your side" / "Their side" / "Team 3"), adds the round counter
against `turnLimit`, and marks a fainted seat with the existing downed
glyph. Opponent HP bars are the same chips — no new component. The
`RoundPeerStatus.inDanger ⚔` chip is replaced in arena mode by the seat's
team glyph (§8).

**Results.** `matchEnded` opens `expedition-results-dialog`'s layout with a
dojo variant: standings, tickets earned today / cap, a rematch button for
seats, *Back to the dojo* for everyone. Solo mazes show the win/lose lines
(`story.dojo.maze.<id>.win|lose`) before it.

---

## §7 Story integration

**The `square.dojo` scene** (T5a) is a doc 20 §5 two-speaker staging in the
hub: Marowak at the boarded door, Munchlax wandering past. Munchlax calls
it a game; Marowak does not answer him, and asks the player instead.
Beat written on scene end, in the hub. Keys:

```
story.square.dojo.closed.1          (walk-up, boarded door)
story.square.dojo.visitor.1..4      (Marowak as a regular; the first bout offer)
story.square.dojo.open.1..6         (the scene)
story.square.dojo.notice.1          (board notice)
story.square.dojo.hint              (Charter page line while forgotten)
story.square.dojo.standing.1..3     (standing lines after)
story.dojo.maze.<id>.intro.n / win.n / lose.n
story.dojo.ruleset.<id>.name / .desc
story.dojo.belt.<n>.name
story.chatter.dojo-*.n              (ambient: Munchlax vs Marowak, Kecleon on ticket prices)
```

**The students' wall.** A prop in the dojo dialog's header (text, not art:
a list of six names, three rendered ▯▯▯ via the existing glyph rule). It is
cosmetic and reads nothing; it exists so the loss device (doc 13 §4, doc 20
§2) has an ambient echo in a place with no plot weight. If a future thread
returns those names, the wall reads a beat and fills in — cheap, and worth
noting so nobody hard-codes the six.

**Cameo bouts** (belt 5) are the doc 20 §8 rule made mechanical: a freed
Keeper "behaves completely differently outside their arena", so each
`keeper-<id>` maze gets two intro lines in the Keeper's post-arc register
(Zygarde files a complaint about the mats). `requiresCleared` gates them
locally.

**Grandmaster.** The Kubfu/Urshifu thread (doc 13 §6, 84–85; re-anchored
by doc 21 M-J) sets `square.dojo-grandmaster` at its end; the `grandmaster`
ruleset and the `kubfu` maze read it. The scroll-of-secrets gag stays in the
thread; the dojo only inherits the belt.

---

## §8 Accessibility (WCAG 2.2 AA)

- **No real-time reaction anywhere.** Bouts are turn-based on the shipped
  engine; the only clock is the round timer.
- **Timing adjustable (2.2.1).** Solo: no round timer (`dojoSoloRoundTimerMs:
  0`). Sparring: the 60 s AFK backstop is shown as a visible countdown on
  the sidebar, and the opener can set it to 120 s or off for the table —
  all seats see the setting before *Spar*.
- **Team identity by label and shape, never color alone (1.4.1).** Sidebar
  groups carry text headings; ghosts of hostile seats wear a distinct
  outline *and* a ⚔ / ⛨ glyph; the friendly-fire confirm still fires on
  same-team hits.
- **Announcements (4.1.3).** `peerFainted`, `matchEnded`, round advance and
  ticket awards go to the existing `role="log" aria-live="polite"` message
  log; the results dialog's heading is focused on open.
- **Input parity.** The dojo dialog, the ruleset listbox and the table are
  `LibGamepadService`-registered like `hub-menu.component.ts:217`; touch
  reaches everything through the virtual pad; the arena plays with the
  dungeon's existing three input worlds.
- **Reduced motion.** Faint and result animations honor `--ui-motion-shift`.

---

## §9 Tests

- **`floor-sim.spec.ts` extension** (in-memory two-sim, existing pattern):
  `teams` in state and hash; a hostile `attackHitPeer` orders the same
  `peerAttackApplied` on both sims; `peerFainted` only after an ordered hit;
  `matchEnded` on last-seat KO, on `turnLimit` with HP% standings, on
  forfeit via sweep; both sims reach identical `ended`; a snapshot to a
  late spectator carries `teams`/`fainted`.
- **`engagedPeers` arena mode**: every seated peer engaged from round 1;
  spectators never.
- **Arena builder golden** (`dojo-arena-builder.spec.ts`): fixed seeds →
  pinned layouts and `attempts`; a symmetry assertion (`tile(x,y) ===
  tile(mirror(x),y)` for every tile, and traps reflected); reachability for
  every spawn pair; no stairs/items; trap tiles only in `DOJO_TRAP_POOL`
  after salt resolution.
- **Dojo mode writes nothing** (the Pit's spec, tightened): after a maze,
  `pmdRoster`, `pmdBag`, `pmdStorage`, `pmdRunState`, `profile.money`,
  `rankPoints` and every entry's `xp/level/hp/pp` are byte-identical to
  before; only `pmdTownRecords.dojo` and (in the hub) `square.dojo-*` beats
  changed.
- **Level cap vs goldens**: `combat-replay.golden.spec.ts` stays green;
  a new golden pins damage at capped level for one matchup.
- **Ticket cap** holds across a device-clock change (same test shape as
  doc 21's token day-caps).
- **Offline**: a maze plays with the network down; the Spar tab shows the
  local spar record, which needs no network.
- **e2e** (deploy-time, not in automated jobs): open the dojo via
  `openHubStation('dojo')`, enter `marowak-first`, win with the test-api
  `useMove` hook, see tickets on the Prizes tab.

## Definition of done

- [x] `DOJO_ID` + `startDojoBout` + `isDojo` on `DungeonRunService`; the eleven `isPit` sites in `dungeon.scene.ts` honor it; no XP/recruit/belly/bag/run-state writes in dojo mode (spec) — shipped (`dojo.config.ts:26`, `dungeon-run.service.ts:299,356`; `dojo-writes-nothing.spec.ts` pins no XP, no belly clock, no roster/bag/run-state writes, and audits the scene's write paths — persistLeader, quicksave, recruit, Rest — for an `isDojo` guard rather than counting `isPit` sites)
- [x] `dojo.config.ts`: rulesets, bouts for belts 0–4, prizes; `balance.config.ts` keys from §5.4 — **shipped; `DOJO_KIT` and `dojoTicketsPerLoss` followed on 2026-09-28** (§2.3, §5.3), and with the arena as chances rather than tables (see §5.4's box)
- [x] `buildDojoArena` with symmetry, pools, salted traps, spawn rings, reachability retries, goldens — shipped (`features/dungeon/lib/dojo/dojo-arena-builder.ts`, `dojo-arena-builder.spec.ts`), though as per-tile chances rather than the `DOJO_*_MAX` tables §5.4 proposed
- [x] Dojo dialog (Mazes / Spar / Belts / Prizes), `HUB_STATION_DIALOGS` entry, `dojo` station + forgotten-door prop — shipped (`dojo-dialog/`); **`DOJO_BGM` was not added**. _2026-09-28 (docs audit): `HUB_STATION_DIALOGS` is a private map in `shell/test-api/test-api.service.ts:199` that only `__pmdTestApi.openHubStation` reads, so its `dojo` row is the e2e shortcut (as §6 says), not the player's way in. The production opener is `GuildGroundsScene.openDojoStation()` (`features/town/scenes/district/guild-grounds.scene.ts:644`), which opens `DojoDialogComponent` at `:665`._
- [ ] `square.dojo` scene + visitor bout + notice + hint, i18n in en/es/ja, `validate-story-keys` green
- [ ] `FloorSimState.teams`, `isAlly` derived from teams, arena-mode `engagedPeers`, `peerFainted`/`matchEnded`/`forfeit`, `vfx` on `peerAttackApplied`, speed-ordered same-round hits
- [ ] Table lobby on the party layer with seats and spectators; `dojoStart` payload; rematch; series
- [ ] Level cap + stat reset on capped copies; presence carries capped stats
- [ ] Sidebar team grouping, round counter, results dialog variant
- [x] Tickets shared across solo and sparring under one day-key cap; records marked *claimed* — shipped (`shared/lib/records/dojo-tickets.ts` over `localDayKey`). A loss and a draw pay `dojoTicketsPerLoss` since 2026-09-28, and a spar game pays its fighters (§4.6, §5.3)
- [ ] §8 accessibility list verified on keyboard, pad and touch
- [ ] Offline face: mazes fully playable, Spar tab shows the local spar record (`dojo-dialog.component.spec.ts` pins the tab; the offline walk is not verified)

---

## Ticket decomposition

### T5a — The Marowak Dojo: station, solo mazes, and the fair arena

**touches:** `src/app/shared/config/dojo/dojo.config.ts`,
`src/app/shared/config/balance.config.ts`,
`src/app/features/dungeon/lib/dojo/**`,
`src/app/features/dungeon/services/**`,
`src/app/features/town/ui/dialog/dojo-dialog/**`,
`src/app/features/town/scenes/hub-world/**`,
`src/app/features/dungeon/scenes/dungeon.scene.ts`,
`apps/pmd-online/public/i18n/**`

**Build.** §2 (mode + ladder + rewards), §3 (builder), §6's Mazes and
Belts & Prizes panels, §7's scene and keys. The Spar tab ships as a single
authored line ("The mats are empty.") behind the tab so T5b has a home.
(Retired 2026-11-18: the tab shows the spar record, §6.)

**Acceptance criteria**

- A maze is playable end to end from the dojo station against the
  `marowak-first` and `bidoof-gang` teams; the arena is the symmetric
  builder, not PIGO; tickets and belts land in `pmdTownRecords`.
- The dojo-mode-writes-nothing spec passes; the arena golden pins layout,
  symmetry, reachability and `attempts` for three seeds.
- Every string is a `story.*` key in all three locales; `pnpm run
  validate:story-keys` green.
- `pnpm exec eslint .`, `tsc --noEmit -p tsconfig.app.json`, `pnpm run
  test` green. Skip Playwright (automated job).
- Report `git status --porcelain` in the handoff.

### T5b — Sparring: teams on the floor-sync spine

**depends on:** T5a (mode, builder, dialog), T4's table protocol (doc 26 §3)
for the lobby — if T4 has not landed, ship a minimal seat list inside the
Spar tab on the party roster and say so in the PR.

**touches:** `src/app/features/multiplayer/lib/**`,
`src/app/features/multiplayer/services/**`,
`src/app/features/dungeon/lib/turn-system/remote-peer-entity.ts`,
`src/app/features/dungeon/lib/turn-system/turn-engine.ts`,
`src/app/features/dungeon/ui/hud/party-sidebar.component.ts`,
`src/app/features/town/ui/dialog/dojo-dialog/**`,
`src/app/features/dungeon/scenes/dungeon.scene.ts`

**Build.** §4.3–4.6 (the lobby, `dojoStart`, teams, arena-mode engagement,
`peerFainted`/`matchEnded`/`forfeit`, VFX parity, speed ordering, spectators,
rematch), §5.1 (level cap copies), §6's Spar panel, sidebar and results.

**Acceptance criteria**

- `floor-sim.spec.ts` gains the §9 cases and every one passes on two sims
  with identical hashes; `combat-replay.golden.spec.ts` is unchanged and
  green.
- Co-op is untouched: with no `teams` in state, `isAlly` and
  `engagedPeers` behave byte-for-byte as before (regression spec).
- A 1v1 spar between two in-memory sims ends in `matchEnded` on KO, on
  turn limit, and on forfeit; tickets never exceed the shared day cap.
- No word "rank" or "ranked" in any sparring string; records render as
  *claimed*.
- `pnpm exec eslint .`, `tsc --noEmit -p tsconfig.app.json`, `pnpm run
  test`, `pnpm run validate:story-keys` green. Skip Playwright (automated
  job).
- Report `git status --porcelain` in the handoff.

## Open items

- #7507 The dojo prize wall. Built: the Dojo Headband, `DOJO_PRIZES` with the
  headband and the Training Dummy, buying them (§2.2), and the Prizes tab
  (§6). Titles are dropped, not open. Not built: the mat and honor wall
  rows, which show on the tab once they are in the table. The owner named
  art pack pieces for those two on 2026-12-25: `R451_Mat_2` at 18 tickets
  and `R1607_Weapon_Rack_1` at 36. A piece on the wall leaves Sudowoodo's
  shop.
- none (needs an owner call: the shipped ladder is seven belts, white to
  black, with no rung for them) Belt 5's cameo bouts, one `keeper-<id>`
  maze per freed Keeper gated on `requiresCleared` (not built), and belt
  6's `kubfu` maze and `grandmaster` ruleset, which wait on the
  Kubfu/Urshifu thread (§2.1, §7; the thread is re-scoped under doc 68).
- none (small, and no plan names a track) `DOJO_BGM` was never added
  (Definition of done).
- none (bookkeeping, no build work found) The Definition of done's
  unticked T5b rows: sparring shipped (Play Together's Spar tab, §6 "As
  built"; `e2e/tests/dojo-seal.spec.ts` plays a real two-browser spar), and
  the `square.dojo` keys exist. The §8 checklist and the offline walk were
  never recorded as verified.
