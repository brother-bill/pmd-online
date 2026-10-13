import { ZONE_REGISTRY } from './zone-registry.generated';

describe('Rescue Team zone registry', () => {
    it('contains 58 friend areas and 11 boss arenas with unique slugs', () => {
        expect(ZONE_REGISTRY).toHaveLength(69);
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'friend-area')).toHaveLength(58);
        expect(ZONE_REGISTRY.filter(zone => zone.kind === 'boss-arena')).toHaveLength(11);
        expect(new Set(ZONE_REGISTRY.map(zone => zone.slug)).size).toBe(69);
        expect(ZONE_REGISTRY.some(zone => String(zone.slug) === 'section-header')).toBe(false);
    });

    it('retains the corrected catalogue names and distinct glowing cave', () => {
        expect(ZONE_REGISTRY.find(zone => zone.slug === 'mt-thunder')?.name).toBe('Mt. Thunder');
        expect(ZONE_REGISTRY.find(zone => zone.slug === 'seafloor-cave-glowing')?.name).toBe(
            'Seafloor Cave (glowing)',
        );
        expect(ZONE_REGISTRY.find(zone => zone.slug === 'seafloor-cave')?.name).toBe('Seafloor Cave');
    });
});
