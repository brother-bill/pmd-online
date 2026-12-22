# 94. Spinda's spots: a pattern per Spinda, painted from a seed

_Provenance: **an investigation with a prototype; the owner approved
approach A on 2026-12-20 (§11)** (fleet job 10606, 2026-12-19, ticket #7054). The owner's
decision on #7054 (2026-12-19): build it, but investigate first. "Ideally
its a programmable feature as we can't have this many sprites loaded. Maybe
we can load in the patterns overtop base spinda?" They asked for findings, a
comparison of approaches and a prototype screenshot or numbers BEFORE
anything is built. **Nothing under `src/` is changed.** The evidence is
`scripts/spinda-spots-prototype.ts`, the contact sheets beside this file in
`spinda-spots/`, and the numbers that script wrote to
`spinda-spots/numbers.json`. The code was read at pmd-online `2c05809a0`.
The painter of §10.1 was built on 2026-12-21 (§12), and since then the
prototype draws its sheets with it. The roster seed of §10.2 was built the
same day (§13), and Phaser's painted copies of §10.3 the same day (§14). The
sprite viewer shows any seed since 2026-12-22 (§19)._

## 1. The answer in short

- **It can be done with no sheet per pattern.** One pure painter takes a
  32-bit seed and SpriteCollab's own Spinda atlas. It erases the painted
  spots, then paints the seed's spots on each frame's head in 3D, using
  SpriteCollab's head dot and a small table for Spinda (0327). The
  prototype does all eight facings, every frame, both coats and the
  portraits (§3 to §5, §8).
- **Approach A, paint at load, with the painted copy repacked to trimmed
  frames: recommended, and approved by the owner on 2026-12-20 (§11).** Each Spinda gets its own texture, painted once when
  it loads, from the same pure painter in Phaser, three.js and the DOM.
  Measured per Spinda: **1.09 MB** of RGBA for the dungeon set, 0.78 MB for
  the town player's set and 0.30 MB for a ghost in the square. Painting
  takes **62 ms** for the dungeon set with the CPU throttled 4× (15 ms
  unthrottled), in eight pieces of at most 15.5 ms each (§6).
- The owner's overlay idea is approach C. It is smaller (0.42 MB for the
  dungeon set), but it is not a shared pattern laid over the base. It has
  to be painted per Spinda and per frame too, and every effect on the body
  would also have to reach the overlay (§6.3).
- Two things the plan did not expect. **Spinda's Walk spins**: 14 of its
  88 frames face another way than their row. And **`readBody` cannot read
  Spinda**: its crown lands on an ear, and the swirl eyes never read. So
  the build ships a small generated table for 0327, reviewed by eye,
  instead of reading the pixels at run time (§4).

## 2. What Spinda's sprite is

`sprites/0327/manifest.json` has eight variants: normal (`0000`), shiny
(`0000/0001`), two cutscene bodies, and the altcolor look with its shiny
and cutscene twins (`0002`, `0002/0001`, `0003`, `0003/0001`).

**Every animation of every variant ships `offset_data`** (`numbers.json`
→ `coverage`: 35 of 35 normal, 13 of 13 shiny, 19 of 19 cutscene, 35 of 35
altcolor). The type is `OffsetData` (`shared/lib/sprites/accessory-pose.ts`),
read by `PokemonSpriteManager.getFrameOffsetData` and `PmdSpriteSheets`, and
`PokemonAccessoryRig` already rides its head (`black`) dot frame by frame.

| set | animations on the CDN | frames | atlas RGBA | atlas PNGs |
|---|---|---|---|---|
| town player, `HUB_PLAYER_ANIMATIONS` | Idle, Walk, Attack, Shoot, Charge | 416 | 4.24 MB | 75 KB |
| town ghost, `HUB_NPC_ANIMATIONS` | Idle, Walk | 160 | 1.12 MB | 32 KB |
| dungeon, `DUNGEON_ACTOR_ANIMATIONS` | Idle, Walk, Attack, Shoot, Charge, Hurt, Double, Sleep (no Throw or Special0) | 562 | 6.54 MB | 104 KB |

MB here is 10⁶ bytes. Every Spinda atlas is untrimmed (each cell is its
full frame box), which matters for §6.1.

## 3. Erasing the stock spots

### 3.1 The ramps

The two coats share one atlas layout, so the script diffs them pixel for
pixel (`coatRamps`). A color that changes between the coats is the coat's.
A color that stays is the outline or the fur.

| shade | fur, both coats | spot, normal | spot, shiny | pixels changed (10 sheets) |
|---|---|---|---|---|
| light | `#ffe79f` | `#ff875f` | `#b4c65c` | 21,178 |
| mid | `#dfaf67` | `#d73f00` | `#6d7738` | 11,999 |
| dark | `#bf7727` | `#773f00` | `#2e3317` | 4,367 |

The outline is `#000000` in both coats. `#a75f1f` and `#df771f` (36 pixels
between them) are one-off details and stay as they are.

