# Pokémon accessories and saved appearances

This pass ships a straw hat, a blue ribbon hat and a gold necklace with a blue
pendant. These are original pixel assets in `accessories.config.ts`, baked into
one shared 15×23 texture by Phaser, not placeholders or extra Pokémon atlases.
One hat and one necklace can be worn together. The wardrobe saves cosmetic
choices; it does not introduce an inventory, ownership checks, unlocks or prices.

## Wardrobe

Two places open it: **Adjust** in the own player card's Edit look (and so at
Smeargle's studio), which opens it on the Adjust tab, and **Team / Guild
Register → a Pokémon's Info → Wardrobe**. The town menu's Team page has no
row for it, by the owner's decision (2026-12-23: it is already in the card,
and one function should not sit in too many places). Choose a hat and
a necklace (or “No hat” / “No necklace”), then Save appearance. Cancel leaves
the saved look untouched; opened from Adjust, neither Cancel nor Escape closes
it while a save is being written. Choices have named toggle buttons and pressed states;
the shared cursor list supports arrows, Enter/Space, d-pad/A and touch. Left/right
leaves the list for Save/Cancel; B/Escape cancels. The list windows its rows with
the standard page rail on smaller screens. CDK supplies the modal focus trap and
restores focus to the opener. Copy is keyed in English, Spanish and Japanese.

The dialog has two tabs, **Pieces** (the list above) and **Adjust**, switched
like every tabbed dialog (`app-pmd-tab-strip`: Q/E, LB/RB, or a tap). Both
show the Pokémon in the unsaved look in **all 8 directions** (owner,
2026-12-23): on Pieces a strip over the list, one row on a desktop and two on
a phone held upright; on Adjust the direction picker. One source draws them,
`WardrobePictures` (`wardrobe-dialog/wardrobe-pictures.ts`):

