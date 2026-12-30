import { usePacks, useYardPieces } from '../../../shared/config/pack-assets';
// Built before a test turns the packs on: the table keeps what it was built with, for every spec of the worker.
import '../../../shared/config/model-registry';
import { HttpTestingController } from '@angular/common/http/testing';
import type { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HOME_LIMITS, HomeDirectoryPageSchema, PutHomeRequestSchema, VisitHomeResponseSchema } from '@singularity/pmd-contracts';
import { CAMP_IDS, nearestCamp } from '../../../shared/config/terrain-registry';
import { FRIEND_AREA_SLUGS } from '../../../shared/lib/camp-housing/camps.config';
import { sanitizeHomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import { MODEL_HOMES } from '../config/model-homes';
import { BALANCE } from '../../../shared/config/balance.config';
import { accessorySettingsKey } from '../../../shared/config/accessories.config';
import { tentRoom } from '../../../shared/lib/home-layout/placement';
import { HOME_PLAN_START } from '../view-3d/rooms/home-plan';
import { HomeService } from './home.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { FULLEST_HOME_COUNT, countHome, fullestSavedHome } from '../../../../testing/fullest-home';
import { HomeResidentsService } from './home-residents.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../story/services/story-state.service';
import {
    answerPmdRequest,
    answerPmdRequestUnreadable,
    failPmdRequestOffline,
    sentPmdApi,
    type PmdApiAnswer,
} from '../../../../testing/pmd-api-testing';

/**
 * The offline face (doc 19 §7, doc 22 §6.3), proven rather than asserted.
 *
 * "Airplane mode: directory shows the model homes and the quiet line" is
 * T2c's acceptance criterion, and the shape that delivers it is
 * `RaidScheduleService`'s: server-preferred, local fallback, `source`
 * carried through, **never throws**. Every test here that kills the network
 * expects a usable answer, not an error.
 */

class FakeAuth {
    accountVersion = 0;
    signedIn = false;
    account = 7;
    isSignedIn(): boolean { return this.signedIn; }
    resolving(): boolean { return false; }
    user() { return this.signedIn ? { id: this.account, email: '' } : null; }
    async renewSession(): Promise<boolean> {
        return false;
    }
}

/** The request went with the cookie session and no Authorization header. */
function expectCookieSession(request: TestRequest): void {
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.has('Authorization')).toBe(false);
}

/** The body as it goes over the wire: HttpClient's JSON of what the service handed it. */
function wireBody<T = Record<string, unknown>>(request: TestRequest): T {
    return JSON.parse(JSON.stringify(request.request.body)) as T;
}

/** The home routes on `apiBase()`, the environment's `/api`. */
const MINE = '/api/pmd/homes/mine';
const visitUrl = (userId: string) => `/api/pmd/homes/${encodeURIComponent(userId)}`;
const directoryUrl = (cursor?: string) =>
    `/api/pmd/homes?${cursor ? `cursor=${cursor}&` : ''}limit=${BALANCE.homeDirectoryPageSize}`;

class FakeSave {
    home: Record<string, unknown> = {
        id: 'main',
        tier: 1,
        visibility: 'public',
        rooms: [
            {
                id: 'main',
                w: 8,
                h: 6,
                placed: [
                    { instanceId: 'chest-1', furnitureId: 'chest', x: 2, y: 2, rot: 0 },
                ],
            },
        ],
        updatedAt: '2026-09-09T00:00:00.000Z',
    };

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.home = { ...this.home, ...patch };
        return this.home as never;
    }

    /** The synced settings bag: a resident's look is `accessories:<rosterId>` (AppearanceService). */
    settings: Record<string, string> = {};

    async getProfile() {
        return { teamName: 'Team Test', rankPoints: 0, settings: this.settings } as never;
    }

    async getLeader() {
        return { species: 'Pikachu' } as never;
    }
}

class FakeResidents {
    entries: { id?: string; species: string; shiny?: boolean }[] = [{ species: 'Bidoof' }];
    async residents() {
        return this.entries as never;
    }
}

/**
 * `StoryStateService.cast()`: the ORIGINAL hero is `hero`, and every other
 * body in it — the original partner, today's hero and partner slots — is on
 * a different starter line, so a tent that followed any of them is wrong.
 */
class FakeStory {
    hero: string | null = 'Charmander';
    fails = false;
    reads = 0;
    async cast() {
        this.reads++;
        if (this.fails) throw new Error('unreadable');
        if (!this.hero) return null;
        return {
            original: { hero: { species: this.hero }, partner: { species: 'Squirtle' } },
            current: { hero: { species: 'Squirtle' }, partner: { species: 'Bulbasaur' } },
        } as never;
    }
}

const owner = { userId: 42, teamName: 'Real Team', alias: 'Brave Charizard #42', aliasAvatar: 'Charizard', leaderSpecies: 'Totodile', rankTier: 3 };