The **altcolor** look (Chansey's, roster `look`, v16) is a third coat. It
changes the fur ramp (`#f4f3e2`, `#d7b787`, `#a67155`) and the two lighter
spot shades (`#ef7e7c`, `#d53d4f`), and keeps `#773f00` (`numbers.json` →
`altcolor`). The painter takes it as one more ramp row, and its shiny is a
fourth.

### 3.2 The spot ramp is not disjoint

**No.** The spot ramp also paints other parts of Spinda:

- the light and mid spot shades also color **the ear insides, the hands
  and the feet**;
- the dark spot shade `#773f00` also colors **the eye swirls, the mouth's
  corners and the ears' inner edge**, and the shiny coat turns it green
  there as well;
- the fur ramp is disjoint from the eyes and the mouth, which are outline
  black and `#773f00`.

So a color swap alone would erase the ears and hands, and a swap of
`#773f00` would repaint the eyes.

### 3.3 The region mask

`paintAtlas` erases with a region mask built from three rules. There is no
per-frame mask image.

1. Only the light and mid spot shades are erasable (`SPRITE_ERASE_MAP`
   `[0, 1, -1]`). `#773f00` is never touched, so the eyes cannot be.
2. Erasable pixels group into 4-connected components. A component is a
   painted spot when 85% of it lies inside the frame's head ellipse (§4).
   It is also a spot when most of it lies inside the ellipse and the
   silhouette's rim makes up under 40% of its border. The rim is
   transparent pixels, or outline pixels with a transparent pixel beside
   them, so an eye's outline is not the rim and a spot that wraps round
   an eye still counts as a spot.
3. An erased pixel goes back to the fur shade of the same rank: light to
   light, mid to mid.

Ear insides sit above the ellipse, and hands and feet below it. All of
them are drawn against the rim, so they stay. The HEAD row of every sheet
shows the classes: blue is erased, red is the spot ramp kept, white is fur
the painter may paint, gray is anything else. The ellipse is the blue
ring.

![Idle, normal coat: stock, the mask, erased, and six seeds over eight facings](spinda-spots/idle-normal.png)

The ERASED rows are clean on all eight facings of Idle, Walk and Attack in
both coats. Per sheet it erased 1,623 pixels of Idle (2,813 kept), 1,999
of Walk (3,518 kept) and 1,739 of Attack (3,522 kept). An earlier rule
with the rim test alone left the stock spot where it runs to the back of
the head in profile. The 85% rule is the fix.

## 4. Anchoring per frame and facing

### 4.1 The head dot moves; the head table rides it

Each frame's head is an ellipse placed relative to that frame's `black`
dot, so it follows the head through every bob and lean that `offset_data`
records. `walk-frames.png` shows one seed over all 88 Walk frames, and it
stays on the head.

![One seed over every Walk frame, a facing per row](spinda-spots/walk-frames.png)

### 4.2 `readBody` does not read Spinda

`cosmetic-fit-analysis.ts`'s `readBody` (crown, the head's middle, the
eyes) is what seats hats. On Spinda (`numbers.json` → `readBody`):

- **its crown lands on an ear.** The crown it reads is 2.5 px above the
  head's top from the front, and 6 to 6.5 px above it in the four turned
  facings (DOWN-R, RIGHT, LEFT, DOWN-L). Spinda's ears stand over the
  head's middle in those views;
- **it reads no eyes.** It found eyes on 5 of the 20 front frames (fewer
  than half, so it uses none) and on none of the others. A swirl is a ring
  of dark pixels that is wider than `MAX_EYE_CLUSTER_PX` and touches the
  outline.

So the head size per facing cannot come from `readBody`. It is
`SPINDA_HEAD`, an **eight-row table** (dx and dy from the dot's pixel
center, rx and ry, in art px). It was measured off frame 0 of Idle in each
facing and checked on every frame of the sheets. The left facings are not
mirrors of the right ones: the mouth sits 5 px off the head's middle facing
down-right, and 3 px off it facing down-left. So each row is measured on
its own.

| facing | dx | dy | rx | ry |
|---|---|---|---|---|
| down | 1.5 | -4.5 | 8 | 6 |
| down-right | -5 | -3 | 7.5 | 5.5 |
| right | -4.5 | -4 | 7 | 5.5 |
| up-right | -2 | -1.5 | 7.5 | 5 |
| up | 0.5 | 0 | 8 | 5.5 |
| up-left | 2 | -1.5 | 7.5 | 5 |
| left | 5.5 | -3 | 7 | 5.5 |
| down-left | 3 | -4.5 | 7.5 | 5 |

### 4.3 Spinda's Walk spins

**Some of Spinda's frames face another way than their row.** Its walk is a
spin. In both diagonal rows, frames 2, 3 and 6 are the front view and
frames 7 and 8 are the profile. In both profile rows, frames 2 and 3 turn
toward the camera. That is 14 of Walk's 88 frames (`REVIEWED_HEADINGS`).

Painting such a frame with its row's turn would put the spots on the wrong
side of the face, and the pattern would jump twice per step. Its head dot
also keeps the row's convention while the art is another heading's, so the
dot cannot place its head either. The prototype places each turned frame's
head by matching its silhouette against its heading's Idle frame
(`alignedHeadCenter`, a search of ±8 px).

An automatic classifier (`headingOf`) was tried as a draft. It matches the
reviewed table on 78 of 88 Walk frames, but misses the diagonal rows'
turns. On Shoot and Charge it flips whole rows where the arms cover the
face. **So the build ships a reviewed, generated table for 0327**: per
(animation, facing, frame), its heading and, for a turned frame, its head
center. The generator drafts it, and a person checks it on a contact sheet
like `walk-frames.png`. The town and dungeon sets hold 562 frames. The
prototype reviewed Walk's; Idle and Attack were checked on the frames the
sheets show.

### 4.4 How spots project

The head is a sphere whose outline is the frame's ellipse. For each fur
pixel inside it, the painter unprojects the pixel onto the sphere, undoes
the camera's pitch (`PITCH` 0.3 rad; PMD looks down a little) and the
heading's turn (`FACING_YAW`: 0°, 45°, …, 180°, −135°, …), and tests the
point against each spot. That gives three things for free:

- **Spots are head-local and turn with the heading.** A spot on the left
  cheek is on the left cheek from every side.
- **A spot that turns away is hidden.** It has no visible pixel to land on.
  The back views show the nape spot (§5), and the face spots go behind the
  head.
