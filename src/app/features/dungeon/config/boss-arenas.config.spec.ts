import { BOSS_ARENAS } from './boss-arenas.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';

describe('boss arena mappings', () => {
    it('maps only real dungeons to imported boss paintings', () => {
        expect(Object.keys(BOSS_ARENAS)).toHaveLength(11);
        for (const [id, slug] of Object.entries(BOSS_ARENAS)) {
            expect(getDungeonById(id), id).toBeDefined();
            expect(ZONE_REGISTRY.find(zone => zone.slug === slug)?.kind).toBe('boss-arena');
        }
    });

    it('shares variant paintings and leaves absent dungeons unmapped', () => {
        for (const [variant, parent] of [
            ['magma-cavern-pit', 'magma-cavern'],
            ['mt-steel-depths', 'mt-steel'],
            ['northern-range-peak', 'northern-range'],
        ]) expect(BOSS_ARENAS[variant]).toBe(BOSS_ARENAS[parent]);
        for (const id of ['silver-trench', 'frosty-grotto', 'sinister-woods', 'tiny-woods']) {
            expect(BOSS_ARENAS[id]).toBeUndefined();
        }
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'boss-arena')).toHaveLength(11);
    });
});
