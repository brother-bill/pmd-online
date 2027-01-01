import { describe, expect, it, vi } from 'vitest';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import type { SceneLoadEnd } from '../../../../core/scenes/base/scene-load-visit';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HubWorldScene } from './hub-world.scene';
import { SQUARE_LAYOUT, squareV5Layout } from './square-layout';
import type { SquareLayout } from './square-layout';
import { HUB_DESCRIPTOR, SQUARE_STATIONS } from './square-stations';
import { parseSquareV5Contract } from './square-v5-contract';
import type { SquareV5Contract } from './square-v5-contract';
import { squareV5ContractJson } from '../../../../../testing/square-v5-contract.fixture';

/**
 * The square's half of square v5 as every player's square (owner,
 * 2026-10-23): which square an entry stands on, what it does when v5 is not
 * on the CDN (the shipped square, exactly), that a peer on the other square
 * is still mirrored at the same counter, and the gate opened by walking into
 * it. `square-layout.spec.ts` and `square-v5-layout.spec.ts` hold the geometry.
 */

const CONTRACT: SquareV5Contract = parseSquareV5Contract(squareV5ContractJson()).contract!;
const url = (path: string) => `https://cdn.test/feature/hub-world/square-v5/${path}`;
const V5 = squareV5Layout(CONTRACT, url);

interface SceneDouble {
    layout: SquareLayout;
    descriptor: DistrictDescriptor;
    stations: { key: string; x: number; y: number }[];
    hillPoint: { x: number; y: number };
    resolveDescriptor(): Promise<DistrictDescriptor>;
    peersHere(): PeerPresence[];
}

function scene(opts: { wanted: boolean; arrives: boolean; end?: SceneLoadEnd; objects?: SceneLoadEnd; contract?: SquareV5Contract | null; peers?: Partial<PeerPresence>[] }) {
    const loaded = new Set<string>();
    const ensureDistrictAssets = vi.fn(async (descriptor: DistrictDescriptor) => {
        if (opts.arrives) loaded.add(belowTextureKey(descriptor));
        return opts.end ?? 'settled';
    });
    const markAvailability = vi.fn();
    const contract = vi.fn(async () => (opts.contract === undefined ? CONTRACT : opts.contract));
    const cacheV4Map = vi.fn();
    const loadV5Objects = vi.fn(async () => opts.objects ?? 'settled');
    const reportUnanswered = vi.fn();
    const double = Object.assign(Object.create(HubWorldScene.prototype) as SceneDouble, {
        layout: SQUARE_LAYOUT,
        descriptor: HUB_DESCRIPTOR,
        stations: [...SQUARE_STATIONS, { key: 'visitor', x: 1, y: 1 }],
        hillPoint: { ...SQUARE_LAYOUT.hillPoint },
        squarePainting: { wanted: () => opts.wanted, markAvailability, reportUnanswered, v5Contract: contract, v5Atlas: async () => null, v5Url: url },
        ensureDistrictAssets,
        cacheV4Map,
        loadV5Objects,
        textures: { exists: (key: string) => loaded.has(key) },
        visiblePeersIn: () => (opts.peers ?? []) as PeerPresence[],
    });
    return { double, ensureDistrictAssets, markAvailability, reportUnanswered, contract, cacheV4Map, loadV5Objects };
}

