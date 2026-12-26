# 27 — Fishing: Whiscash Pond, rods, the reel, and the log

_Provenance: **written by the owner** (PR #18, 2026-09-11). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09. Feature document under
[doc 19](19-town-features.md), whose §1 (OFF-1, MP-1, MP-2), §3.1 row 2 (the
unlock), §5 (authority: player-local, bucket 2), §7 (offline face) and §8
(shared infrastructure) bind everything here. Fishing is the cheapest of the
six town features to build and the one with the least network in it: every
roll is local, every catch is your own roster, and the only server-touching
part — the daily contest species — falls back to the device clock and
produces the same answer._

> **Interaction update (#822):** the minigame and setting details in this
> document describe the retired design. Opening the pond opens the 3D lake
> (doc 44). The reward, progression, contest, and grant-ledger rules below
> remain the fishing authority.
>
> **Interaction update (owner playtest 2026-09-27):** the pond is a full-view
> overlay over the game canvas, not a dialog; Log and Rods & Prizes are
> buttons that open side panels over the lake at any time. Nothing casts on
> its own — the player presses Cast, and after a catch or a miss the lake
> returns to Cast.
>
> **Interaction update (owner 2026-11-20): one fishing mechanic, no
> settings.** Cast, wait for the bite, strike with the one button, then reel
> by holding that same button to lift the catch band over the fish
> (`reel-sim.ts`, FriendSlop's band, since 2026-10-21; doc 44 §2). The bite
> has **no time limit**: it stays on the hook until the player strikes
> (`BALANCE.fishStrikeWindowMs` is deleted). The reel runs on what used to
> be Easy reel's numbers for everyone (`BALANCE.fishReel.calm`: band +0.12,
> fish speed ×0.6, fill ×1.25, drain ×0.5), and a better rod still widens
> the band on top. Patient fishing and Easy reel are gone from the lake's
> Controls panel; old saves keep the `patientFishing` / `easyReel` profile
> settings keys, unread, with no migration. §4.2 and §11 below describe the
> retired settings.
>
> **Balance update (owner 2026-12-06): fishing is gated by progress.** A
> Discord report showed fully evolved and legendary catches early in a save
> (a level-5 Walrein). Three rules now hold, and they override §3, §5.1, §5.2,
> §5.3, §5.4 and §7.2 where those say otherwise:
>
> 1. **Early ponds catch base-stage species only.** A `basic` (it evolves
>    and has no pre-evolution), or a `single` with BST ≤ 350 (the spawn
>    rules' "any depth" band), is open from the first day. Every other
>    species carries `opensAtLevel`, which `scripts/generate-fishing-pools.ts`
>    sets to the lowest dungeon level whose spawn table holds it: the point
>    where a team can first recruit it in a dungeon. It bites once the
>    player has cleared a dungeon of at least that level
>    (`fishingProgressLevel`, the highest `dungeonLevel` among the cleared
>    ids). A tier with nothing open weighs 0, so the roll still spends its
>    five draws. Walrein, for example, opens at dungeon level 87.
> 2. **Legendaries are never fishable.** The legendary tier is gone, and the
>    generator leaves legendaries and mythicals out with the Ultra Beasts.
>    §5.2's freed-Keeper rule is retired, and the Super Rod's reward is the
>    rarer tiers and the 1/512 shiny floor.
> 3. **A catch lands at level 5, capped at the leader's level**
>    (`catchLevel`, `BALANCE.fishCatchLevel`).
>
> The daily contest picks only from species open on the first day, so every
> player can catch it. Existing catches stay: nothing in a save is touched.

**The owner's ask:** *"catch any water type pokemon, even legendaries (all
with their own spawn chance based on rarity/strength/etc). Timed event
minigame. somehow need to figure out how this is balanced (maybe all pokemon
fished are level 5?) shiny pokemon should be a chance too, although just like
the mainline pokemon series which is very rare."*

Every one of those clauses gets a section. Two decisions are taken here that
the owner may want to move: **all catches are level 5** (§5.4), and the
fishing shiny rate is **1/1024 base, never better than 1/512** (§5.5).

---

## §1 Fiction and the unlock

**Whiscash Pond** is Rescue Team canon — the elder by the water who tells the
town's stories at length and at no one's request. In this game he sits on the
west edge of the Square beside the Luminous Spring (`hub-world.scene.ts:140`,
station `spring` at (60, 340)), and he is a *forgotten place* (doc 19 §2.1)
until the `square` thread remembers him.

He sits at **(180, 384)** — the east bank of the west river, two steps south
of the bridge, facing the spring across the water. Not "beside" it in the
literal sense the sentence above reads as, and deliberately so: the west bank
below the bridge is sealed by the shipped map's own collision (the rail at
y 336–360 plus the river collider), so the (60, 430) that literal reading
produces is a station no player can walk to. It shipped that way once and an
owner playtest (2026-09-12) is what found it. Anything moving this station —
including a future Tiled `Stations` point — has to keep it walkable;
`hub-station-reach.spec.ts` flood-fills the real colliders and fails the
build if it does not.

### 1.1 Whiscash, per the doc 20 §4 contract

| NPC | Station | Disposition | Wants | Dislikes | Register |
|---|---|---|---|---|---|
| **Whiscash** — the pond | `pond` | Slow, expansive, incapable of a short answer | His *lines* back — both the fishing lines and the stories, which he lost together and does not distinguish | **Manaphy**, next door, who insists the spring "outranks" the pond ("It is a *pond*, Whiscash." "It was a *sea*, once. Ask it.") | "You'll want to sit. …No, further down. The good part is a while off." · "That's a Magikarp. Splendid creature. Went to school with one. Different one." |

He "lost his lines" is the gentlest possible Silence touch: the pond went
gray for a while and came back without its fisher, and when the fisher came
back he had forgotten how the stories end. The thread's beats (§10) are the
player fishing his lines back out of the water, one at a time. He never
frames it as loss; he frames it as "the pond keeping them for me".

### 1.2 The unlock, as data

Doc 19 §3.1 row 2, in `shared/config/town/town-features.ts`:

```ts
{
  id: 'pond', station: 'pond', keeper: 'whiscash',
  keyBase: 'story.square.pond',
  beat: 'square.pond',
  unlock: { kind: 'all', of: [
    { kind: 'beat',    beat: 'act1.first-graypatch' },          // the pond went gray and came back
    { kind: 'cleared', dungeonId: 'tiny-woods', times: 2 },     // doc 21 §2.4b: the second visit finds the Old Rod
  ] },
  slowPath: { kind: 'rank', tier: 2 },
}
```

Why these two: the first graypatch (`graypatch-room.ts`, Mt. Thunder F3 once
per profile) is the moment the player *knows* places can go gray, so the
pond having done so lands; and the Tiny Woods revisit is the exact mechanism
doc 21 §2.4b built — the revisit variant's boss floor has the Bidoof gang
running drills, and one of them has been using an Old Rod as a training
sword. The player gets it for a line of dialogue. The slow path (Bronze rank)
exists because doc 21 §4.1 forbids a single road.

**Charter hint line** (`story.square.pond.hint`): *"Whiscash says the pond
is 'resting'. He said it the way you say it about a relative."*

**Closed line**, walking up before the unlock (`story.square.pond.closed`):
Whiscash is *there* — a gray prop by the water, no NPC — and the sign reads
*"POND. (Resting.)"* — Pelipper's handwriting.

---

## §2 Spots

A `FishingSpot` is the unit everything else keys on. Three kinds, one shipped
at T3, one at doc 22's yard upgrade, and dungeon water, approved in §2.3 and
being built under #7155. (As built, the code has no `FishingSpot` type: the pond
reads `FISHING_POOLS` directly. §2.3's `DungeonFishingSpot` is one cast's
dungeon, floor and seed, not this type.)