- **Mirrored facings are consistent, not mirrored.** LEFT shows Spinda's
  left side and RIGHT its right side, as a real head would. A mirror image
  of one profile would put the left cheek's spot on the right cheek.

## 5. The spot model

From one 32-bit seed (`spotsOf`):

- **Four face spots, placed by Gen III's rule.** In Ruby, Sapphire and
  Emerald, each of the personality value's four bytes places one spot: the
  low nibble across and the high nibble down, 16 steps each. Here byte *i*
  places spot *i* on the head's sphere. The four bases (`SPOT_BASES`) are
  two on the crown (longitude ∓0.45 and 0.5 rad, latitude 0.75 and 0.7)
  and two round the eyes (∓0.8 and 0.8, latitude 0.1 and 0.05). One step
  moves a spot 0.06 rad across and 0.05 rad down, so a spot ranges ±0.45
  rad across and ±0.375 rad up and down. On the front view that is about
  ±22% of the head's width, against Gen III's 0 to 15 px on a 64 px
  sprite. Every seed is a distinct placement.
- **A fifth spot on the nape.** SpriteCollab draws a spot on the back of
  Spinda's head, and Gen III never showed a back. Without one, all three
  back views would be plain fur on every Spinda. Its place is drawn from
  `mulberry32(seed)`: longitude π ± 0.45, latitude 0.3 ± 0.25.
