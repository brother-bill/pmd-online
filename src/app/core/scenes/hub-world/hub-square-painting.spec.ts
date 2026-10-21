import { describe, expect, it, vi } from 'vitest';
import { aboveTextureKey, belowTextureKey } from '../district/district-descriptor';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { PeerPresence } from '../../services/party/party-session.service';
import { HubWorldScene } from './hub-world.scene';
import { SQUARE_LAYOUT, SQUARE_V3_LAYOUT } from './square-layout';
import type { SquareLayout } from './square-layout';
import { HUB_DESCRIPTOR, SQUARE_STATIONS } from './square-stations';
import { V3_STATION_POINTS } from './square-v3-layout';

/**
 * The square's half of the v3 preview (owner, 2026-10-20 / 2026-10-21):
 * which square an entry stands on, what it does when v3 is not on the CDN,
 * that a peer on the other square is still mirrored at the same counter,
 * and v3's walk-into gate. `square-layout.spec.ts` holds the geometry.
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
        squarePainting: { wanted: () => opts.wanted, markAvailability, artBase: () => null, url: (path: string) => path },
        ensureDistrictAssets,
        textures: { exists: (key: string) => loaded.has(key) },
        visiblePeersIn: () => (opts.peers ?? []) as PeerPresence[],
    });
    return { double, ensureDistrictAssets, markAvailability };
}

describe('HubWorldScene: which square an entry stands on', () => {
    it('v3 arrived: its descriptor, stations and hill', async () => {
        const { double, markAvailability } = scene({ wanted: true, arrives: true });
        await expect(double.resolveDescriptor()).resolves.toBe(SQUARE_V3_LAYOUT.descriptor);
        expect(double.layout).toBe(SQUARE_V3_LAYOUT);
        expect(double.descriptor).toBe(SQUARE_V3_LAYOUT.descriptor);
        expect(double.stations).toEqual(SQUARE_V3_LAYOUT.stations);
        expect(double.hillPoint).toEqual(SQUARE_V3_LAYOUT.hillPoint);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('v3 404ed: the current square, exactly, and the toggle learns it is unavailable', async () => {
        const { double, ensureDistrictAssets, markAvailability } = scene({ wanted: true, arrives: false });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(ensureDistrictAssets).toHaveBeenCalledWith(SQUARE_V3_LAYOUT.descriptor);
        expect(double.layout).toBe(SQUARE_LAYOUT);
        expect(double.stations).toEqual(SQUARE_STATIONS);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('half a pair is no pair: a missing above layer falls back too', async () => {
        const { double, ensureDistrictAssets } = scene({ wanted: true, arrives: false });
        ensureDistrictAssets.mockImplementation(async () => undefined);
        (double as unknown as { textures: { exists(key: string): boolean } }).textures = {
            exists: key => key === belowTextureKey(SQUARE_V3_LAYOUT.descriptor),
        };
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
    });

    it('not wanted: nothing of v3 is fetched', async () => {
        const { double, ensureDistrictAssets, markAvailability } = scene({ wanted: false, arrives: true });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(ensureDistrictAssets).not.toHaveBeenCalled();
        expect(markAvailability).not.toHaveBeenCalled();
    });
});

describe('HubWorldScene: presence across the two squares', () => {
    // Chansey's register on 5327.png, as the wire carries it.
    const team = SQUARE_STATIONS.find(station => station.key === 'team')!;
    const peer = { peerId: 'p', x: team.x, y: team.y };

    it('on the current square a peer is mirrored where they reported', () => {
        const { double } = scene({ wanted: false, arrives: false, peers: [peer] });
        expect(double.peersHere()[0]).toMatchObject({ x: team.x, y: team.y });
    });

    it('on v3 a peer at a 5327.png counter stands at the same counter on v3', () => {
        const { double } = scene({ wanted: true, arrives: true, peers: [peer] });
        double.layout = SQUARE_V3_LAYOUT;
        const here = double.peersHere()[0];
        expect(here.peerId).toBe('p');
        expect(here.x).toBeCloseTo(V3_STATION_POINTS.team.x, 6);
        expect(here.y).toBeCloseTo(V3_STATION_POINTS.team.y, 6);
    });

    it('on v3 we send where the same counter is on 5327.png', () => {
        const { double } = scene({ wanted: true, arrives: true });
        const updateLocalStatus = vi.fn();
        Object.assign(double, {
            layout: SQUARE_V3_LAYOUT,
            session: { hasCompany: () => true, updateLocalStatus },
            hubGhosts: new Map(),
            hubGhostsWanted: new Map(),
            lastHubPresenceSync: 0,
            player: { sprite: { x: V3_STATION_POINTS.team.x, y: V3_STATION_POINTS.team.y }, direction: 'down', isMoving: false },
            reconcileHubGhosts: () => undefined,
        });
        (double as unknown as { syncPresence(): void }).syncPresence();
        expect(updateLocalStatus).toHaveBeenCalledWith(expect.objectContaining({ x: team.x, y: team.y }));
    });
});

describe("HubWorldScene: v3's gate opens on touch, once per step in", () => {
    interface GateDouble {
        layout: SquareLayout;
        gateArmed: boolean;
        watchGateTrigger(): void;
        promptTargets(): { key: string }[];
        gateTriggerArmed(): boolean | null;
    }

    function gateScene(startInside: boolean) {
        const handlers: (() => void)[] = [];
        const openStation = vi.fn(async () => undefined);
        const rect = SQUARE_V3_LAYOUT.gateTrigger!;
        const outside = { left: 800, top: 330, right: 816, bottom: 346 };
        const inside = { left: rect.x - 4, top: rect.y + 8, right: rect.x + 12, bottom: rect.y + 24 };
        const body = { ...(startInside ? inside : outside) };
        const state = { busy: false };
        const double = Object.assign(Object.create(HubWorldScene.prototype) as GateDouble, {
            layout: SQUARE_V3_LAYOUT,
            player: { sprite: { body } },
            events: { on: (_name: string, fn: () => void) => handlers.push(fn) },
            openStation,
            dialogBusy: false,
            cutsceneActive: false,
            isUiCaptured: () => state.busy,
            hubMenu: { open: () => false },
            dialogService: { hasOpenDialogs: () => false },
        });
        double.watchGateTrigger();
        const step = (where: 'inside' | 'outside') => {
            Object.assign(body, where === 'inside' ? inside : outside);
            for (const handler of handlers) handler();
        };
        return { double, openStation, step, state };
    }

    it('walking in opens the gate once; standing there does not reopen it', () => {
        const { double, openStation, step } = gateScene(false);
        expect(double.gateTriggerArmed()).toBe(true);
        step('inside');
        step('inside');
        step('inside');
        expect(openStation).toHaveBeenCalledTimes(1);
        expect(openStation).toHaveBeenCalledWith('gate');
        expect(double.gateTriggerArmed()).toBe(false);
    });

    it('stepping out re-arms it, and the next step in opens it again', () => {
        const { openStation, step } = gateScene(false);
        step('inside');
        step('outside');
        step('inside');
        expect(openStation).toHaveBeenCalledTimes(2);
    });

    it('arriving inside the strip does not open it until the player has stepped out and back', () => {
        const { openStation, step } = gateScene(true);
        step('inside');
        expect(openStation).not.toHaveBeenCalled();
        step('outside');
        step('inside');
        expect(openStation).toHaveBeenCalledTimes(1);
    });

    it('a step in while something else holds the screen is spent, not queued', () => {
        const { openStation, step, state } = gateScene(false);
        state.busy = true;
        step('inside');
        state.busy = false;
        step('inside');
        expect(openStation).not.toHaveBeenCalled();
    });

    it('offers no walk-up prompt for the gate on v3, and keeps it on the shipped square', () => {
        const withTargets = (layout: SquareLayout) => Object.assign(Object.create(HubWorldScene.prototype) as GateDouble, {
            layout,
            stations: [{ key: 'gate', x: 1, y: 1 }, { key: 'shop', x: 2, y: 2 }],
            stationPoint: (station: { x: number; y: number }) => ({ x: station.x, y: station.y }),
            districtStations() { return (this as unknown as { stations: unknown[] }).stations; },
            interactables: { targets: () => [] },
        });
        expect(withTargets(SQUARE_V3_LAYOUT).promptTargets().map(target => target.key)).toEqual(['shop']);
        expect(withTargets(SQUARE_LAYOUT).promptTargets().map(target => target.key)).toEqual(['gate', 'shop']);
        expect(withTargets(SQUARE_LAYOUT).gateTriggerArmed()).toBeNull();
    });
});
