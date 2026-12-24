# 41 — The dungeon gate as a world map

_Provenance: **written by an automated job as a proposal**, not by the owner — automated job #1047, 2026-09-22, from the owner's brief quoted below. **Design only: nothing under `src/` changes until the owner approves it and an implementation ticket exists.** Doc 18 is what happens when an automated job's proposal is read as a work order. Three questions for the owner are at the end (§11)._

**Status: W1 built (automated job #1074, 2026-09-22). §11 answered by the owner
the same day: Q1 keep the chain, Q3 keep the short labels, Q2 is the owner's
art decision and needs no code.** The art keys of §9 are wired
behind a per-asset load check, so W2 is an upload, not a code change. Audited
against `main` @ `38110cd`.

**W2 art: PUBLISHED.** The fourteen keys have been live on
`assets.tahatime.com` since 2026-10-04 07:46 UTC (`last-modified`). Checked
2026-10-13 (automated job #2841): all fourteen answer 200 and are byte-identical
to the package below, and the backdrop's ETag (R2's MD5) matches the file.
The paragraph below is the 2026-10-04 state, kept for its provenance.

**W3 art: PUBLISHED and switched on, 2026-12-22.** `sea.png`, `sky.png` and
`marker-party.png` answered 404 until that day, as intended. The owner approved
all three, and each now answers 200 with the bytes in the package (§4.3, §4.4).

Since 2026-10-13 the overlay also never shows the placeholder as the first
frame when the art exists: see §9 W2 "Loading".

**W2 art package: committed, staged, NOT published (automated job #2070,
2026-10-04).** The fourteen runtime PNGs — `backdrop.png`, `node-frame.png`
and the twelve emblems — are in the repo at
[`docs/reference/world-map-art/`](../reference/world-map-art/README.md), under
`feature/world-map/`, at exactly the keys `world-map.config.ts` names. They
pass the package's 92 checks (sizes, ≤64/≤32 Object-palette colors, binary
alpha, no matte, aligned idle pairs, three distinct silhouettes, stems ==
`WORLD_MAP_EMBLEM_KEYS`). **The CDN still has none of them**, so the shipped
game still draws the W1 placeholders until the owner runs the upload in that
README's §Publication. No runtime code changed. How the art was made — and
why it was not the generator route §11 Q2 recommended — is in §9 W2.