- **Size and shape come from the seed's stream.** Each spot's angular
  radius is its base (0.5, 0.46, 0.42, 0.42 and the nape's 0.5) times 0.85
  to 1.15. Its edge wobbles by three harmonics, with amplitudes up to 0.16,
  0.08 and 0.05. Nothing beyond the seed is saved.
- **Clipped to fur.** As in Gen III, where a spot showed only on the face's
  color, a spot paints only fur pixels. Light and mid fur take the light
  spot shade, and the fur's rim shade takes the mid one
  (`SPRITE_PAINT_MAP` `[0, 0, 1]`, as SpriteCollab's own spots do).
  Outline, eyes, mouth, ears and hands are never touched.
- **Shiny and altcolor use the same model** on their own ramps (§3.1). The
  same seed gives the same spots in green.

![Idle, shiny coat: the same six seeds](spinda-spots/idle-shiny.png)

![Walk, normal coat](spinda-spots/walk-normal.png)

![Attack, normal coat (frame 4, the reach)](spinda-spots/attack-normal.png)

`walk-shiny.png` and `attack-shiny.png` sit beside them.

## 6. The approaches, with numbers

The table below is the prototype's painter, as the owner approved it on.
Since 2026-12-21 `numbers.json` carries the shipping kernel's bench
instead (§12).

Paint time was measured in headless Chromium (Playwright's build 1223) on
a real 2D canvas: decode the atlas PNG, draw it, read it back, paint, and
put it back. Each figure is the median of 9 runs after a discarded warm-up
pass, unthrottled and with `Emulation.setCPUThrottlingRate` at 4. The box
was the fleet box (24 cores visible, load average 0.7). The painter is the
prototype's, with no optimization (`Math.acos` and `Map` lookups per
pixel), so these are ceilings.

| set, per Spinda | decode | read back | **paint** | write | largest single paint |
|---|---|---|---|---|---|
| dungeon, 4× | 22.1 ms | 24.5 ms | **62.1 ms** | 2.8 ms | 15.5 ms (Double) |
| dungeon, 1× | 7.6 ms | 5.7 ms | **14.9 ms** | 0.5 ms | 3.6 ms |
| town player, 4× | 14.6 ms | 15.9 ms | **44.3 ms** | 1.7 ms | 14.0 ms (Attack) |
| town ghost, 4× | 4.7 ms | 4.1 ms | **15.6 ms** | 0.3 ms | 8.7 ms (Walk) |

Decoding and reading back the stock atlas happen once per species and
coat. They can be shared by every Spinda in the scene. What each further
Spinda costs is the paint and the write.

### 6.1 A: paint at load (recommended)

A canvas copy of each Anim atlas, painted and registered as its own texture
for that Spinda, keyed by seed and coat. Shadows are not copied: they carry
no spots.

- **Bytes per Spinda.** A copy at the stock atlas's size: 6.54 MB for the
  dungeon set, 4.24 MB for the town player's, 1.12 MB for a ghost. That is
  too much for a floor of The Nightmare, where Spinda spawns at weight 11
  on six floor bands, and for a busy square. **Repacked to each frame's
  opaque box: 1.09 MB, 0.78 MB and 0.30 MB** (`trimmedBytes`, packing
  waste left out). A repacked atlas is an ordinary Phaser trimmed atlas:
  the same frame names, `sourceSize` and `spriteSourceSize`. So the
  sprite, its animations and `offset_data` see the same frames as before.
  `PmdSpriteSheets` reads only `frame` today (its `AtlasJson`), so the 3D
  views either learn `spriteSourceSize` or keep an unrepacked copy (they
  hold a handful of bodies).
- **Time.** 62 ms per dungeon Spinda at 4×, in eight paints of at most
  15.5 ms. Each atlas can be its own task, so no paint holds the main
  thread longer than about one frame even throttled. The painted copy
  should be part of the body's load promise, so the stock spots never
  flash first.
- **One painter everywhere.** `paintAtlas` is self-contained (`--bench`
  ships its source to the browser as it is). The build puts it in one pure
  module that three callers share:
  - `PokemonSpriteManager`, through the loader's cache key, which gains
    the seed;
  - `PmdSpriteSheets`, which already reads frame pixels through
    `readPixels`;
  - the DOM: the portraits through `species-portrait.ts`, and the emote
    preview strip (`emote-preview-art.service.ts`).
- **Eviction** stays the manager's: a painted copy is a texture key like
  any other, held per holder on the game's texture registry and freed with
  its last holder.

### 6.2 B: a shader

A Phaser 4 filter or render node, with the head ellipse, the turn and the
spots as uniforms for each frame. It holds no copies. Against it:

- **An extra pass per object.** A Phaser filter renders its object into a
  framebuffer and runs the shader over it: per Spinda, per frame, a
  framebuffer switch and a broken batch. A custom render node avoids the
  framebuffer, but it needs per-sprite attributes for the seed and the
  frame's head.
- **WebGL only**, and **three implementations of the same math.** The
  projection would exist in GLSL for Phaser, in GLSL again for a three.js
  material, and in JS for the DOM (portraits and the emote strip are
  canvases). All three would have to agree pixel for pixel.
- **The erase cannot run in a fragment shader.** It is a flood fill over
  components (§3.3). B would still need a stock-erased atlas per species
  and coat: shared, but painted the same way A paints.

B would win only if the number of Spinda on screen at once grew far past
what the game puts there.

### 6.3 C: a masked spot overlay (the owner's "overtop base spinda")

A second sprite over the stock body, playing frame for frame. Its texture
holds only the changed pixels of the head: the erased stock spots, now
fur, and the painted ones.

- **It is not one pattern laid over the base.** The pattern must be
  clipped to each frame's fur and turned with each frame's heading, and
  the stock spots under it must be covered. So the overlay is painted per
  Spinda and per frame, by the same painter as A.
- **Bytes per Spinda: 0.42 MB** for the dungeon set, 0.31 MB for the town
  player's and 0.12 MB for a ghost (the head boxes, packed). That is about
  0.65 MB less than repacked A for a dungeon Spinda.
- **Against it:** two sprites per Spinda, kept in step. Every effect that
  touches the body would also have to touch the overlay: the hit flash and
  attack tints, alpha and fades, depth, hiding, the shadow, the accessory
  rig's draw order, and the 3D billboard. Any path that misses one leaves
  spots floating, or red spots on a white flash. A has none of that, since
  the body simply draws a different texture.

### 6.4 D: a sheet per pattern

Ruled out by the owner. There are 2³² patterns, and the atlases would have
to be made and hosted per pattern.

### 6.5 Recommendation

**A, with the copy repacked (§6.1).** It costs about 1.1 MB and 62 ms
(4× throttled) per dungeon Spinda. It leaves one code path for drawing a
body, and one pure painter for Phaser, three.js and the DOM. C saves
0.65 MB per Spinda, at the price of a second sprite for every body effect
to know about. B saves the rest, at the price of three implementations and
a pass per object. The numbers do not argue against the plan's A.

**Approved by the owner on 2026-12-20 (§11).**

## 7. Seeds

The plan's proposal holds, with two amendments (marked **amended**):

- **A roster `spotSeed`**, an integer from 1 to 0xFFFFFFFF. It is schema
  v17 of `pmdRoster` (today v16, the altcolor `look`), with one migration
  strategy and the save-schema fixture regenerated. It is also declared on
  `PmdRosterEntrySchema` (pmd-contracts `save-schema.ts`) so cloud saves
  keep it. **Amended:** `0` means SpriteCollab's own art, chosen on
  purpose, while an absent field means "derive it" (next bullet). The plan
  had both meaning stock art, which would leave every existing Spinda
  stock forever.
- **A Spinda saved before this reads `hashString(id)`.** **Amended:** a
  hash of 0 reads as 1, since `hashString` can return 0 and 0 is stock.
  `adoptRegisteredId` re-keys an entry under the register's id, so it pins
  the old id's seed into `spotSeed` before it re-keys. Otherwise the
  pattern would change when the Pokémon is sealed.
- **`SaveService.addToRoster` rolls it once for a Spinda** with
  `crypto.getRandomValues` (a 0 is rolled again), never from `rng.ts`: the
  gameplay stream must not move. When the caller passes a seed (a recruit,
  a trade, §9), it keeps that one.
- **A wild Spinda's seed** comes from the floor's spawn seed and
  `enemy-${index}`, as `spawnMovesetFor` and `wildSpawnLook` derive theirs
  (`enemy-spawner.ts`): every client and every visit gives the body the
  same spots, the party follower's repair included. With no spawn seed
  (free roam, debug) it uses stock art. **The recruit keeps the seed** it
  was seen with.
- **NPC Spinda keep stock art**: the café owner, cutscene casts, and the
  café's guest Spinda (`BALANCE` `guestSpecies`).
- **Presence carries `sp`**, party-only like `lk` (`PeerPresence`,
  `PRESENCE_OPTIONAL` in `parse.ts`, read through `peerSpriteVariant`).
  Zosma gets it once pmd-contracts' `WORLD_PRESENCE_KEYS` lists it.
  Strangers see stock art until then.

## 8. Portraits

**Yes.** The SpriteCollab portraits are the front face, one per emotion,
40×40, and they take the same pattern from the same seed. The spots are
painted with no turn and no pitch, on the portrait's own ramps: fur
`#ffe79f`, `#e7c78f`, `#dfaf7f`, and spot `#ff875f`, `#cf672f` (shiny
`#b4c65c`, `#7f8c41`).

![Portraits: Normal and Happy, both coats, stock and three seeds](spinda-spots/portraits.png)

Two differences from the sprite:

- **The backdrop is opaque**, so there is no rim, and the face ellipse
  alone bounds the erase. The mouth uses its own colors (`#d79787`,
  `#6f3f3f`), so it is safe. In the shiny portrait even the outline
  changes (`#3f2f47` to `#3a3d25`): the shiny portrait is a full palette
  swap.
- **Each emotion needs its own face ellipse.** `Angry` tilts the head and
  `Shouting` opens the mouth. That makes 16 rows. A `^` portrait is
  SpriteCollab's mirror of its base, so it reuses the row with x flipped,
  and paints the spots unmirrored so the left cheek's spot stays on the
  left cheek.

The prototype measured `Normal` and `Happy` by eye. The spots also come
out larger on a portrait, whose face is twice the sprite's. The build
tunes the portrait's radii to match the sprite's look, since a portrait
and the walking body should read as one Spinda.

## 9. Trades

A Post Vault or market trade would roll a new seed: the Pokémon arrives
with a different pattern. The vault's and the market's Pokémon rows are
the Guild Register's (`VaultPokemonSchema = RegisteredPokemonSchema`,
pmd-contracts `market.ts` and `register.ts`). That row already carries the
identity that must survive a trade, `shiny` and `arrivedAs`. Keeping the
pattern would take:

- a nullable `spotSeed` on `RegisteredPokemonSchema`, written at mint and
  immutable like `shiny`;
- api-time's register table gaining the column, set from the roster entry
  when it is registered;
- the withdraw path passing it to `addToRoster`, which keeps a given seed.

Until then, a traded Spinda takes a new pattern on arrival. That is not
in this plan.

## 10. The build, in order

1. The shared painter and the 0327 tables in one pure module: `spotsOf`,
   `paintAtlas`, the ramps for all four coats, `SPINDA_HEAD`, and the
   reviewed per-frame heading and head-center table for every frame of the
   town and dungeon sets. The table's generator grows out of this script.
   Specs pin a seed to its pixels.
2. The save: `spotSeed` (v17), its roll, the legacy read, the pin in
   `adoptRegisteredId`, and a wild seed carried through recruitment.
3. Phaser: `PokemonSpriteManager` paints a repacked copy for a seeded
   Spinda (cache key, load promise, eviction); `enemy-spawner.ts` derives
   wild seeds.
4. Presence `sp`, party-only; Zosma when the world contract lists it.
5. three.js (`PmdSpriteSheets`) and the DOM (portraits, the emote preview
   strip).
6. Trades (§9), if the owner wants a traded Spinda to keep its spots.

## 11. The owner's decision

**Owner, 2026-12-20: "A, paint each Spinda's copy at load (repacked)."**

So the build is §6.1 as written: one pure painter shared by
`PokemonSpriteManager`, `PmdSpriteSheets` and the DOM, and a painted copy
per Spinda, keyed by seed and coat, repacked to each frame's opaque box.
The overlay (C) and the shader (B) are not built. The seed rules of §7,
the portraits of §8 and the order of §10 stand as written; the trades of
§9 stay outside this plan.

## 12. The painter as built (2026-12-21)

§10.1 is built, in `src/app/shared/lib/sprites/spinda-spots/`: one pure
module with no Phaser, three.js or DOM import. `paintSpotFrames` paints a
seed's spots on a sheet's frames, and `eraseSpotFrames` erases the stock
spots and paints none. `paintSpotPortrait` paints one portrait. All of them
write into the RGBA pixels in place. A frame with no head dot is left as
the stock art, and so is any seed outside 1..0xFFFFFFFF (§7's 0 included).
`scripts/spinda-spots-prototype.ts` now imports it, so the sheets beside
this file come from shipping code. What the build changed from the
prototype:

- **Every frame's head is placed, not just the turned ones.** The head dot
  is the mouth, and it slides about inside the face as Spinda wobbles.
  Idle's DOWN dot moves 4 px between frames 0 and 1 while the head hardly
  moves, so an ellipse ridden on the dot alone sat 4 px off the head on most
  frames. `scripts/emit-spinda-spot-map.ts` matches each frame's head
  against its heading's Idle frame 0, where `SPINDA_HEAD` was measured, and
  writes all 562 frames of the town and dungeon sets into
  `spinda-spot-map.generated.ts`, as a heading and a head center from the
  dot.
- **A heading belongs to a drawing.** The 562 frames are 50 drawings, reused
  across animations and rows. The reviewed data is six drawings that stand
  in a row other than their own (`REVIEWED_DRAWINGS`). The emitter gives
  every frame its drawing's heading, and fails on a drawing that shows in
  two rows with no reviewed heading. This corrects §4.3's table in one
  place. The drawing at Walk down-right frames 2, 3 and 6 is the same
  drawing as the right row's frames 2 and 3, which §4.3 calls down-right.
  Its down-left twin is the down-left reference itself (Idle frame 0 of
  row 7). So those frames keep their own diagonal rows instead of turning
  to the front view, and Idle's right and left rows turn as well (frame 1
  to the diagonal, frame 8 to the back three-quarter view, and the
  diagonal rows' frames 5 and 6 to the profile). Shoot, Charge, Attack's
  lunge, Double and Hurt keep to their rows.
- **Portraits:** a face row for each of the 16 emotions, and spot radii at
  0.75 of the sprite's (`PORTRAIT_SPOT_SCALE`). The shiny portrait's mid and
  dark fur are its own (`#ddc98b`, `#c3c483`). The prototype erased a shiny
  portrait's spots to the normal coat's fur. The altcolor portraits and the
  altcolor shiny sprites have ramp rows too, and the emitter checks every
  ramp against the CDN's art.
- **Paint time** for the dungeon set, erase and paint for one seed, in the
  same Chromium bench: **6.3 ms** unthrottled and **28.4 ms** at 4×, the
  largest atlas 6.4 ms (Double), against §6's 14.9 ms, 62.1 ms and 15.5 ms.
  A flood fill now starts only inside the head's box.
- **Known limit:** Hurt and Sleep roll the head, and the model has no roll,
  so their spots sit on an upright head inside the rolled one. The erase is
  clean on both.

## 13. The seed as built (2026-12-21)

§10.2's roster seed is built. Nothing draws it yet: Phaser, presence, three.js
and the DOM read `SpriteVariant.spots` in their own tickets.

- **`shared/lib/sprites/spot-seed.ts`**: `hasSpotPattern` (Spinda only),
  `isSpotSeed` (the painter's own, 1..0xFFFFFFFF), `rollSpotSeed` (crypto,
  a 0 rolled again, never `rng.ts`) and `spotSeedOf` (the stored seed, else
  `hashString(id)` with a 0 read as 1, else null).
- **The coat**: `SpriteVariant.spots`, set by `spriteVariantFor` from
  `spotSeedOf` and by `peerSpriteVariant` from a Spinda peer's `sp`, in
  town and dungeon alike. `spriteVariantKey` ends in `:spots:<seed>`, so
  each Spinda has its own loader manager and ghost identity (the loader
  carries `spots` into its key). Spots pick no manifest variant.
- **The save**: `pmdRoster` v17 `spotSeed`, an integer from 1 to
  4294967295. `addToRoster` keeps a seed it is given and rolls one for any
  Spinda that arrives without one, which covers every way a Pokémon joins.
  `adoptRegisteredId` pins `spotSeedOf` on an unseeded Spinda before its id
  changes.
- **One change from §7: the local save refuses a stored 0.** The ticket
  that built it took 1..0xFFFFFFFF for the schema and `isSpotSeed`, so a
  stored 0 is not "stock art on purpose" here. A Spinda without a seed
  derives one. The contract (`PmdRosterEntrySchema`) still takes a 0, so
  `importBlob` leaves a 0 off rather than refusing the row halfway through
  an import. A recruit seen with stock art (no spawn seed) rolls its own
  seed for now.

## 14. Phaser as built (2026-12-21)

§10.3's Phaser half is built: a manager whose coat carries `spots` paints
atlases of its own. Every Phaser body draws them with no caller change (the
dungeon, `HubWorldPlayer`, party ghosts, the café crowd, the club,
cutscenes and `figure-snapshot.ts`), since they all pass `spriteVariantFor`
or `peerSpriteVariant`, and the loader's cache key already carried the seed.

- **`pokemon-sprite/spotted-atlas.ts`**: `paintSpottedAtlas` draws a loaded
  Anim atlas into a canvas texture (`textures.createCanvas`, as the
  accessory rig does), copies every frame under its own name, size, trim and
  pivot, and paints the seed's spots with `paintSpotFrames`, in the coat its
  sheet is in (`spindaCoatOfVariant`). The copy's key is
  `<anim key>:spots:<seed>`; `stockAtlasKey` reads it back.
- **`PokemonSpriteManager`**: each Anim atlas still loads under its plain
  key. The pass waits for that animation's `offset_data` to settle, then
  paints before the animations are made, so the stock spots never show
  first. The body's texture key (`getAnimTextureKey`, `_getAnimAtlasKey`)
  and its animation keys (`<id>_<variant>:spots:<seed>_<anim>_<dir>`) are
  the painted copy's. Shadows and their animations stay the stock ones,
  shared with the plain coat. `getFrameOffsetData` resolves a painted key
  to its stock offsets, which the accessory rig reads, and the cosmetic fit
  table reads a painted key as its stock body.
- **Eviction** is the manager's as before: the painted key is held per
  holder on the game's registry from the moment its atlas is queued, and the
  last holder's `destroy()` removes it. A copy evicted under a live manager
  is painted again the next time the driver asks for that animation.
- **Missing offsets** leave the copy as the stock art, never blank. So does
  a sheet whose pixels cannot be read back.
- **Not repacked, as first built.** The copy was the stock atlas's size
  (§6.1's 6.54 MB for the dungeon set, 1.12 MB for a ghost), and a pass
  painted all of its atlases in one task (§12's 28.4 ms at 4× for the
  dungeon set). §18 repacks it and paints one atlas a task.
## 15. The wild seed as built (2026-12-21)

§10.3's wild seeds are built, and a recruit keeps its seed. The painted copy
in `PokemonSpriteManager` (§14) draws it: a seeded Spinda gets its own loader
manager (`:spots:<seed>` in the key).

- **`wildSpotSeed(species, enemyId, options)`** in `enemy-spawner.ts`:
  `mixSeed(mixSeed(floorSeed, salt), hashString(enemyId))`, as an unsigned
  value with a 0 read as 1, for a Spinda on a floor that has a spawn seed
  (`SpawnOptions.movesetSeed`). Any other species, and a Spinda on a floor
  with no seed (free roam, debug), gets none, so stock art. It takes no draw
  from the gameplay stream, and every combat golden is unchanged.
- **Every way a wild body is built asks it.** That covers the opening
  spawn, a Monster House wave, a reinforcement or trap summon, the
  same-floor rebuild (`EnemyCarry.spotSeed`), and the party follower's copy
  (`placeSharedEnemy`, behind both the roster repair and a replicated
  reinforcement). The follower derives the host's seed from the floor seed
  and the shared `enemyId`, so nothing new goes on the wire and `parse.ts`
  is untouched. The seed sits on `DungeonEntity.spotSeed` and goes to
  `loadPokemon` as `spots`.
- **The seed belongs to the body's species.** An Illusion holder in a Spinda
  guise wears the stock spots.
- **The recruit keeps it.** `TurnEngine` puts the fallen wild's `spotSeed`
  on the recruit offer. The scene hands it to `addToRoster`, or to
  `RegistryService.acceptGrant` (which passes it to `addToRoster`) when the
  register granted the slot. From then on the roster entry is the source,
  through `spriteVariantFor`.
- **Behavior (decided): a stock-art recruit rolls its own seed.** A Spinda
  recruited with no spawn seed (free roam, debug: never on a run's floor)
  arrives without a seed, and `addToRoster` rolls one. The other choice
  would be a stored 0 meaning "stock on purpose", which v17 refuses
  (§13). That would take a schema change for a case no player meets.
## 16. The portraits as built (2026-12-21)

§8's portraits are built for every static portrait of a Pokémon somebody
has, the ones `loadSpeciesPortraitUrl` / `loadSpeciesArt` draw.

- **The subject carries the seed.** `PortraitSubject.spotSeed`, read by
  `portraitOf` through `spotSeedOf` (a roster entry's `spotSeed`, else its
  `id`, else a peer's `sp`). `speciesPortrait` keeps null, so a Spinda that
  is nobody's (an NPC, a dex page) wears the stock art.
  `portraitSubjectKey` ends in `:spots:<seed>`.
- **The painted face** (`shared/lib/portraits/spot-portrait.ts`): the stock
  portrait's pixels, `paintSpotPortrait` on the trait it shows, in the coat
  of the variant actually picked (a shiny with no recolor is painted in the
  plain ramps it shows), written back as a PNG object URL. One paint per
  loader and subject key. Any failure, or a portrait that is not 40×40, is
  the stock face, and a failed paint is tried again on the next ask.
- **Revoke policy: never.** A painted URL lives as long as the loader (the
  page), because an `<img>` handed it may set it again; about 2 KB a
  Spinda and coat met in a session.
- **Still stock:** a portrait built by hand outside the portrait library
  (the emote bubble and preview, the story box; the sprite viewer paints
  its own since §19;
  `portrait-subject.guard.spec.ts` says so per file), a `portraitOf` given
  only a species and coat (the dungeon HUD's leader portrait, the player
  card), and a register, vault or market row, which carries no seed until
  §9: those read `spotSeedOf`'s id-derived pattern, not the owner's rolled
  one.
### 16.1 The stock spots' soft edge (owner, 2026-12-22)

The owner saw "this weird circle artifact gray line around the patterns" on
painted portraits. SpriteCollab softened each stock spot with a one-pixel
edge, in the darker fur shades and in a blend that is neither fur nor spot
(`SpotRamps.rim`). The eraser knew only the spot shades, so the edge stayed
and showed through the new pattern. Now, on portraits only:

- the edge goes with its spot, except where it touches line work (an eye's or
  the head's own shading);
- the painted spots get an edge of their own, the mid fur shade;
- a spot covers the head's highlight (`SpotRamps.highlight`), which used to
  cut it off;
- an open mouth keeps its color: in the two unshiny coats it is drawn in the
  spots' own shades and was erased with them.

## 17. The 3D sheets as built (2026-12-21)

The three.js half of §10.5 is built: `PmdSpriteSheets.load` takes
`spots` beside `shiny` and `form`.

- **The cache key** carries the seed, so each Spinda has its own sheets.
  A seed counts only for Spinda (0327) and only when `isSpotSeed` takes it,
  so another species, or a 0, shares the stock entry.
- **The paint**: each animation's whole sheet is already read once (the
  body's reach). For a seeded Spinda that read is painted with
  `paintSpotFrames`, frame by frame from the atlas and its `offset_data`, in
  the drawn variant's coat (`variantTraits` on its name: a shiny draws the
  shiny ramps). The painted pixels are uploaded as a `DataTexture`, its
  rows bottom first so the billboards' UVs stay those of an image texture.
  The 3D views keep this unrepacked copy (§6.1: they hold a handful of
  bodies). `dispose()` frees it with the rest. The framing, paint and flip
  are `shared/lib/three/pmd-sprite-spots.ts`, a dynamic import awaited inside the
  load, so only a view drawing a seeded Spinda downloads the painter (the
  camp's chunk sits at its 175 KB ceiling, `camp-3d-chunk.spec.ts`).
- **Callers**: the camp and the home room pass each actor's
  `SpriteVariant` as is (the leader and the residents from
  `spriteVariantFor`, a ghost from `peerSpriteVariant`), so they needed no
  change. `PmdActorBillboards` now swaps a billboard whose seed changed
  under the same id. Whiscash Pond's leader takes the Town look's seed
  (`LakesideLeader.spots`). A caught fish is never a Spinda.
- **Not seeded**: the Colosseum's 3D crowd, whose `CrowdSheetNeed`
  (`colosseum-crowd-plan.ts`) is a species and a coat with no roster entry
  behind it, and the residents of a visited house, whose snapshot carries no
  seed. Both draw stock art, as their 2D bodies do.

## 18. The repacked copy as built (2026-12-21)

§6.1's repack is built (#7368): a painted copy holds only its frames'
opaque boxes, and a pass paints one atlas a task.

- **`pokemon-sprite/atlas-repack.ts`**, pure: `opaqueBox` finds each
  frame's opaque box, `packBoxes` shelf-packs the boxes (tallest first,
  several widths tried, the smallest area kept) with a 1 px transparent
  gutter (`REPACK_GUTTER`), and `copyPacked` copies the boxes across. Every
  stock cell has a transparent margin round its drawing, so a sample a hair
  outside a frame read nothing; the gutter keeps that true.
- **`paintSpottedAtlas`** reads the stock pixels back, paints them on the
  stock layout as before, then shrinks the canvas texture to the packed size
  (`CanvasTexture.setSize`) and writes the boxes in. Each frame is a trimmed
  frame: the same name, the stock frame's `sourceSize` and pivot, and its
  box's place in that source box as `spriteSourceSize`. A sprite's size,
  its display origin, the accessory rig and `offset_data` therefore read
  what they read on the stock atlas. A sheet whose pixels cannot be read
  back is still copied whole at the stock size, unpainted.
- **Bytes**: on the real dungeon sheets (their boxes frozen in
  `src/testing/fixtures/spinda-frame-boxes.json` by
  `scripts/emit-spinda-frame-boxes.ts`), the eight packed atlases hold
  1.23 MB, against §6.1's 1.09 MB of bare boxes and 6.54 MB at the stock
  size. Without the gutter they would hold 1.14 MB. `spotted-atlas.spec.ts`
  holds them within 20% of 1.09 MB, and holds every frame pixel for pixel to
  what the unrepacked copy drew, for an untrimmed stock atlas and a trimmed
  one.
- **One atlas a task**: `PokemonSpriteManager.afterSpots` paints the first
  atlas in the loader's task and each further one after `nextPaintTask`
  (`scheduler.yield` where the browser has it, else a zero timeout). The
  animations are made, and the pass settles, only after the last, so the
  stock spots still never show first. A pass with one atlas or none to paint
  (and every other species) finishes in the same task, as before. A manager
  destroyed between two paints stops there.
- **Readers that assumed a grid**: `bubble-anchor.ts` (the chat bubble's
  tail and the Colosseum's HP bars) now measures a trimmed frame in its
  source box. `camp-residents.ts` measures a body off the stock sheet
  (`stockAtlasKey`): spots never change a pixel's alpha. The Colosseum's
  2D crowd and its 3D mirror already read a frame's trim. three.js and the
  DOM never read this texture: they paint copies of their own (§16, §17).

## 19. The sprite viewer (2026-12-22)

The owner asked how to test the different Spinda: the viewer (Dev tools →
Pokémon) listed Spinda in its stock spots only. It has a **Spots** tab now,
there only while `hasSpotPattern` says so. What it does for the player of the
tool is in `docs/debug-tools.md`; this is how.

- **The stage** (`sprite-viewer-stage.ts`, `setSpots`) builds a
  `PokemonSpriteManager` of its own per seed and hands it the seed as
  `SpriteVariant.spots`, as the loader does for a body in the game. So every
  animation, facing and coat is painted by §14's path, and a wrong pixel
  there is a wrong pixel here. The last seed's manager is destroyed once the
  new one is drawn, which frees its painted atlases and keeps the stock
  sheets both paint from. Of several quick picks only the last is drawn. The
  sheet check measures the stock sheet, since a painted copy is repacked
  (§18).
- **The gallery**: 24 random seeds, one frame each (Idle's first, facing
  down), painted by `paintSpottedStills` from one read of that frame. No atlas
  per tile, and nothing stays in the texture registry.
- **The Portraits tab** paints every face with `paintSpotPortraitUrl`, §16's
  painter without its cache. §16 never revokes a painted URL; a tool that
  steps through seeds would pile up a few dozen per seed, so the tab owns its
  URLs and revokes them when the next seed's faces are in, and on close.
- **Use as leader** sends the seed with the swap (`POKEMON_CHANGED`'s
  `spots`, null for the stock spots). `DungeonScene.devLeaderCoat` holds the
  picked coat, so floor changes keep it; it also lets a leader that already is
  a Spinda take another seed. Nothing is saved or sent to a party.
- **Behavior (decided):** previous and next step the number by one and wrap,
  with the stock spots between the two ends. Hex needs its `0x`, since
  `12345678` alone could be either.

## Open items

- #7054 done, build ticket 1, the shared painter and the 0327 tables with their reviewed per-frame headings (§10.1): built on 2026-12-21 (§12)
- #7054 done, build ticket 2, the roster `spotSeed`, schema v17 and the seed rules of §7 (§10.2): built on 2026-12-21 (§13), except a wild seed carried through recruitment, which needs the wild seeds of build ticket 3
- #7054 done, build ticket 3's Phaser half, `PokemonSpriteManager`'s painted copy per spotted Spinda (§10.3): built on 2026-12-21 (§14), unrepacked
- #7368 done, build ticket 3, repack each painted copy to its frames' opaque boxes and paint one atlas per task: built on 2026-12-21 (§18), 1.23 MB a dungeon Spinda with a 1 px gutter, against 6.54 MB
- #7054 done, build ticket 3's wild seeds, and a wild Spinda's seed carried to `addToRoster` when it is recruited (§10.3): built on 2026-12-21 (§15); a stock-art recruit rolls its own seed
- #7054 build ticket 4, presence `sp`, then Zosma (§10.4): proposed from this doc
- #7054 done, build ticket 5, three.js and the DOM (§10.5): the static portraits (§16), the three.js sheets (§17) and the emote preview strip, built on 2026-12-21; the hand-built portraits remain
- #7054 done, build ticket 5's emote preview strip: a seeded Spinda's row 0 is painted into an object URL per seed, coat and animation, freed with `EmotePreviewArtService`, the stock sheet on any failure (2026-12-21); three.js and the portraits remain under the bullet above
- #7054 done, the sprite viewer paints any seed on its stage, portraits, gallery and the leader it swaps in: built on 2026-12-22 (§19)
- #7054 a visited house's residents and the Colosseum crowd carry no seed, so they draw stock art in 2D and 3D (§17); a seed in the residents' snapshot, and wild-style seeds for the crowd, would need their own ticket
- #7054 trades keep the pattern (§9): not in this plan; filed only if the owner wants it
- #7054 done, the owner's approval of §6.5's approach: approach A, 2026-12-20 (§11)
