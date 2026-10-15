# Native poison-swamp home fallback — ticket2553

Local authoring based on PMD`ad880eb842635df70446cf85c79449563361cf19`.
Painting`feature/zone/poison-swamp.png`, native456×336, SHA256`f882bcd4d67f20177b3d8dd77fe787c3b6d6c327c9d3a4f7eef2ac5d7bc88de6`.
The tracked PNG is unchanged. This four-path delivery does not register a terrain,
change partner defaults, publish assets or establish browser acceptance.

The cyan central column, curling stepped spine and both cyan side structures stay solid. The pink-purple central/bottom-right hollows and dark openings stay closed; purple does not automatically mean fishable water. Native violet floor/shadow shades provide the connected route around the central scenery. House ground is the inspected northwest floor at(88,104,80,32); the112px house art stays at(72,32,112,112). The eastern exit is an internal right-side violet-floor strip before the cyan scenery, not a tunnel through the outer wall.

## Native collision authoring

Existing`author-zone-collision.ts` generated an8px conservative seed from inspected
HSL`240,275,0.2,0.4,0.7`. No manual collider removal was required after the reviewed violet floor HSL seed. Nonmatching decorative grass tufts conservatively remain collision. No GroundSurfaces, pond station, water sidecar, NPC or wares station is added.
The existing authorMap/mergeObstacles implementation emitted the final native map;
no new generator or bitmap mask is shipped. The actual existing
`emit-map-obstacles.ts zone-poison-swamp` reads that authored map and emits its fixture:
78 rectangle colliders, three stations, one hub trigger.

Anchors: spawn(368,192), house(128,144), sign(112,208); hub exit(392,184,8,32).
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
