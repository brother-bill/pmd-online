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
import { StoryStateService } from '../../story/services/story-state.service';
import { getHouse, heroHouseFor, homeStructureFor } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import type { SheetEntry } from '../../../shared/lib/rendering/sheet-manifest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * Walking up to a hero house (ticket #2474), end to end on the client: the
 * HOST's real `HomeService.buildMine` over a tier-1+ save, the payload across
 * the party link as JSON, the visitor's real `HomeVisitStore`, then the plot
 * scene's own `standingStructure` (whose model the 3D camp stands: the host's)
 * and `viewStructure` (what 2D draws: the plain house for every starter,
 * owner 2026-12-21).
 *
 * The visitor is a Charmander hero on other ground, so a design that came
 * from the visitor's cast, or from either ground, would show here.
 */

const HOST = 'host-peer';

/** The host's device: a tier-`tier` save on the cliff, a `hero` hero, nobody signed in. */
async function hostHome(hero: string | null, tier = 1, house = 'house'): Promise<Record<string, unknown>> {
    const injector = Injector.create({
        providers: [
            { provide: PmdAuthService, useValue: { accountVersion: 0, isSignedIn: () => false, renewSession: async () => false } },
            { provide: PlayerAliasService, useValue: { teamNameForOthers: (name: string) => name } },
            {
                provide: SaveService,
                useValue: {
                    getHome: async () => ({ id: 'main', tier, terrain: 'cliff', house, visibility: 'public', updatedAt: '' }),
                    getProfile: async () => ({ teamName: 'House Team', rankPoints: 0 }),
                    // Today's leader is on another line: the design must not follow it.
                    getLeader: async () => ({ species: 'Squirtle' }),
                },
            },
            { provide: HomeResidentsService, useValue: { residents: async () => [] } },
            { provide: AppearanceService, useValue: { getLook: async () => ({ ids: [], fit: {} }) } },
            {
                provide: StoryStateService,
                useValue: { cast: async () => hero ? {
                    original: { hero: { species: hero }, partner: { species: 'Treecko' } },
                    current: { hero: { species: 'Squirtle' }, partner: { species: hero } },
                } : null },
            },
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
        // The visitor's own hero is a Charmander: their house, never the host's.
        structureFor: vi.fn((tier: number) => homeStructureFor('house', tier, 'charmander')),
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

/** A CDN that still carries the Pikachu line's own 2D sheet: it is never drawn. */
const WITH_HERO = ['House_Hero_Pikachu_V1.None', ...PLAIN];

describe('visiting a hero house, through the real producer (#2474)', () => {
    it.each([1, 2, 3, 4])('draws the plain house at tier %i and stands the host\'s Pikachu model, never the visitor\'s Charmander one', async tier => {
        const payload = await hostHome('Pikachu', tier);
        expect(payload['house']).toBe('h1s04');
        const store = await visitWith(payload);
        expect(store.visit()?.status).toBe('ready');
        const { drawn, standing, terrains } = visitorScene(store, WITH_HERO);
        expect(drawn()).toBe(getHouse('house'));
        expect(standing()).toBe(heroHouseFor('pikachu'));
        expect(terrains.structureFor).not.toHaveBeenCalled();
    });

    it('follows the host\'s ORIGINAL hero through evolution, not its leader or partner', async () => {
        const payload = await hostHome('Raichu');
        expect(payload['house']).toBe('h1s04');
        const store = await visitWith(payload);
        expect(visitorScene(store, WITH_HERO).standing().id).toBe('h1s04');
    });

    it('a host with no starter hero publishes the plain house, and the visitor draws it', async () => {
        for (const hero of [null, 'Bidoof']) {
            const payload = await hostHome(hero, 2);
            expect(payload['house']).toBe('house');
            const { drawn, standing } = visitorScene(await visitWith(payload), PLAIN);
            expect(drawn()).toBe(getHouse('house'));
            expect(standing()).toBe(getHouse('house'));
        }
    });

    it('a visitor whose CDN lacks the redrawn plain house draws its legacy painting', async () => {
        const store = await visitWith(await hostHome('Pikachu'));
        expect(visitorScene(store, PLAIN).drawn()).toBe(getHouse('house'));
        expect(visitorScene(store, ['House_Normal.None']).drawn()).toBe(getHouse('house')!.visual!.legacy);
    });

    it('a host\'s dome stays the dome on the visitor\'s screen', async () => {
        const payload = await hostHome('Pikachu', 2, 'dome');
        expect(payload['house']).toBe('dome');
        const store = await visitWith(payload);
        expect(visitorScene(store, PLAIN).drawn().id).toBe('dome');
    });

    it('a design id this build does not know arrives as the plain house', async () => {
        const store = await visitWith({ ...(await hostHome('Pikachu')), house: 'h1s99' });
        const { drawn, standing } = visitorScene(store, WITH_HERO);
        expect(drawn()).toBe(getHouse('house'));
        expect(standing()).toBe(getHouse('house'));
    });
});
