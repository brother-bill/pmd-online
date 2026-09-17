# Walkable base room — functional slice

Entering the base now transitions from `PlotScene` to `HomeRoomScene`.
Both share the home interaction/editor implementation and inherit the district
walker, camera, input capture, prompt and presence plumbing. The room uses
`HubWorldPlayer`, including keyboard, hardware gamepad and the touch stick.

Furniture footprints are solid according to the existing placement rules.
Interactions resolve from the walker and adjacent cells; empty floor no longer
leaves the house. Interact at the bottom doorway to return beside the outdoor
door. The existing Decorate/Residents dock is mounted in the room, unchanged.
Closing a yard edit restores the interior before walking resumes. Live edits
that block the player's position return them to the reserved doorway.

No saved data changes or migration. Room IDs, sizes, swatches, furniture
coordinates, rotations, layers and inventories are unchanged. Tier-zero bases
use transient, non-editable room geometry. A transient `homeRoom` presence field
separates yard ghosts from room ghosts; absent fields mean outdoors, preserving
compatibility with older peers.

Remaining scope from the original revamp: replace the existing flat default
room/furniture placeholder art with finished interior art and polish the
placement presentation. This slice deliberately retains that renderer; it
establishes the real room and movement first. The previous tent illustration
is replaced by the same basic room geometry pending that art pass.

Verification: unit coverage exercises unchanged save geometry, rotation-aware
collision, walkable rugs, safe repositioning after edits, handoff order,
walker-based interaction reach, doorway exit and resident priority. The full
unit suite passes: 270 files, 3,422 tests. ESLint and app, editor, spec and e2e
TypeScript checks pass with no diagnostics. An initial scene-import test exposed
shared-module mock contamination; the tests now exercise the production input
helpers without loading the scene graph. Existing e2e
probes now walk to the stool and return outdoors before inspecting the yard.
Playwright execution and visual/input-device acceptance are left to CI and
playtesting, per the fleet instructions.