```ts
// shared/config/fishing/fishing.config.ts
export interface FishingSpot {
  id: string;             // 'hub-pond' | 'home-pond' | `dungeon:${dungeonId}`
  poolId: string;         // key into the generated pools (§5)
  tier: 1 | 2 | 3;        // caps the rarity tiers the spot can yield, before rod
  contest?: boolean;      // participates in the daily contest (§7)
}
```

### 2.1 The hub pond (T3)

Station `pond` added to `StationKey` and the `stations` array in
`hub-world.scene.ts` — one union member, one row, one `openStation` case,
one `HUB_STATION_DIALOGS` entry for e2e — anchored by a Tiled `Stations`
point named `pond` when the map gains that layer (`applyStationAnchors`,
`hub-world.scene.ts:1158`), hardcoded beside the spring until then. The
walk-up prompt is `[E] Whiscash Pond`; interacting opens the pond dialog
(§7 UI) whose primary action is **Cast**, which closes the dialog and enters
the minigame in the scene (§4). Casting faces the water: the scene turns the
leader toward the pond tile before the bobber flies, using the station's
`facing` field (new, optional on `HubStation`).

### 2.2 The home pond (doc 22)

The plot's yard upgrade "dig a pond" adds a `home-pond` spot with the same
pool as the hub and no contest flag. It exists so a player decorating their
home has a reason to *be* there; it is not a second economy. Doc 22 owns the
upgrade gate; this document owns what happens when you cast.

### 2.3 Dungeon water — built (#7155)

> **Status 2026-12-22: approved by the owner as written.** The design below is
> design (A) of the #7155 planning run: a one-turn cast, a 30% bite, 2 catches
> per floor, the result in the combat log. All of it is built: the contract
> (`core/services/fishing/dungeon-fishing.ts`), the two `BALANCE` numbers,
> the pools (`dungeonFishingPools`), the engine's `fish` action
> (`TurnEngine.onFish`, `fishable-water.ts`), the real provider
> (`DungeonFishingService`), the scene's cast, cap and log lines
> (`features/dungeon/scenes/dungeon-fishing.ts`) and the ground menu's Fish
> row (`DungeonFishingSpotService`). Two
> other designs were weighed and not proposed: opening the pond's 3D lake over
> the floor (it pauses the turn loop, which stalls a co-op party), and a line
> left out over several turns.
>
> **Dungeon water generates since 2026-11-18.** `dungeon-generator.ts` sets
> `f_secondary_terrain_generation: true` (doc 30 §1.3): rivers and lakes
> convert wall tiles only and are reverted on stairs, shop and Monster House
> tiles, so they cannot flood a room or cut off the way out. The tutorial
> floor keeps it off. What the secondary terrain IS comes from the floor's
> tileset (`secondaryTerrainFor`, `secondary-terrain.config.ts`): water,
> lava or a chasm.

**Where.** The ground menu (`dungeon-ground-menu.component.ts`) lists a
**Fish** row when all of these hold:

- the leader is orthogonally next to a `TERRAIN_SECONDARY` tile, on a floor
  whose secondary terrain is `water` (a lava or chasm floor never lists it;
  the leader's own tile does not count);
- the player holds a rod (`bestRod` over `FishingService.gateContext`, so
  the pond's unlock is the gate, §1.2; before it the row is not listed, not
  refused);
- the run is one where wild recruiting is on: not the Pit, the dojo, the
  tutorial or a seeded run (the same rule `onWildRecruit` follows in
  `dungeon.scene.ts`: these modes write nothing to the roster, and a seeded
  run's input log has no op for the action).

**One turn.** Fish is an engine action, `fish`, beside `megaEvolve` and
`placeItem` (`turn-engine.ts`). With no water beside the leader, or with the
floor's catches spent, it is refused with a log line and costs nothing, as
a refused place does. Otherwise it spends the leader's turn, and the
enemies act. In co-op it goes out as a plain `wait` intent, as item use,
Mega Evolution and a take do (doc 10 §2.1 rule 4). No new protocol event:
the catch is the player's own roster, owner-authoritative like a recruit
(`recruitment.ts`'s netcode note).

**The roll.** One cast is one bite draw, then the pond's roll:

1. **Bite.** `chance(BALANCE.dungeonFishBiteChance)`, **0.3**. A miss logs
   "Nothing's biting." and the turn is spent.
2. **The catch.** `rollBite` (§5.3, five draws) over the dungeon's pool,
   with the player's rod and progress gate. A junk result reads as
   "Nothing's biting." too: pond junk is delivered to the town bag through
   the grant ledger, which a run's own bag does not share. The draws are
   taken all the same, so the count stays fixed.

The cast rolls on a stream of its own, never the floor's:
`mulberry32(mixSeed(mixSeed(floorSeed, turnNumber), hashString(selfId)))`,
run through `withGameplayRng` (`rng.ts`). The floor's gameplay stream, and
so `combat-replay.golden.spec.ts` and every co-op peer's stream, never sees
a fishing draw, and two players casting on the same turn get different
rolls. A sped-up leader takes two or three full actions in one turn number,
so a second cast in the same turn mixes its count in once more
(`castSeed`): without that it would repeat the first, shiny and all.

**The floor's cap.** At most `BALANCE.dungeonFishCatchesPerFloor`, **2**,
Pokémon landed per floor. After the second, the row stays and a cast is
refused for free: "The water here has gone quiet." The count is the floor's
and starts again on the next floor. A Rest and resume on the same floor may
start it again; accepted, because a Rest goes back to town first.

**What lands.** A Pokémon goes to storage at `catchLevel` (level 5, capped
at the leader's), with its learnset, `origin: 'pond'` (the fishing
provenance the save plausibility check already knows, which a dungeon pool
keeps legal by being a subset of the pond's species) and no Keep or Let it
go card: the combat log names it, and Set free in the team dialog releases
it later. Full storage refuses it with a log line that names the species,
as the pond does (§5.4); a refusal does not count against the floor's cap.
With the whole roster at its cap the line is a wild's,
`story.register.cap.wild`. A shiny is refused the same way (owner,
2026-12-22, doc 93 §5.3): it is not held at the Guild Register.
A catch counts in the Log (`totalCatches`, `bySpecies`, so it moves the
rod ladder) and earns pond tickets under the same daily cap
(`fishTicketCapPerDay`). It never pays the daily contest bonus. Collapsing
later in the run keeps it, as it keeps a recruit.

**The pools.** `scripts/generate-fishing-pools.ts` also writes one pool per
theme tag: the pond's species whose other type is in that tag's type list
(`TAG_TYPES` in `shared/config/theme-types.ts`, which the spawn generator
reads too). A dungeon's pool is the union
of its tags' pools, and the pond's whole pool when that union is too thin
to fill the common tier at the first progress level
(`dungeonFishingPools`, `features/fishing/lib/dungeon-fishing-pools.ts`).
A pure Water species has no other type, so it is in no tag's pool, and the
`water` tag's own pool is empty: a water-only dungeon fishes the whole pond,
and Craggy Coast (water, rock) and Northwind Field (water, meadow) fish
their second tag. Six of the 104 dungeons fall back today: the five
water-only ones and Electric Maze. No new tier rule: the
progress gate (`opensAtLevel`) already does what the old `tier` field was
for, and `DungeonDef` has no tier.

**Seams.** The dungeon feature comes before fishing in `FEATURE_ORDER`, so
it cannot import `FishingService`. It asks a `DUNGEON_FISHING` token in
`core/services/fishing/`, whose default has no rod and catches nothing, and
`provideDungeonFishing()` in `features/fishing/` (called in `app.config.ts`)
provides the real one. The ground menu reads "water beside the leader" from
a small injectable of its own, not from `DungeonActionService`, whose
hand-built spec stubs would each need the new member.

Not part of this design: presence (`fs`) and ghost poses in a dungeon, the
wiki's spawn finder listing dungeon fishing, and a dungeon junk table.

---

## §3 Rods

Three rods, each a `Gate` (doc 21 §2.1) in `fishing.config.ts`, shown on the
Charter page under the pond (doc 19 §3.2):

| Rod | Gate | What it changes |
|---|---|---|
| **Old Rod** | the pond unlock itself | tiers 1–2 reachable; `rodRarityBonus 0` |
| **Good Rod** | `any[ rank ≥ 3, fishing.totalCatches ≥ 25 ]` | tier 3 reachable; `rodRarityBonus +1` weight step (§5.3); shorter bite wait |
| **Super Rod** | `all[ beat square.pond.lines-3, fishing.totalCatches ≥ 100 ]` | the legendary tier reachable (with the freed-Keeper rule, §5.2); `rodRarityBonus +2`; `fishShinyRodBonus` applies |

A rod is not an item in the bag; it is a record field
(`pmdTownRecords.fishing.rod`) so it cannot be lost, sold, or duplicated, and
so the Trade Post (doc 24) never has to decide whether rods trade. The Super
Rod's gate names the thread beat on purpose: the best rod is a *story*
reward — Whiscash's third line found — with the catch count as the slow path
(doc 21 §4.1).

Rod **skins** are prize-wall cosmetics bought with pond tickets (§7.3) and
stored as `fishing.rodSkin`; a skin changes the bobber color and the cast
particle, nothing else.

**Modifier stack.** Rods modify rarity the way `RecruitModifiers`
(`recruitment.ts:28-36`) modify recruit chance — a small additive stack,
resolved once at the bite:

```ts
export interface FishingModifiers {
  rodRarityBonus: 0 | 1 | 2;   // shifts weight from common toward rarer tiers, §5.3
  contestBonus: boolean;        // today's contest species gets ×fishContestWeight
  shinyBonus: number;           // 0 | fishShinyRodBonus; capped so the rate never beats fishShinyFloor
}
```

---

## §4 The minigame

Six phases, promise-sequenced on `CutsceneDirector` (`cutscene-director.ts`
— `wait`, `emote`, `exclaim` are already the right primitives) inside a small
`FishingSession` class in `features/fishing/lib/`. Input is collected by a
`FishingInput` adapter that listens to all three worlds: keyboard
(`Space`/`E`), pad (`LibGamepadButton.A` polled via `padButtonPressed`, the
Phaser-side world), and touch (a tap anywhere on the canvas, or the
on-screen A of `touch-controls`, which already synthesizes a pad press).
While a session is live, `isUiCaptured` returns true so the leader cannot
walk (the existing gate, `hub-world.scene.ts:296`).

| Phase | What happens | Timing key | Input |
|---|---|---|---|
| **Cast** | Leader plays the throw anim (`resolveAttackAnim('Throw')` fallback `Attack`), a bobber travels 2 tiles in the facing direction and lands with a ripple particle; log: "You cast your line." | `fishCastMs 600` | none |
| **Wait** | Bobber idles. Duration is a seeded draw in `[fishWaitMinMs, fishWaitMaxMs]` — **not** correlated with rarity, so wait length leaks nothing. Occasional fake nibbles (`fishNibbleChance` per second: bobber dips, no "!") | `fishWaitMinMs 1500` / `fishWaitMaxMs 6000` | pressing early reels in empty: "Nothing yet." — no penalty |
| **Bite** | The rarity roll happens **here** (§5.3). `director.exclaim(bobber)` — the "!" glyph, `EVT_Emote_Exclaim` SFX, `navigator.vibrate?.(60)` when a gamepad with haptics is active | — | — |
| **Strike** | The player presses after the "!". *(Retired: a 700 ms `fishStrikeWindowMs` timed this out; since 2026-11-20 the bite waits with no timer.)* | — | press = hooked |
| **Reel** | A tension bar (§4.1) for `fishReelDurationMs`, scaled by tier | `fishReelDurationMs` by tier: 2500 / 3500 / 4500 / 6000 / 8000 | hold to reel, release to slack |
| **Land / escape** | Landed: the species sprite leaps from the water (`loadPokemon(scene, id, name, {shiny})`), the catch dialog (§5.4). Escaped: splash, "The line snapped!" | `fishLandMs 900` | — |

### 4.1 The reel

The fish has a `pull` pattern: a seeded sequence of bursts
(`fishPullBurstMs 400–900`, `fishPullRestMs 300–800`, count by tier). While
the fish pulls and the player holds, tension rises at `fishTensionRise`
per second; while the fish rests and the player holds, tension rises at
`fishTensionRise * 0.4`; whenever the player releases, tension falls at
`fishTensionFall`. Progress toward landing rises only while holding
(`fishReelRate`), and drops slowly while slack (`fishSlackDrain`). Tension at
or above `fishTensionBreak` (1.0) snaps the line; progress at 1.0 lands the
fish. Rarer tiers pull longer and rest shorter; nothing in the reel changes
*which* species was rolled.

The bar is drawn by an Angular overlay (`overlays/fishing/`) — a
`role="progressbar"` for progress and a second for tension, each with a text
value, plus a live-region line ("Pulling!" / "Resting…") — so the state is
never color-only (§11).

### 4.2 The two settings, stated once

*(Retired 2026-11-20: there are no fishing settings now. The bite never
times out and every reel is the gentle one; see the update at the top.)*

Both live in profile settings and both are free of penalty:

- **Patient fishing** — the strike window stays open until the player
  presses; the "!" stays up, the bobber keeps dipping, the fish never leaves.
  This is WCAG 2.2.1 (Timing Adjustable) satisfied by *removing* the time
  limit rather than extending it, and the roll is identical.
- **Simple reel** — the reel phase becomes a single confirm after the strike;
  the tension bar is shown as a short animation only. Same odds, same catch.

Both default **off** on desktop and **on** when `TouchDeviceService`
reports a coarse pointer, because a 700 ms window on a phone screen with
touch latency is not a game, it is a reflex test.

### 4.3 Rarity, reaction and the reroll

Stated explicitly because it is the balance question: **the species is
rolled at the bite and the player's reaction never changes it.** A missed
strike or a snapped line loses *that* fish, and the next bite rolls fresh.
The alternative — keeping the same roll until landed — turns a rare bite into
a guaranteed catch after enough retries, which makes the reel meaningless for
exactly the fish where it should matter. Losing the fish is the cost; the
cost is capped by the bite having no time limit and the reel being the
gentle one for everyone (owner 2026-11-20; at first by the Patient and Simple
settings), and by the fact that no roll is ever *consumed* by a miss
(there is no daily cast cap, §9).

### 4.4 Assets needed

None exist on the CDN (`objects/` has no bobber, rod, or splash — doc 19 §8).
T3 ships with placeholders behind a `?debug`-visible label, the way the guild
interior does:

| Prop | Placeholder | Real asset |
|---|---|---|
| Bobber | 6 px red/white circle, `Graphics` | one 16×16 PNG, two frames (float / dipped) |
| Cast line | `Graphics.lineBetween` leader → bobber | none needed; keep the line |
| Splash / ripple | existing `particle/` — `Water_Splash` family (present in the manifest); ripple = scaled `Bubble` | none needed |
| Rod in hand | none (the throw anim covers it) | optional overlay per skin |

**Superseded 2026-09-20 — none of it is waiting on art any more.** See §4.5.

### 4.5 The pond vignette (2026-09-20)

The owner's note was *"the fishing UI could be a lot more professional. Right
now it's very simple and not pleasing to the eye. We should have better
animations, drawings/sprites, and a more visual experience than just text."*
That is a presentation ticket, and the table above is why the surface was text
in the first place: the CDN still has no bobber, rod or splash, and it is not
getting them for this.

**So the pond is drawn rather than placed.** `overlays/fishing/` now renders a
520x230 design-px vignette above the read-out panel, sharing one border with it
so the two read as a single window:

| Layer | How it is made | Phase it answers to |
|---|---|---|
| Sky + far bank + reeds | CSS gradients and two inline SVGs (a wavy bank path, five reed strokes with cattail heads) | always; reeds sway |
| Water | three drifting shimmer bands, two lily pads, a lit waterline | always |
| Rod | inline SVG — shaft, grip, two line guides — rotated about its butt by **the live tension value** | `reel` |
| Line | one SVG quadratic whose control point SAGS by `30 x (1 - tension)` and straightens to a glowing gold as the fish pulls | all |
| Bobber | four CSS spans (cap, belt, base, gloss); drops in on the cast, bobs on `wait`, sinks on `bite` | `wait` / `bite` / `reel` |
| Ripple rings | three staggered CSS ellipses; fast and bright on a bite, slow on a settle | all |
| Splash | eight droplets, each with its own vector | `bite` / `landed` / `escaped` |
| Fish silhouette | a blurred CSS ellipse that swims, and darts during a pull — **only mounted from the bite onward**, because before that there is nothing on the hook | `bite` / `reel` |
| Catch banner | a strip across the foot of the vignette: CDN **portrait** for a Pokemon (`PortraitLoaderService`, shiny asks variant `0001`), `item/<texture>.png` for a berry, a drawn glyph for pearls / flotsam / line | `landed` / `missed` / `escaped` |

The only binary assets involved are ones the app already ships. Nothing was
added to the CDN and no manifest changed.

**The machine did not move.** Every visual is a function of `phase()` and
`snapshot()` — the two readings the text UI already had.
`fishing-machine.spec.ts` and `fishing-roll.spec.ts` are unchanged and green;
no phase was added. The one service-side addition is `FishingService.lastCatch`,
a *presentation projection* of the roll the landing is already resolving
(species, size, rarity word, shiny, a junk label). Nothing reads it back —
deleting it would change no rule, which is the property that keeps it
presentation.

> **Status 2026-09-28 (docs audit):** true when written, not today.
> `fishing-machine.ts` and `fishing-machine.spec.ts` were deleted in
> `cc4b24a1` (2026-09-25, "make pond 3d-only"). The machine is now `features/fishing/lib/fishing-machine-3d.ts`,
> pinned by `fishing-machine-3d.spec.ts`; `fishing-roll.spec.ts` is still
> there.

**Three defects the screenshots found, which reasoning had not.** They are
listed because each was invisible in the code and obvious in a picture:

1. **The log never followed its tail.** `.log` keeps its scrollbar (doc 29 §8
   fences it as a transcript, not a chooser) — but parked at the top, so
   *"Landed a Horsea! (77 cm)"*, the entire payoff, was two lines below the
   fold. It now scrolls to the newest line on every append.
2. **The panel is translucent over a painted map.** `--hud-panel-bg` alone put
   a hedge behind the log and a well behind the gauges. The token still
   supplies the tint; an opaque plate under it supplies the contrast, and the
   gauge tracks stopped being 10%-white.
3. **The catch banner drew in Times New Roman.** The vignette is a *sibling*
   of `.panel`, not a child, so it inherited none of the panel's font, color
   or text shadow. It states its own.

### 4.6 Accessibility of the vignette

- **1.4.1 Use of color.** Every phase carries a glyph *and* a word
  (`· ~ ! ↑ ★ … ✕` beside the `story.fishing.ui.phase.*` sentence). The
  tension gauge's break band is a diagonal **hatch**, not a red region, and a
  strained bar changes its fill *pattern* as well as its outline — both
  survive grayscale. Both gauges print a numeric percentage next to their
  name, on top of their `role="progressbar"` values.
- **2.3.3 / 2.2.2 Motion.** Every `@keyframes` block states its travel as an
  offset multiplied by `--ui-motion-shift`, which `styles.scss` sets to 0 under
  `prefers-reduced-motion`. At 0 the scene is a still painting that still
  reads: the bobber sits, rings pulse in opacity only, the banner fades in
  without traveling — and the rod still bends, because the bend is the
  *tension reading* rather than an animation. `fishing-controls.spec.ts`
  asserts the invariant over the emitted stylesheet, so a new animation that
  forgets the token goes red instead of shipping.
- **Input parity is unchanged.** Keyboard `Space`/`E`/`Esc`, pad A/B through
  `LibGamepadService` (overlay-prefixed action ids), and pointer hold on the
  primary button, which keeps its 56 design-px box — 24 real CSS px at the
  shared magnification floor.
- **The vignette is `aria-hidden`.** Everything it draws — species, size,
  shiny, rarity, outcome — is already pushed to the log's `role="log"
  aria-live="polite"` region by the service, and announcing it twice would
  interrupt the transcript rather than add to it.
- **Design space.** The overlay is a child of `.overlay-wrapper`: raw
  1920x1080 px, `--ui-font-scale` on font sizes only, no `vh`/`vw` — the panel
  and the stage both measure `--ui-box-w`.

---

## §5 Pools and rarity

### 5.1 Generation — a script, not runtime

`scripts/generate-fishing-pools.ts` mirrors `scripts/generate-spawn-tables.ts`
and writes `features/fishing/config/fishing-pools.generated.ts`. The filter is the
spawn-table filter verbatim, with one clause changed:

```ts
for (const species of Dex.species.all()) {
  if (!species.exists) continue;
  if (species.num < 1 || species.num > MAX_SPRITE_ID) continue;   // 1025
  if (!hasSprite(species.num)) continue;                          // sprite-coverage.ts — else it renders as Substitute
  if (species.name !== species.baseSpecies) continue;             // base formes only
  if (species.isNonstandard && species.isNonstandard !== 'Past') continue;
  if (!species.types.includes('Water')) continue;                 // the one new line
  // Paradox and Ultra Beast tags: excluded outright (not "water Pokémon" in any sense the pond can justify)
  // Legendary / Restricted Legendary / Sub-Legendary / Mythical: kept, in the legendary tier
}
```

Measured against the current `@pkmn/dex` (before the sprite filter, which
removes a handful): **154 base-forme Water-type species**. Tiers by BST band,
reusing the bands `recruitBase()` already uses (`recruitment.ts:56-67`) so
the game has one notion of "how strong is this species":

| Tier | Rule | Count | Examples |
|---|---|---|---|
| 1 common | BST ≤ 320 | 40 | Magikarp, Wooper, Tympole, Wishiwashi |
| 2 uncommon | 321–420 | 34 | Staryu, Chinchou, Frillish, Clauncher |
| 3 rare | 421–500 | 45 | Lanturn, Golduck, Pelipper, Quagsire |
| 4 very rare | > 500, not tagged | 25 | Gyarados, Kingdra, Milotic, Dracovish |
| 5 legendary | tagged Legendary / Restricted / Sub-Legendary / Mythical | 10 (8 fishable, §5.2) | see §5.2 |

Excluded by tag: Iron Bundle, Walking Wake (Paradox). Whiscash himself is
tier 3 and catchable; he has opinions about that ("A relative. Distant.").

The generated file is `Record<poolId, FishingPoolEntry[]>` with
`{ species, dexNo, tier }`; pool `pond` is the whole list, and the dungeon
pools (§2.3, `FISHING_THEME_POOLS`) are theme-filtered subsets by the same
`TAG_TYPES` table. A spec asserts every entry has a sprite and every tier is non-empty.

### 5.2 The freed-Keeper rule

> **Retired 2026-12-06 (owner): legendaries are never fishable.** See the
> balance update at the top of this document.
>
> Whether the server could ever vouch for this rule's two facts (the rod
> and the freed Keeper), so that a pond catch could be sealed on the Guild
> Register, is answered in [doc 63](63-pond-eligibility-evidence.md)
> (2026-10-16): no server-owned record witnesses either, so pond catches stay
> unsealed and fail closed (doc 28 §3.1.13), and doc 63 recommends filing no
> pond implementation ticket.

A legendary or mythical is fishable only when **both** hold:

1. the player holds the **Super Rod** (§3), and
2. the player has **cleared the dungeon whose `boss.species` is that
   Pokémon** (`dungeon-registry.ts`, `DungeonDef.boss`; `ProgressService.isCleared(id)`).

This is doc 20 §8's cameo rule — a Keeper you have freed wanders through in
a good mood — applied to the water. It also settles the balance worry for
free: nobody fishes Kyogre before beating Kyogre, so the pond can never skip
the spine (MP-2, OFF-1: the gate is a local `cleared` predicate). The
Water-typed Keepers in the 104-boss registry, computed from the registry and
the dex:

| # | Dungeon | Keeper | Types | Tag |
|---|---|---|---|---|
| 9 | Northwind Field | Suicune | Water | Sub-Legendary |
| 18 | Stormy Sea | Kyogre | Water | Restricted Legendary |
| 27 | Spacial Rift | Palkia | Water/Dragon | Restricted Legendary |
| 32 | Miracle Sea | Phione | Water | Mythical |
| 33 | Waterfall Pond | Manaphy | Water | Mythical |
| 47 | Craggy Coast | Keldeo | Water/Fighting | Mythical |
| 55 | Steam Cave | Volcanion | Fire/Water | Mythical |
| 59 | Water Maze | Tapu Fini | Water/Fairy | Sub-Legendary |

Eight, and Manaphy is one of them — the spring keeper who thinks the pond is
beneath it. Catching Manaphy in Whiscash's pond after freeing it at Waterfall
Pond is the single best line the thread will ever get (§10). Lugia is
Psychic/Flying and is not on this list; the doc 13 sea scene is a Keeper
grieving *over* water, not living in it.

### 5.3 The roll

One roll, at the bite, on the seeded `gameplayRng` stream through the
`chance()/randInt()/pick()` helpers in `shared/lib/util/rng.ts` — **one
draw per helper call**, the CLAUDE.md rule, kept so the spec in §12 can count
draws. Weighted roulette is the `enemy-spawner.ts:65-73` shape.

1. **Tier draw.** `fishTierWeights` in `balance.config.ts`, defaults
   `[60, 28, 10, 1.9, 0.1]` for tiers 1–5. The spot's `tier` and the rod cap
   which tiers are *eligible*; ineligible tiers get weight 0 and the rest
   renormalize. `rodRarityBonus` moves weight rarer: each step multiplies
   tiers 3–5 by `fishRodRarityStep 1.5` and takes the excess from tier 1.
2. **Freed-Keeper filter.** Tier 5's candidate list is intersected with
   cleared Keepers; empty ⇒ tier 5 weight is 0 for this roll.
3. **Species draw.** `pick()` uniformly within the tier, except the contest
   species (§7.2) which is weighted `fishContestWeight 4` inside its tier.
4. **Shiny draw.** `chance(fishShinyChance + modifiers.shinyBonus)`.
5. **Junk draw** happens *before* 1: `chance(fishJunkChance 0.18)` yields a
   junk item (§6) instead of a Pokémon; junk never consumes a species roll.

That is at most five draws per bite, fixed order, so a replay from the same
seed reproduces the same pond.

### 5.4 Level 5, and what a catch is

> **Update 2026-12-06 (owner):** level 5, but never above the leader's
> level. See the balance update at the top of this document.

**All fished Pokémon are level 5.** The owner suggested it and it is right,
for three reasons the design can stand on:

- **The Pit precedent.** Pit prizes and the pit's own roster copies are
  level-5 instances already; the game has a settled meaning for "a fresh
  Pokémon".
- **Boss recruits stay the real one.** Recruit-on-revisit (doc 03) gives a
  Keeper at Keeper level. A level-5 Kyogre from the pond is a *pet you raise*,
  not a substitute — the spine's reward is untouched.
- **Roster pressure is the balance lever.** Storage caps by rank (`rank.config.ts`)
  mean the pond cannot flood the roster; the player curates.

A catch goes through the shipped path, with nothing added to the protocol:

```ts
await save.addToRoster(species, 5, {
  moves: await getDefaultMoveset(species, 5),   // level-5 level-up moves, up to 4 (modern lists since #6785)
  shiny,
  toStorage: true,                              // catches land in Kangaskhan's, never in the party
});
```

`addToRoster` (`save.service.ts:144`) rolls gender and stamps `recruitedAt`;
fishing adds `origin: 'pond'` to the roster entry (new optional field,
identity migration, and the same field the Trade Post will use for
provenance — doc 24). Recruitment's netcode comment (`recruitment.ts:5-13`)
applies verbatim: owner-authoritative, private roster, **no `caught` event
and none should be added**.

**Full storage.** `getStorageUsage()` (`save.service.ts:418`) is checked
*before* the cast. If storage is at cap, Whiscash says so and the cast still
happens — junk, records and the contest still count — but a Pokémon bite is
**refused with a line** at the land phase ("Kangaskhan's shelves are full.
It looked relieved, honestly.") and the fish swims off. The alternative,
a locked bin like `lockedQty` for items, would let the pond mint roster
entries past the cap; the cap is the balance, so it holds. Nothing is lost
silently: the log names the species that got away. A shiny is let go like
any other catch, and never held at the Guild Register (owner, 2026-12-22,
doc 93 §5.3).

### 5.5 Shiny

The owner asked for mainline rarity; the game's wild rate is
`shinySpawnChance 1/256` (`balance.config.ts:135`). Making a fished shiny
sixteen times rarer than a wild one would read as a bug, and the mainline
1/4096 assumes a player who can *see* the odds shrink through charms and
chains; this game has no such surface. **Decision: `fishShinyChance 1/1024`**
— four times rarer than the dungeons, so a shiny from the pond is an event —
with two modifiers that can never stack past `fishShinyFloor 1/512`:

| Modifier | Key | Value |
|---|---|---|
| Super Rod | `fishShinyRodBonus` | +1/1024 (→ 1/512) |
| Contest species, today | `fishShinyContestBonus` | +1/2048, applied only when the rod bonus is not |

Bounds for tuning: no lower than 1/2048 (a reasonable player never sees
one), no higher than 1/512 (the dungeon rate divided by two is the ceiling
before the pond outcompetes the dungeons for shinies). A shiny catch uses the
shipped legs: `loadPokemon(..., {shiny: true})` for the leap
(`pokemon-loader.service.ts:109-113`; falls back to the normal coat if the
species has no shiny pack — the pit rule, and the log still says shiny),
`addToRoster(..., {shiny: true})`, and the sparkle particle.

**Since 2026-12-19** (epic #85) the dungeons' wild rate is 1/1024, cut from
the 1/256 this section was decided against, and the pond's numbers were
left as they are. The pond's base rate now equals the dungeons', and the
Super Rod's 1/512 is twice it, which is past the ceiling above (see Open
items).

---

## §6 Junk and items

The junk roll (`fishJunkChance 0.18`) draws from a seeded table in
`fishing.config.ts`, weighted:

| Entry | Weight | What it is |
|---|---|---|
| Pearl / Big Pearl | 30 / 6 | sellable at Kecleon's (`sellPrice` from the registry; both need adding to `item-registry.ts`) |
| a berry (Oran, Pecha, Rawst, Sitrus) | 24 | existing items |
| Old Boot, Bottle, Driftwood, Rusted Can | 20 | **furniture pieces** — the doc 22 "found" source; each is a furniture item id |
| Heart Scale | 8 | future: move relearner currency; sellable meanwhile |
| **A line** | 12, only while `linesFound < 3` and the current beat allows | one of Whiscash's three lost lines (§10); a keyed story item, `story.square.pond.line.<n>` |
| Nothing (weeds) | remainder | "Just weeds. Whiscash looked at them for a long time." |

A junk bite skips the strike and reel: the "!" is a smaller "?" and the item
just comes up. Junk into a full bag goes to the locked storage bin the way
over-cap run loot does (`normalizeStorageOverflow`, `save.service.ts:436`).

**Size.** Every Pokémon catch rolls a cosmetic length:
`dexHeightCm × (0.7 + 0.6 × draw)` — one more draw, after the shiny draw, so
the order in §5.3 stays fixed. It exists for the log's "best" column and for
Whiscash to be unimpressed by.

---

## §7 The log and the contest

### 7.1 Records

`pmdTownRecords` (doc 19 §8) gains an optional `fishing` field:

```ts
fishing?: {
  totalCatches: number;
  bySpecies: Record<string, { count: number; bestCm: number; shiny: boolean; firstAt: string }>;
  rod: 'old' | 'good' | 'super';
  rodSkin?: string;
  linesFound: number[];          // 1..3
  contest: { dayKey: string; done: boolean };
  tickets: number;               // pond tickets, doc 19 §5.1
  junkFound: Record<string, number>;
}
```

Identity migration; all optional; carried in the save blob after M-A lands
(doc 19 §8). A guest and a signed-in player have the same log.

### 7.2 The daily contest

Whiscash names a fish of the day. It is derived exactly as the daily visitor
is — `hubVisitorForDayKey` in `@singularity/pmd-contracts` is the precedent —
by a pure function over the day key: `contestSpeciesForDayKey(dayKey)` picks
from tiers 1–2 of the `pond` pool with `hashString(dayKey + 'fish')`
(`shop.config.ts:45` is the FNV-1a already in use). The day key comes from
`DayCycleService` (doc 21 M-F) server-preferred, device clock otherwise, and
**the same species results either way** — that is the whole point of putting
the function in the contracts lib rather than the client. Catching it awards
`fishContestBonus 5` pond tickets once per day key (`contest.done`), on top
of the `fishCatchTickets` every catch gives. There is no leaderboard and no
server claim: doc 19 §5.1's rule — records and tickets, capped per day key,
identical solo — holds, and nothing here needs `pmd_daily_claim`.

### 7.3 The UI

One dialog, `PmdDialogFrameComponent` with a tab strip in the header slot
(the bulletin-board pattern): **Pond** (Cast, today's contest species,
Whiscash's line), **Log** (dex-style list: silhouette + "???" for uncaught,
sprite + count + best length + shiny mark for caught; `role="list"`, rows
keyboard/pad navigable via the dialog's roving focus), **Prize wall**
(rod skins, the aquarium furniture that displays up to six caught species in
your home — doc 22 —, and a "Whiscash's chair" cosmetic; prices in
`fishing.config.ts`). All strings `story.square.pond.*` and
`ui.fishing.*`, three locales.

---

## §8 Multiplayer

Fishing is doc 19 §5's **bucket 2**: the roll is yours, the roster is yours,
and a bystander sees a splash. Concretely:

- Presence gains `fs: 0 | 1 | 2 | 3` (idle / casting / bite / landed) — one
  more flat scalar in `PresencePayload` (`party-session.service.ts:71-104`),
  sent on phase change through `updateLocalStatus`, which broadcasts
  immediately.
- Hub ghosts (`spawnHubGhost`, `hub-world.scene.ts:782`) render the throw
  anim on `fs 1`, a bobber and "!" on `fs 2`, and the splash particle on
  `fs 3`. Nothing about *what* was caught crosses the wire; the log line
  "Teammate caught something!" is enough, and quick chat (doc 23) has "Nice
  catch".
- **As built**, `fs` has three values: 0 nothing, 1 line out, 2 a bite or a
  landing. At the pond's lake the others are seen fishing together on the
  shared pier (doc 108). Three more presence keys carry it: `fl` (what the
  angler is doing), `fc` (the Pokémon held up) and `fcs` (whether it is shiny).
  So what was caught does cross the wire now, for a Pokémon and only once it is
  landed. Its size, an item, and whether it was kept are never sent.
- **No shared RNG.** Doc 10 §2.1 rule 2 forbids local RNG feeding observable
  shared state; a splash is observable but not *state* — no peer can
  disagree with it in a way that matters. `Math.random` would even be
  acceptable here; `gameplayRng` is used anyway so a solo replay is
  deterministic.
- The pond is not a shared object. Eight anglers on one bank is fine and
  funny. Casting does not lock the station for anyone.

---

## §9 Balance

All keys in `shared/config/balance.config.ts` under a `fishing` group, with
the defaults this document assumes:

| Key | Default | Note |
|---|---|---|
| `fishCastMs` | 600 | |
| `fishWaitMinMs` / `fishWaitMaxMs` | 1500 / 6000 | uniform seeded |
| `fishNibbleChance` | 0.15 /s | fake dips |
| ~~`fishStrikeWindowMs`~~ | — | deleted 2026-11-20: the bite has no timer |
| `fishReelDurationMs` | [2500, 3500, 4500, 6000, 8000] by tier | |
| `fishTensionRise` / `fishTensionFall` | 0.55 /s / 0.7 /s | |
| `fishReelRate` / `fishSlackDrain` | 0.35 /s / 0.08 /s | |
| `fishTensionBreak` | 1.0 | |
| `fishTierWeights` | [60, 28, 10, 1.9, 0.1] | |
| `fishRodRarityStep` | 1.5 | per `rodRarityBonus` step |
| `fishContestWeight` | 4 | within its tier |
| `fishJunkChance` | 0.18 | |
| `fishShinyChance` | 1/1024 | §5.5 |
| `fishShinyRodBonus` / `fishShinyContestBonus` / `fishShinyFloor` | 1/1024 / 1/2048 / 1/512 | |
| `fishCatchTickets` / `fishContestBonus` | 1 / 5 | pond tickets |
| `fishTicketDayCap` | 20 | doc 19 §5.1 cap; solo and MP identical |

**Expected pace.** A full cycle averages ~9 s at tier 1 (cast 0.6 + wait
3.75 + strike ~0.4 + reel 2.5 + land 0.9 + dialog); call it 300 bites per
hour of dedicated fishing. With `fishJunkChance` 0.18, ~245 are Pokémon
bites; a novice misses some. Per hour, Old Rod: ~147 common, ~69 uncommon,
~25 rare; Good Rod adds tier 4 at roughly 5 per hour. **Legendary
expectation with the Super Rod:** tier-5 weight 0.1 of 100 → one legendary
bite per ~1000 Pokémon bites, about **four hours** of fishing per Keeper
bite, shared across however many Keepers the player has freed. That is rare
enough to be an event and short enough to be a goal; it is also *behind*
the Super Rod's two gates, so the earliest it can happen is well into the
game. A shiny at 1/1024 lands about once per four hours too, and a shiny
legendary is once per ~4000 hours — which is the mainline feeling the owner
asked for, kept for the one case where it should feel impossible.

**Storage pressure.** 300 bites/hour against a Bronze storage cap of 96 is
the real limiter, by design: the pond fills the shelves in half an hour and
the player must release, evolve, trade (doc 24) or rank up. Releasing is a
roster removal — the `removeFromRoster` path that does not exist today
(persistence report) is needed here first, and doc 24 needs it too; it is
part of T3 with a confirm dialog and a "Whiscash keeps it" line.

> **Status 2026-09-28 (docs audit):** `removeFromRoster` exists now —
> `SaveService.removeFromRoster(ids)` at `core/services/save/save.service.ts:891`,
> added in `73cf1c0a` (2026-09-11, #24, "roster cap + Set free"). The Set free
> action calls it from `team-management-dialog.component.ts:1738`, and
> `brobot-transfer.service.ts:214` is a second caller.

---

## §10 Story integration

The `square.pond` beats, all side-thread, all local, none spine-dependent:

| Beat | Trigger | Scene |
|---|---|---|
| `square.pond` | unlock gate true, next hub entry (`maybePlayStoryCutscenes` queue) | Whiscash is *there* — sitting where the gray prop was, mid-sentence, as if he never left. He asks the player to hold the rod "while I remember the next bit". E-tier, ~40 s, uses `runStoryScene` |
| `square.pond.lines-1/2/3` | a *line* comes up in the junk roll (§6) | Whiscash reads the line aloud — each is the end of one of his stories, and each is deliberately about somebody in the doc 20 cast (Ampharos young; the Kecleon brothers' first stall; Persian's one act of unexplained generosity) |
| `square.pond.super-rod` | `lines-3` + 100 catches | he hands over the Super Rod, which was under his chair the whole time: "I was sitting on it. That's where I keep things." |
| `square.pond.manaphy` | first Manaphy caught | one exchange, Manaphy furious, Whiscash serene. The thread's payoff |

**Ambient chatter** (doc 20 §5, config `hub-chatter.ts`): the
Whiscash/Manaphy pair as a two-speaker entry with `requires.beats:
['square.pond']`; a one-speaker Whiscash line keyed on `fishing.totalCatches`
bands (0 / 25 / 100 / 500) so the town notices you fishing; Kecleon (green)
complaining that pearls are "not a berry".

**Board notice** on unlock (`story.square.pond.notice`): *"The pond has a
fisher again. He would like it known that he was always there. — W."*

Keys, all three locales: `story.square.pond.{hint,closed,notice}`,
`story.square.pond.open.1-6`, `story.square.pond.line.1-3`,
`story.square.pond.superrod.1-3`, `story.square.pond.manaphy.1-4`,
`story.chatter.pond-spring.*`, `story.chatter.whiscash-catches.*`,
`ui.fishing.*` (phase messages, log labels, settings labels). The
`validate-story-keys` config-module reading (doc 20 §9) must land or these
are invisible to CI.

---

## §11 Accessibility (WCAG 2.2 AA)

- **2.2.1 Timing Adjustable** — there is no time limit to adjust: the bite
  waits for the strike, however long it takes, and the reel is one held
  button on the gentle numbers Easy reel used to give (owner 2026-11-20).
  Patient fishing and Simple/Easy reel, the settings this section first
  called for, are retired.
- **4.1.3 Status messages** — cast / nibble / bite / hooked / snapped /
  landed / escaped / storage-full all go to the hub message log's
  `role="log" aria-live="polite"` region as well as the canvas.
- **1.4.1 Use of color** — tension and progress are bars *with* text values
  and a live-region phrase; the bite is a glyph plus SFX plus haptic, never
  a color change alone.
- **Input parity** — keyboard `Space`/`E`, pad A, touch tap and the
  on-screen A all drive every phase; the pond dialog's tabs and log rows use
  the dialog service's roving focus and `LibGamepadService` actions
  (overlay-prefixed ids, the `hub-menu.component.ts:217-229` pattern).
- **Reduced motion** — the leap and splash respect the app-level opt-out
  (`--ui-motion-shift`); the bobber's dip becomes a static "!" frame.
- **No time pressure in menus** — the dialog has none; the contest has no
  countdown.

---

## §12 Tests

- **Pool generator spec**: every generated entry passes `hasSprite`; tiers
  1–5 non-empty; no Paradox/Ultra Beast tag; every tier-5 entry's species is
  some `DungeonDef.boss.species`, and the freed-Keeper filter with an empty
  `clearedIds` yields an empty tier 5.
- **One draw per roll**: wrap `gameplayRng` with a counter; a junk bite
  consumes 1 draw (+1 for the junk pick); a Pokémon bite consumes exactly 5
  (junk, tier, species, shiny, size). This is the multiplayer-determinism
  guard for fishing, alongside `combat-replay.golden.spec.ts`.
- **Rate spec**: with a fixed seed and 200 000 simulated bites, tier
  frequencies within ±5 % of `fishTierWeights` and the shiny count within a
  binomial 99 % interval of 1/1024; the same with `rodRarityBonus 2` and the
  floor holding at 1/512.
- **Reel sim**: a pure `stepReel(state, dt, holding)` function; assert a
  constant hold snaps at tier 5 and lands at tier 1, and an alternating
  hold/release lands every tier within `fishReelDurationMs × 1.5`.
- **Records**: `contest.done` resets on a new day key and not on reload;
  tickets cap at `fishTicketDayCap` per day key; `totalCatches` gates Good
  Rod at 25.
- **Storage-full**: cast with cap reached → junk still lands, Pokémon bite
  refused, roster unchanged, log names the species.
- **Contest day key**: `contestSpeciesForDayKey` identical for a server day
  key and a device day key that agree; a spec in `pmd-contracts` mirrors the
  visitor spec.
- **e2e** (deploy-time, not in automated jobs): open the pond, Cast, wait for
  the bite, strike once, and assert the roster gained a level-5 entry in
  storage.

## Definition of done

- [x] `pond` station, gray prop and closed line; unlock gate in `town-features.ts` as §1.2 — shipped (the pond now lives on the Landing, doc 32; `e2e/tests/landing-round-trip.spec.ts`, with the pier walk in `district-lane-reach.spec.ts`)
- [x] `fishing.config.ts` (spots, rods, junk table, prices) + `fishing-pools.generated.ts` + the generator script with its spec — shipped (`scripts/generate-fishing-pools.ts`, `fishing-pools.spec.ts`, `fishing.config.spec.ts`)
- [x] Bite roll and shared landing effects — `FishingService` owns rewards and records; `FishingMachine3d` owns the timed bite and single strike (#822)
- [x] Freed-Keeper rule enforced by a local `cleared` check; the eight Water Keepers verified against the registry in a spec — shipped (`fishing.service.ts:434` passes `progress.isCleared` as `isKeeperFreed`, applied at `fishing-roll.ts:53`; `fishing-pools.spec.ts:59` "pins the eight Water-typed Keepers of the registry")
- [x] Level-5 catches via `addToRoster(..., {toStorage: true})` with `origin: 'pond'`; storage-full refusal; roster release path — shipped (`fishing.service.ts:545-561`; `fishing.service.spec.ts:127,149`; release is the generic `SaveService.removeFromRoster`, `save.service.ts:879`, from the team dialog)
- [x] Shiny at `fishShinyChance` with the rod/contest modifiers and the floor — shipped (`fishing-roll.ts:89-95`: 1/1024, floored at `fishShinyChanceSuperRod` 1/512 for the Super Rod or the contest species, `balance.config.ts:1848-1849`; `fishing-roll.spec.ts:94,112`)
- [x] `pmdTownRecords.fishing`, the log tab, the prize wall, pond tickets with the day cap — shipped; #214 made the pond prizes placeable objects rather than receipts
- [ ] Daily contest species from a `pmd-contracts` pure function over the day key; identical offline
- [x] Presence `fs` field and ghost poses; no new protocol events — shipped with three values, and joined by the shared pier's `fl`, `fc` and `fcs` (doc 108 §5)
- [ ] All `balance.config.ts` keys in §9 present with these defaults
- [ ] `square.pond` scene + three lines + Super Rod + Manaphy beats, chatter entries, board notice, all keys in en/es/ja and validated
- [x] WCAG 2.2 AA per §11; **no Playwright in automated jobs** — still the rule, and it is repo-wide, not fishing-specific: e2e gates the deploy in CI

## Ticket decomposition

One ticket, **T3 — Fishing** (M), dispatched after T0 lands or behind a
temporary `townFeatures.pond` flag if before. The dungeon-water generation
ticket (§2.3) is separate and not part of T3.

**Touches** (declare narrowly so T3 runs beside T1/T2a; the hub scene lease
serializes with them, which is correct):
`src/app/features/town/scenes/hub-world/hub-world.scene.ts`,
`src/app/features/fishing/lib/**`,
`src/app/shared/config/fishing/fishing.config.ts`,
`src/app/features/fishing/config/fishing-pools.generated.ts`,
`scripts/generate-fishing-pools.ts`,
`src/app/shared/components/dialog/pond-dialog/**`,
`src/app/shared/components/overlays/fishing/**`,
`src/app/shared/config/balance.config.ts`,
`apps/pmd-online/public/i18n/**`.

**Acceptance criteria** (house format):

- The pond is a forgotten place until its gate holds, then a station; the
  unlock scene plays once and is i18n-keyed in all three locales.
- A full cast → bite → strike → reel → land cycle works on keyboard, pad and
  touch, and the strike has no time limit (the reel is one held button).
- Catches are level 5, land in storage with `origin: 'pond'`, use the
  level-5 learnset, and are refused with a logged line when storage is full.
- A legendary can only be rolled with the Super Rod and a cleared Keeper
  dungeon (spec).
- Specs cover the pool generator, the five-draw roll, the rate bounds, the
  reel sim, the records/day-key rules and the storage-full path.
- Presence carries `fs`; a spec on `PresencePayload` shape; no new intent or
  event kinds in `protocol.ts`.
- `pnpm exec eslint .`, `tsc --noEmit -p tsconfig.app.json`, `pnpm run test`,
  `pnpm run validate:story-keys` green. Skip Playwright (automated job).
- Report `git status --porcelain` in the handoff.

## Open items

What the Definition of done above still leaves open, read against the code on
2026-12-20. Rows it lists that shipped in another shape are noted, not listed
again: `contestSpeciesForDayKey` is a
pure function in `fishing.config.ts` over the server-preferred day key rather
than in `pmd-contracts`.

- none (proposed as a fleet ticket by job 10667) Whiscash's story scenes from §10: each of the three lines read aloud as it is found (`square.pond.lines-1/2/3`), and the Super Rod hand-over scene. Today the lines are a counter that marks one `square.pond.lines` beat with a log message, and the Super Rod gate reads that beat (§3).
- #7155 done: fishing in dungeon water (§2.3), a ground-menu Fish beside water that spends one turn, a 30% bite, at most 2 catches a floor, theme-filtered pools. Design (A), approved by the owner on 2026-12-22 and planned into build tickets under #7155. Every part of §2.3 is in: the contract, the two `BALANCE` numbers, the pools, the engine's `fish` action, the real provider, the scene's `onFish` with its log lines and floor cap, and the menu row. The engine and provider tickets landed before the scene's, so none is left open. The water half shipped (dungeons generate water since 2026-11-18).
- #8008: other players on the pond's lake (§8) are doc 108, which lists what is
  left of it.
- none (retired by the owner's 2026-12-06 balance update: legendaries are never fishable) The `square.pond.manaphy` beat of §10.
- none (superseded by the 3D lake, doc 44 and #822) The reel and tension keys of §9 (`fishTensionRise`, `fishReelRate`, `fishReelDurationMs` and the rest). The lake runs on `reel-sim.ts` and `BALANCE.fishReel`.
- none (the 2026-12-19 wild-rate cut left `fishShinyChance` 1/1024 and
  `fishShinyChanceSuperRod` 1/512 as they were, so the pond now meets or
  beats the dungeons for shinies, against §5.5's ceiling; retuning them is
  the owner's call and was proposed as a ticket in that pull request)
