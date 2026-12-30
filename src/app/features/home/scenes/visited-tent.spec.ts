import { Injector, signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { HomeVisitStore } from '../services/home-visit.store';
import { PlotRefundsService } from '../services/plot-refunds.service';
import { HomeService } from '../services/home.service';
import { HttpClient } from '@angular/common/http';
import { HomeResidentsService } from '../services/home-residents.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { AppearanceService } from '../../../core/services/appearance/appearance.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import type { TerrainDef } from '../../../shared/config/terrain-registry';
import { EXTERIOR_ID, tentRoom } from '../../../shared/lib/home-layout/placement';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * Walking into a tier-0 host's campsite (doc 22 §3.3), end to end on the
 * client: the HOST's real `HomeService.buildMine` over a campsite save, the
 * payload across the party link as JSON, the visitor's real `HomeVisitStore`,
 * then the plot scene's own accessors — the structure, the room scene's
 * descriptor, the ground, the yard and the door's rooms.
 *
 * The visitor is deliberately everything the host is not: another starter
 * line, a furnished tier-3 house and a yard, on other ground. None of it may
 * reach the picture.
 */

const HOST = 'host-peer';

/** The host's device: a campsite save, a Pikachu hero, nobody signed in. */
async function hostCampsite(hero: string | null = 'Pikachu'): Promise<unknown> {
    const injector = Injector.create({
        providers: [
            { provide: PmdAuthService, useValue: { accountVersion: 0, isSignedIn: () => false, renewSession: async () => false } },
            { provide: PlayerAliasService, useValue: { teamNameForOthers: (name: string) => name } },
            {
                provide: SaveService,
                useValue: {
                    getHome: async () => ({ id: 'main', tier: 0, terrain: 'cavestop', house: 'house', visibility: 'public', updatedAt: '' }),
                    getProfile: async () => ({ teamName: 'Camp Team', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Squirtle' }),
                },
            },
            { provide: HomeResidentsService, useValue: { residents: async () => [{ species: 'Pichu', shiny: false }] } },
            { provide: AppearanceService, useValue: { getLook: async () => ({ ids: [], fit: {} }) } },
            {
                provide: StoryStateService,
                useValue: { cast: async () => hero ? { original: { hero: { species: hero }, partner: { species: 'Eevee' } } } : null },
            },
            // The host only builds its snapshot here: nothing is published.
            { provide: HttpClient, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: HomeService, useClass: HomeService, deps: [] },
        ],
    });
    return JSON.parse(JSON.stringify(await injector.get(HomeService).buildMine()));
}

/** The visitor's device: the real visit store, waiting on the host's send. */
async function visitWith(payload: unknown) {
    const session = {
        selfId: 'me',
        onHomeSnap: undefined as unknown,
        isActive: () => true,
        peers: () => [{ peerId: HOST }],
        visitorsOnMyPlot: () => [],
        updateLocalStatus: vi.fn(),
        sendHomeSnap: vi.fn(),
    };
    const injector = Injector.create({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: HomeService, useValue: { buildMine: vi.fn(async () => null), fetchVisitHome: vi.fn(async () => null) } },
            { provide: PlotRefundsService, useValue: { refresh: async () => undefined } },
            { provide: HomeVisitStore, useClass: HomeVisitStore, deps: [] },
        ],
    });
    const store = injector.get(HomeVisitStore);
    const visit = store.begin({ kind: 'live', peerId: HOST, teamName: 'Camp Team' });
    Reflect.get(store, 'receiveSnap').call(store, payload, HOST);
    await visit;
    return { store, homes: injector.get(HomeService) };
}

const VISITOR_ROOM: RoomLayout = {
    id: 'main', w: 12, h: 8,
    placed: [{ instanceId: 'bed-1', furnitureId: 'bed', x: 1, y: 1, rot: 0, layer: 'object' }],
};
const VISITOR_YARD: RoomLayout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [] };

const methods = PlotScene.prototype as unknown as {
    resolveDescriptor(): Promise<{ key: string }>;
    viewStructure(): HouseDef;
    standingStructure(): HouseDef;
    viewRoom(): RoomLayout | undefined;
    yardRoom(): RoomLayout | undefined;
    interiorRooms(): RoomLayout[];
};

