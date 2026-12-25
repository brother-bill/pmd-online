import { campSeasonFor, campWearsPack } from '../../../shared/config/pack-seasons.config';
import type { CampSeasonSet } from '../view-3d/camp/camp-3d-season';

/**
 * The season `terrain` wears on `day` (the server's), or null: nothing
 * where the packs are off, and a chunk that fails is told to `report` and leaves the camp
 * its own look.
 */
export async function loadCampSeason(terrain: string, day: string, report: (error: unknown) => void): Promise<CampSeasonSet | null> {
    if (!campWearsPack(terrain)) return null;
    const season = campSeasonFor(terrain, day);
    try {
        const [{ campSeasonSet }, { laidOut }] = await Promise.all([import('../view-3d/camp/camp-3d-season'), import('../view-3d/camp/camp-3d-layout-set')]);
        return await laidOut(campSeasonSet(terrain, season), terrain, season);
    } catch (error) {
        report(error);
        return null;
    }
}
