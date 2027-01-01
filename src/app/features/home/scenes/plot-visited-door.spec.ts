import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { usePacks } from '../../../shared/config/pack-assets';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { MODEL_HOMES } from '../config/model-homes';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => usePacks(false));

/**
 * Whose rooms a door leads to (owner 2026-12-27: nobody sees the old rooms
 * any more). Every visit ends at this one door: the directory, a friend or a
 * guildmate, a party member, an authored neighbor.
 */

const [{ snapshot: HOST }] = MODEL_HOMES;
const BROKEN = { ...HOST, pack: { rooms: [], ways: {}, pieces: [] } };

function plot({ snapshot = null, visiting = snapshot !== null, camp = false }: {
    snapshot?: HomeSnapshot | null; visiting?: boolean; camp?: boolean;
} = {}) {
    const own: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
    const ways = { enterPackHome: vi.fn(async () => undefined), visitPackHome: vi.fn(async () => undefined), enterInterior: vi.fn(async () => undefined) };
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => camp },
        visits: { snapshot: () => snapshot, readOnly: () => visiting },
        editor: { room: () => own },
        visitedRoomId: () => 'main',
        dialogService: { hasOpenDialogs: () => false },
        throughDoor: vi.fn(async () => undefined),
        ...ways,
    });
    const call = <T>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(scene, ...args) as T;
    const opened = (): string[] => {
        call('openAnchor', 'door');
        return Object.entries(ways).filter(([, way]) => way.mock.calls.length).map(([name]) => name);
    };
    return { scene: scene as typeof scene & { throughDoor: ReturnType<typeof vi.fn> }, call, opened };
}

describe('a host\'s door', () => {
    it('leads to the packs\' rooms whatever home was sent, at every tier, and never to the old ones', () => {
        usePacks();
        for (const tier of [0, 1, 2, 3, 4]) for (const sent of [HOST, BROKEN]) {
            expect(plot({ snapshot: { ...sent, tier } }).opened()).toEqual(['visitPackHome']);
        }
        for (const { snapshot } of MODEL_HOMES) expect(plot({ snapshot }).opened()).toEqual(['visitPackHome']);
        expect(plot().opened()).toEqual(['enterPackHome']);
    });

    it('opens on nobody\'s rooms while the host has not answered', async () => {
        usePacks();
        const waiting = plot({ visiting: true });
        expect(waiting.opened()).toEqual(['visitPackHome']);
        await waiting.call<Promise<void>>('visitPackHome');
        expect(waiting.scene.throughDoor).not.toHaveBeenCalled();
    });

    it('leads to the 2D room where 3D cannot be drawn, or without the packs', () => {
        expect(plot({ snapshot: HOST }).opened()).toEqual(['enterInterior']);
        usePacks();
        expect(plot({ snapshot: HOST, camp: true }).opened()).toEqual(['enterInterior']);
    });
});

describe('the 2D room of a visit', () => {
    it('is plain, with the packs and without them', () => {
        expect(HOST.rooms[0].placed.length).toBeGreaterThan(0);
        for (const packs of [true, false]) {
            usePacks(packs);
            expect(plot({ snapshot: HOST, camp: true }).call('viewRoom')).toEqual({ id: 'main', w: 8, h: 6, placed: [] });
        }
    });
});