describe('HubWorldScene: which square an entry stands on', () => {
    it('v5 arrived: its descriptor, stations and hill, with its map cached and its objects loaded', async () => {
        const { double, markAvailability, cacheV4Map, loadV5Objects } = scene({ wanted: true, arrives: true });
        const descriptor = await double.resolveDescriptor();
        expect(double.layout.id).toBe('v5');
        expect(descriptor).toBe(double.layout.descriptor);
        expect(double.descriptor).toBe(double.layout.descriptor);
        expect(double.stations).toEqual(V5.stations);
        expect(double.hillPoint).toEqual(V5.hillPoint);
        // Sudowoodo's point is in the contract and not on the square: his stall moved to the base.
        expect(double.stations.find(station => station.key === 'wareshop')).toBeUndefined();
        expect(cacheV4Map).toHaveBeenCalledTimes(1);
        expect(loadV5Objects).toHaveBeenCalledTimes(1);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it("v5's painting did not arrive: the shipped square, exactly, and the session learns v5 is missing", async () => {
        const { double, ensureDistrictAssets, markAvailability } = scene({ wanted: true, arrives: false });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(ensureDistrictAssets).toHaveBeenCalledWith(expect.objectContaining({ image: url('base.png') }), BALANCE.squareV5QuietLimitMs);
        expect(double.layout).toBe(SQUARE_LAYOUT);
        expect(double.stations).toEqual(SQUARE_STATIONS);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('nothing heard of the painting: the shipped square, its houses never asked for, and v5 asked again next time', async () => {
        const { double, loadV5Objects, markAvailability, reportUnanswered } = scene({ wanted: true, arrives: false, end: 'quiet' });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(loadV5Objects).not.toHaveBeenCalled();
        expect(markAvailability).not.toHaveBeenCalled();
        expect(reportUnanswered).toHaveBeenCalledOnce();
    });

    it('nothing heard of its houses: the shipped square, never the painting without them', async () => {
        const { double, markAvailability, reportUnanswered } = scene({ wanted: true, arrives: true, objects: 'quiet' });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(markAvailability).not.toHaveBeenCalled();
        expect(reportUnanswered).toHaveBeenCalledOnce();
    });

    it('the painting arrived and only a file beside it went silent: v5 all the same', async () => {
        const { double, markAvailability } = scene({ wanted: true, arrives: true, end: 'quiet' });
        await double.resolveDescriptor();
        expect(double.layout.id).toBe('v5');
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('no contract: the shipped square, and nothing of v5 is loaded', async () => {
        const { double, ensureDistrictAssets, markAvailability } = scene({ wanted: true, arrives: true, contract: null });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(ensureDistrictAssets).not.toHaveBeenCalled();
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('not wanted (known missing this session): nothing of v5 is fetched', async () => {
        const { double, ensureDistrictAssets, markAvailability, contract } = scene({ wanted: false, arrives: true });
        await expect(double.resolveDescriptor()).resolves.toBe(HUB_DESCRIPTOR);
        expect(contract).not.toHaveBeenCalled();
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

    it('on v5 a peer at a 5327.png counter stands at the same counter on v5', () => {
        const { double } = scene({ wanted: true, arrives: true, peers: [peer] });
        double.layout = V5;
        const here = double.peersHere()[0];
        expect(here.peerId).toBe('p');
        expect(here.x).toBeCloseTo(CONTRACT.stations['team'].x, 6);
        expect(here.y).toBeCloseTo(CONTRACT.stations['team'].y, 6);
    });

    it('on v5 we send where the same counter is on 5327.png', () => {
        const { double } = scene({ wanted: true, arrives: true });
        const updateLocalStatus = vi.fn();
        Object.assign(double, {
            layout: V5,
            session: { hasCompany: () => true, updateLocalStatus },
            hubGhosts: new Map(),
            hubGhostsWanted: new Map(),
            lastHubPresenceSync: 0,
            player: { sprite: { x: CONTRACT.stations['team'].x, y: CONTRACT.stations['team'].y }, direction: 'down', heading: 0, isMoving: false },
            reconcileHubGhosts: () => undefined,
        });
        (double as unknown as { syncPresence(): void }).syncPresence();
        expect(updateLocalStatus).toHaveBeenCalledWith(expect.objectContaining({ x: team.x, y: team.y }));
    });
});

describe("HubWorldScene: v5's gate opens on touch, once per step in", () => {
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
        const rect = V5.gateTrigger!;
        const outside = { left: 800, top: 330, right: 816, bottom: 346 };
        const inside = { left: rect.x - 4, top: rect.y + 8, right: rect.x + 12, bottom: rect.y + 24 };
        const body = { ...(startInside ? inside : outside) };
        const state = { busy: false };
        const double = Object.assign(Object.create(HubWorldScene.prototype) as GateDouble, {
            layout: V5,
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

    it('offers no walk-up prompt for the gate on v5, and keeps it on the shipped square', () => {
        const withTargets = (layout: SquareLayout) => Object.assign(Object.create(HubWorldScene.prototype) as GateDouble, {
            layout,
            stations: [{ key: 'gate', x: 1, y: 1 }, { key: 'shop', x: 2, y: 2 }],
            stationPoint: (station: { x: number; y: number }) => ({ x: station.x, y: station.y }),
            districtStations() { return (this as unknown as { stations: unknown[] }).stations; },
            interactables: { targets: () => [] },
        });
        expect(withTargets(V5).promptTargets().map(target => target.key)).toEqual(['shop']);
        expect(withTargets(SQUARE_LAYOUT).promptTargets().map(target => target.key)).toEqual(['gate', 'shop']);
        expect(withTargets(SQUARE_LAYOUT).gateTriggerArmed()).toBeNull();
    });
});
