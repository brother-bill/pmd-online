# Native boulder-cave home fallback — ticket2556

Local authoring based on PMD`ad880eb842635df70446cf85c79449563361cf19`.
Painting`feature/zone/boulder-cave.png`, native504×360, SHA256`f87f3ae118106abca20eacba89344549d4c01e724029dc7970a8ce6bed5b589c`.
The tracked PNG is unchanged. This four-path delivery does not register a terrain,
change partner defaults, publish assets or establish browser acceptance.

The rock walls, dark pits and left/right bottom rock clusters remain solid. Home occupies the genuine lower yellow plaza; its80×32 solid is(196,280,80,32), with112px art at(180,208,112,112). A centered house sealed the staircase once its actual solid was included; moving the door left to236 preserves the right-hand body route around the house. The upper platform and central staircase are genuinely connected to this lower plaza; side platforms without a proved body connection are conservatively inaccessible. The right-side internal yellow strip precedes the surrounding rock band, not a fictional tunnel.

## Native collision authoring

Existing`author-zone-collision.ts` generated an8px conservative seed from inspected
HSL`40,65,0.5,0.4,0.9`. The yellow-only HSL seed correctly blocks the green cliffs but also blocks the real pale-green upper floor/stairs. Manual native review restores only their conservative interiors:(176,72,152,40), (216,112,72,24), (232,136,40,24), (240,160,24,96). The final8px includes the inspected bottom step and its ground-contact shadow; native samples at y244/248 are pale green, y252 is step-contact shadow, y255 is yellow floor. This is a single-level collision projection of the painted stairs, not invented support over a pit. Positive witnesses(252,88) and(252,184) require their actual connection with the house solid mounted.
The existing authorMap/mergeObstacles implementation emitted the final native map;
no new generator or bitmap mask is shipped. The actual existing
`emit-map-obstacles.ts zone-boulder-cave` reads that authored map and emits its fixture:
60 rectangle colliders, three stations, one hub trigger.

Anchors: spawn(304,328), house(236,320), sign(304,272); hub exit(328,320,8,32).
Only spawn/house/sign stations exist. The scene's usual exit presentation and
right intent apply after metadata integration; no painting is scaled or relabelled
as ordinary pond water. The house roof may overhang scenery under the existing
Transform policy, while every shipped house art box fits the native canvas and
every actual houseSolidBox is clear of protected native obstacles.

## Meaningful geometry evidence and remaining checks

The new per-zone spec uses actual readDistrictMap, mapReach, rosterBodies,
houseSolidBox, blockedYardCells and validatePlacement. It asserts exact fixture/
map equality, native dimensions/key, all shipped structure bounds/ground,
body-safe arrival, west entry, distinct real nearest-target prompts, south porch,
rightward exit and a deliberately blocked-trigger counterexample. Negative scenery
points cannot become routing shortcuts. It places actual flower objects on
reachable tier1 yard cells for both a tent and house, satisfying the real4-slot cap.
Boulder's upper-platform/stair witnesses are affirmative connection requirements.

Cheap authoring probes, not a substituted test runner, exercised real house-solid
routes and actual placement helpers: four valid flower placements per structure;
all reviewed negative scenery points blocked. Final geometry specs are authored
but UNRUN here by explicit operator batching instruction. Root owns ONE combined
six-map focused/type/lint gate after all authoring outputs are reviewed. Full
application/build/browser validation and actual rendered house/road placement are
pending the coordinated integration; no visual completion is claimed.

The normal author CLI's freshness prerequisite passed. Its strip-only Node mode
then encountered the existing ObjectFrameType enum. The exact existing author
was rerun with Node --experimental-transform-types plus the unchanged extension
resolver; no script/compiler config was edited and no freshness gate was skipped.
Fixture emission succeeded through its normal script, and diff-check is clean.

Exact local commit and all four source hashes are recorded in the operator's
private handoff receipt; no public branch, PR, CDN or deployment action was taken.