describe('HomeService (doc 22 §6.2)', () => {
    let service: HomeService;
    let auth: FakeAuth;
    let save: FakeSave;
    let residents: FakeResidents;
    let story: FakeStory;
    let http: HttpTestingController;

    /**
     * Runs `call`, answers the one `method url` it sends with `answer` (or as
     * the airplane-mode network error, `'offline'`), and gives back both.
     */
    async function answered<T>(
        call: Promise<T>,
        method: 'GET' | 'PUT' | 'DELETE',
        url: string,
        answer: PmdApiAnswer | 'offline' = {},
    ): Promise<{ result: T; request: TestRequest }> {
        const request = await sentPmdApi(http, method, url);
        if (answer === 'offline') failPmdRequestOffline(request);
        else answerPmdRequest(request, answer);
        return { result: await call, request };
    }

    beforeEach(() => {
        auth = new FakeAuth();
        save = new FakeSave();
        residents = new FakeResidents();
        story = new FakeStory();

        TestBed.configureTestingModule({
            providers: [
                HomeService,
                { provide: PmdAuthService, useValue: auth },
                { provide: SaveService, useValue: save },
                { provide: HomeResidentsService, useValue: residents },
                { provide: StoryStateService, useValue: story },
            ],
        });
        service = TestBed.inject(HomeService);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        // Every request a test did not answer is one it did not expect.
        http.verify();
    });

    it('publishes legacy growth with its furnishings and purchased extension intact', async () => {
        save.home['tier'] = 3;
        const snapshot = await service.buildMine();
        expect(snapshot!.rooms.map(room => [room.id, room.w, room.h]))
            .toEqual([['main', 12, 8], ['ext', 8, 6], ['yard', 9, 9]]);
        expect(snapshot!.rooms[0].placed[0]).toMatchObject({ instanceId: 'chest-1', x: 4, y: 2 });
        expect(await service.buildMine()).toEqual(snapshot);
    });

    it('publishes the home of the furniture packs once something stands in it, and only that of it', async () => {
        const chair = { id: 'R1_Chair_1', file: 1, name: 'R1_Chair_1', x: 1, y: 0, z: 1, turn: 90, on: null };
        const kept = (pieces: unknown[]) => [{ id: 'pack-home', rooms: { 'home-1': { pieces }, 'design-1': { pieces: [chair] } }, owned: { '1/R1_Chair_1': 3 }, tracked: ['1/R1_Lamp_1'], designs: [] }];
        save.home['tier'] = 1;
        save.home['placed'] = kept([chair]);
        expect(await service.buildMine()).not.toHaveProperty('pack');
        usePacks(true);
        try {
            auth.signedIn = true;
            const put = await answered(service.publishNow(), 'PUT', MINE);
            const sent = wireBody<{ pack: { rooms: unknown[]; pieces: unknown[] } }>(put.request);
            expect(PutHomeRequestSchema.parse(sent)).toMatchObject({ pack: sent.pack });
            expect(sent.pack.rooms).toHaveLength(BALANCE.packHomeRoomsByTier[1]);
            expect(sent.pack.pieces).toEqual([{ f: 1, n: 'R1_Chair_1', x: 1, z: 1, t: 90 }]);
            expect(Object.keys(sent.pack).sort()).toEqual(['pieces', 'rooms', 'ways']);
            save.home['placed'] = kept([]);
            expect(await service.buildMine()).not.toHaveProperty('pack');
            // Rooms that were built are a home of its owner's, with nothing in them too.
            const plan = { rooms: HOME_PLAN_START.rooms.slice(0, 1), ways: {} };
            save.home['placed'] = [{ ...kept([])[0], rooms: { 'home-1': { plan } } }];
            expect(await service.buildMine()).toMatchObject({ pack: { rooms: plan.rooms, pieces: [] } });
        } finally {
            usePacks(false);
        }
    });

    it('uploads a home of 400 placements and a full pack whole, under what api-time reads', async () => {
        save.home = fullestSavedHome();
        residents.entries = Array.from({ length: 8 }, () => ({ species: 'Bidoof' }));
        auth.signedIn = true;
        usePacks(true);
        useYardPieces(true);
        try {
            const put = await answered(service.publishNow(), 'PUT', MINE);
            expect(put.result).toBe(true);
            const sent = wireBody<Parameters<typeof countHome>[0] & { residents: unknown[] }>(put.request);
            expect(countHome(sent)).toEqual(FULLEST_HOME_COUNT);
            expect(sent.residents).toHaveLength(8);
            // The schema api-time reads it with takes it, and keeps all of it.
            expect(countHome(PutHomeRequestSchema.parse(sent) as typeof sent)).toEqual(FULLEST_HOME_COUNT);
            expect(new TextEncoder().encode(JSON.stringify(sent)).length).toBeLessThan(256 * 1024);
        } finally {
            usePacks(false);
            useYardPieces(false);
        }
    });

    it('reports a home it could not send whole, and none that it could', async () => {
        const reported = vi.fn();
        vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockReturnValue(reported);
        await service.buildMine();
        expect(reported).not.toHaveBeenCalled();
        const most = BALANCE.homeSnapshotMaxBytes;
        (BALANCE as { homeSnapshotMaxBytes: number }).homeSnapshotMaxBytes = 100;
        try {
            expect((await service.buildMine())!.residents).toEqual([]);
        } finally {
            (BALANCE as { homeSnapshotMaxBytes: number }).homeSnapshotMaxBytes = most;
        }
        expect(reported).toHaveBeenCalledOnce();
    });

    it.each(CAMP_IDS)('publishes %s as its terrain and reads it back as a guest', async terrain => {
        // A camp has to survive the whole trip: the owner's snapshot, the PUT
        // body, the wire schema and a visitor's sanitised copy. Any leg that
        // clamped it would stand the visitor on the default forest.
        save.home['terrain'] = terrain;
        auth.signedIn = true;
        const mine = (await service.buildMine())!;
        expect(mine.terrain).toBe(terrain);
        const put = await answered(service.publishNow(), 'PUT', MINE);
        expect(put.result).toBe(true);
        const sent = wireBody<{ terrain: string }>(put.request);
        expect(sent.terrain).toBe(terrain);
        expect(PutHomeRequestSchema.parse(sent).terrain).toBe(terrain);

        auth.signedIn = false;
        const visit = await answered(service.fetchHome('42'), 'GET', visitUrl('42'), {
            body: { owner, layout: sent, updatedAt: mine.updatedAt },
        });
        expect(visit.result?.terrain).toBe(terrain);
    });

    it.each(FRIEND_AREA_SLUGS)('publishes an old save on %s as the camp nearest it, and a guest stands there too', async zone => {
        // Saves from before 2026-11-05 may still name a friend area. The owner
        // publishes the camp the base stands on, never the zone…
        const camp = nearestCamp(zone)!;
        save.home['terrain'] = zone;
        auth.signedIn = true;
        const mine = (await service.buildMine())!;
        expect(mine.terrain).toBe(camp);
        const put = await answered(service.publishNow(), 'PUT', MINE);
        expect(put.result).toBe(true);
        const sent = wireBody<{ terrain: string }>(put.request);
        expect(sent.terrain).toBe(camp);

        // …and a layout already on the server that names the zone (published
        // by an older build) reads back as that camp for the visitor.
        auth.signedIn = false;
        const visit = await answered(service.fetchHome('42'), 'GET', visitUrl('42'), {
            body: { owner, layout: { ...sent, terrain: zone }, updatedAt: mine.updatedAt },
        });
        expect(visit.result?.terrain).toBe(camp);
    });

    it.each(MODEL_HOMES)('round-trips the genuine authored $id home through publication and canonical visit', async model => {
        save.home = { ...model.snapshot };
        residents.entries = model.snapshot.residents;
        auth.signedIn = true;
        const mine = (await service.buildMine())!;
        expect(mine.rooms.some(room => room.placed.length > 0)).toBe(true);
        const put = await answered(service.publishNow(), 'PUT', MINE);
        expect(put.result).toBe(true);
        const sent = wireBody(put.request);
        expect(sent).toEqual(mine);
        const stored = PutHomeRequestSchema.parse(sent);
        expect(stored).toEqual(mine);
        const response = VisitHomeResponseSchema.parse(JSON.parse(JSON.stringify({ owner, layout: stored, updatedAt: mine.updatedAt })));
        expect(sanitizeHomeSnapshot(response.layout)).toEqual(mine);
        const visit = await answered(service.fetchHome(String(owner.userId)), 'GET', visitUrl('42'), { body: response });
        expect(visit.result).toEqual(mine);
    });

    it('round-trips the highest buildable tier with its purchased extension and native yard', async () => {
        save.home = { ...MODEL_HOMES[1].snapshot, tier: 4 };
        residents.entries = MODEL_HOMES[1].snapshot.residents;
        const mine = (await service.buildMine())!;
        expect(mine.rooms.map(room => [room.id, room.w, room.h])).toEqual([
            ['main', 12, 8], ['ext', 8, 6], ['yard', 13, 13],
        ]);
        const stored = PutHomeRequestSchema.parse(JSON.parse(JSON.stringify(mine)));
        expect(stored).toEqual(mine);
        const response = VisitHomeResponseSchema.parse({ owner, layout: stored, updatedAt: mine.updatedAt });
        expect(sanitizeHomeSnapshot(response.layout)).toEqual(mine);
    });

    describe('the directory, offline', () => {
        it('shows the model homes and never throws', async () => {
            const { result: page } = await answered(service.directory(), 'GET', directoryUrl(), 'offline');

            expect(page.source).toBe('local');
            expect(page.entries).toHaveLength(MODEL_HOMES.length);
            expect(page.entries.every(entry => entry.kind === 'model')).toBe(true);
            expect(page.entries.map(e => e.key)).toEqual(
                MODEL_HOMES.map(home => `model:${home.id}`),
            );
            expect(page.cursor).toBeNull();
        });

        it('falls back the same way on a server error', async () => {
            const { result: page } = await answered(service.directory(), 'GET', directoryUrl(), { status: 503, body: {} });

            expect(page.source).toBe('local');
            expect(page.entries).toHaveLength(MODEL_HOMES.length);
        });

        it('falls back on a body that is not a directory', async () => {
            const directory = service.directory();
            answerPmdRequestUnreadable(await sentPmdApi(http, 'GET', directoryUrl()), '<html>');
            const page = await directory;
            expect(page.source).toBe('local');
            expect(page.entries).toHaveLength(MODEL_HOMES.length);
        });

        it('carries the model homes even when the server answers', async () => {
            const { result: page } = await answered(service.directory(), 'GET', directoryUrl(), {
                body: {
                    items: [
                        {
                            owner,
                            tier: 3,
                            updatedAt: '2026-09-08T00:00:00.000Z',
                        },
                    ],
                    nextCursor: 'c2',
                    hasMore: true,
                },
            });

            expect(page.source).toBe('server');
            expect(page.cursor).toBe('c2');
            expect(page.hasMore).toBe(true);
            expect(page.entries[0]).toMatchObject({
                key: 'async:42',
                owner,
                leaderSpecies: 'Totodile',
                rankTier: 3,
                kind: 'account',
                teamName: 'Real Team',
            });
            // The neighbours are part of the road, not a fallback that
            // disappears the moment the server is reachable (doc 22 §6.3)
            expect(page.entries.filter(e => e.kind === 'model')).toHaveLength(
                MODEL_HOMES.length,
            );
        });

        it('rejects a page with malformed canonical cards', async () => {
            const { result: page } = await answered(service.directory(), 'GET', directoryUrl(), {
                body: { items: [null, 42, {}, { userId: 'ok' }], nextCursor: null, hasMore: false },
            });
            expect(page.entries.filter(e => e.kind === 'account')).toHaveLength(0);
            expect(page.source).toBe('local');
        });

        it('uses the alias and avatar when the owner has no synced team or leader', async () => {
            const unsynced = { ...owner, teamName: '', leaderSpecies: null };
            const { result: page } = await answered(service.directory(), 'GET', directoryUrl(), {
                body: { items: [{ owner: unsynced, tier: 1, updatedAt: '' }], nextCursor: null, hasMore: false },
            });
            expect(page.entries[0]).toMatchObject({ teamName: owner.alias, leaderSpecies: owner.aliasAvatar, owner: unsynced });
            expect(page.entries.filter(entry => entry.kind === 'model').every(entry => entry.owner === undefined)).toBe(true);
        });

        it('does not repeat the model homes on later pages', async () => {
            const { result: page, request } = await answered(service.directory('c2'), 'GET', directoryUrl('c2'), {
                body: { items: [], nextCursor: null, hasMore: false },
            });
            expect(page.entries).toHaveLength(0);
            expect(page.source).toBe('server');
            expect(request.request.urlWithParams).toContain('cursor=c2');
        });

        it('browses as a guest, with no Authorization header', async () => {
            const { request } = await answered(service.directory(), 'GET', directoryUrl(), {
                body: { items: [], nextCursor: null, hasMore: false },
            });
            expectCookieSession(request);
        });

        it('keeps the public directory public-only even when signed in', async () => {
            auth.signedIn = true;
            const { request } = await answered(service.directory(), 'GET', directoryUrl(), {
                body: { items: [], nextCursor: null, hasMore: false },
            });
            expectCookieSession(request);
        });
    });

    describe('fetching one home', () => {
        it('returns null on 404 rather than throwing (never 403, doc 22 §6.2)', async () => {
            const { result } = await answered(service.fetchHome('u1'), 'GET', visitUrl('u1'), { status: 404, body: {} });
            expect(result).toBeNull();
        });

        it('returns null offline', async () => {
            const { result } = await answered(service.fetchHome('u1'), 'GET', visitUrl('u1'), 'offline');
            expect(result).toBeNull();
        });

        it('sanitises what the server sends', async () => {
            const { result } = await answered(service.fetchVisitHome('42'), 'GET', visitUrl('42'), {
                body: {
                    owner,
                    layout: {
                        tier: 1,
                        rooms: [
                            {
                                id: 'main',
                                w: 8,
                                h: 6,
                                placed: [
                                    { furnitureId: 'chest', x: 1, y: 1, rot: 0 },
                                    { furnitureId: 'not_real', x: 2, y: 2, rot: 0 },
                                ],
                            },
                        ],
                        teamName: 'Server Team',
                    },
                },
            });

            expect(result!.owner).toEqual(owner);
            expect(Object.isFrozen(result!.owner)).toBe(true);
            const home = result!.snapshot;
            expect(home!.teamName).toBe('Server Team');
            expect(home!.rooms[0].placed.map(p => p.furnitureId)).toEqual(['chest']);
        });

        it('fetches friends-only homes with the cookie session and keeps 404 unavailable', async () => {
            auth.signedIn = true;
            const { result, request } = await answered(service.fetchVisitHome(String(owner.userId)), 'GET', visitUrl('42'), {
                status: 404,
                body: {},
            });
            expect(result).toBeNull();
            expect(request.request.url).toContain('/pmd/homes/42');
            expectCookieSession(request);
        });

        it('rejects a result after account replacement during the response', async () => {
            const visiting = service.fetchVisitHome('42');
            const request = await sentPmdApi(http, 'GET', visitUrl('42'));
            auth.accountVersion++;
            answerPmdRequest(request, { body: { owner, layout: MODEL_HOMES[0].snapshot } });
            expect(await visiting).toBeNull();
        });

        it('allows guests to visit public homes without credentials', async () => {
            const { result, request } = await answered(service.fetchVisitHome('42'), 'GET', visitUrl('42'), {
                body: { owner, layout: MODEL_HOMES[0].snapshot },
            });
            expect(result!.owner).toEqual(owner);
            expectCookieSession(request);
        });

        it('rejects an invalid or mismatched owner instead of trusting layout metadata', async () => {
            for (const invalid of [{ ...owner, userId: '42' }, { ...owner, userId: 43 }, undefined]) {
                const { result } = await answered(service.fetchVisitHome('42'), 'GET', visitUrl('42'), {
                    body: { owner: invalid, layout: MODEL_HOMES[0].snapshot },
                });
                expect(result).toBeNull();
            }
        });

        it('rejects a late body from the previous account', async () => {
            // The answer has landed, and the account changes before the
            // service reads it (the continuation after pmdCall resolves).
            const visiting = service.fetchVisitHome('42');
            answerPmdRequest(await sentPmdApi(http, 'GET', visitUrl('42')), { body: { owner, layout: MODEL_HOMES[0].snapshot } });
            auth.accountVersion++;
            expect(await visiting).toBeNull();
        });

        it('url-encodes the id', async () => {
            const { request } = await answered(service.fetchHome('a/../b'), 'GET', '/api/pmd/homes/a%2F..%2Fb', {
                status: 404,
                body: {},
            });
            expect(request.request.url).toContain('a%2F..%2Fb');
        });
    });

    describe('building my house', () => {
        it('includes the yard and the residents', async () => {
            const snapshot = (await service.buildMine())!;
            expect(snapshot.rooms.map(r => r.id)).toEqual(['main', 'yard']);
            expect(snapshot.residents).toEqual([{ species: 'Bidoof', shiny: false }]);
            expect(snapshot.teamName).toBe('Team Test');
        });

        it("dresses each resident in its saved look and nudges, so a live visitor sees them (parent #7316)", async () => {
            residents.entries = [{ id: 'r-eevee', species: 'Eevee', shiny: true }, { id: 'r-bidoof', species: 'Bidoof' }];
            save.settings = { [accessorySettingsKey('r-eevee')]: 'straw-hat,hat_2_-1_b_r15' };

            const snapshot = (await service.buildMine())!;

            expect(snapshot.residents).toEqual([
                { species: 'Eevee', shiny: true, accessories: ['straw-hat'], fit: ['hat_2_-1_b_r15'] },
                { species: 'Bidoof', shiny: false },
            ]);
        });

        it('stands the original hero\'s house above tier 0, never a stored tent (#2474)', async () => {
            save.home = { ...save.home, house: 'tent_charmander' };
            expect((await service.buildMine())!.house).toBe('h1s02');
            expect(story.reads).toBe(1);
            // Building is a read: the pick is still what the save said.
            expect(save.home['house']).toBe('tent_charmander');
        });

        it('drops a piece the registry does not know before it reaches a peer', async () => {
            save.home = {
                ...save.home,
                rooms: [
                    {
                        id: 'main',
                        w: 8,
                        h: 6,
                        placed: [
                            { furnitureId: 'chest', x: 1, y: 1, rot: 0 },
                            { furnitureId: 'from_a_newer_build', x: 2, y: 2, rot: 0 },
                        ],
                    },
                ],
            };
            const snapshot = (await service.buildMine())!;
            expect(snapshot.rooms[0].placed.map(p => p.furnitureId)).toEqual(['chest']);
        });

        it('reads T2a\'s visibility spelling', async () => {
            save.home = { ...save.home, visibility: 'open' };
            expect((await service.buildMine())!.visibility).toBe('public');
        });
    });

    describe('a tier-0 campsite (doc 22 §3.3, the canonical tent)', () => {
        /** A campsite save: no rooms of its own, standing on the host's ground. */
        const campsite = (patch: Record<string, unknown> = {}) => ({
            id: 'main', tier: 0, terrain: 'cavestop', house: 'house', visibility: 'public',
            updatedAt: '2026-10-15T08:00:00.000Z', ...patch,
        });

        it('builds the transient tent on the host\'s ground with the host\'s residents', async () => {
            save.home = campsite();
            const snapshot = (await service.buildMine())!;
            expect(snapshot.tier).toBe(0);
            expect(snapshot.terrain).toBe('cavestop');
            expect(snapshot.house).toBe('tent_charmander');
            // The room the plot stands up at home, not a saved editable `main`.
            expect(snapshot.rooms).toHaveLength(1);
            expect(snapshot.rooms[0]).toMatchObject(tentRoom());
            expect(snapshot.residents).toEqual([{ species: 'Bidoof', shiny: false }]);
            // Building is a read: the save is exactly what it was.
            expect(save.home).toEqual(campsite());
        });

        it('sends exactly the tent the contract allows', async () => {
            expect(HOME_LIMITS.tentSize).toEqual(BALANCE.homeTentSize);
            save.home = campsite();
            const wire = JSON.parse(JSON.stringify(await service.buildMine()));
            expect(wire.rooms).toEqual([{ id: 'tent', ...BALANCE.homeTentSize, placed: [] }]);
            expect(PutHomeRequestSchema.parse(structuredClone(wire))).toEqual(wire);
        });

        it('sends no stray saved room: a campsite has nothing editable to send', async () => {
            save.home = campsite({ rooms: [{ id: 'main', w: 8, h: 6, placed: [{ furnitureId: 'chest', x: 1, y: 1, rot: 0 }] }] });
            const wire = JSON.parse(JSON.stringify(await service.buildMine()));
            expect(wire.rooms).toEqual([tentRoom()]);
        });

        it.each([
            ['the original hero, not the partner or today\'s slots', 'Pikachu', 'tent_pikachu'],
            ['an evolved hero on its own line', 'Charizard', 'tent_charmander'],
            ['the plain tent for a hero on no starter line', 'Bidoof', 'tent'],
        ])('stands %s', async (_label, hero, tent) => {
            save.home = campsite();
            story.hero = hero;
            expect((await service.buildMine())!.house).toBe(tent);
        });

        it('does not move house when the party leader changes', async () => {
            save.home = campsite();
            story.hero = 'Mudkip';
            const before = (await service.buildMine())!;
            vi.spyOn(save, 'getLeader').mockResolvedValue({ species: 'Totodile' } as never);
            const after = (await service.buildMine())!;
            expect(before.leaderSpecies).toBe('Pikachu');
            expect(after.leaderSpecies).toBe('Totodile');
            expect(after.house).toBe(before.house);
            expect(after.house).toBe('tent_mudkip');
        });

        it.each([
            ['absent (pre-quiz, a solo roster)', (fake: FakeStory) => { fake.hero = null; }],
            ['unreadable', (fake: FakeStory) => { fake.fails = true; }],
        ])('stands the plain tent when the cast is %s, and still builds', async (_label, arrange) => {
            save.home = campsite();
            arrange(story);
            const snapshot = (await service.buildMine())!;
            expect(snapshot.house).toBe('tent');
            expect(snapshot.rooms.map(room => room.id)).toEqual(['tent']);
        });

        it('builds signed out, with no request, so a guest can host a live visit', async () => {
            save.home = campsite();
            expect(auth.isSignedIn()).toBe(false);
            expect((await service.buildMine())!.tier).toBe(0);
            http.verify();
        });

        it('round-trips unchanged through the canonical PUT, visit and directory when public', async () => {
            save.home = campsite();
            auth.signedIn = true;
            const put = await answered(service.publishNow(), 'PUT', MINE);
            expect(put.result).toBe(true);
            expect(put.request.request.url).toContain('/pmd/homes/mine');
            expect(put.request.request.method).toBe('PUT');
            const body = wireBody(put.request);
            const stored = PutHomeRequestSchema.parse(structuredClone(body));
            expect(stored).toEqual(body);

            // api-time serves back what it stored (api-time #347).
            const visit = (await answered(service.fetchVisitHome(String(owner.userId)), 'GET', visitUrl('42'), {
                body: { owner, layout: stored, updatedAt: stored.updatedAt },
            })).result!;
            expect(visit.owner).toEqual(owner);
            expect(visit.snapshot).toMatchObject({ tier: 0, terrain: 'cavestop', house: 'tent_charmander' });
            expect(JSON.parse(JSON.stringify(visit.snapshot))).toEqual(body);

            const { result: page } = await answered(service.directory(), 'GET', directoryUrl(), {
                body: HomeDirectoryPageSchema.parse({
                    items: [{ owner, tier: 0, updatedAt: stored.updatedAt }], nextCursor: null, hasMore: false,
                }),
            });
            expect(page.source).toBe('server');
            expect(page.entries.find(entry => entry.owner?.userId === owner.userId)?.tier).toBe(0);
        });

        it('never uploads a private campsite', async () => {
            save.home = campsite({ visibility: 'private' });
            auth.signedIn = true;
            expect(await service.publishNow()).toBe(false);
            http.verify();
        });

        it('keeps a tier-1 home\'s rooms exactly as before, under the hero\'s house', async () => {
            save.home = { ...save.home, terrain: 'cavestop' };
            const snapshot = (await service.buildMine())!;
            expect(snapshot.rooms.map(room => [room.id, room.w, room.h])).toEqual([['main', 8, 6], ['yard', 7, 7]]);
            expect(snapshot.house).toBe('h1s02');
        });
    });

    describe('a hero house (#2474), the host\'s resolved design on the wire', () => {
        it.each([
            ['the original hero, not the partner or today\'s slots', 'Pikachu', 'h1s04'],
            ['an evolved hero on its own line', 'Charizard', 'h1s02'],
            ['a baby on its line', 'Pichu', 'h1s04'],
            ['the plain house for a hero on no starter line', 'Bidoof', 'house'],
        ])('stands %s', async (_label, hero, id) => {
            story.hero = hero;
            expect((await service.buildMine())!.house).toBe(id);
        });

        it.each([
            ['absent (pre-quiz, a solo roster)', (fake: FakeStory) => { fake.hero = null; }],
            ['unreadable', (fake: FakeStory) => { fake.fails = true; }],
        ])('stands the plain house when the cast is %s, and still builds', async (_label, arrange) => {
            arrange(story);
            const snapshot = (await service.buildMine())!;
            expect(snapshot.house).toBe('house');
            expect(snapshot.rooms.map(room => room.id)).toEqual(['main', 'yard']);
        });

        it('walks tiers 1-4 with the design, and keeps a dome or hut the save picked', async () => {
            story.hero = 'Turtwig';
            const at = async (tier: number, house = 'house') => {
                save.home = { ...save.home, tier, house };
                return (await service.buildMine())!.house;
            };
            expect([await at(1), await at(2), await at(3), await at(4)]).toEqual(['h1s11', 'h1s11', 'h1s11', 'h1s11']);
            expect([await at(1, 'dome'), await at(2, 'dome'), await at(3, 'hut'), await at(2, 'hut')])
                .toEqual(['h1s11', 'dome', 'hut', 'h1s11']);
            // An unknown stored id is the house, so the hero's.
            expect(await at(2, 'h1s99')).toBe('h1s11');
        });

        it('does not change design when the party leader changes, nor with the ground', async () => {
            story.hero = 'Mudkip';
            const before = (await service.buildMine())!;
            vi.spyOn(save, 'getLeader').mockResolvedValue({ species: 'Totodile' } as never);
            for (const terrain of CAMP_IDS) {
                save.home = { ...save.home, terrain };
                const after = (await service.buildMine())!;
                expect(after.terrain).toBe(terrain);
                expect(after.house).toBe(before.house);
            }
            expect(before.house).toBe('h1s10');
        });

        it('round-trips unchanged through the canonical PUT and visit, and a guest\'s sanitiser keeps it', async () => {
            story.hero = 'Piplup';
            save.home = { ...save.home, terrain: 'cliff' };
            auth.signedIn = true;
            const put = await answered(service.publishNow(), 'PUT', MINE);
            expect(put.result).toBe(true);
            const body = wireBody(put.request);
            expect(body['house']).toBe('h1s13');
            const stored = PutHomeRequestSchema.parse(structuredClone(body));
            expect(stored).toEqual(body);

            const visit = (await answered(service.fetchVisitHome(String(owner.userId)), 'GET', visitUrl('42'), {
                body: { owner, layout: stored, updatedAt: stored.updatedAt },
            })).result!;
            expect(visit.snapshot).toMatchObject({ tier: 1, terrain: 'cliff', house: 'h1s13' });
            expect(sanitizeHomeSnapshot(JSON.parse(JSON.stringify(visit.snapshot)))!.house).toBe('h1s13');
            // Building and publishing are reads: nothing about the pick was rewritten.
            expect(save.home['house']).toBeUndefined();
        });
    });

    describe('a doll on a table (#4876), its layout rules stamp on the wire', () => {
        const table = { instanceId: 'table-1', furnitureId: 'table', x: 3, y: 3, rot: 0, layer: 'object' };
        const doll = { instanceId: 'doll_eevee-2', furnitureId: 'doll_eevee', x: 4, y: 4, rot: 0, layer: 'surface', rules: 2 };
        const mainRoom = (placed: Record<string, unknown>[]) => ({ id: 'main', w: 8, h: 6, placed });
        const visitOf = async (layout: unknown) => (await answered(service.fetchVisitHome(String(owner.userId)), 'GET', visitUrl('42'), {
            // api-time's serializer: the visit DTO is the contract's schema.
            body: VisitHomeResponseSchema.parse(JSON.parse(JSON.stringify({ owner, layout, updatedAt: '' }))),
        })).result!;

        it('survives the PUT, api-time\'s copy and a visitor\'s view, still on the top', async () => {
            save.home = { ...save.home, rooms: [mainRoom([table, doll])] };
            auth.signedIn = true;
            const put = await answered(service.publishNow(), 'PUT', MINE);
            expect(put.result).toBe(true);
            const body = wireBody<{ rooms: { placed: Record<string, unknown>[] }[] }>(put.request);
            expect(body.rooms[0].placed).toContainEqual(doll);
            // What api-time accepts and stores keeps the stamp (it stripped it before #4876).
            const stored = PutHomeRequestSchema.parse(structuredClone(body));
            expect(JSON.stringify(stored)).toContain('"rules":2');
            const visit = await visitOf(stored);
            expect(visit.snapshot!.rooms[0].placed).toEqual([table, doll]);
        });

        it('still reads a perched doll stored before the stamp rode the wire as on the top', async () => {
            const { rules: _dropped, ...legacy } = doll;
            const layout = { ...MODEL_HOMES[0].snapshot, tier: 1, rooms: [mainRoom([table, legacy])] };
            const visit = await visitOf(layout);
            expect(visit.snapshot!.rooms[0].placed).toEqual([table, doll]);
        });
    });

    describe('publishing', () => {
        it('does nothing at all when signed out', async () => {
            expect(await service.publishNow()).toBe(false);
            http.verify();
        });

        it('never uploads a private home (doc 22 §6.2)', async () => {
            auth.signedIn = true;
            save.home = { ...save.home, visibility: 'private' };
            expect(await service.publishNow()).toBe(false);
            http.verify();
        });

        it('PUTs the direct canonical layout with visibility', async () => {
            auth.signedIn = true;

            const put = await answered(service.publishNow(), 'PUT', MINE);
            expect(put.result).toBe(true);
            expect(put.request.request.url).toContain('/pmd/homes/mine');
            expect(put.request.request.method).toBe('PUT');
            const body = wireBody<{ visibility: string; rooms: { placed: { furnitureId: string }[] }[] }>(put.request);
            expect(body.visibility).toBe('public');
            expect(body.rooms[0].placed[0].furnitureId).toBe('chest');
        });

        it("uploads the residents without their looks or nudges, which api-time's schema refuses (parent #7316)", async () => {
            auth.signedIn = true;
            residents.entries = [{ id: 'r-eevee', species: 'Eevee', shiny: true }];
            save.settings = { [accessorySettingsKey('r-eevee')]: 'straw-hat,hat_2_-1_b_r15' };

            const put = await answered(service.publishNow(), 'PUT', MINE);

            expect(put.result).toBe(true);
            expect(wireBody<{ residents: unknown[] }>(put.request).residents).toEqual([{ species: 'Eevee', shiny: true }]);
        });

        it('returns false offline instead of throwing', async () => {
            auth.signedIn = true;
            const { result } = await answered(service.publishNow(), 'PUT', MINE, 'offline');
            expect(result).toBe(false);
        });

        it('coalesces a burst of markDirty into one PUT (doc 22 §6.2)', async () => {
            vi.useFakeTimers();
            try {
                auth.signedIn = true;

                for (let i = 0; i < 20; i++) service.markDirty();
                await vi.runOnlyPendingTimersAsync();

                const puts = [await sentPmdApi(http, 'PUT', MINE)];
                answerPmdRequest(puts[0]);
                await vi.runOnlyPendingTimersAsync();
                puts.push(...http.match({ method: 'PUT', url: MINE }));
                expect(puts).toHaveLength(1);
            } finally {
                vi.useRealTimers();
            }
        });

        it('does not publish a layout under a replaced account token', async () => {
            auth.signedIn = true;
            vi.spyOn(service, 'buildMine').mockImplementation(async () => {
                auth.accountVersion++;
                return MODEL_HOMES[0].snapshot;
            });
            expect(await service.publishNow()).toBe(false);
            http.verify();
        });

        it('going private saves locally and asks the server to forget', async () => {
            auth.signedIn = true;

            const { request } = await answered(service.setVisibility('private'), 'DELETE', MINE);

            expect(await service.visibility()).toBe('private');
            expect(request.request.url).toContain('/pmd/homes/mine');
            expect(request.request.method).toBe('DELETE');
        });

        it('going private works offline too — the local save is the truth', async () => {
            auth.signedIn = true;
            await answered(service.setVisibility('private'), 'DELETE', MINE, 'offline');
            expect(await service.visibility()).toBe('private');
        });
    });

    it('shows the Friends tab now that doc 19 §4\'s routes exist', () => {
        expect(service.friendsAvailable).toBe(true);
    });
});


