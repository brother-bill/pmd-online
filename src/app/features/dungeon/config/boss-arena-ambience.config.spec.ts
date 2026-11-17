import { readFileSync } from 'node:fs';
import { BOSS_ARENA_AMBIENCE } from './boss-arena-ambience.config';
import { BOSS_ARENAS } from '../../../shared/config/maps/boss-arenas.config';

describe('boss ambience metadata', () => {
    it('covers exactly the eight mapped paintings with original PNG dimensions and local sidecars', () => {
        expect(Object.keys(BOSS_ARENA_AMBIENCE).sort()).toEqual([...new Set(Object.values(BOSS_ARENAS))].sort());
        for (const [slug, metadata] of Object.entries(BOSS_ARENA_AMBIENCE)) {
            const png = readFileSync(`docs/reference/zone-paintings/staging/feature/zone/${slug}.png`);
            expect(metadata?.painting).toEqual({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
            expect(metadata?.sidecarUrl).toBe(`zone-ambience/${slug}.json`);
        }
    });
});
