import type { TerrainId } from './terrain-registry';

/**
 * The camps whose OUTDOOR plot offers the 3D view (ticket #3303, the camp
 * pilot). Empty ships the pilot dark: `PlotScene` attaches nothing to
 * `Camp3dWalkService` on a camp not listed here, so J / L3 outdoors does
 * nothing and no choice is stored. B3D-10 turns Forest on by adding it.
 *
 * A terrain is listed by its registry id, so a camp the registry drops
 * fails `tsc` here rather than silently leaving the pilot on nothing.
 */
export const CAMP_3D_TERRAINS: readonly TerrainId[] = [];

/** Is this camp in the pilot? `terrains` is the shipped list unless a test says otherwise. */
export function isCamp3dTerrain(id: TerrainId, terrains: readonly TerrainId[] = CAMP_3D_TERRAINS): boolean {
    return terrains.includes(id);
}