/**
 * The session as `PmdAuthService` presents it: signed in until the store
 * publishes signed out (a refused refresh, the server naming nobody), which
 * `retire()` stands in for. That does not move `accountVersion`; only an
 * explicit sign-in or sign-out does.
 *
 * The one `/pmd/homes` request a test makes is held unanswered until the test
 * answers it (`answer`), so the session can change while it is out.
 */
function sessionHome(signedIn = true) {
    localStorage.clear();
    const state = signal(signedIn);
    const auth = {
        accountVersion: 0,
        isSignedIn: () => state(),
        resolving: () => false,
        user: () => (state() ? { id: 7, email: '' } : null),
        renewSession: async () => false,
        retire: () => state.set(false),
    };
    TestBed.configureTestingModule({ providers: [HomeService,
        { provide: PmdAuthService, useValue: auth },
        { provide: SaveService, useValue: new FakeSave() },
        { provide: HomeResidentsService, useValue: new FakeResidents() },
        { provide: StoryStateService, useValue: new FakeStory() },
    ] });
    const service = TestBed.inject(HomeService);
    const http = TestBed.inject(HttpTestingController);
    let held: TestRequest | null = null;
    const waitForHome = async () => {
        held = await vi.waitFor(() => {
            const [request, ...more] = http.match(request => request.url.includes('/pmd/homes'));
            if (!request || more.length) throw new Error('expected one /pmd/homes request');
            return request;
        });
        return held;
    };
    const answer = (body: unknown) => answerPmdRequest(held!, { body });
    return { service, auth, http, answer, waitForHome };
}

