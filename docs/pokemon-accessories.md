# Pokémon accessories and saved appearances

This pass ships a straw hat, a blue ribbon hat and a gold necklace with a blue
pendant. These are original pixel assets in `accessories.config.ts`, baked into
one shared 15×23 texture by Phaser, not placeholders or extra Pokémon atlases.
One hat and one necklace can be worn together. The wardrobe saves cosmetic
choices; it does not introduce an inventory, ownership checks, unlocks or prices.

## Wardrobe

Open **Team / Guild Register → a Pokémon's Info → Wardrobe**. Choose a hat and
a necklace (or “No hat” / “No necklace”), then Save appearance. Cancel leaves
the saved look untouched. Choices have named toggle buttons and pressed states;
the shared cursor list supports arrows, Enter/Space, d-pad/A and touch. Left/right
leaves the list for Save/Cancel; B/Escape cancels. The list windows its rows with
the standard page rail on smaller screens. CDK supplies the modal focus trap and
restores focus to the opener. Copy is keyed in English, Spanish and Japanese.

Appearances are stored under `profile.settings["accessories:<rosterId>"]` as
comma-joined catalog ids. This uses the existing RxDB and cloud-save settings
contract, so no database migration is needed. Duplicate species have independent
looks; evolution and party-slot changes keep the roster identity, and registration
moves the setting when it replaces a local id with a server id. Old saves default
to bare. Writes use the profile mutation queue, preserving other settings.

Town/plot/district leaders reapply on scene entry, and hub leader changes read the
new member's appearance even when the species stays the same. Dungeon leaders
and allies reapply on floor rebuilds; owned home residents read their saved looks
on room entry. Visual-driver replacements preserve the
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
`HomeResidentSnap.accessories` is the resident's look in a home snapshot
(`homeResidentSnap` builds one). `sanitizeHomeSnapshot` keeps known catalog ids
only, one per slot, and reads no more ids than there are slots. A snapshot
without the field, or with a malformed one, loads bare.
api-time's home schema allows a resident only `{ species, shiny }`, so
`publishableHomeSnapshot` strips the looks before `PUT /pmd/homes/mine`. Only a
live visit carries them until that schema accepts the field. Each caller has to
pass the ids in: a cutscene's hero and Partner from their saved appearance, and
the host's residents into its snapshot. A visited resident is drawn from its
`accessories`.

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
overrides replace the whole `{x,y}` pair. Add species-specific fitting only
when a later fitting pass has measurements; the current offsets are a modest
generic fit, not a promise that one hat fits every anatomy.

Body depth remains 10, shadow 9, and effects 9.5/10.5. Accessories use
**body depth ± `BALANCE.accessoryDepthOffset` (0.1)**: normally 9.9 behind and
10.1 in front. This also follows outdoor/plot depth changes. Up-facing hats
are wholly behind the body; this cannot represent a brim partly in front of
the head while the rest is behind. The pendant is hidden on back facings
instead of drawing it on the Pokémon's back. Depth relative to other Pokémon
continues to use the game's existing flat-body-depth convention.

Only equipped bodies allocate a rig: at most two Phaser **Images**, one
`postupdate` callback, and no animation clocks, duplicate body/shadow sprites,
network requests or pixel scans. Frame metadata/poses are cached until the
body frame or its offset data changes. Position, scale, flips, rotation,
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
