import { describe, expect, it, vi } from 'vitest';
import { aboveTextureKey, belowTextureKey } from '../district/district-descriptor';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { PeerPresence } from '../../services/party/party-session.service';
import { HubWorldScene } from './hub-world.scene';
import { SQUARE_LAYOUT, SQUARE_V2_LAYOUT } from './square-layout';
import type { SquareLayout } from './square-layout';
import { HUB_DESCRIPTOR, SQUARE_STATIONS } from './square-stations';

/**
 * The square's half of the native-density preview (owner, 2026-10-20): which
 * painting an entry stands on, what it does when the repaint is not on the
 * CDN, and that a peer on the other painting is still mirrored at the same
 * counter. `square-layout.spec.ts` holds the geometry itself.
 */

interface SceneDouble {
    layout: SquareLayout;
    descriptor: DistrictDescriptor;
    stations: { key: string; x: number; y: number }[];
    hillPoint: { x: number; y: number };
    resolveDescriptor(): Promise<DistrictDescriptor>;
    peersHere(): PeerPresence[];
}

function scene(opts: { wanted: boolean; arrives: boolean; peers?: Partial<PeerPresence>[] }) {
    const loaded = new Set<string>();
    const ensureDistrictAssets = vi.fn(async (descriptor: DistrictDescriptor) => {
        if (opts.arrives) loaded.add(belowTextureKey(descriptor)).add(aboveTextureKey(descriptor));
    });
    const markAvailability = vi.fn();
    const double = Object.assign(Object.create(HubWorldScene.prototype) as SceneDouble, {
        layout: SQUARE_LAYOUT,
        descriptor: HUB_DESCRIPTOR,
        stations: [...SQUARE_STATIONS, { key: 'visitor', x: 1, y: 1 }],
        hillPoint: { ...SQUARE_LAYOUT.hillPoint },
        squarePainting: { wanted: () => opts.wanted, markAvailability },
        ensureDistrictAssets,
        textures: { exists: (key: string) => loaded.has(key) },
        visiblePeersIn: () => (opts.peers ?? []) as PeerPresence[],
    });
    return { double, ensureDistrictAssets, markAvailability };
}

describe('HubWorldScene: which square an entry stands on', () => {
    it('the repaint arrived: its descriptor, stations and hill', async () => {
        const { double, markAvailability } = scene({ wanted: true, arrives: true });
        await expect(double.resolveDescriptor()).resolves.toBe(SQUARE_V2_LAYOUT.descriptor);
        expect(double.layout).toBe(SQUARE_V2_LAYOUT);
        expect(double.descriptor).toBe(SQUARE_V2_LAYOUT.descriptor);
        expect(double.stations).toEqual(SQUARE_V2_LAYOUT.stations);
        expect(double.hillPoint).toEqual(SQUARE_V2_LAYOUT.hillPoint);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('the repaint 404ed: the current square, exactly, and the toggle learns it is unavailable', async () => {
        const { double, ensureDistrictAssets, markAvailability } = scene({ wanted: true, arrives: false });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(ensureDistrictAssets).toHaveBeenCalledWith(SQUARE_V2_LAYOUT.descriptor);
        expect(double.layout).toBe(SQUARE_LAYOUT);
        expect(double.stations).toEqual(SQUARE_STATIONS);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('half a pair is no pair: a missing above layer falls back too', async () => {
        const { double, ensureDistrictAssets } = scene({ wanted: true, arrives: false });
        ensureDistrictAssets.mockImplementation(async () => undefined);
        (double as unknown as { textures: { exists(key: string): boolean } }).textures = {
            exists: key => key === belowTextureKey(SQUARE_V2_LAYOUT.descriptor),
        };
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
    });

    it('not wanted: nothing of the repaint is fetched', async () => {
        const { double, ensureDistrictAssets, markAvailability } = scene({ wanted: false, arrives: true });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(ensureDistrictAssets).not.toHaveBeenCalled();
        expect(markAvailability).not.toHaveBeenCalled();
    });
});

describe('HubWorldScene: presence across the two paintings', () => {
    const peer = { peerId: 'p', x: 506, y: 268 };

    it('on the current square a peer is mirrored where they reported', () => {
        const { double } = scene({ wanted: false, arrives: false, peers: [peer] });
        expect(double.peersHere()[0]).toMatchObject({ x: 506, y: 268 });
    });

    it('on the repaint a peer reporting shipped-square px stands at the same spot, ×1.5', () => {
        const { double } = scene({ wanted: true, arrives: true, peers: [peer] });
        double.layout = SQUARE_V2_LAYOUT;
        expect(double.peersHere()[0]).toMatchObject({ peerId: 'p', x: 759, y: 402 });
    });
});
