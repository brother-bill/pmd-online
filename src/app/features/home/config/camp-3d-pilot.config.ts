import type { TerrainId } from '../../../shared/config/terrain-registry';

/**
 * The camps whose OUTDOOR plot offers the 3D view (ticket #3303, the camp
 * pilot). `PlotScene` attaches nothing to `Camp3dWalkService` on a camp not
 * listed here, so J / L3 outdoors does nothing there and no choice is
 * stored. Forest is on since B3D-10, the step that mounts the view, and
 * all seven West-road camps since 2026-11-05. The camp opens in 3D by
 * default where the device can draw it (`HOME_3D_DEVICE`); elsewhere it
 * stays 2D (`CampRendererPreferenceService`), and J / L3 or the dock's
 * view toggle switches either way.
 *
 * A terrain is listed by its registry id, so a camp the registry drops
 * fails `tsc` here rather than silently leaving the pilot on nothing.
 */
export const CAMP_3D_TERRAINS: readonly TerrainId[] = ['forest', 'cavestop', 'spring', 'snow', 'garden', 'cliff', 'canyon'];

/** Is this camp in the pilot? `terrains` is the shipped list unless a test says otherwise. */
export function isCamp3dTerrain(id: TerrainId, terrains: readonly TerrainId[] = CAMP_3D_TERRAINS): boolean {
    return terrains.includes(id);
}

/**
 * The camps whose house and standing yard pieces are SOLID (ticket #3303
 * step 3, `plot-prop-colliders.ts`). Live at once, whichever view the player
 * walks in and whether or not `CAMP_3D_TERRAINS` lists the camp yet: the 3D
 * view draws the 2D walker, so the two are one simulation, and a box that
 * only one of them honoured would be a wall in one and air in the other.
 *
 * All seven camps (2026-11-05). Off this list a camp keeps `base-ground.ts`'s rule (the house
 * is drawn, never solid), and a camp joins it only with its reach specs
 * flooded with the house's boxes in.
 */
export const PLOT_PROP_COLLIDER_TERRAINS: readonly TerrainId[] = ['forest', 'cavestop', 'spring', 'snow', 'garden', 'cliff', 'canyon'];

/** Are this camp's props solid? `terrains` is the shipped list unless a test says otherwise. */
export function hasPlotPropColliders(
    id: TerrainId,
    terrains: readonly TerrainId[] = PLOT_PROP_COLLIDER_TERRAINS,
): boolean {
    return terrains.includes(id);
}