describe('HomeService actual authenticated-session retirement', () => {
    let h: ReturnType<typeof sessionHome> | null = null;
    afterEach(() => { h?.http.verify(); h = null; localStorage.clear(); });

    it('declines a held PUT success and leaves publication throttle unchanged after background401', async () => {
        h = sessionHome(); const version = h.auth.accountVersion;
        const before = Reflect.get(h.service, 'lastPublishAt');
        const publishing = h.service.publishNow(); await h.waitForHome();
        h.auth.retire();
        expect(h.auth.isSignedIn()).toBe(false);
        expect(h.auth.accountVersion).toBe(version);
        h.answer({});
        expect(await publishing).toBe(false);
        expect(Reflect.get(h.service, 'lastPublishAt')).toBe(before);
    });

    it('declines a held DELETE success after actual background session loss', async () => {
        h = sessionHome(); const removing = h.service.goPrivate(); await h.waitForHome();
        h.auth.retire();
        expect(h.auth.isSignedIn()).toBe(false);
        h.answer({});
        expect(await removing).toBe(false);
    });

    // `response`: the session goes while the request is out. `read`: the
    // answer has landed and the session goes before the service reads it
    // (HttpClient reads the body with the response, so that is the one
    // boundary left after it).
    it.each(['response', 'read'] as const)('drops a friends-home result held at %s after actual background401', async boundary => {
        h = sessionHome(); const visiting = h.service.fetchVisitHome('42'); await h.waitForHome();
        const body = { owner, layout: { ...MODEL_HOMES[0].snapshot, visibility: 'friends' } };
        if (boundary === 'read') h.answer(body);
        h.auth.retire();
        expect(h.auth.isSignedIn()).toBe(false);
        if (boundary === 'response') h.answer(body);
        expect(await visiting).toBeNull();
    });

    it('keeps a held PUT success while the same session stands', async () => {
        h = sessionHome(); const version = h.auth.accountVersion;
        const publishing = h.service.publishNow();
        expectCookieSession(await h.waitForHome());
        expect(h.auth.accountVersion).toBe(version); expect(h.auth.isSignedIn()).toBe(true);
        h.answer({}); expect(await publishing).toBe(true);
    });

    it('accepts stable anonymous public visits', async () => {
        h = sessionHome(false); const visiting = h.service.fetchVisitHome('42'); await h.waitForHome();
        h.answer({ owner, layout: MODEL_HOMES[0].snapshot });
        expect((await visiting)?.owner).toEqual(owner);
        expect(h.auth.isSignedIn()).toBe(false);
    });

    it('keeps the public directory independent of authenticated session loss', async () => {
        h = sessionHome(); const directory = h.service.directory(); await h.waitForHome();
        h.auth.retire();
        h.answer({ items: [{ owner, tier: 1, updatedAt: '2026-10-14T00:00:00Z' }], nextCursor: null, hasMore: false });
        const result = await directory;
        expect(result.source).toBe('server'); expect(result.entries.some(entry => entry.owner?.userId === 42)).toBe(true);
    });
});
