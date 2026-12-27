// A leaf: the camp ids alone, so yard and placement code can name a camp
// without importing terrain-registry (which reaches the district kit and
// would close a type-import cycle back through home-draw).

/**
 * The camps a player may build on, and the only ground a base stands on
 * (`BaseTerrainId`). Three more stood here until the big update (owner
 * 2026-12-25): `RETIRED_CAMPS` in the terrain registry says where a base on
 * one of them went. `peak` is absent — the dump has no collision for it.
 */
export type CampId =
    | 'forest'
    | 'cliff'
    | 'spring'
    | 'cavestop';
