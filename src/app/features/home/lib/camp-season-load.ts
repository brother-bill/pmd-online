import { campSeasonFor } from '../../../shared/config/pack-seasons.config';
import type { CampSeasonSet } from '../view-3d/camp/camp-3d-season';

/**
 * The season `terrain` wears on `day` (the server's), or null: most camps
 * wear none, and a chunk that fails is told to `report` and leaves the camp
 * its own look.
 */
export async function loadCampSeason(terrain: string, day: string, report: (error: unknown) => void): Promise<CampSeasonSet | null> {
    const season = campSeasonFor(terrain, day);
    if (!season) return null;
    try {
        return (await import('../view-3d/camp/camp-3d-season')).campSeasonSet(terrain, season);
    } catch (error) {
        report(error);
        return null;
    }
}
