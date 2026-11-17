import { ZONE_ACCESS } from './zone-access.config';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { emptyGateSnapshot, evaluateGate } from '../../../shared/lib/progression-gate/gate';

describe('ZONE_ACCESS', () => {
    it('covers named Rescue Team zones and leaves unnamed Explorers exports closed', () => {
        expect(Object.keys(ZONE_ACCESS).sort()).toEqual(
            ZONE_REGISTRY.filter(zone => zone.source === 'rescue-team').map(zone => zone.slug).sort(),
        );
        for (const zone of ZONE_REGISTRY.filter(row => row.source === 'explorers')) {
            expect(Object.prototype.hasOwnProperty.call(ZONE_ACCESS, zone.slug), zone.slug).toBe(false);
        }
    });

    it('opens all five Plains with the world map, without story or clears', () => {
        for (const slug of [
            'beau-plains', 'sky-blue-plains', 'sacred-field', 'safari', 'wild-plains',
        ] as const) {
            expect(evaluateGate(ZONE_ACCESS[slug]!, emptyGateSnapshot())).toBe(true);
        }
    });

    it('keeps a large majority open and holds nine zones for future acts', () => {
        const snapshot = emptyGateSnapshot();
        const held = Object.entries(ZONE_ACCESS)
            .filter(([, gate]) => !evaluateGate(gate, snapshot))
            .map(([slug]) => slug);
        expect(held).toEqual([
            'ancient-ruins', 'aged-chamber-an', 'aged-chamber-o',
            'legendary-island', 'final-island', 'enclosed-island',
            'stratos-lookout', 'mt-faraway', 'silver-trench',
        ]);
        expect(Object.keys(ZONE_ACCESS).length - held.length)
            .toBeGreaterThan(ZONE_REGISTRY.filter(zone => zone.source === 'rescue-team').length * 0.8);
    });
});
