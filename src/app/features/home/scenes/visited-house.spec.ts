import { Injector } from '@angular/core';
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
import { getHouse, houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import type { SheetEntry } from '../../../shared/lib/rendering/sheet-manifest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * Walking up to a host's house, end to end on the client: the HOST's real
 * `HomeService.buildMine` over a tier-1+ save, the payload across the party
 * link as JSON, the visitor's real `HomeVisitStore`, then the plot scene's own
 * `standingStructure` and `viewStructure`. The visitor's own pick is a hut, so
 * a structure that came from the visitor would show here.
 */

const HOST = 'host-peer';

/** The host's device: a tier-`tier` save on the cliff, nobody signed in. */
async function hostHome(tier = 1, house = 'house'): Promise<Record<string, unknown>> {
    const injector = Injector.create({
        providers: [
            { provide: PmdAuthService, useValue: { accountVersion: 0, isSignedIn: () => false, renewSession: async () => false } },
            { provide: PlayerAliasService, useValue: { teamNameForOthers: (name: string) => name } },
            {
                provide: SaveService,
                useValue: {
                    getHome: async () => ({ id: 'main', tier, terrain: 'cliff', house, visibility: 'public', updatedAt: '' }),
                    getProfile: async () => ({ teamName: 'House Team', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Squirtle' }),
                },
            },
            { provide: HomeResidentsService, useValue: { residents: async () => [] } },
            { provide: AppearanceService, useValue: { getLook: async () => ({ ids: [], fit: {} }) } },
            // The host only builds its snapshot here: nothing is published.
            { provide: HttpClient, useValue: {} },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: HomeService, useClass: HomeService, deps: [] },
        ],
    });
    return JSON.parse(JSON.stringify(await injector.get(HomeService).buildMine()));
}

/** The visitor's device: the real visit store, fed the host's send. */
async function visitWith(payload: unknown): Promise<HomeVisitStore> {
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
    const visit = store.begin({ kind: 'live', peerId: HOST, teamName: 'House Team' });
    Reflect.get(store, 'receiveSnap').call(store, payload, HOST);
    await visit;
    return store;
}

/** A live `objects/` manifest entry on the accepted 448×336 house grid. */
function gridEntry(key: string): SheetEntry {
    return {
        key, name: key.split('.')[0], suffix: key.split('.')[1], image: `${key}.png`, json: `${key}.json`,
        width: 448, height: 336, rows: 3, frames_per_row: 4, frame_width: 112, frame_height: 112,
        row_directions: ['closed', 'ajar', 'open'], flip_hint: false,
    };
}

const methods = PlotScene.prototype as unknown as { viewStructure(): HouseDef; standingStructure(): HouseDef };

/** The visitor's plot scene; `live` is what the visitor's CDN carries. */
function visitorScene(store: HomeVisitStore, live: readonly string[]) {
    const terrains = {
        def: () => terrainFor('spring'),
        // The visitor's own pick, never the host's.
        structureFor: vi.fn((tier: number) => houseForTier('hut', tier)),
    };
    const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
        visits: store,
        editor: { tier: () => 3 },
        terrains,
        sheetLoader: { get: (_category: string, sheet: string) => live.includes(sheet) ? gridEntry(sheet) : undefined },
    });
    return { drawn: () => methods.viewStructure.call(subject), standing: () => methods.standingStructure.call(subject), terrains };
}

const PLAIN = ['House_Normal_V2.None', 'House_Normal.None'];

describe('visiting a host\'s house, through the real producer', () => {
    it.each([1, 2, 3, 4])('stands the host\'s plain house at tier %i, never the visitor\'s hut', async tier => {
        const payload = await hostHome(tier);
        expect(payload['house']).toBe('house');
        const store = await visitWith(payload);
        expect(store.visit()?.status).toBe('ready');
        const { drawn, standing, terrains } = visitorScene(store, PLAIN);
        expect(drawn()).toBe(getHouse('house'));
        expect(standing()).toBe(getHouse('house'));
        expect(terrains.structureFor).not.toHaveBeenCalled();
    });

    it('a visitor whose CDN lacks the redrawn plain house draws its legacy painting', async () => {
        const store = await visitWith(await hostHome());
        expect(visitorScene(store, ['House_Normal.None']).drawn()).toBe(getHouse('house')!.visual!.legacy);
    });

    it('a host\'s dome stays the dome on the visitor\'s screen', async () => {
        const payload = await hostHome(2, 'dome');
        expect(payload['house']).toBe('dome');
        const store = await visitWith(payload);
        expect(visitorScene(store, PLAIN).drawn().id).toBe('dome');
    });

    it.each(['h1s04', 'h1s99'])('%s, which an older build sends for a starter\'s own house, arrives as the plain house', async house => {
        const { drawn, standing } = visitorScene(await visitWith({ ...(await hostHome()), house }), PLAIN);
        expect(drawn()).toBe(getHouse('house'));
        expect(standing()).toBe(getHouse('house'));
    });
});
