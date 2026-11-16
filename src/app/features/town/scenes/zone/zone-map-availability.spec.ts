import { describe, expect, it, vi } from 'vitest';
import MAP from '../../../../../testing/fixtures/zone-test-map.json';
import { zoneMapAvailable } from './zone-content';

function responder(body: unknown, status = 200) {
    return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
}

describe('zone map availability', () => {
    it('opens an authored map with a spawn and a way home', async () => {
        const request = responder(MAP);
        expect(await zoneMapAvailable('fixture-zone', request)).toBe(true);
        expect(request).toHaveBeenCalledWith('maps/zone-fixture-zone.json');
    });

    it('keeps a known painting closed when its map is missing, a SPA response or offline', async () => {
        expect(await zoneMapAvailable('fixture-zone', responder(MAP, 404))).toBe(false);
        const html = vi.fn<typeof fetch>(async () => new Response('<html>app shell</html>'));
        expect(await zoneMapAvailable('fixture-zone', html)).toBe(false);
        const offline = vi.fn<typeof fetch>(async () => { throw new Error('offline'); });
        expect(await zoneMapAvailable('fixture-zone', offline)).toBe(false);
    });

    it('keeps incomplete map content closed instead of trapping the player', async () => {
        expect(await zoneMapAvailable('fixture-zone', responder({ ...MAP, width: 0 }))).toBe(false);
        for (const name of ['Stations', 'Exits']) {
            const incomplete = { ...MAP, layers: MAP.layers.filter(layer => layer.name !== name) };
            expect(await zoneMapAvailable('fixture-zone', responder(incomplete))).toBe(false);
        }
    });
});
