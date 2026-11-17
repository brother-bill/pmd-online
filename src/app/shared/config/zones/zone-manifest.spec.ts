import { parseZoneManifest } from './zone-manifest';
import type { ZoneManifest } from './zone-manifest';
import type { ZonePagedFrames } from './zone-contract';

const frames: ZonePagedFrames = {
    frameW: 792, frameH: 384, count: 3,
    pages: [
        { image: 'feature/zone/eos/d17p11a-gif-908/page-0.png', atlas: 'feature/zone/eos/d17p11a-gif-908/page-0.json', width: 1584, height: 384 },
        { image: 'feature/zone/eos/d17p11a-gif-908/page-1.png', atlas: 'feature/zone/eos/d17p11a-gif-908/page-1.json', width: 792, height: 384 },
    ],
    locations: [{ page: 0, x: 0, y: 0 }, { page: 0, x: 792, y: 0 }, { page: 1, x: 0, y: 0 }],
    durationsMs: [60, 130, 200],
};
function manifest(): ZoneManifest {
    return { version: 'test', category: 'zone', source: 'test', count: 1, zones: [{
        slug: 'eos-d17p11a-gif-908', sourceGame: 'explorers', source: 'D17P11A', sourceId: 'D17P11A',
        placeId: 'eos-d17p11a', tags: [], name: 'D17P11A', group: '908', kind: 'map-background',
        image: 'feature/zone/eos/d17p11a-gif-908/frame0.png', width: 792, height: 384, sha256: 'a'.repeat(64),
        frames,
    }] };
}
function withFrames(value: unknown): unknown {
    const m = manifest();
    return { ...m, zones: [{ ...m.zones[0], frames: value }] };
}

describe('bounded zone atlases', () => {
    it('accepts an explicit intro-candidate catalogue tag but rejects unregistered use tags', () => {
        const m = manifest();
        m.zones[0].tags = ['intro-candidate'];
        expect(parseZoneManifest(m)?.zones[0].tags).toEqual(['intro-candidate']);
        expect(parseZoneManifest({ ...m, zones: [{ ...m.zones[0], tags: ['playable'] }] })).toBeNull();
    });

    it('round-trips exact variable source delays and native page coordinates', () => {
        expect(parseZoneManifest(manifest())?.zones[0].frames).toEqual(frames);
    });

    it.each([
        { durationsMs: [60, 130] }, { durationsMs: [60, 0, 200] },
        { durationsMs: [60, -1, 200] }, { durationsMs: [60, Infinity, 200] },
        { durationsMs: [60, NaN, 200] }, { durationsMs: ['60', 130, 200] },
        { pages: [] }, { pages: [{ ...frames.pages[0], width: 4097 }] },
        { pages: [{ ...frames.pages[0], height: 4097 }] },
        { pages: [{ ...frames.pages[0], width: 791 }] },
        { pages: [{ ...frames.pages[0], atlas: 'feature/zone/eos/../page.json' }] },
        { locations: frames.locations.slice(1) },
        { locations: [{ page: 2, x: 0, y: 0 }, ...frames.locations.slice(1)] },
        { locations: [{ page: -1, x: 0, y: 0 }, ...frames.locations.slice(1)] },
        { locations: [{ page: 0.5, x: 0, y: 0 }, ...frames.locations.slice(1)] },
        { locations: [{ page: 0, x: -792, y: 0 }, ...frames.locations.slice(1)] },
        { locations: [{ page: 0, x: 1, y: 0 }, ...frames.locations.slice(1)] },
        { locations: [{ page: 0, x: 1584, y: 0 }, ...frames.locations.slice(1)] },
        { locations: [frames.locations[0], frames.locations[0], frames.locations[2]] },
        { locations: [frames.locations[0], frames.locations[1], { page: 0, x: 0, y: 384 }] },
        { fps: 10 }, { sheet: 'feature/zone/legacy.png' },
        { count: 0 }, { frameW: 1.5 },
    ])('rejects invalid timing/page/frame metadata: %j', bad => {
        expect(parseZoneManifest(withFrames({ ...frames, ...bad }))).toBeNull();
    });

    it('continues to accept legacy constant-fps sheets', () => {
        expect(parseZoneManifest(withFrames({ sheet: 'feature/zone/legacy-sheet.png', frameW: 256, frameH: 192, count: 4, fps: 8 }))).not.toBeNull();
    });

    it('rejects frame dimensions that disagree with the native still', () => {
        const m = manifest();
        expect(parseZoneManifest({ ...m, zones: [{ ...m.zones[0], width: 800 }] })).toBeNull();
        expect(parseZoneManifest({ ...m, zones: [{ ...m.zones[0], height: 400 }] })).toBeNull();
    });

    it.each(['feature/zone/eos/../frame0.png', 'feature/zone/eos/id/deeper/frame0.png',
        'feature/zone/other/id.png', 'https://other.test/frame0.png'])('rejects unsafe/unowned key: %s', image => {
        const m = manifest();
        expect(parseZoneManifest({ ...m, zones: [{ ...m.zones[0], image }] })).toBeNull();
    });
});