What W1 shipped, and where: `shared/config/town/world-map.config.ts` (+ spec, all
eight §2.4 items), `WorldMapOverlayComponent` in `.overlay-wrapper`,
`WorldMapService` (the scene's side), `WorldMapArtService` (the load check),
`DungeonSelectDialogComponent`'s `regionId` scope, and
`e2e/helpers/boot.ts`'s `openGateMap`. Three things differ from the text
below, each noted where it applies: the Pit sits at (138, 897), the Pit and
Raid nodes appear only once `tiny-woods` is cleared (when their rows did),
and the `?debug` flat-list escape hatch of §7.1 was not added — the flat list
is still the component's behavior with no `regionId`, but nothing in the
shipped game opens it that way.

_Revised 2026-09-22 after merging `origin/main`, which landed
`UI_OVERSIZE_TRACKING` (the design box is no longer clamped at 1920×1080 on
a big monitor) and doc 29 §6e (where a detail card may sit). Both changed
arithmetic this document depends on: §3.2's fit is no longer capped at 1,
§6.3's target sizes were recomputed — an earlier draft reported 47 real px
where the true figure is 24 on a portrait phone — and §3.3a moves the info
card out of the southern band it was covering._

Owner brief: *"make the game feel a lot nicer to progress through"* — replace
the dungeon gate's list with a world map: scenery, one node per region, paths
between connected nodes, grayed-out nodes for locked regions; selecting a node
opens that region's list.

Companion reading: [doc 21 §2](21-progression-web.md) (regions, threads,
gates — the data this map draws), [doc 29 §7a](29-retro-lists.md) (which
roving model a surface picks, and why there is never a third) and
[§6e](29-retro-lists.md) (where a detail card may sit, and why "beside the
thing you are reading" is the wrong answer), [doc 31 §3](31-decoration-objects.md)
(the art pipeline and the sheet spec), [doc 32 §2](32-town-districts.md)
(painted 1:1 maps at native 24 px, zoom 3), [doc 42 §2](42-art-backlog.md)
(the house format for a generation prompt),
`shared/config/ui-scale.config.ts` (design space vs screen space).

---

## §0 The one-paragraph design

The ten regions in `regions.config.ts:133` already carry everything a map
needs — a travel gate that says which region leads to which, a tier band, a
name and a traveler's rumor — and the gate renders them as ten header rows
at the top of a 104-entry scroll. This replaces that top level with a
**painted continent, fitted into the 1920×1080 design space**: twelve nodes
(ten regions plus the Pit and the weekly Raid), a dotted road drawn between
the nodes the gates actually connect, and an info card that states the focused
node's band, progress and — when it is shut — the reason its travel gate
gives. Selecting a node slides in **the list that exists today**, scoped to
one region: the same `appPmdCursorList`, the same dungeon rows, the same
confirm panel, eight to fifteen rows instead of a hundred and four. Nothing
about gates, unlocks, levels or launching a run changes. What changes is that
the first thing the gate shows you is a *place* with somewhere to go next,
instead of a scrollbar's worth of `???`.

---

## §1 What exists today, measured

`hub-world.scene.ts:2168` opens `DungeonSelectDialogComponent` — 1216 lines,
one CDK dialog, one flat `GateRow[]` (`:932`) windowed by
`appPmdCursorList`. In list order:

| Rows | What |
|---|---|
| 0–2 | `SpecialRow` — the Pit (`∞`) and the weekly Raid (`✨`), once `tiny-woods` is cleared (`:863`) |
| then | ten `GroupRow`s of `kind: 'region'` (`:959`), each expanded or folded |
| under each | its spine dungeons, then one `GroupRow` of `kind: 'route'` per thread (`:985`), then that thread's dungeons |

A shut region keeps its row, its rumor and its reason — doc 21 §2.2's "the
player can see there is a *there*". A shut region is **not** disabled: it is a
button that folds and unfolds, and the component says why in so many words
(`:519` — *"dimming an enabled control is a lie about its state"*). All of
that is right, and all of it survives below.

What does not survive is the shape. Ten regions, ten routes and 104 dungeons
in one column is thirteen pages at desktop size and, on a landscape phone,
**five rows of window** (`:685`). Doc 21 §2.5 promised "~9 regions, 3–8 doors
open at a time" and the data delivers it; the *presentation* still spends the
player's attention on scrolling past places they cannot go.

There is **no world-map art anywhere**. `local-assets/` holds sound only;
nothing on the CDN is a map of anything but a town district. Doc 14 §1 already
anticipates two features that would hang off one ("world-map recolor",
"story beacon on dungeon-select") and files both under "later".

---

## §2 The node graph

### 2.1 The derivation rule

A map node is a **region**. An edge from region A to region B exists when B's
`travel` gate names A — either directly (`{kind:'region', regionId:A}`) or
through a dungeon that belongs to A (`{kind:'cleared', dungeonId}` where
`placementFor(dungeonId).regionId === A`). `rank` branches are **not** edges:
a rank tier is a slow path that opens a region from anywhere (doc 21 §4.1),
so it belongs in the info card's reason line, never as a road from nowhere.

Applying that to `regions.config.ts:133`:

| # | Region | Travel gate names… | Edge from | Tiers | Dungeons |
|---|---|---|---|---|---|
| 1 | `the-hometown-wilds` | `ALWAYS_OPEN` | — (root) | 1–2 | 1–8 |
| 2 | `the-sealed-coast` | `frosty-forest`, `mt-thunder`, `mt-blaze` | 1 | 2–3 | 9–16 |
| 3 | `the-spine-of-the-sky` | region 2 + `surrounded-sea` | 2 | 3–4 | 17–25 |
| 4 | `the-riven-hours` | region 3 + `sky-tower` | 3 | 4–5 | 26–36 |
| 5 | `the-northern-reach` | region 4 + `hidden-land` (or the acorn road) | 4 | 4–6 | 37–49 |
| 6 | `the-lantern-marches` | region 5 + `darknight-relic` | 5 | 6–7 | 50–61 |
| 7 | `the-riftfall-isles` | region 6 + `spacial-cliffs` | 6 | 7–8 | 62–73 |
| 8 | `the-sunless-span` | region 7 + `murky-forest` | 7 | 8–9 | 74–85 |
| 9 | `the-hollow-crown` | region 8 + `deep-boulder-quarry` | 8 | 9–10 | 86–96 |
| 10 | `the-worlds-edge` | region 9 + `golden-chamber` | 9 | 10–10 | 97–104 |

### 2.2 The graph is a chain, and the map should say so

Every region names exactly its predecessor. **The ten regions form a single
line**, with `rank(n)` as a parallel escape at every step. There is no fork on
this map today, and drawing an imaginary one would be a lie about the game.

That is not a reason to abandon the map. A single winding road with ten stops
is the shape of almost every game this one is imitating, and the thing the
player gains is not branching — it is *seeing the road*: how far along it they
are, what the next stop is called, what the one after that looks like, and
why the gate ahead is shut. The list cannot show any of that at once.

It is, however, a question worth asking once before the art is drawn, because
the art is where a fork becomes expensive to add — see §11 Q1. **The map
renders whatever the config says**: the layout table in §3.3 is per-region
data, and a re-gated region is a coordinate change, not a rewrite.

### 2.3 Threads, the Pit and the Raid

- **Threads are not nodes.** All ten `ThreadDef`s (`regions.config.ts:288`)
  declare a `regionId`; a thread is a cluster *inside* one region, and doc 13
  §4's rule is that the spine never requires one. Promoting them to map nodes
  would double the focus order and add ten destinations that are one keypress
  into the region they already belong to. Instead a region with a thread draws
  a short **decorative spur** to a small pip — a stub of road with no landing,
  explicitly not focusable and not a control, whose whole job is to say "there
  is more in here than the road". The pip's meaning is stated in words in the
  info card ("1 route"), so nothing is carried by the spur alone.
- **The Pit and the Raid are nodes**, drawn in the home corner beside the
  Hometown Wilds and placed **first in the focus order**. They are the list's
  first two rows today for a stated reason (`:857` — *"a player's muscle
  memory for 'the top of the gate' survives the week's raid changing"*), and
  first-on-the-map is the same promise in a spatial idiom. They keep their
  glyphs (`∞`, `✨`), they keep skipping the party-confirm step, and the
  header caption that says "Pit open · Raid live" from page 13 is no longer
  needed — you can see both.

### 2.4 Where the graph lives, and the spec that keeps it honest

A new `shared/config/town/world-map.config.ts`, dependency-free like
`regions.config.ts` (type-only imports plus that module), holding **one row
per node**: id, kind (`region` / `pit` / `raid`), design-space `x`/`y`, the
label-side rule, the emblem key, and the terrain word the backdrop paints
there. Edges are **derived**, not authored — `worldMapEdges()` walks
`REGIONS[].travel` by the §2.1 rule.

`world-map.config.spec.ts` is what stops the picture drifting from the game:

1. every `RegionDef` has exactly one node and every node an existing region;
2. `worldMapEdges()` over the shipped config equals the §2.1 table — so
   re-gating a region turns the spec red and the layout gets revisited;
3. the graph is connected and rooted at `the-hometown-wilds`;
4. no two node centers are closer than `WORLD_MAP.minNodeGap` (189 design px,
   §3.3), so a coordinate edit cannot silently overlap two hit boxes;
5. every node's center, plus its 120 px hit box, is inside 1920×1080;
6. every `emblemKey` has an entry in the art table and vice versa;
7. no node's hit box — nor its label box, on the side the table declares —
   intersects `WORLD_MAP.cardRect` (§3.3a);
8. at every supported container width, the derived on-screen node size and
   gap satisfy SC 2.5.8 outright or by its spacing clause (§6.3's two
   formulas, asserted rather than recited).

---

## §3 Layout in the 1920×1080 design space

### 3.1 Where it mounts, and why not a CDK pane

The map is a **design-space overlay** — `app-world-map`, a child of
`.overlay-wrapper` in `base-ui-overlay.component.html`, mounted
unconditionally and owning its own visibility the way `app-fishing-overlay`
and `app-rhythm-overlay` do (it is reachable from the square and from the
Guild Grounds, so a `*ngSwitchCase` on scene key would mount it in one and not
the other — the mistake `app-hub-menu`'s comment already records).

It is deliberately **not** a CDK dialog pane, and the reason is the
magnification model (`ui-scale.config.ts`). A pane is screen space: it is
`zoom`ed by `--ui-magnification` and capped at `96dvw × 92dvh ×
--ui-dialog-zoom-inv`, so the authoring budget for a full-bleed map on a
1080p desktop is about 614×331 px — and at the player's 2× preference
(SC 1.4.4) it halves to 307×165. A fixed-layout picture cannot live in a box
that changes size with a text-size preference. Design space is sized to the
container instead (`--ui-box-w/h`), so a stage fitted into it lands at the
same real pixels at every preference. That is the invariant a map needs and a
pane cannot give.

The cost is that the map must register its own pad actions, as `hub-menu`
does, and must bail out of its own `document:keydown` while
`DialogService.hasOpenDialogs()` — because the second level (§7) *is* a
dialog, and two surfaces reading the arrows at once is the bug that pattern
exists to avoid.

### 3.2 Two layers: art is fitted, text is not

The stage is a **fixed 1920×1080 design-px box** scaled by one factor to fit
the design box — the DOM restatement of `Phaser.Scale.FIT`, which the canvas
under it already does. `--map-fit` is `min(boxW/1920, boxH/1080)`, measured
from the host element (CSS cannot divide two lengths) by an
`afterRenderEffect` + `ResizeObserver`, exactly as `pageSize="auto"` measures
its own box. Whatever the fit leaves over is filled with the scrim, so the
letterbox reads as part of the map.

**The fit is deliberately not capped at 1.** The design box is only
1920×1080 on a container that size: above the design canvas
`UI_OVERSIZE_TRACKING` (added 2026-09-22) splits the surplus, so a 2560×1440
monitor computes magnification 3.46 and a **2217×1247** design box. A
`min(1, …)` would pin the map at 1920×1080 inside that and letterbox it on
every monitor better than the one it was authored on — the opposite of what
the constant was changed to achieve.

Uncapping it also buys an exact property. A source pixel lands on screen at
`3 (the art's own ×3) × --map-fit × --ui-scale` device px, and since
`--map-fit` is a box ratio and the box is `container / --ui-scale`, the
scale **cancels**:

```
source pixel on screen = 3 × min(containerW/1920, containerH/1080)
```

— independent of magnification, of the player's preference, and of the
tracking exponent. At 1920×1080 that is **3**, at 2560×1440 **4**, at 4K
**6**: whole numbers on every common display, which is what keeps a pixel
grid from shimmering. It is also the number §6.3's target sizes fall out of.

Inside the stage, **do not multiply any length by `--map-fit`** — the
transform already applied it. This is the same trap as `--ui-scale` inside
`.overlay-wrapper`, and it is the reason the stage is one transform rather
than a per-element multiply.

The overlay then has **two layers**, and which one a thing belongs to is
decided by a single question — *is it a picture, or is it words?*

| Layer | Transform | Holds | Scales with the 1.4.4 preference? |
|---|---|---|---|
| **art** | `scale(--map-fit)` | backdrop, animated strips, the path SVG, node frames + emblems, the party marker | no — it always fills the container |
| **chrome** | none (plain design space) | node **buttons** (hit box + short label + visually-hidden full name) and the info card, whose last line is the hint row | yes — `calc(11px * var(--ui-font-scale))` etc. |

Chrome elements are positioned at `calc(var(--node-x) * var(--map-fit) +
var(--map-ox))`, so a button sits exactly on its emblem while its *text* is
free to grow. At the default preference both layers are at fit 1 and the
distinction is invisible; at 2× on a 1080p screen the emblems stay 120 real
px (120 design px × fit 0.5 × scale 2) and the labels go from 33 to 66.
Without the split, a map that always fills the screen would cancel the
text-size preference outright — which is the accessibility failure this
layout exists to avoid, and it is the reason the info card is chrome rather
than something drawn on the stage.

The same split is what lets the map benefit from `UI_OVERSIZE_TRACKING`
without being redesigned for it: on a 1440p monitor the art goes from ×3 to
×4 source pixels because the *container* grew, and the labels go from 33 to
38 real px because `--ui-scale` grew. Two different mechanisms, and neither
one has to know about the other.

At `--map-fit < 0.75` the labels are the first thing that collides, so below
that only the **focused** node shows one; the card carries every word at every
fit.

### 3.3 The node table

Design-space centers, all multiples of 3 so each lands on a whole source
pixel at ×3 (§4.1). `label: above` is the rule for any node below y = 880,
which is what keeps the two southern nodes' text off the bottom edge.

| Order | Node | x, y (design) | x, y (source) | Label | Terrain painted there |
|---|---|---|---|---|---|
| 0 | Pit | 138, 897 | 46, 299 | above | a shaft in the hillside west of town |
| 1 | Raid | 300, 999 | 100, 333 | above | a star over the southern sea |
| 2 | The Hometown Wilds | 420, 816 | 140, 272 | below | pine woods and low crags |
| 3 | The Sealed Coast | 639, 945 | 213, 315 | above | gray shore, a sealed door in the cliff |
| 4 | The Spine of the Sky | 891, 780 | 297, 260 | below | a ridge with weather *beneath* it |
| 5 | The Riven Hours | 1119, 906 | 373, 302 | above | a plateau cracked into offset slabs |
| 6 | The Northern Reach | 1425, 735 | 475, 245 | **above** | snowfield past a shifted boulder |
| 7 | The Lantern Marches | 1665, 531 | 555, 177 | below | wetland with lit lanterns |
| 8 | The Riftfall Isles | 1431, 321 | 477, 107 | below | islands hanging over open water |
| 9 | The Sunless Span | 1074, 405 | 358, 135 | below | flat country under permanent cloud |
| 10 | The Hollow Crown | 729, 300 | 243, 100 | below | a ring of pillars facing inward |
| 11 | The World's Edge | 399, 189 | 133, 63 | below | the painting stops — unpainted void |

Closest pair is Pit↔Raid at 191 design px; every other neighbor is ≥ 218.
No two road segments cross. (The first draft put the Pit at (141, 900),
which is 187 px from the Raid — under the 189 the spec asserts. Found by
that spec, item 4, and moved one source pixel up and left.)

Two decorative anchors, neither of them focusable: **Pokémon Square** at
(225, 870) — the road's origin, so the map starts where the player is
standing — and the **compass rose** at (120, 1030), in the one corner
nothing else claims.

### 3.3a The card's rect is reserved, and the nodes are laid out around it

The info card is fixed chrome in the **bottom-right**,
`WORLD_MAP.cardRect = {x: 1360, y: 850, w: 540, h: 200}`, and no node's hit
box may intersect it. That is a constraint on the *layout table above*, not
a placement algorithm — which is the opposite of how the hover popout
solves the same problem, and the difference is worth stating because the
popout's reasoning is what rules out the obvious alternative.

Doc 29 §6e settled it for a grid: a card **beside** a cell is where the next
cell is, "because every neighbor of a cell in a grid is another cell", so
the card leaves the cells entirely and anchors under the union of their
rects — the empty band a grid always leaves at the bottom of its container.
A map has no such band. Nodes are spread over the whole canvas on purpose;
there is nowhere a following card could go that is not somewhere a node
could be.

So the map inverts it: **the card's rect is fixed first and the nodes are
placed around it.** The original draft of this doc put the card across the
bottom of the stage, which put it squarely on top of four nodes — the Pit,
the Raid, the Sealed Coast and the Riven Hours, all of which live in the
southern band by design, because that is where the road starts. Moving the
card to the bottom-right clears all twelve: the nearest by x is the Riven
Hours (right edge 1179, against the card's 1360) and the nearest by y is the
Northern Reach (bottom edge 819, against the card's 850), whose label is
flipped to `above` in the table so its *text* clears too.

`world-map.config.spec.ts` asserts it (§2.4, item 7), which is the same
assertion `hover-detail-placement.spec.ts` makes for the grid — "the card's
rect intersects no cell's" — reached from the other end.

**As built (W1), the rect moved: `{x: 1500, y: 810, w: 400, h: 200}`, and
the Northern Reach went up to (1425, 735).** The rect above ran to 30 design
px off the bottom edge, and the chat pill — fixed, real px, drawn above the
whole overlay — owns the bottom-right 56 px of every screen, so the first
build drew the card's hint row underneath it. The card now ends 64 px
(`WORLD_MAP.pillClearance`) above the edge on the design canvas, and lifts
further on a smaller screen, where 64 real px is a larger share of the
stage. Starting it right of every node in the southern half (x 1500,
against the Northern Reach's right edge at 1485) is what makes that lift
safe:
`worldMapCardPlacement()` computes it and the spec (item 7c) walks every
supported container and preference asserting the lifted rect lands on no
hit box or label. Its lines pan rather than ellipse, so it never grows sideways; below
half the design canvas on screen it drops the hint row. On a container whose
letterbox under the stage is deep enough (a device-matched portrait canvas)
it leaves the stage for the letterbox instead.

### 3.4 Sketch 1 — level one

```
 ┌──────────────────────── the stage: 1920 × 1080 design px ─────────────────────────┐
 │ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ sky, 3 cloud layers, drifting ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~  │
 │                                                                                   │
 │              ◇World's Edge                                                        │
 │                ╲                                                                  │
 │                 `──────◆Hollow Crown                      ≈ ≈ ≈ ≈ ≈ ≈ ≈           │
 │                              ╲                           ≈  ◆Riftfall  ≈          │
 │                               `─────◆Sunless Span────────≈─'     ╲      ≈         │
 │                                                          ≈ ≈ ≈ ≈ ╲≈ ≈ ≈           │
 │                                                                   ╲               │
 │                                                                    ◆Lanterns      │
 │                                                                   ╱               │
 │                     ▲ ▲ ▲                    North Reach●────────'                │
 │                    ▲Sky Spine▲                         ╱                          │
 │                       ●──────╲                        ╱                           │
 │     ●Hometown────────╱        ╲                      ╱                            │
 │     │  ·                       ●Riven Hours─────────'  ┌── info card ───────────┐ │
 │    ∞Pit  `──────────●Sealed Coast                      │ THE NORTHERN REACH     │ │
 │      ╲    ╱                                            │ Region · Tiers 4–6     │ │
 │       ✦Raid  ≈ ≈ ≈ ≈ sea strip, 8 frames ≈ ≈ ≈ ≈ ≈ ≈   │ 9 of 13 open · 1 route │ │
 │  🧭                                                     │ ▸ You are here         │ │
 │                                                        │ A Open · B Back · ←/→  │ │
 │                                                        └────────────────────────┘ │
 └───────────────────────────────────────────────────────────────────────────────────┘

   ● open   ◆ open, every dungeon cleared   ◇ shut   ∞ Pit   ✦ Raid
   ───── road between two arrived regions      ····· road to a shut region

   The card is FIXED in the bottom-right and the nodes are laid out around it
   (§3.3a) — it never follows the cursor, so it can never cover the node the
   cursor is heading for. Its last line is the hint row; there is exactly one
   chrome rect on this screen, which is the one the layout spec reserves.
```

Focus order is the left column of §3.3, top to bottom: Pit, Raid, then the
ten regions in road order. Spatial order and focus order agree, which is
what makes "next" mean the same thing to a thumb and to a screen reader.

---

## §4 Art spec

### 4.1 The resolution, and why it is ×3

Doc 32 §2 fixed the town's look: PMDO ground maps are 1:1 paintings rendered
at **native 24 px with the camera at zoom 3**, so a player walking around a
district sees a 640×360 window of source pixels blown up into the 1920×1080
canvas. A world map painted at **640×360 source px and presented at ×3** is
therefore pixel-identical in density to the rest of the game. Anything else —
a 1920×1080 painting, or a 320×180 one at ×6 — reads as a different game's
art the moment it is next to the square.

So: **the art canvas is 640×360. Everything below is in source pixels.**
Motifs are drawn on a 24 px grid (a stand of trees is 1×1, a peak 2×2, the
Hollow Crown's ring 4×3) but the canvas is a **painting, not a tilemap** —
doc 32 §2's "the painting IS the map". There is no collision layer, no
object layer and no Tiled JSON: nothing walks on this map.

### 4.2 The backdrop — `feature/world-map/backdrop.png`, 640×360

One PNG. `feature/` is the CDN's hand-managed prefix
(`docs/asset-pipeline.md`), the same place `feature/district/north-v2.png`
and `feature/main-menu/*.png` live, so there is **no manifest and no ingest
category** — the game names the file, as `terrain-registry.ts:111` does.

Contents, top to bottom:

- **y 0–83** — sky. A vertical gradient plus static cloud banks. Painted into
  the backdrop so the map is legible with zero animated assets; the drifting
  strip (§4.4) lays over it.
- **y 84–359** — the continent and the sea, with the twelve terrains of §3.3
  at the source coordinates of §3.3. The south and south-east are open water;
  the north-west corner past the World's Edge fades to unpainted void (a flat
  `#0b0d1a`), which is the one place the art gets to say something the words
  cannot. *(As delivered, W2: `#181818`, the nearest Object-palette color —
  the brief kept the painting Object-only — and the CSS placeholder keeps
  `#0b0d1a`.)*

Rules, from doc 31 §3's sheet spec, adapted for a painting:

| | |
|---|---|
| Palette | ≤ 64 colors, PMDO palette family; the eight region terrains must be distinguishable **in grayscale** (SC 1.4.1 — the node states are carried by shape and words, but the *scenery* should not need color either) |
| Light | top-left, consistently, across the whole canvas |
| Outline | the painting has no global outline; **props and emblems** drawn on it keep doc 31's 1 px gray-purple outline |
| Shadow | soft gray ground shadow baked under every raised landform |
| Seams | none — this is one image, not tiles |
| Text | **none**. Every word on this screen is DOM text in the chrome layer, so it is translatable and resizable |

### 4.3 The node marker — frame + emblem

A node is two sprites, drawn centered on the node's source coordinate:

- **`feature/world-map/node-frame.png`** — 240×40, a horizontal strip of six
  40×40 frames: `locked·a`, `locked·b`, `open·a`, `open·b`, `cleared·a`,
  `cleared·b`. Two frames per state, cycled at 4 fps for a gentle idle;
  reduced motion pins frame `a`. The three states must differ in **silhouette**,
  not just in color:

  | State | Silhouette |
  |---|---|
  | locked | a squat gray **cairn** with a padlock notch cut into it |
  | open | a round **signpost ring**, wood and brass, standing proud |
  | cleared | the same ring with a **star** set into its top arc |

- **`feature/world-map/emblem/<node-id>.png`** — 32×32 each, transparent,
  drawn inside the frame. Twelve files:

  | File | Drawing |
  |---|---|
  | `the-hometown-wilds.png` | two pines over a crag |
  | `the-sealed-coast.png` | a sealed stone door, half-buried in shingle |
  | `the-spine-of-the-sky.png` | a peak with a cloud band *below* its summit |
  | `the-riven-hours.png` | a cracked clock face, the halves offset |
  | `the-northern-reach.png` | a snow-capped boulder, shifted aside |
  | `the-lantern-marches.png` | a lit lantern over reeds |
  | `the-riftfall-isles.png` | a small island with nothing under it |
  | `the-sunless-span.png` | a sun behind flat unbroken cloud |
  | `the-hollow-crown.png` | five pillars in a ring, seen from above |
  | `the-worlds-edge.png` | a torn parchment edge |
  | `pit.png` | a dark shaft mouth with a descending stair |
  | `raid.png` | a four-point star with a tail |

  A **locked** node draws its emblem as a flat silhouette in the cairn's gray
  — one sprite, one filter, no second art file.

- **`feature/world-map/marker-party.png`** — a 48×32 sheet: two 24×32 frames
  side by side, 247 bytes. A straight red arrow with a light rim, drawn
  pointing down. Frame 2 is frame 1 one pixel lower, so the arrow nods at the
  region. The owner's pick of 2026-12-22 (#7476), after turning down a flag
  ("confusing if people don't know what it is") and three curved arrows ("more
  straight and not curve as much"). The brief, the prompts, the two other
  arrows and the measured fit are in
  [the art order](../art/orders/2026-12-22-world-map-party-marker.md).

  **The word is text.** YOU / TÚ / きみ (`world_map.you`), bold red on the
  arrow's light rim, is drawn by the map in its chrome layer and never part of
  the PNG (§4.2's "Text: none" rule). It stays upright, and it is hidden from
  a screen reader, because the node's own name already says "You are here".

  **Where it stands** (`worldMapMarkerPlace`). The tip stops 96 stage px from
  the node's center, outside the scope ring and the story halo, and the map
  turns the arrow about it. It points down everywhere but in two regions,
  which have no room above for the word: down-left at the World's Edge, and up
  at the Northern Reach. When the label plate is on the arrow's side, the
  arrow stands past the plate. It keeps clear of the emblem, the request pins
  and a teammate's flag.

  **Live since 2026-12-22.** Its row is `WORLD_MAP_MARKER` in
  `world-map.config.ts` (file, frame size, tip, 2 frames at 2 fps), under the
  strips' rule (§4.4): `shipped` is true only for a file on the CDN, so the
  game never asks for a key that would 404. `WorldMapArtService` asks for it
  after the backdrop has loaded, and the map never waits for it. On an open
  that comes before the file has loaded, or if it fails to load, the map draws
  the **same arrow in CSS** in the same place, with the word.

### 4.4 Animated strips — optional, and the map works without them

Same shape as the Landing's sea (`public/maps/south.json`'s `animLayers`): a
**vertical stack of N full-region frames**, a region rect, a frame length. The
sea is one, and it is opt-in:

| File | Region (source px) | Sheet | Frames | Rate |
|---|---|---|---|---|
| `feature/world-map/sea.png` | `{x:156, y:300, w:276, h:60}` | 276×480 | 8 | 8 fps |

**The owner's answers, 2026-12-22.** The sea's drawing is approved (#7474),
and so are the drifting clouds, as shown (#7475). Both files went to the CDN and
both rows of `WORLD_MAP_STRIPS` were switched on that day. They are asked for
after the backdrop, and each open draws one picture (§9 W2, "Loading"), so on a
cold cache they may first show on the second open.

The sea is rendered as a `<div>` at the region rect with `background-image` and
`background-position-y` stepped by `animation: … steps(frames) infinite` —
no per-frame JavaScript. Reduced motion drops the animation, leaving frame 0.
Since 2026-12-22 (#7470) that is `prefersReducedMotion()`
(`shared/lib/motion/reduced-motion.ts`), not a media query, so the in-game
setting reaches it too (§8).

**The sky drifts instead** (owner, 2026-12-22: clouds "should slowly be moving
and looping, not changing sizes in place"). `feature/world-map/sky.png` covers
`{x:0, y:0, w:640, h:84}`, and its 640×336 sheet is four still rows: the sky
without its clouds, then the far, middle and near clouds. Each layer is moved
sideways by `transform`, 560, 640 and 720 source px in one 240 s loop, and is
drawn twice that far apart, so the loop closes. The first row is also the
mask that keeps the clouds behind the torn edge, the pillars and the isles.
Under reduced motion (`prefersReducedMotion()` again) the layers are left out:
at rest they are the painting again. The order, the numbers and the check are in
`docs/art/orders/2026-12-22-world-map-sky-strip.md`.

A missing strip is not a hole: the backdrop already paints sea and sky under
it, so the overlay checks the image loaded and simply does not mount the
`<div>` otherwise.

### 4.5 The roads are **not** painted

Painting the roads would freeze their state. They are an **SVG layer** in the
art layer, one `<path>` per derived edge, drawn between node centers with a
mid-point control so the road curves rather than ruling a line.

To keep them from looking like vector art dropped on pixel art:
`shape-rendering: crispEdges`, `stroke-linecap: square`, `stroke-width: 18`
(6 source px × 3) and `stroke-dasharray: 18 18` — a trail of square pips, the
idiom PMD's own sky map uses.

| Edge state | Stroke |
|---|---|
| both ends arrived | solid gold pips, full opacity |
| target shut | gray pips at 45%, and half the pip length |
| the **next** road (from the furthest arrived node to the first shut one) | gold pips with a 2 s traveling highlight; static and brighter under reduced motion |

**As built (2026-12-22, #7470).** The highlight is a second `<path>` over the
next road's own curve (`.road-highlight`): one pale dash (`#fffbe6`), 14% of
the road long and as wide as the road, running from the arrived end to the
shut one in 2 s, at a constant speed, over and over. The gap behind it is as
long as the road, so there is only ever one dash. Under reduced motion that
path is not drawn at all, and the next road's own pips turn from gold to the
same pale color, so it still stands out from the roads already traveled.

The spur to a thread pip is the same stroke at half width, always gray, never
highlighted — it is decoration and must not read as a route.

`aria-hidden="true"` on the whole SVG: every edge it draws is also stated in
the card's reason line ("Travel to The Sunless Span first"), so announcing the
geometry would be noise.

### 4.6 Byte budget

| | |
|---|---|
| `backdrop.png` 640×360, ≤64 colors | ~90 KB |
| `sea.png` 276×480 | ~60 KB |
| `sky.png` 640×336 | ~45 KB |
| `node-frame.png` 240×40 | ~4 KB |
| 12 × `emblem/*.png` 32×32 | ~12 KB |
| `marker-party.png` 48×32 | ~1 KB |
| **total** | **~210 KB**, once, cached |

Loaded via `AssetService.getAssetUrl`, never by the preloader — the title
sequence's budget (doc 40 §1) must not grow for a screen the player may not
open this session. _Revised 2026-10-13:_ it was lazy on the map's first
open, which made the first open the placeholder followed by the painting
(owner: "very jarring"). The square now starts it as it comes up
(`HubWorldScene.onDistrictReady`). The title sequence still pays nothing,
and the 64 KB actually shipped has usually landed by the time the player
reaches the gate.

---

## §5 Node states

Four visual states, and **none of them is carried by color alone** (SC 1.4.1)
— each is a different silhouette, and each is also a word in the card.

```
        SHUT                     OPEN                    CLEARED                CURRENT
   ┌───────────┐            ┌───────────┐            ┌───────────┐          ┌───────────┐
   │   ▄▄▄▄▄   │            │  ╭─────╮  │            │  ╭──★──╮  │          │  ╭─────╮  │
   │  █ ▓▓▓ █  │            │  │ ▟▓▙ │  │            │  │ ▟▓▙ │  │          │  │ ▟▓▙ │↙ │
   │  █ ▓▓▓ █  │            │  │ ▜▓▛ │  │            │  │ ▜▓▛ │  │          │  │ ▜▓▛ │  │
   │  ███████  │            │  ╰──┬──╯  │            │  ╰──┬──╯  │          │  ╰──┬──╯  │
   └───────────┘            └───────────┘            └───────────┘          └───────────┘
   gray cairn,              brass ring,              ring + star            ring + YOU arrow
   padlock notch,           emblem in color          in the top arc         (marker-party)
   emblem as silhouette
        ·····                    ─────                    ─────                  ─────
   road in, dotted gray     road in, gold            road in, gold          the highlighted
                                                                            road leads on

   FOCUS (any state): a 6 px --pmd-gold ring drawn 3 px inside the hit box —
   styles.scss's one focus idiom, unchanged, so it is the same cursor the
   lists and buttons use.
```

- **Shut** is still a **button and still enabled.** Activating it opens that
  region's list, which is where its rumor and its per-dungeon reasons live.
  This follows the shipped rule verbatim
  (`dungeon-select-dialog.component.ts:519`): a shut *region* is fully
  actionable, so it is not dimmed and it is not `aria-disabled`. Only its
  emblem is desaturated, because the emblem is decoration.
- **Cleared** means every dungeon in the region is cleared — not merely
  arrived. It is the only state the list has no equivalent for today, and it
  is the cheapest "you did a thing" the map can give.
- **Current** is the region the player last set out to: a run in a place in
  it, or a visit to its map. A player replaying an early region is marked
  there. `WorldMapHereService` holds it. From 2026-11-18 it lasted for the
  session; since 2026-12-22 it is **kept on the device, per save slot**
  (localStorage, `pmd.worldMap.here`), so it survives a reload.
  - *What stamps it.* The gate's answer, and every run launched from the
    square (`HubWorldScene.changeScene`): a followed, rejoined or resumed run
    never passed this player's gate and counts too. A run that stands on no
    region (the Pit, a raid, a seeded run, a story run) leaves the marker
    where it was.
  - *The dungeon beside it.* A run launched from the square also records its
    dungeon (`pmd.worldMap.lastDungeon`, same rules), and the gate opens on
    it next time (doc 69 §4).
  - *The fallback.* When nothing has been set out to yet in this slot on this
    device, or the kept region is one the save has not arrived in, it is the
    furthest region in config order that `isRegionArrived()` reports
    (`worldMapCurrentRegion`). The next road still leaves the furthest
    region, wherever the player stands.
  - *How it is drawn.* The marker of §4.3: a red arrow that points at the
    region, with the word YOU. The flag in the sketch above is the first
    design.

---

## §6 Navigation

### 6.1 The list is the road; the arrows point at the screen

> **Amended 2026-10-05 (owner).** The arrows used to step along the road,
> which this section argued for below. On the top row the road runs
> right-to-left, so Right moved the cursor LEFT: "it should respect more of a
> grid like navigation where i can move up down left right instead of just
> next/previous." The arrows, WASD and the d-pad now move to the nearest node
> in that direction on screen; the LIST order, Tab/Shift+Tab, Home/End and
> L1/R1 still follow the road. The struck reasoning is kept for the record.

The map is **not** a third roving model (doc 29 §7a's fence). It is an
`appPmdCursorList` — same directive, same `PmdCursorSlot`, same
`aria-posinset` arithmetic — whose rows happen to be absolutely positioned
instead of stacked:

```html
<ul class="nodes" [appPmdCursorList]="nodes()" [pageSize]="nodes().length"
    arrowsOut="pass-all" [ariaLabel]="mapLabel()">
```

- `pageSize` is the node count, which is the documented opt-out
  (`pmd-cursor-list.directive.ts:177` — "an explicit opt-out for an
  independently bounded surface"). Twelve nodes on a 1920×1080 stage is
  exactly that: the surface is bounded by the stage, not by the rows.
  There is no rail, because there is never a second page.
- `arrowsOut="pass-all"` because the map is not in a dialog (`:201`) and
  aims every arrow itself: all four reach the overlay's own
  `document:keydown`, which asks `nearestInDirection`
  (`shared/lib/input/nearest-in-direction.ts`) for the node that way — a
  candidate within ±60° of the arrow, scored by distance plus its offset off
  the axis, the earlier node winning a tie — and moves the list's cursor
  there with `stepTo`. Nothing that way: the cursor stays, never wraps.
  Every node of the real layout is reachable by some arrow, with and
  without the Pit and Raid; `nearest-in-direction.spec.ts` holds that.
- The list itself is unchanged, so the DOM order, `aria-posinset` and the
  accessible names are still the road's — and Tab/Shift+Tab step one node
  along it, leaving the road at either end the browser's way.

**~~Why all four arrows do the same thing.~~** *(Superseded 2026-10-05 — see
the note above.)* The graph is a chain (§2.2): every
node has one predecessor and one successor, so "the next node" is never
ambiguous and "up and to the right" never has to be resolved. A 2D nav model
over a 1D graph would invent choices the data does not contain — and it is
precisely the third roving model doc 29 §7a exists to prevent. If the graph
ever forks (§11 Q1), the honest upgrade is `@angular/aria`'s grid, not a
bespoke nearest-neighbor walk.

### 6.2 The bindings

| | Keyboard | Gamepad | Touch |
|---|---|---|---|
| move to the nearest node that way | ←/→/↑/↓, WASD | D-pad | — |
| one node along the road | Tab / Shift+Tab | — | — |
| jump to the ends | Home / End | L1 / R1 | — |
| open the region | Enter / Space | **A** | tap the node |
| back to the square | Escape | **B** | the ✕ in the corner, or tap the scrim |

Pad actions are registered by the overlay, as `hub-menu.component.ts:458`
does, and released on destroy. The overlay's keydown returns immediately when
`DialogService.hasOpenDialogs()` is true, so while the region panel is open
the panel owns every key — there is never a moment when two surfaces both
answer an arrow.

Opening the map puts focus on the **current** node (§5), not on node 0. That
one line is most of "feels nicer to progress through": the screen opens where
you actually are.

### 6.3 Touch

A **tap opens** the region, one gesture, matching what a tap on a list row
does today. The info card is populated on `pointerdown`, so the summary is
on screen for the moment the panel takes to slide in.

There is **no pan and no pinch.** The map is one screen by construction; a
pan would break the fixed correspondence between a hit box and the emblem
under it, and there is nothing off-screen to pan to.

Hit boxes are **120 × 120 design px**, centered on the node, never closer than
189 design px apart — the emblem's own size and the layout's own minimum gap,
so the target and the art cannot drift apart.

On screen both of those are multiplied by `--map-fit × --ui-scale`, which
§3.2 showed is just `min(containerW/1920, containerH/1080)`. So the real
target size is **a fixed fraction of the container** and nothing else:

```
node   = containerW / 16      (width-bound; containerH / 9 when height-bound)
gap    = containerW × 0.0984
```

| container | node | gap |
|---|---|---|
| 3840×2160 | 240 px | 378 px |
| 1920×1080 | 120 px | 189 px |
| 1366×768 | 85 px | 134 px |
| 844×390 — landscape phone | 43 px | 68 px |
| 390×844 — portrait phone | 24 px | 38 px |
| 320×568 — narrowest supported | 20 px | 31 px |

SC 2.5.8 asks 24 × 24 CSS px, and the node meets it outright on any
container at least **384 px** wide. Below that it is carried by the same
criterion's **spacing exception**: a 24 px circle centered on each node
intersects no other node's circle for as long as the gap exceeds 24 px,
which holds down to a 244 px container — comfortably under the 320 px the
app supports at all. So the map passes at every size, by the criterion
outright on all but the narrowest phones and by its spacing clause there.

This corrects an earlier draft of this section, which multiplied 120 design
px by `--ui-scale` alone and reported 47 px. That dropped `--map-fit`, and
the fit is exactly the term that shrinks on a phone: the portrait design box
is 1000 design px wide (`3 × UI_REFLOW_WIDTH / 0.96`, whatever the handset),
so the stage is fitted to about half size before `--ui-scale` is applied at
all. The real number is 24, not 47, and the difference is the whole margin —
which is why the two lines above belong in `world-map.config.spec.ts` as an
assertion over the supported container widths rather than in prose.

---

## §7 The second level: the region list slides in

### 7.1 What it is

`DungeonSelectDialogComponent`, **scoped to one region**. The component gains
one thing — a `regionId` read from `DialogConfig.data` — and `rows()`
(`:932`) builds from one `RegionDef` instead of looping `REGIONS`:

| Row | Today | Scoped |
|---|---|---|
| Pit / Raid `SpecialRow` | rows 0–2 of the list | **gone** — they are map nodes (§2.3) |
| region `GroupRow` | ten of them, collapsible | **gone** — the region is the panel's title |
| spine `DungeonRow`s | under the expanded region | unchanged |
| route `GroupRow` + its dungeons | under each region | unchanged, still collapsible |
| confirm panel | `confirming()` | unchanged |

Everything else is byte-for-byte what ships: the lock reasons, the level
ranges, the mission markers, the boss silhouette, the short-viewport row at
`max-height: 500px`, the confirm panel and its online-expedition branch.
The list goes from 104+ rows to **9 for the Hometown Wilds** (6 spine + 1
route header + 2 route dungeons) and 8–16 elsewhere — one page at desktop
size, two on a phone.

**With no `regionId`, the component behaves exactly as it does today.** That
is deliberate: the flat list stays as the fallback if the map's art fails to
load, as the `?debug` escape hatch, and as the thing e2e can drive while the
map is still being built.

### 7.2 How it arrives

> **Superseded; note of 2026-12-22.** The docked panel below is gone. It went
> with doc 69 §4.0's one surface (2026-11-03): the map is a view inside the
> Set Out dialog, and pressing a node switches that dialog to its List view,
> scoped to the region. So nothing docks over the map, dims it or covers a
> node, and there is no `pmd-dialog-pane--dock-*` class. **The slide now
> belongs to the gate's list** (built 2026-12-22, #7472, `enterFrom` in
> `SetOutDialogComponent`). The list comes in from the side away from the
> pressed node: from the right for a node left of the map's center, from the
> left for any other. It travels 12 px and fades in, over 160 ms, and under
> reduced motion only the fade is left. Only a node's press plays it, never a
> tab or the List / Map toggle, and focus does not wait for it. The rest of
> this section is the design as W1 built it, kept for the record.

It is a **CDK dialog**, opened through `DialogService` from the map. That
buys the whole input contract for free — B/Escape closes it back to the map,
the pad walks its controls, `claimInput` already handles a row menu opened
inside it — and it is the reason §3.1 accepts the overlay having to defer its
own keydown.

It arrives from the **side away from the node**, so the node you just pressed
stays visible: a node left of center slides the panel in from the right, and
vice versa. One `panelClass` (`pmd-dialog-pane--dock-left` / `--dock-right`)
sets the CDK position and a 160 ms `translateX` + fade; under reduced motion
it is the fade alone. The map behind it dims to 55% and the chosen node keeps
its focus ring, so closing the panel lands the cursor back where it was.

**Why this panel may cover nodes when the info card may not** (§3.3a). Doc 29
§6e's rule is about a card that appears while the pointer is *browsing*:
there, anything adjacent is somewhere the cursor is about to be, so the card
has to leave. This panel is modal — it dims the map, takes the arrows, and
until it closes there is no next node to travel to. Covering half the
continent costs nothing because nothing behind it is reachable. The only
node that must stay visible is the one the player just pressed, which is
exactly what choosing the far side guarantees. Same criterion, opposite
answer, because the two surfaces appear at different moments.

Closing carries the chosen `DungeonDef` — or nothing — back out through the
map, which resolves the same promise `hub-world.scene.ts:2182` already
subscribes to. **The launch path does not change.**

**As built (W1): the far side keeps an EDGE node in view, not every node.**
The scoped panel is the gate dialog's own 440 px, zoomed by the
magnification — about 69% of the screen's width at every size (1320 of 1920
at 1080p, 880 of 1280 at 720p). So the far side keeps a node near either end
of the continent fully clear, and a node in the middle third (the Sealed
Coast, the Spine of the Sky) partly under the panel's leading edge. Nothing
is lost in words — the panel's title is the region's name — but the promise
above holds for the edges only. Closing it properly means a narrower scoped
panel; the dialog's rows are sized for 440 px and that is a list-layout
change this ticket did not make.

### 7.3 Sketch 2 — level two

```
 ┌────────────────────────────────────────────────────────────────────────────┐
 │  ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ (map, dimmed to 55%) ~ ~ ~ ~ ┌────────────────────┐│
 │   ◇World's Edge                                       │ THE HOMETOWN WILDS ││
 │     ╲          ◆Hollow Crown                          │ Region · Tiers 1–2 ││
 │      `────────'    `───────◆Sunless Span   ◆Riftfall  ├────────────────────┤│
 │                                             ╲         │  1 Tiny Woods   ★  ││
 │                                              ◆Lantern │    Boss: Bidoof    ││
 │        ▲Sky Spine                    ●North  ╱        │             Lv 3–8 ││
 │          ●                          ╱ ───────'        │  2 Frosty Forest   ││
 │   ╱─────' `────╲      ╱────────────'                  │    Boss: ???       ││
 │ ╔═╗                ●Riven Hours                       │            Lv 5–11 ││
 │ ║●║Hometown ← the pressed node keeps its ring          │  3 Mt. Thunder     ││
 │ ╚═╝  ·                                                │  …                 ││
 │  ∞Pit  ●Sealed Coast                                  │  ▸ The Crater Dare ││
 │    ╲  ╱                                               │    Route · 0 of 2  ││
 │     ✦Raid   ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈ ≈  │        ▲ 1 of 1 ▼  ││
 │                                                       └────────────────────┘│
 │  A Enter   B Back to the map                          ↑ slides in from the  │
 └────────────────────────────────────────────────── right, 160 ms ────────────┘
```

---

## §8 Accessibility (WCAG 2.2 AA)

This section is doc 21 §4.3's last bullet — *"Region map: every region
reachable by keyboard and gamepad; locked regions expose their state as text,
not as a dimmed color"* — made specific.

- **Names.** Each node is a `<button>` whose accessible name is its visible
  short label **plus a visually-hidden completion**, so a screen reader hears
  the whole fact on focus and never needs the card:
  *"The Northern Reach, region, tiers 4 to 6, 9 of 13 dungeons open, 1 route.
  You are here."* / *"The Sunless Span, region, shut. Travel to The Riftfall
  Isles first — or another way."* Both strings are built from the keys the
  gate already resolves (`dungeon_select.region.*`, `dungeon_select.lock.*`,
  `dungeon_select.tier_range`, `dungeon_select.group_open`) plus the small
  set of new ones in §9. No `aria-label` on any span *inside* the button —
  that would replace the visible text in the computed name, which is the
  mistake the dungeon row's comment at `:204` already names.
- **The card is not a live region.** It is a visual duplicate of the focused
  button's name. Announcing it as well would say everything twice.
- **State is never color alone.** Four distinct silhouettes (§5), plus the
  band word ("Region" / "Rumor", already keyed) in the card, plus the roads'
  dash length differing with their state as well as their color.
- **Contrast.** Labels are white on a painted backdrop, so each sits on an
  opaque `--hud-panel-bg` plate with 6 px of padding — the contrast is then a
  property of the plate, not of whatever the painter put under it, and it is
  measurable once instead of per-pixel. Same for the card.
- **Focus visible (2.4.7, 2.4.11).** The one shipped idiom: 2 px
  `--pmd-gold`, inset 3 px, with the hit box carrying `--lib-game-ring-clearance`
  so the ring never lands on the emblem.
- **Target size (2.5.8).** §6.3 — the node is `containerW/16` real px, so it
  meets 24 × 24 outright at 384 px of container and up, and is carried by the
  criterion's spacing clause on the narrower phones (the gap never falls
  under 24 px above a 244 px container). Both numbers are a spec assertion,
  not prose.
- **Reduced motion (2.3.3).** `prefers-reduced-motion: reduce` pins both
  animated strips to frame 0, stops the node idle cycle, replaces the
  traveling road highlight with a static brighter stroke, and turns the
  panel's slide into a fade. Nothing is *only* conveyed by motion: under
  reduced motion the next road is told by its paler pips (§4.5), and the
  shut region's own words say where to travel first.
  *As built (2026-12-22, #7470):* **Settings → Reduce motion reaches every
  animation on the map**, not only the OS preference, and an in-game choice
  wins over the OS in either direction. The map reads
  `prefersReducedMotion()` and follows a change while it is open. One `still`
  class holds the strips, the node idle and the party marker on their first
  frame, and stills the story route's bright beacon; the traveling highlight,
  the drifting clouds (the painting has them, still) and the loading bar are
  not drawn. No media query decides any of it, since
  one could not hear an in-game "motion on". The list's slide (§7.2) follows
  the same setting through `--ui-motion-shift`.
- **Reflow (1.4.10).** The stage fits rather than crops, so there is no
  horizontal scroll at any size; below `--map-fit` 0.75 the labels reduce to
  the focused node and the card carries the words (§3.2).
- **2.1.1, no trap.** `arrowsOut="pass-all"` hands every arrow to the
  overlay, Tab at either end of the road leaves it the browser's way, and
  Escape/B always leaves.

---

## §9 Phased plan

Each phase is shippable on its own, and **W1 ships before a single pixel
exists** — the same discipline doc 40 §5 used for the intro film, where the
whole chain was testable while `title-intro.mp4` did not exist.

### W1 — the map, on placeholder art (no CDN dependency)

- `shared/config/town/world-map.config.ts` + `world-map.config.spec.ts` (§2.4).
- `WorldMapOverlayComponent` in `.overlay-wrapper`: fitted stage, two layers,
  SVG roads, node buttons, labels, the info card (hint row included), scrim.
- Placeholders are **drawn in CSS** — a flat two-tone landmass silhouette
  from the node positions, and a `border-radius` disc per node with the
  state silhouettes approximated. No network, no missing-asset path.
- `DungeonSelectDialogComponent` gains `regionId` (§7.1); `hub-world.scene.ts`
  opens the map, the map forwards the chosen `DungeonDef`.
- New i18n keys (en/es/ja), and `pnpm run validate:story-keys`:
  - `dungeon_select.region.<id>.short` ×10 — the map label. Proposed:
    Hometown, Sealed Coast, Sky Spine, Riven Hours, North Reach, Lanterns,
    Riftfall, Sunless Span, Hollow Crown, World's Edge. (§11 Q3.)
  - `world_map.title`, `world_map.hint.open`, `world_map.hint.back`,
    `world_map.hint.move`, `world_map.state.current`,
    `world_map.state.cleared`, `world_map.routes` (`{{count}} route(s)`),
    `world_map.node_name` (the composed accessible name),
    `world_map.close`.
- Specs: the config spec above; a component spec for focus order, the four
  states, the locked node staying enabled, and the fit arithmetic; one
  targeted e2e that opens the gate, walks to a node with the pad, opens the
  panel and enters a run.

### W2 — the painting

- `backdrop.png`, `node-frame.png` and the twelve emblems land under
  `feature/world-map/` on the CDN.
- The overlay swaps placeholders for art **behind a load check**, per asset:
  a file that is missing or fails to decode falls back to its W1 placeholder.
  A blank map is never a possible outcome.
- Re-measure the art against §3.3's coordinates in the browser; the
  coordinates are the contract the painter works to, so a motif that does not
  land under its node is an art fix, not a config fix.

**State, 2026-10-04 (automated job #2070): the package is committed and staged;
publication is outstanding.**

- *Pipeline chosen.* The brief settled §11 Q2 as "generate, then
  `pixelize.py --palette <Object-only>`". The execution box had no
  image-generation capability, no `~/pokemon-assets` (so no `pixelize.py`)
  and no credentials, and buying or creating either was out of scope. The
  art was therefore **authored procedurally** in-repo: a seeded Node painter
  renders one heightmap in the game's 3/4 oblique view and dresses it with
  outlined props, and pixel routines draw the frames and emblems. Every
  color is from the 614-color Object palette rebuilt from the CDN's 89
  dump sheets. `finish.mjs` re-implements pixelize's palette and hard-alpha
  pass; it changes 0 px because the sources are authored in palette. The
  real `pixelize.py` has **not** been run over these files.
- *Where.* `docs/reference/world-map-art/`: `feature/world-map/` (the 14
  runtime PNGs), `source/` (pre-finish renders plus revision snapshots),
  `pipeline/` (scripts, palette, `verify-report.json`), `previews/`
  (native, ×3, grayscale, annotated over live config geometry, marker
  sheets), `PROMPTS.md` (doc 42-format briefs with landing coordinates,
  references, revisions). One command, `node pipeline/build.mjs`, rebuilds
  everything byte-identically.
- *Not made, on purpose.* `sea.png`, `sky.png` and `marker-party.png` — the
  backdrop paints sea and sky, and motion is W3. _All three were made and
  shipped on 2026-12-22 (W3 below)._
- *Still open.* (1) Judge at ×3 in the running game through the staging
  override. (2) The owner's upload to `feature/world-map/` — the exact
  `aws s3 cp` and the 200-check are in the package README. (3) Optionally,
  a generator pass over the same briefs, if the owner wants that look
  instead; the previews and `verify.mjs` work unchanged on its output.
  _(2) was done on 2026-10-04 — see the status at the top of this doc._

**Loading (2026-10-13, owner: "it first shows a weird simplistic drawing of
the map and then the map image loads and overlays on top").** Each open
draws ONE picture (`WorldMapArtView` in the overlay):

- `WorldMapArtService.status` is `loading` until the backdrop and node frame
  have **decoded** (`img.decode()`, not bare `onload`) and every emblem has
  settled. It is `ready` after that, and `missing` the moment the backdrop
  fails.
- While it is `loading`, the overlay shows a dim panel in the stage's rect
  with three pulsing pips (`role="status"`, "Loading the map…"), and nothing
  else: no landmass, no nodes, no card. Escape and B still close it.
- On `ready` it freezes a snapshot of what has decoded and reveals it.
  The art layer, the nodes and the card fade in together over 200 ms, and
  not at all when the art was already decoded at open. On `missing`, or
  after `BALANCE.worldMapArtWaitMs` (4 s), it reveals the CSS placeholder.
- Nothing that decodes after the reveal is drawn until the **next** open. The
  placeholder is never swapped for the painting under the player, and an
  emblem disc is never swapped for its emblem either.

### W3 — motion and polish

State on 2026-12-22: the motion is in, sea and clouds included, and so are the
marker's picture and its word.

- The `sea.png` strip and the drifting `sky.png` (§4.4). **Shipped**
  2026-12-22 (#7474, #7475): the owner approved both, and both are on the CDN.
- The traveling highlight on the next road. **Built** 2026-12-22 (#7470), with
  its static form (§4.5).
- `marker-party.png` on the current node. **Shipped** 2026-12-22
  (#7476): approved, on the CDN, wired in `WORLD_MAP_MARKER`, with the word
  YOU beside it (§4.3). Without the file, the same arrow in CSS.
- The panel's dock-side slide (§7.2). **Built** 2026-12-22 (#7472) as the
  slide of the gate's list, since the panel itself is gone.
- Reduced motion from the in-game setting, for all of it. **Built** 2026-12-22
  (#7470, §8).

### W4 — hooks this opens

Only "you are here" is built. The other three are ideas, not approved work.

- Doc 14 §1's **world-map recolor** — graypatches shrinking as Keepers are
  freed — is a per-region tint on the art layer once there is an art layer.
- Doc 14 §1's **story beacon** — a lit lamp on a node holding an anchored
  beat the player's story record has not seen.
- A real "you are here" (§5). **Built**: on 2026-11-18 for the session, from
  the gate's answer; on 2026-12-22 (#7156) kept across a reload, and stamped
  by every run launched from the square, a followed one included. How the
  marker looks is W3's.
- Per-region music sting on focus, from `music-registry.ts`.

### The art list the owner generates

Operator-side, in `~/pokemon-assets`; `feature/` is hand-managed, so this is
`pixelize.py` → judge → copy into the `feature/world-map/` upload, **not**
`ingest.sh` (there is no manifest for this prefix).

| # | File | Size | Notes |
|---|---|---|---|
| 1 | `backdrop.png` | 640×360 | one painting, ≤64 colors, §4.2's terrain at §3.3's source coordinates |
| 2 | `node-frame.png` | 240×40 | 6 frames: locked/open/cleared × 2 |
| 3–14 | `emblem/<12 ids>.png` | 32×32 | the table in §4.3 |
| 15 | `sea.png` | 276×480 | 8-frame vertical stack, W3 |
| 16 | `sky.png` | 640×336 | the sky and three still cloud layers, W3 |
| 17 | `marker-party.png` | 48×32 | 2 frames of 24×32 side by side, W3, optional; a straight arrow, no word in it (§4.3) |

Judge at game scale before uploading: `serve-staging.sh` + `?assets=http://localhost:8788`
puts them in the running game at ×3, which is the only size the judgment
means anything at.

*All seventeen are made, committed in the package and on the CDN: rows 1–14
since 2026-10-04 (W2 above), rows 15–17 since 2026-12-22 (W3).*

**These seventeen files are a list, not yet a work order.** Doc 42 (written
the same day, independently) is what a work order looks like once the design
is agreed: §2 there fixes the prompt format — one ready-to-paste block per
asset, with the grid, the footprint, the color family and the one sentence
of subject — and §9 the land-it order. Turning this table into that is a
W2 task and should reuse doc 42's format verbatim rather than inventing a
second one; the one thing doc 42's furniture rows do not have to say, and
every row here does, is **where on the backdrop the motif must land**, which
is §3.3's source-coordinate column.

---

## §10 What this does not change

Stated because a map looks like it should change more than it does:

- **No gate, unlock, tier or level changes.** `regions.config.ts`,
  `ProgressionService`, `ProgressService` and every `Gate` kind are untouched.
  The map is a *rendering* of the web doc 21 already shipped.
- **No new persistence and no save migration.** Every state the map draws is
  derived from `unlockedIds`, `arrivedRegionIds` and `clearedIds`. *One
  exception since 2026-12-22:* "you are here" (§5) is one localStorage key per
  save slot, `pmd.worldMap.here`, and since 2026-12-23 the dungeon last
  entered is another, `pmd.worldMap.lastDungeon`. Both stay on the device and
  are not synced, so there is still no save field and no migration.
- **No server call.** Doc 21 §6's offline rule holds structurally: the config
  module is dependency-free and the art is a static file.
- **The flat list does not go away** (§7.1).
- **The run-launch path does not move** (§7.2).
- **No Phaser scene.** The map is DOM. A scene handoff would take the player
  out of the hub, which peers can see (presence + ghosts), for a screen they
  are standing still in front of.

---

## §11 Three questions for the owner

**Answered by the owner, 2026-09-22:** "the world map is good as designed
and can be improved or built on later." Q1 — (a), keep the single road.
Q3 — (a), keep the ten short labels in en/es/ja. Q2 — the owner's decision
when the art is made; no code change either way (the keys are wired and
load-checked). The questions are kept below as they were asked.

**Q1 — the road is a straight line. Keep it, or fork it?**
Every region's `travel` gate names exactly its predecessor, so the ten regions
are a chain (§2.2). The map will draw a single winding road with ten stops.
The alternative is re-gating two or three regions so the road forks — e.g.
the Lantern Marches *and* the Riftfall Isles both opening off the Northern
Reach, either one leading on — which would make the map a genuine choice
rather than a progress bar with scenery.
*Recommendation: ship W1 on the chain.* It needs no config change and no
re-balance, and the map renders whatever the config says — a fork later costs
a coordinate edit and a repaint of one corner, not a rewrite. But the repaint
is the bit that gets expensive after W2, so if a fork is wanted it is cheapest
to decide now.

**Q2 — where does `backdrop.png` come from?** *Decided 2026-10-04 by the W2
brief: route (a), one coherent painting finished onto the Object-only
palette — never a collage of dump terrain. Executed procedurally rather than
with a generator, because none was available to the job (§9 W2).*
It is one 640×360 painting of a whole continent, and it is unlike anything the
pipeline has made: every image under `feature/district/` is a lift from the
PMDO dump (`crop-decor.py`, `rsground-to-tiled.py`), and the dump has no world
map. Two routes — **(a)** generate it (Retro Diffusion / PixelLab, then
`pixelize.py --palette` to force the family), expect several rerolls and one
session of iteration; **(b)** assemble it from dump terrain — the eight
friend-area camps doc 33 already converted, shrunk and collaged into a
coastline.
*Recommendation: (a).* (b) gives a map made of eight camps seen from the
wrong distance, and the whole point of the screen is that it reads as one
place. But (a) is the only asset in this plan that could come back unusable,
which is exactly why W1 ships without it.

**Q3 — short names on the map: ten new i18n keys, or no labels at all?**
"The Spine of the Sky" at the map's label size is ~330 design px wide and
collides with its neighbors; the nodes are 189–360 px apart. So either the
map gets a `dungeon_select.region.<id>.short` key per region (ten keys × three
packs — Hometown, Sealed Coast, Sky Spine, Riven Hours, North Reach, Lanterns,
Riftfall, Sunless Span, Hollow Crown, World's Edge), or the nodes carry
emblems only and every name lives in the info card and the accessible name.
*Recommendation: the short keys.* A map you cannot read without moving the
cursor over each node is a worse map, and thirty short strings is a small
translation ask against a screen the player opens every session.

---

## §12 The map in a cutscene (2026-11-29)

Owner playtest of the live build, 2026-11-29: *"There is also constant talk
about this map. it would be nice if we showed the map to the player on
screen sometimes (maybe we can reuse the world map and build upon it and have
more regional maps that alakazam was referencing/maintaining."*

**What it is.** A cutscene step, "show map": a story line, as it comes up,
brings this map up over the scene on a parchment frame, and the dialogue goes
on over it; a line a few boxes later takes it down. It is the same painting,
nodes, roads and region emblems as the gate (§4, `WorldMapArtService`,
`app-region-icon`), drawn by `StoryMapOverlayComponent` in the HUD overlay's
design space, under the story box. A view can mark:

- **highlight**: a region ringed in gold and named under its emblem;
- **pins**: `here` (a gold flag), `goal` (a red pin), `unknown` (a "?" in a
  dashed ring: the blank corner). Each is its own shape, not only its own
  color (1.4.1);
- **gray**: the quiet over regions, still, spreading in, or pulling back;
- **route**: a dotted red line in Alakazam's hand, drawn from its first place
  to its last along the gate's own road curves (`worldMapRoadCurve`);
- **closeUp**: a regional close-up in the parchment's corner, the region's
  own painting. Only the six region maps have one (`REGION_PAINTINGS`:
  Saltlight, Skyreach Steps, Halfturn, the Observatory, Harrowfield,
  Lastlight), and it is shown only where the scene is not already standing
  on that painting.

**Where it lives.** The data is `features/town/lib/story-map/`
(`story-map.ts`: the view, its resolution onto the stage, its words;
`story-map-views.ts`: every view and each scene's step, keyed by line). The
state is `StoryMapService`; every story context (the square's, a region
map's, the Landing's) carries it as `map`, and `DistrictScene.runStoryScene`
takes the map down when a scene ends however it ends, a skip or a scene
change included. The story browser's Script tab names each step as a stage
direction (`withStoryMap`).

**Input, size, party.** The map takes no focus and no input: Enter, Space,
the pad's A and a tap still advance the box above it. It is aria-hidden art,
and every mark is said in words in a polite live line as it comes up
(`storyMapSummary`). It fits the design box with `worldMapFit` over 70% of
the width and 46% of the height, top-aligned, so the box keeps the bottom of
the screen at any size. Every client plays its own copy of a story scene, so
a party's guests get the same cues and the same map; nothing goes over the
wire. Under reduced motion every mark is in its final state, and the map
comes and goes without a fade.

**The scenes that use it** (owner: the first time the map is mentioned, each
time a new region opens, Alakazam keeping it, each use short; a spec holds
each to five lines at most):

| Scene | On which lines | What it shows |
|---|---|---|
| A2-0b Team Alakazam, again | "I keep a map" → "redraw a coastline"; Mt. Faraway → the Spine | The quiet spreading over everything past the coast; the coast's gray pulling back; the road to the Sealed Coast and the Spine, with Skyreach Steps as the close-up |
| A2-1a Saltlight | the opening line | Saltlight up the coast, the road there |
| A3-0b The Refrain | the east and Halfturn; the blank corner; the Riven Hours lighting up | The Riven Hours (Halfturn's close-up); a "?" on the World's Edge; the Gate's new road |
| A3-7a The Observatory | the map wall → the last road → the mountain forgetting | The team in the north, the "?" corner, the east held, the gray spreading on the Northern Reach |
| A3-7e The map | the corner fills in → "where the quiet spreads" | The map road drawn, then the quiet spreading; down when the Partner sees his arms |
| A4-0a Two seats | the margin note; the road on the Gate | The map road in the team's paws; the Hollow Crown and the World's Edge, and Harrowfield's close-up |
| A4-1a Harrowfield | "Alakazam's map marks a king" | The Hollow Crown on the road |
| A4-2a Lastlight | the opening line | The end of the road |
| A4-6b Three seats | "The map in the guild. It is out of date now." | The guild's map with all its gray pulling back |

**Regional maps worth drawing later** (no art was commissioned for this):
four regions have no map and so no close-up, and a story scene already points
at each: the Lantern Marches (the Act 3 road past the Northern Reach), the
Riftfall Isles and the Sunless Span (both under the gray on every map up to
Act 4), and the Hometown Wilds (the first road, where a close-up of the
square's own country would anchor "you are here"). Beyond those, a drawn
**Alakazam's map** of its own, his hand-inked parchment with the blank corner
in it, would replace the sepia-toned painting this step borrows, and would be
the one picture to make first.

## §13 Open items

W1, W2 and W3 shipped, and §11 is answered. Since 2026-11-03 the gate opens doc
69's Set Out dialog first, with this map one press inside it (doc 69 G1).

- #7474 done W3's `sea.png` strip (§4.4): approved, uploaded and switched on, 2026-12-22.
- #7475 done W3's drifting `sky.png` (§4.4): approved, uploaded and switched on, 2026-12-22.
- #7476 done W3's `marker-party.png`, "you are here" (§4.3): the straight arrow, approved, uploaded and switched on, 2026-12-22. The word YOU beside it is translated text.
- none (owned by doc 69, which now holds the gate and the map's region panel) The narrower scoped panel that would keep a middle node clear of the docked dialog (§7.2, "As built").
- none (hooks the plan names, not approved as work) §9 W4: the recolor as Keepers are freed, a story beacon on a node, and a music sting per region.
- none (no art commissioned; the owner's art call) §12's regional maps for the Lantern Marches, the Riftfall Isles, the Sunless Span and the Hometown Wilds, and a drawn Alakazam's map.