- The running game draws each one through `FIGURE_SNAPSHOT`, from the species
  and coat on the roster entry (read by `rosterId` through `SaveService`,
  since the title's name may be a nickname), the draft ids and the draft nudge.
- `snapshotFigurePicture` says where each picture lies from the body's origin,
  and all of them show one shared square around the drawn pixels. So a body
  pixel is the same size in every picture, and nothing shifts while a piece
  moves.
- A change redraws all 8 once it settles (`BALANCE.wardrobePreviewDebounceMs`).
  The direction in view is redrawn at once, one picture at a time, so a
  dragged piece follows the finger.
- A direction the game could not draw while others were says "Cannot be drawn"
  in its place. No species needs it: every sheet on the CDN has all eight rows,
  or one (2026-12-24). This note used to say Farigiraf's Idle had no `left` or
  `right` row and Galarian Weezing's no `down-left`. The art has them. The CDN
  manifest's `available_directions` leaves them out, and the game believed it.
  It reads the atlas now (`sheetDirections`), and
  `design/previews/farigiraf-directions/town-and-dungeon.png` shows Farigiraf
  in all 8, town over dungeon. The rows the list leaves out carry all four
  offset markers in every frame, so a hat follows its own dot there, and no
  other row's offsets stand in.
- When the game draws nothing at all, the portrait and its art note
  ("Portrait only", "No art yet") stand in, and the picker names its
  directions in words.

**Adjust** works on one worn slot at a time (`WardrobeAdjustComponent`); with
nothing worn it says to choose a piece first. How far a piece may go is the
Pokémon's own frame ("How far a piece may go", below). Every step, and the
turn's limit, comes from `ACCESSORY_FIT_RULES` in pmd-contracts
(`accessory-fit.ts`), which the owner changes there; the pure steps are
`shared/lib/wardrobe/accessory-nudge.ts`.

- **The large picture** is the direction being adjusted, and the piece moves
  on it: drag it with a mouse or a finger, a body pixel at a time
  (ngx-ui's `libGameDragHandle`). For the keys and the pad it is a group the
  player opts in to (doc 86 §2.3), or walking down the dialog would move the
  hat on the way past: Enter, Space, A or a click on it, then the arrow keys,
  W/A/S/D or the d-pad. Escape, B, Enter, Space or A again stops, and so does
  moving focus away; the piece stays where it was put. Escape in the middle of
  a drag puts it back. While it is held, B stops the move instead of closing
  the dialog.
- **A long way is quick.** A direction held on the keys or the pad moves one
  pixel at a time for half a second, then speeds up (`heldPixels`,
  `BALANCE.wardrobeHeldNudge`), by the clock, so a pad's 4 repeats a second
  cross a sprite about as fast as a keyboard's 30. Letting go starts it over,
  so taps stay one pixel. Shift with an arrow key moves 8. The mouse and a
  finger drag.
- **The piece is always in view.** The square the pictures share starts close
  around the Pokémon and widens as a piece is moved past its edge, in the
  middle of a drag too, with the very picture that shows the piece there. The
  drag counts each bit of travel at the scale of that moment. A reset draws in
  close again.
- **Four one-pixel arrows** under it are for a pointer, because dragging must
  never be the only way (WCAG 2.5.7). They are not tab stops.
- **The directions** are one radio group beside it, each picture where it
  faces and **All directions**, the default, in the middle. A direction with a
  nudge of its own carries a diamond, and its name says so.
- The words name the direction: "Front right: 1 px up". A move past the frame
  stops there and says "That is as far as it goes."
- **Layer** (Auto, Front or Behind, a `libGameChoice` radio group), **Rotate
  left**, **Rotate right**, **Reset this direction** and **Reset to default**
  (one `libRovingToolbar`) act on the chosen direction, except Reset to
  default, which clears the whole slot.

What an edit does (Behavior (decided), 2026-12-23):

- **An All directions edit never touches a direction with a nudge of its
  own.** That direction keeps it until "Reset this direction", which makes it
  follow All directions again. The tab says so while All directions is chosen
  and any direction is marked.
- **A direction's own nudge starts from what it drew**, so the first press
  moves the piece one pixel from where it is.
- **Mirror left and right** is on by default: an edit or a reset on one side
  also sets its twin, `x` and rotation the other way, over whatever the twin
  had. Front and back have no twin. It is not saved, so on a slot whose saved
  sides already differ it starts off: the first press would otherwise
  overwrite one of them.

Nothing is written until **Save appearance**, which saves the ids and the
nudges together (`AppearanceService.setLook`). **Cancel** writes nothing. In
the draft, as on save, swapping to another piece in a slot keeps that slot's
nudges and "No hat" (or the slot's other "none" row) clears them. Every control
is a visible button, radio or checkbox at least `--ui-target-min` (24 CSS px,
44 on a coarse pointer) on each side. `scripts/capture-wardrobe-adjust.cjs`
takes the tab's desktop and phone stills.

Appearances are stored under `profile.settings["accessories:<rosterId>"]` as
comma-joined catalog ids. This uses the existing RxDB and cloud-save settings
contract, so no database migration is needed. Duplicate species have independent
looks; evolution and party-slot changes keep the roster identity, and registration
moves the setting when it replaces a local id with a server id. Old saves default
to bare. Writes use the profile mutation queue, preserving other settings.

Town/plot/district leaders reapply on scene entry, and hub leader changes read the
new member's appearance even when the species stays the same. Dungeon leaders
and allies reapply on floor rebuilds, nudges included: the dungeon leader's
binding draws its nudges and sends them in presence as one look string
(`formatAccessoryLook`), and each ally is dressed from `AppearanceService.getLook`
(`dungeon-own-look.spec.ts`). Owned home residents read their saved looks, nudges
included, on room entry. Visual-driver replacements preserve the
current accessories. Saving updates the currently bound leader immediately.
Only live scene bindings receive updates, and shutdown releases them.

Presence carries a bounded `accessories` string. Both send and receive normalize
it to known catalog ids, deduplicate and enforce one item per slot. Missing or
malformed fields become bare; peers cannot supply asset URLs, pixel art or stats.
Hub, district/plot and dungeon ghosts apply changes, including removing all items.
Repeated identical updates reuse the rig. These remain cosmetic presence updates,
never combat intents or events.

Cutscene actors and visited-house residents carry a look through the same ids.
`CutsceneStage.spawn(species, at, { accessories })` dresses one actor, the
hero, the Partner or a peer's stand-in, and leaves an NPC of the same species
bare. The look is the actor's, not its species' shared sprite manager's. The
rig mounts after the stage's feet sort, so a hat follows the body's depth in
the same frame, and `actorFrames()` reports what each actor wears.
`HomeResidentSnap.accessories` is the resident's look in a home snapshot, and
`HomeResidentSnap.fit` its nudges: the pmd-contracts tokens for the slots it
wears, beside the ids as the look string keeps them (`homeResidentSnap` builds
both). `sanitizeHomeSnapshot` keeps known catalog ids only, one per slot, and
reads no more ids than there are slots. It reads the nudges through the
contract's `parseAccessoryFitTokens`, no more than `ACCESSORY_FIT_MAX_TOKENS`, and
keeps a nudge only for a slot the resident wears. A snapshot without the
fields, or with malformed ones, loads bare, or with its pieces on their own
seats when only `fit` is missing.
api-time's home schema allows a resident only `{ species, shiny }`, so
`publishableHomeSnapshot` strips the looks and the nudges before
`PUT /pmd/homes/mine` (`HomeService.publishNow`). Only a live visit carries them
until that schema accepts the fields. Each caller has to pass the look in: a
cutscene's hero and Partner from their saved appearance, and the host's
residents into its snapshot (`HomeService.buildMine`, from
`AppearanceService.getLook`). A visited resident is drawn from its snapshot
(`residentLook`), never from an appearance read on the visitor's device.

## Try it

Open the game with `?debug`, enter a scene with a walking leader, and use the
existing browser-console test API:

```js
__pmdTestApi.accessoryCatalog()
__pmdTestApi.previewAccessories(['straw-hat', 'gold-pendant'])
__pmdTestApi.previewAccessories(['ribbon-hat', 'gold-pendant'])
__pmdTestApi.previewAccessories([]) // remove everything
```

Walk/face in all eight directions and attack in a dungeon. The items follow the
actual displayed frame, including Idle/Walk or direction fallbacks. A necklace
is intentionally hidden when facing up, up-left or up-right. All three are
hidden during Sleep, Faint and Tumble. Unknown ids are ignored; if both hats
are requested, catalog order wins. The hook returns the accepted ids.
Scene transitions and leader replacement restore the saved appearance; a visual-driver
replacement preserves the current look. The debug hook does not save its preview.
Equipping before `PMDAnimationDriver.initSprites()` also works for
future callers.

## What the dots actually contain

The legacy character splitter (`split_sprites.py`, retired from this
repository on 2026-11-25), through `extract_offsets` and
`split_sprite_sheet`, extracted nontransparent colored pixels into
`<Animation>-Offsets-Data.json`. `PokemonSpriteManager.queueAnimationFiles` already
loads that JSON beside each role-scoped animation and shadow atlas; the new
renderer does not load the debug Offsets image atlas.

| Marker | Extractor's meaning | Available data |
| --- | --- | --- |
| black | head | array of `{x,y}` pixels per frame |
| green | body center | same |
| red | left hand | same |
| blue | right hand | same |

Coordinates are in the original, **untrimmed** animation cell, not in the
packed atlas rectangle or relative to the ground. Multiple pixels of one
color are averaged to a centroid. Missing/empty markers hide the attachment;
there is no guessed anchor or stale previous position.

Rows have explicit numeric `direction` ids: 0 down, 1 down-right, 2 right,
3 up-right, 4 up, 5 up-left, 6 left, 7 down-left. Within each row, `frames` is
zero-based. The body atlas frame name (`Walk-Anim_004_001.png`, for example)
selects the animation, direction and frame; Phaser's one-based animation index
and the walker's requested facing are deliberately not used. Sparse rows are
looked up by id, not array position. Variant offsets are selected from the
displayed texture key, including the old frame held during a variant change.

The committed `src/testing/fixtures/sprite-0025-walk-offsets.json` is the live
Pikachu default-variant Walk JSON fetched on 2026-09-17 from
`https://assets.tahatime.com/sprites/0025/0000/Walk-Offsets-Data.json`.
It has eight rows × four frames. It confirms the repo extractor's contract;
it does **not** establish complete or accurate markers for every species.

The data gives no foot, neck, crown-of-head or ear anchor, no bone orientation,
no surface width, no limb identity beyond the color convention, and no
per-pixel depth/occlusion mask. A head-to-body vector is not a reliable tilt:
in Pikachu's right-facing walk it mostly measures the muzzle's horizontal
projection. We therefore use authored rotation, not an inferred skeleton.

## Authoring and rendering rules

Each `AccessoryDefinition` declares its slot, anchor, pixel art and attachment
pivot; a placement declares offset in body-cell pixels, clockwise rotation in
degrees, front/behind layer and visibility. Direction overrides apply next.
Ordered animation/frame rules apply last and can override any placement field
(including rotation or `hidden` for individual zero-based frames). Offset
overrides replace the whole `{x,y}` pair.

### The order a piece is placed in, and the player's nudge (parent #7316)

`resolveAccessoryPose(def, frame, offsets, fit, nudge)` builds a piece's pose
in this order, every frame the body shows:

1. **The seat**: the slot's seat for this facing, measured on this body or the
   default one (Seats, below), from the frame's own dot.
2. **The catalog offset**: the piece's own offset over that seat
   (`seatedOffset`), with its direction override.
3. **The frame rules**: the piece's animation and frame rules, which may move,
   turn, re-layer or hide it on a given frame.
4. **The player's nudge**: the look's nudge for the piece's slot
   (`AccessoryFit`, pmd-contracts `accessory-fit.ts`; one per slot, in the
   look string as more entries), added last. The facing being drawn picks
   it: that facing's own nudge, or the slot's "all directions" one.

A slot's nudge may also hold a nudge of its own for any of the 8 facings
(`AccessorySlotFit.facings`, owner 2026-12-23), used whole in place of the
slot's "all directions" one. The look string carries it: a slot with one writes
a single packed token (`<slot>_` and 27 base-36 characters) instead of the
plain one, so the relay's pattern takes it unchanged. The slots with a nudge
past ±6 across or ±8 up and down share the contract's wide tokens instead, so
a look is at most three ids and five tokens
(`ACCESSORY_FIT_MAX_TOKENS`), and a look with no such nudge is written byte for
byte as before. A game from before the wide tokens skips them and draws those
slots' pieces on their usual seats. The contract's
`accessoryFitForFacing(slotFit, facing)` returns the nudge to draw and owns the
mirroring: a facing's own `x` is stored as drawn there and never mirrored.
`resolveAccessoryPose` draws what it returns for the displayed frame's facing,
so a hat can sit higher on the diagonals and lower facing front, for the player
and for everyone who sees them. A facing's own nudge that moves nothing holds
that facing on its usual seat. The wardrobe's Adjust tab writes both (above).

Because the nudge comes last, a nudged piece still follows the head frame by
frame and still sits on each facing's own seat; the nudge only moves it on
from there. Its parts:

- **An "all directions" x mirrors per facing.** It is stored as seen from the
  front. The facings in `ACCESSORY_FIT_RULES.facingsAsStored` (down, down-right,
  right, up-right) add it as stored; those in `facingsMirrored` (up, up-left,
  left, down-left) add `-x`. So in profile it moves the piece forward or back
  along the snout, the same way on both sides. A facing's own `x` is added as
  is: positive is right on the screen, on the left side too.
- **y is added as is**, positive down, in every facing.
- **Rotation is added** to the authored rotation (clockwise degrees).
- **Layer**: `auto` keeps the placement's own layer for each facing; `front`
  or `behind` replaces it in every facing the nudge is drawn in (one facing
  for a facing's own, every other one for the "all directions" nudge).
- **A hidden placement stays hidden.** The nudge is read only for a pose that
  is drawn, so it never shows the pendant on a back facing, glasses where
  `seatedOnly` hides them, or anything during Sleep, Faint or Tumble.
- **No nudge, no change.** A slot with no nudge (or the default one) draws
  exactly the pose it drew before nudges existed.

### How far a piece may go (owner, 2026-12-30)

A piece's anchor may reach any place inside the Pokémon's own frame: Idle's
untrimmed cell, in the form it wears. `accessoryReach(def, direction, cell,
fit)` (`accessory-pose.ts`) is the one answer, a range from the piece's seat
in that facing, so it is rarely the same to the left as to the right.
`PokemonSpriteManager.restCell()` is the cell and its dots.

- **Drawing** (`resolveAccessoryPose`) holds every nudge to it, a peer's
  included, so nobody can float a hat far from their Pokémon. The look string
  itself keeps what was saved, up to `ACCESSORY_FIT_REACH`: a look goes from
  body to body (an evolution, a Mega), and each draws it inside its own frame.
- **Adjust** stops at it, off the picture the game drew
  (`FigurePicture.reaches`). All directions is held to the front's.
- **Save** holds each facing's nudge to its own (`fitWithin`). Mirror still
  counts two sides as mirrored when one was saved short at its edge.
- **One limit for every animation**, from Idle's first frame. A limit read off
  each frame would shake a piece near an edge as the head bobs.
- **Never less than ±6 and ±8**, the limits from before, so no look saved
  then moves: a hat facing away can sit a pixel from the top of its cell, and
  it could always go 8 up.
- **A frame that is not loaded** means ±6 and ±8 too, for drawing and for new
  moves. It never changes a saved nudge: Adjust shows one further out where it
  is, and Save writes it back whole.

The nudge travels with the look: `PMDAnimationDriver.setAccessories(ids, fit)`
keeps the worn slots' nudges (`getAccessoryFit()`; a caller that passes ids
only draws no nudge), `PokemonAccessoryRig` takes it as its last constructor
argument and re-resolves every pose when `setFit` changes it, and every sprite
rebuild (the town walker's species swap, a dungeon body's mega or Relic Song
redraw) copies it onto the new driver with the ids. A cutscene actor keeps it
on its cast (`spawn(..., { accessories, fit })`, reported by `actorFrames()`),
and `snapshotFigure` takes a `facing` and a `fit` for the wardrobe preview's
pictures.

### Seats: where a slot sits on each body (placement audit, 2026-12-02)

The head dot is not one body part across facings: it is the mouth from the
front, the snout's tip in profile and the middle of the skull from behind. One
offset from it (the café's, tuned on six town regulars' Idle frames) therefore
put a hat 4 to 6px over the head of nearly every Pokémon facing away, and
Piplup's glasses 3px over its eye in profile (owner report). So each slot has
a **seat** per facing:

- `DEFAULT_SLOT_SEATS` (`accessory-pose.ts`): the café's offsets, what every
  body got before the audit and what an unmeasured body still gets. Every
  catalog offset is written against them; a piece's offset minus its slot's
  seat is what the piece adds of its own (the beret a row lower, the halo
  higher, the monocle on one eye).
- `cosmetic-fit.generated.ts`: each measured body's hat and face seats, per
  facing, relative to the head dot. `pnpm run audit:cosmetics -- --write`
  writes it from every species' default sprite, the Substitute and every form
  or female body (a shiny coat is the same body), reading Idle and Walk off the
  CDN: the crown (the solid silhouette's top over the head's middle, or the
  head's own outline under a bulb or a shell rim behind it), the eyes (a level
  dark pair either side of the mouth from the front; from the front's depth
  under the crown elsewhere, on the profile's own eye where it reads), and the
  head's middle (behind the eye in profile, half that in a three-quarter view).
  The script is also the audit: it ranks every body, facing and slot by how far
  the default seat misses, with counts by cause, and draws before/after contact
  sheets (`--sheets`, `--inspect <key>`, `--gallery <keys>`).
- `resolveAccessoryPose(def, frame, offsets, fit, nudge)` is THE placement, for every
  Phaser body that wears anything (dungeon, town, party ghosts, the café, the
  club, Dev tools' cosmetics preview), through `PokemonAccessoryRig`. The
  dot is still read per frame, so a piece follows the head; the seat moves per
  facing. The table is a lazy chunk (`loadCosmeticFit()`, started at idle by
  the game host); a body drawn before it lands is re-seated the frame it does.
- Neck pieces keep the body dot: a hanging piece has nothing in the silhouette
  to sit on. The audit measures them against the 40% neck point and changes
  nothing.
- The 3D views draw no cosmetics at all (`figure-snapshot.ts`: only Phaser
  draws them); a billboard that wears one later calls `resolveAccessoryPose`
  with `cosmeticFitFor(textureKey)` rather than placing anything itself.
- A per-species hand override goes in as data in the catalog's `directions`
  or `frameRules`; there are none yet. Dev tools' cosmetics preview nudges and
  exports them.

### Diagonals: hats seated, glasses as before the audit (2026-12-21)

A hat takes its measured seat and draws over the head in all eight facings.
On the diagonals it had been back on the default seat since the review below,
and turned away it hung in the air beside the head (the Crown on Charmander).
Over the 1,541 bodies the audit reads, the default seat is more than 2px off
the crown on 1,135 to 1,278 of them per diagonal, the measured one on none.
Glasses and neck pieces are unchanged: `usesBodyFit` asks for the slot.

The review that set the glasses' diagonals (2026-12-03), whose rules below
now hold for them only:


The owner, reviewing the seats and the lens cuts in Dev tools > Cosmetics
preview before either shipped: "the side profiles look better for the
sunglasses, but diagonal for all cosmetics seems worse". Decision: keep the
side improvements, undo the diagonals. So on the four diagonal facings
(down-left, down-right, up-left, up-right) every cosmetic, in every slot,
draws exactly as it did at 2cb82c624 (the commit before the audit):

- **No measured seat.** `usesBodyFit` (`fitted-facings.ts`) is the one
  switch: `measuredSeat` returns nothing on a diagonal, so a piece sits on its
  catalog offset over `DEFAULT_SLOT_SEATS`, and `lensCut` returns no cut there.
- **No lens cut.** A pair of glasses shows both lenses as authored.
- **The pre-audit catalog values.** The catalog's diagonal entries are the
  ones from before the audit: a hat turned away on a diagonal draws behind the
  head (`PRE_AUDIT_BEHIND`), glasses turned away on a diagonal are hidden, and
  the straw hat and ribbon hat do not step back off the snout on the front
  diagonals.

Straight down, straight up, left and right keep everything: measured seats,
the one-lens profile cut with its temple arm, glasses behind the head facing
straight away, and hats over the head from behind. The audit still measures
the diagonals and the generated table still carries them, so nothing was
regenerated, and turning them back on later is that one switch plus the
catalog's diagonal entries. `fitted-facings.spec.ts` pins the pre-audit
diagonal poses of ten pieces literally, on a measured body.

### Lenses: what a turned head shows of a pair of glasses (2026-12-03)

The owner, after the seats: "the sun glasses appears as if its covering two
eyes, but one set of eyes is always hidden when looking sideways". Every
eyewear piece is drawn straight on, so a placement's `lenses` cuts that drawing
per facing (`eyewear-lenses.ts`), by rule and out of the piece's own pixels:
no art per facing and no numbers per species, and a new eyewear piece gets its
cuts for nothing. The rig bakes every cut into the shared atlas
(`accessoryArts`) and swaps the frame with the facing.

- **Profile** (left, right): the near lens only, on the face seat, which in
  profile is the one eye that shows, and the temple arm back from its outer
  rim toward the ear, two pixels shorter than the lens is wide, in the rim's
  color. The far lens and the bridge are behind the snout.
- **Three-quarter** cuts are OFF since the owner's review of 2026-12-03
  (Diagonals, above): `lensCut` returns no cut on a diagonal, and the pair
  shows both lenses as authored there. The cut is kept, and still baked into
  the atlas, so that turning it back on is one switch. What it drew:
- **Three-quarter, toward the camera** (down-left, down-right): the near lens
  in full, the bridge, and the far lens foreshortened (every other column out
  from its inner rim), its outer rim gone round the side of the head. Pivot
  halfway between the lenses, on the seat (the middle of the eye pair).
- **Three-quarter, away** (up-left, up-right): the same cut behind the head,
  with the near lens where the authored drawing has it, so its tip still
  peeks past the face's side while the far one no longer pokes out behind.
- **Straight on and away** (down, up), and **every diagonal** today: as authored.

Which lens is near is read in the drawing's own columns: facing right the
camera sees the right side of the head, which is the drawing's left lens
(the 3D glasses show blue facing right and red facing left). Every
two-lens face piece uses it through `GLASSES_DIRECTIONS`; the monocle and the
eyepatch are already one lens and keep `RIGHT_EYE_DIRECTIONS`.

A profile's face seat now goes on the eye itself, no further forward than
puts the lens's front rim on the snout's tip (`frontmostFaceX` in the audit;
it used to stop at the default seat, 4px back, where the whole pair's front
lens ended at the snout). `pnpm run audit:cosmetics -- --only <ids> --eyewear`
prints each lens's box against the eye it covers, facing by facing.
`docs/art/cosmetic-placement/eyewear-six.png` is Pikachu, Squirtle, Riolu,
Phanpy, Eevee and Charmander in all eight facings, before then after;
`eyewear-others.png` is every other eyewear piece on Pikachu.

An accessory sorts one representable depth in front of or behind its body
(`accessoryDepth`), so whatever covers the body covers what it wears. Draw order
by facing: a hat draws over the head in every facing (from behind, the brim's
back edge is in front of the skull). Glasses draw behind the
head facing straight away, on a measured body only (`seatedOnly`: the default
seat would hold them over the skull), are hidden on the diagonals turned away,
and are cut to what each side facing shows of them (Lenses, above); a piece on
one eye hides when that eye faces away. The pendant and the bow tie are
hidden on back facings; a cape draws over the back there and behind the body
elsewhere.

Only equipped bodies allocate a rig: at most two Phaser **Images**, one
`postupdate` callback, and no animation clocks, duplicate body/shadow sprites,
network requests or pixel scans. Frame metadata/poses are cached until the
body frame, its offset data, its measured seats or the look's nudge changes. Position, scale, flips, rotation,
visibility, alpha, camera filter and scroll factors follow the body after its
movement tween each update. Destroying the body, unequipping or shutting down
the scene removes the images and listeners. The tiny atlas lives with the
game's TextureManager and is shared by all wearers.
Depth is only assigned when it changes, avoiding Phaser's otherwise unconditional
scene-wide depth-sort request on every update.

This avoids doubling the **animation/asset pipeline**, not a claim of zero GPU
cost: each visible item adds one textured quad and can affect texture batching.
Tests pin object/texture counts; no GPU benchmark or browser visual sign-off was
run in this fleet job. The current rig targets the scene-root, uniformly scaled
Pokémon sprites used by the game. Container-owned bodies hide their accessories;
container ordering, masks/custom pipelines, body tint propagation, and shear
from rotating art under nonuniform scaling are outside this pass.

## Deliberately deferred

- Shoes: there are no foot markers. A later asset-fitting ticket should define
  foot anchors or species/animation overrides before shipping footwear.
- Full clothing, partial occlusion and directional replacement artwork: these
  need authored masks/layers and species fitting, not just more offsets.
- Ownership/unlocks and shop prices should be designed separately from rendering.
- Residents of an async (server-copy) visit show bare: api-time's home schema
  refuses a resident look, so the upload strips it (`publishableHomeSnapshot`).

Unit coverage includes every captured walk frame/direction, sparse and missing
markers, authored rotation and hide rules, tween movement, flips/origins, depth,
alpha/visibility, late JSON arrival, variant lookup, shared texture cost and
cleanup. Fleet verification leaves Playwright/e2e and interactive visual review
to CI/operator playtesting.

Saved-appearance tests cover per-member persistence, concurrent writes, registration
id replacement, scene cleanup/re-entry, failed writes, driver replacement, and
malformed/legacy presence. Wardrobe tests exercise the shipped keyboard/gamepad
bridge, touch activation, pressed states, cancellation, and save errors.