/** The visitor's plot scene, with the visitor's own home behind every spy. */
function visitorScene(store: HomeVisitStore, opts: { roomScene: boolean; live?: readonly string[] }) {
    const live = opts.live ?? ['Tent.Flip', 'Tent_Pikachu.None'];
    const tilemaps = new Map<string, { data: { width: number; height: number } }>();
    const editor = {
        loadForView: vi.fn(async () => true),
        room: vi.fn(() => VISITOR_ROOM),
        rooms: vi.fn(() => [VISITOR_ROOM, VISITOR_YARD]),
        tier: vi.fn(() => 3),
    };
    const terrains = {
        load: vi.fn(async () => 'forest'),
        def: (): TerrainDef => terrainFor('forest'),
        // The visitor's own hero is a Charmander: their tent, never the host's.
        structureFor: vi.fn((tier: number) => houseForTier('house', tier, 'tent_charmander')),
    };
    const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => false, room: () => false },
        roomScene: opts.roomScene,
        stagingGeneration: 0,
        stagingOwner: store.operation(),
        visitedRoomId: signal('main'),
        visits: store,
        // No friend-plot lot is open: this is the host's own campsite.
        editor,
        terrains,
        scene: { isActive: () => true },
        cache: { tilemap: { add: (key: string, entry: { data: { width: number; height: number } }) => tilemaps.set(key, entry) } },
        sheetLoader: { get: (_category: string, sheet: string) => live.includes(sheet) ? { key: sheet } : undefined },
    }) as Record<string, unknown> & { terrain?: TerrainDef };
    const call = <K extends keyof typeof methods>(name: K) =>
        (methods[name] as () => ReturnType<(typeof methods)[K]>).call(subject);
    return { subject, editor, terrains, tilemaps, call };
}

describe('visiting a tier-0 campsite, through the real producer', () => {
    it('draws the regular tent, and stands the host\'s starter tent for 3D, never the visitor\'s', async () => {
        const { store } = await visitWith(await hostCampsite());
        expect(store.visit()?.status).toBe('ready');
        const { call, terrains } = visitorScene(store, { roomScene: false });
        expect(call('viewStructure').id).toBe('tent');
        expect(call('standingStructure').id).toBe('tent_pikachu');
        expect(terrains.structureFor).not.toHaveBeenCalled();
    });

    it('an evolved host hero stands its line\'s tent; an absent cast, the plain tent', async () => {
        const evolved = visitorScene((await visitWith(await hostCampsite('Raichu'))).store, { roomScene: false });
        expect(evolved.call('standingStructure').id).toBe('tent_pikachu');
        expect(evolved.call('viewStructure').id).toBe('tent');
        const absent = visitorScene((await visitWith(await hostCampsite(null))).store, { roomScene: false });
        expect(absent.call('standingStructure').id).toBe('tent');
        expect(absent.call('viewStructure').id).toBe('tent');
    });

    it('a client without the starter\'s 2D sheet draws the same tent', async () => {
        const { store } = await visitWith(await hostCampsite());
        expect(visitorScene(store, { roomScene: false, live: ['Tent.Flip'] }).call('viewStructure').id).toBe('tent');
    });

    it('stands on the host\'s ground, with no yard of the visitor\'s', async () => {
        const { store } = await visitWith(await hostCampsite());
        const { subject, call, editor } = visitorScene(store, { roomScene: false });
        await call('resolveDescriptor');
        expect(subject.terrain?.id).toBe('cavestop');
        expect(call('yardRoom')).toBeUndefined();
        expect(editor.rooms).not.toHaveBeenCalled();
    });

    it('walks into the transient tent, not the visitor\'s furnished room, and its door leads only out', async () => {
        const { store } = await visitWith(await hostCampsite());
        const { call, editor, tilemaps } = visitorScene(store, { roomScene: true });
        // The host's tent is not a saved interior; the scene stands up its own.
        expect(call('viewRoom')).toBeUndefined();
        await call('resolveDescriptor');
        const tent = tentRoom();
        expect([...tilemaps.values()].map(entry => entry.data.width)).toEqual([tent.w]);
        expect(call('interiorRooms')).toEqual([]);
        expect(editor.room).not.toHaveBeenCalled();
        expect(editor.rooms).not.toHaveBeenCalled();
    });

    it('a tier-1 host still opens onto its saved room', async () => {
        const payload = { ...(await hostCampsite()) as object, tier: 1, house: 'house',
            rooms: [{ id: 'main', w: 8, h: 6, placed: [] }, { id: EXTERIOR_ID, w: 5, h: 5, placed: [] }] };
        const { store } = await visitWith(payload);
        const { call } = visitorScene(store, { roomScene: true });
        expect(call('viewRoom')).toMatchObject({ id: 'main', w: 8, h: 6 });
        expect(call('interiorRooms').map(room => room.id)).toEqual(['main']);
        expect(call('yardRoom')).toMatchObject({ id: EXTERIOR_ID, w: 5, h: 5 });
    });
});
