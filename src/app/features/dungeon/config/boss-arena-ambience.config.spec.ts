import { paintingFacts } from '../../../../testing/zone-pixels/pixel-fixtures';
import { BOSS_ARENA_AMBIENCE } from './boss-arena-ambience.config';
import { BOSS_ARENAS } from '../../../shared/config/maps/boss-arenas.config';

describe('boss ambience metadata', () => {
    it('covers exactly the eight mapped paintings with original PNG dimensions and local sidecars', () => {
        expect(Object.keys(BOSS_ARENA_AMBIENCE).sort()).toEqual([...new Set(Object.values(BOSS_ARENAS))].sort());
        for (const [slug, metadata] of Object.entries(BOSS_ARENA_AMBIENCE)) {
            const { width, height } = paintingFacts(slug);
            expect(metadata?.painting).toEqual({ width, height });
            expect(metadata?.sidecarUrl).toBe(`zone-ambience/${slug}.json`);
        }
    });
});
