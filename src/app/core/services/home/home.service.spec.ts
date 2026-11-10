import { TestBed } from '@angular/core/testing';
import { HOME_LIMITS, HomeDirectoryPageSchema, PutHomeRequestSchema, VisitHomeResponseSchema } from '@singularity/pmd-contracts';
import { CAMP_IDS, HOME_ZONE_IDS, nearestCamp } from '../../../shared/config/terrain-registry';
import { sanitizeHomeSnapshot } from '../../../shared/lib/home/home-snapshot';
import { MODEL_HOMES } from '../../../shared/config/model-homes';
import { BALANCE } from '../../../shared/config/balance.config';
import { tentRoom } from '../../../shared/lib/home/placement';
import { HomeService } from './home.service';
import { HomeResidentsService } from './home-residents.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';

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
    token: string | null = null;
    isSignedIn(): boolean { return this.token !== null; }
    async getValidAccessToken(): Promise<string | null> {
        return this.token;
    }
}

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

    async getProfile() {
        return { teamName: 'Team Test', rankPoints: 0 } as never;
    }

    async getLeader() {
        return { species: 'Pikachu' } as never;
    }
}

class FakeResidents {
    entries: { species: string; shiny?: boolean }[] = [{ species: 'Bidoof' }];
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

/** A fetch that is not there — the airplane-mode case. */
const offlineFetch = () => Promise.reject(new TypeError('Failed to fetch'));

function jsonResponse(body: unknown, ok = true, status = 200): Response {
    return {
        ok,
        status,
        json: async () => body,
    } as Response;
}

describe('HomeService (doc 22 §6.2)', () => {
    let service: HomeService;
    let auth: FakeAuth;
    let save: FakeSave;
    let residents: FakeResidents;
    let story: FakeStory;
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        auth = new FakeAuth();
        save = new FakeSave();
        residents = new FakeResidents();
        story = new FakeStory();
        fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);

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
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('publishes legacy growth with its furnishings and purchased extension intact', async () => {
        save.home['tier'] = 3;
        const snapshot = await service.buildMine();
        expect(snapshot!.rooms.map(room => [room.id, room.w, room.h]))
            .toEqual([['main', 12, 8], ['ext', 8, 6], ['yard', 9, 9]]);
        expect(snapshot!.rooms[0].placed[0]).toMatchObject({ instanceId: 'chest-1', x: 4, y: 2 });
        expect(await service.buildMine()).toEqual(snapshot);
    });

    it.each(CAMP_IDS)('publishes %s as its terrain and reads it back as a guest', async terrain => {
        // A camp has to survive the whole trip: the owner's snapshot, the PUT
        // body, the wire schema and a visitor's sanitised copy. Any leg that
        // clamped it would stand the visitor on the default forest.
        save.home['terrain'] = terrain;
        auth.token = 'owner-token';
        fetchSpy.mockResolvedValue(jsonResponse({}));
        const mine = (await service.buildMine())!;
        expect(mine.terrain).toBe(terrain);
        expect(await service.publishNow()).toBe(true);
        const sent = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string) as { terrain: string };
        expect(sent.terrain).toBe(terrain);
        expect(PutHomeRequestSchema.parse(sent).terrain).toBe(terrain);

        auth.token = null;
        fetchSpy.mockResolvedValue(jsonResponse({ owner, layout: sent, updatedAt: mine.updatedAt }));
        expect((await service.fetchHome('42'))?.terrain).toBe(terrain);
    });

    it.each(HOME_ZONE_IDS)('publishes an old save on %s as the camp nearest it, and a guest stands there too', async zone => {
        // Saves from before 2026-11-05 may still name a home zone. The owner
        // publishes the camp the base stands on, never the zone…
        const camp = nearestCamp(zone)!;
        save.home['terrain'] = zone;
        auth.token = 'owner-token';
        fetchSpy.mockResolvedValue(jsonResponse({}));
        const mine = (await service.buildMine())!;
        expect(mine.terrain).toBe(camp);
        expect(await service.publishNow()).toBe(true);
        const sent = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string) as { terrain: string };
        expect(sent.terrain).toBe(camp);

        // …and a layout already on the server that names the zone (published
        // by an older build) reads back as that camp for the visitor.
        auth.token = null;
        fetchSpy.mockResolvedValue(jsonResponse({ owner, layout: { ...sent, terrain: zone }, updatedAt: mine.updatedAt }));
        expect((await service.fetchHome('42'))?.terrain).toBe(camp);
    });

    it.each(MODEL_HOMES)('round-trips the genuine authored $id home through publication and canonical visit', async model => {
        save.home = { ...model.snapshot };
        residents.entries = model.snapshot.residents;
        auth.token = 'owner-token';
        fetchSpy.mockResolvedValue(jsonResponse({}));
        const mine = (await service.buildMine())!;
        expect(mine.rooms.some(room => room.placed.length > 0)).toBe(true);
        expect(await service.publishNow()).toBe(true);
        const sent = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
        expect(sent).toEqual(mine);
        const stored = PutHomeRequestSchema.parse(sent);
        expect(stored).toEqual(mine);
        const response = VisitHomeResponseSchema.parse(JSON.parse(JSON.stringify({ owner, layout: stored, updatedAt: mine.updatedAt })));
        expect(sanitizeHomeSnapshot(response.layout)).toEqual(mine);
        fetchSpy.mockResolvedValue(jsonResponse(response));
        expect(await service.fetchHome(String(owner.userId))).toEqual(mine);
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
            fetchSpy.mockImplementation(offlineFetch);

            const page = await service.directory();

            expect(page.source).toBe('local');
            expect(page.entries).toHaveLength(MODEL_HOMES.length);
            expect(page.entries.every(entry => entry.kind === 'model')).toBe(true);
            expect(page.entries.map(e => e.key)).toEqual(
                MODEL_HOMES.map(home => `model:${home.id}`),
            );
            expect(page.cursor).toBeNull();
        });

        it('falls back the same way on a server error', async () => {
            fetchSpy.mockResolvedValue(jsonResponse({}, false, 503));

            const page = await service.directory();

            expect(page.source).toBe('local');
            expect(page.entries).toHaveLength(MODEL_HOMES.length);
        });

        it('falls back on a body that is not a directory', async () => {
            fetchSpy.mockResolvedValue({
                ok: true,
                json: async () => {
                    throw new SyntaxError('Unexpected token <');
                },
            } as unknown as Response);

            const page = await service.directory();
            expect(page.source).toBe('local');
            expect(page.entries).toHaveLength(MODEL_HOMES.length);
        });

        it('carries the model homes even when the server answers', async () => {
            fetchSpy.mockResolvedValue(
                jsonResponse({
                    items: [
                        {
                            owner,
                            tier: 3,
                            updatedAt: '2026-09-08T00:00:00.000Z',
                        },
                    ],
                    nextCursor: 'c2',
                    hasMore: true,
                }),
            );

            const page = await service.directory();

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
            fetchSpy.mockResolvedValue(
                jsonResponse({ items: [null, 42, {}, { userId: 'ok' }], nextCursor: null, hasMore: false }),
            );
            const page = await service.directory();
            expect(page.entries.filter(e => e.kind === 'account')).toHaveLength(0);
            expect(page.source).toBe('local');
        });

        it('uses the alias and avatar when the owner has no synced team or leader', async () => {
            const unsynced = { ...owner, teamName: '', leaderSpecies: null };
            fetchSpy.mockResolvedValue(jsonResponse({ items: [{ owner: unsynced, tier: 1, updatedAt: '' }], nextCursor: null, hasMore: false }));
            const page = await service.directory();
            expect(page.entries[0]).toMatchObject({ teamName: owner.alias, leaderSpecies: owner.aliasAvatar, owner: unsynced });
            expect(page.entries.filter(entry => entry.kind === 'model').every(entry => entry.owner === undefined)).toBe(true);
        });

        it('does not repeat the model homes on later pages', async () => {
            fetchSpy.mockResolvedValue(jsonResponse({ items: [], nextCursor: null, hasMore: false }));
            const page = await service.directory('c2');
            expect(page.entries).toHaveLength(0);
            expect(page.source).toBe('server');
            expect(fetchSpy.mock.calls[0][0]).toContain('cursor=c2');
        });

        it('browses as a guest, with no Authorization header', async () => {
            fetchSpy.mockResolvedValue(jsonResponse({ items: [], nextCursor: null, hasMore: false }));
            await service.directory();
            const init = fetchSpy.mock.calls[0][1] as RequestInit;
            expect((init.headers as Record<string, string>)['Authorization']).toBeUndefined();
        });

        it('keeps the public directory public-only even when signed in', async () => {
            auth.token = 'abc';
            fetchSpy.mockResolvedValue(jsonResponse({ items: [], nextCursor: null, hasMore: false }));
            await service.directory();
            const init = fetchSpy.mock.calls[0][1] as RequestInit;
            expect((init.headers as Record<string, string>)['Authorization']).toBeUndefined();
        });
    });

    describe('fetching one home', () => {
        it('returns null on 404 rather than throwing (never 403, doc 22 §6.2)', async () => {
            fetchSpy.mockResolvedValue(jsonResponse({}, false, 404));
            expect(await service.fetchHome('u1')).toBeNull();
        });

        it('returns null offline', async () => {
            fetchSpy.mockImplementation(offlineFetch);
            expect(await service.fetchHome('u1')).toBeNull();
        });

        it('sanitises what the server sends', async () => {
            fetchSpy.mockResolvedValue(
                jsonResponse({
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
                }),
            );

            const result = await service.fetchVisitHome('42');
            expect(result!.owner).toEqual(owner);
            expect(Object.isFrozen(result!.owner)).toBe(true);
            const home = result!.snapshot;
            expect(home!.teamName).toBe('Server Team');
            expect(home!.rooms[0].placed.map(p => p.furnitureId)).toEqual(['chest']);
        });

        it('fetches friends-only homes with a bearer and keeps 404 unavailable', async () => {
            auth.token = 'friend-token';
            fetchSpy.mockResolvedValue(jsonResponse({}, false, 404));
            expect(await service.fetchVisitHome(String(owner.userId))).toBeNull();
            expect(fetchSpy.mock.calls[0][0]).toContain('/pmd/homes/42');
            expect(fetchSpy.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer friend-token' });
        });

        it('does not send an old token after account replacement during token lookup', async () => {
            vi.spyOn(auth, 'getValidAccessToken').mockImplementation(async () => {
                auth.accountVersion++;
                return 'old-token';
            });
            expect(await service.fetchVisitHome('42')).toBeNull();
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('rejects a result after account replacement during the response', async () => {
            fetchSpy.mockImplementation(async () => {
                auth.accountVersion++;
                return jsonResponse({ owner, layout: MODEL_HOMES[0].snapshot });
            });
            expect(await service.fetchVisitHome('42')).toBeNull();
        });

        it('allows guests to visit public homes without credentials', async () => {
            fetchSpy.mockResolvedValue(jsonResponse({ owner, layout: MODEL_HOMES[0].snapshot }));
            expect((await service.fetchVisitHome('42'))!.owner).toEqual(owner);
            expect(fetchSpy.mock.calls[0][1].headers).toEqual({});
        });

        it('rejects an invalid or mismatched owner instead of trusting layout metadata', async () => {
            for (const invalid of [{ ...owner, userId: '42' }, { ...owner, userId: 43 }, undefined]) {
                fetchSpy.mockResolvedValue(jsonResponse({ owner: invalid, layout: MODEL_HOMES[0].snapshot }));
                expect(await service.fetchVisitHome('42')).toBeNull();
            }
        });

        it('rejects a late body from the previous account', async () => {
            fetchSpy.mockResolvedValue({ ok: true, json: async () => {
                auth.accountVersion++;
                return { owner, layout: MODEL_HOMES[0].snapshot };
            } } as Response);
            expect(await service.fetchVisitHome('42')).toBeNull();
        });

        it('url-encodes the id', async () => {
            fetchSpy.mockResolvedValue(jsonResponse({}, false, 404));
            await service.fetchHome('a/../b');
            expect(fetchSpy.mock.calls[0][0]).toContain('a%2F..%2Fb');
        });
    });

    describe('building my house', () => {
        it('includes the yard and the residents', async () => {
            const snapshot = (await service.buildMine())!;
            expect(snapshot.rooms.map(r => r.id)).toEqual(['main', 'yard']);
            expect(snapshot.residents).toEqual([{ species: 'Bidoof', shiny: false }]);
            expect(snapshot.teamName).toBe('Team Test');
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
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('round-trips unchanged through the canonical PUT, visit and directory when public', async () => {
            save.home = campsite();
            auth.token = 'owner-token';
            fetchSpy.mockResolvedValue(jsonResponse({}));
            expect(await service.publishNow()).toBe(true);
            const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
            expect(url).toContain('/pmd/homes/mine');
            expect(init.method).toBe('PUT');
            const body = JSON.parse(init.body as string);
            const stored = PutHomeRequestSchema.parse(structuredClone(body));
            expect(stored).toEqual(body);

            // api-time serves back what it stored (api-time #347).
            fetchSpy.mockResolvedValue(jsonResponse({ owner, layout: stored, updatedAt: stored.updatedAt }));
            const visit = (await service.fetchVisitHome(String(owner.userId)))!;
            expect(visit.owner).toEqual(owner);
            expect(visit.snapshot).toMatchObject({ tier: 0, terrain: 'cavestop', house: 'tent_charmander' });
            expect(JSON.parse(JSON.stringify(visit.snapshot))).toEqual(body);

            fetchSpy.mockResolvedValue(jsonResponse(HomeDirectoryPageSchema.parse({
                items: [{ owner, tier: 0, updatedAt: stored.updatedAt }], nextCursor: null, hasMore: false,
            })));
            const page = await service.directory();
            expect(page.source).toBe('server');
            expect(page.entries.find(entry => entry.owner?.userId === owner.userId)?.tier).toBe(0);
        });

        it('never uploads a private campsite', async () => {
            save.home = campsite({ visibility: 'private' });
            auth.token = 'owner-token';
            expect(await service.publishNow()).toBe(false);
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('keeps a tier-1 home\'s rooms exactly as before, under the hero\'s house', async () => {
            save.home = { ...save.home, terrain: 'cavestop' };
            const snapshot = (await service.buildMine())!;
            expect(snapshot.rooms.map(room => [room.id, room.w, room.h])).toEqual([['main', 8, 6], ['yard', 5, 5]]);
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
            save.home = { ...save.home, terrain: 'snow' };
            auth.token = 'owner-token';
            fetchSpy.mockResolvedValue(jsonResponse({}));
            expect(await service.publishNow()).toBe(true);
            const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
            expect(body.house).toBe('h1s13');
            const stored = PutHomeRequestSchema.parse(structuredClone(body));
            expect(stored).toEqual(body);

            fetchSpy.mockResolvedValue(jsonResponse({ owner, layout: stored, updatedAt: stored.updatedAt }));
            const visit = (await service.fetchVisitHome(String(owner.userId)))!;
            expect(visit.snapshot).toMatchObject({ tier: 1, terrain: 'snow', house: 'h1s13' });
            expect(sanitizeHomeSnapshot(JSON.parse(JSON.stringify(visit.snapshot)))!.house).toBe('h1s13');
            // Building and publishing are reads: nothing about the pick was rewritten.
            expect(save.home['house']).toBeUndefined();
        });
    });

    describe('publishing', () => {
        it('does nothing at all when signed out', async () => {
            expect(await service.publishNow()).toBe(false);
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('never uploads a private home (doc 22 §6.2)', async () => {
            auth.token = 'abc';
            save.home = { ...save.home, visibility: 'private' };
            expect(await service.publishNow()).toBe(false);
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('PUTs the direct canonical layout with visibility', async () => {
            auth.token = 'abc';
            fetchSpy.mockResolvedValue(jsonResponse({}));

            expect(await service.publishNow()).toBe(true);
            const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
            expect(url).toContain('/pmd/homes/mine');
            expect(init.method).toBe('PUT');
            const body = JSON.parse(init.body as string);
            expect(body.visibility).toBe('public');
            expect(body.rooms[0].placed[0].furnitureId).toBe('chest');
        });

        it('returns false offline instead of throwing', async () => {
            auth.token = 'abc';
            fetchSpy.mockImplementation(offlineFetch);
            expect(await service.publishNow()).toBe(false);
        });

        it('coalesces a burst of markDirty into one PUT (doc 22 §6.2)', async () => {
            vi.useFakeTimers();
            try {
                auth.token = 'abc';
                fetchSpy.mockResolvedValue(jsonResponse({}));

                for (let i = 0; i < 20; i++) service.markDirty();
                await vi.runOnlyPendingTimersAsync();

                const puts = fetchSpy.mock.calls.filter(
                    call => (call[1] as RequestInit).method === 'PUT',
                );
                expect(puts).toHaveLength(1);
            } finally {
                vi.useRealTimers();
            }
        });

        it('does not publish a layout under a replaced account token', async () => {
            auth.token = 'old-token';
            vi.spyOn(service, 'buildMine').mockImplementation(async () => {
                auth.accountVersion++;
                return MODEL_HOMES[0].snapshot;
            });
            expect(await service.publishNow()).toBe(false);
            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('going private saves locally and asks the server to forget', async () => {
            auth.token = 'abc';
            fetchSpy.mockResolvedValue(jsonResponse({}));

            await service.setVisibility('private');

            expect(await service.visibility()).toBe('private');
            const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
            expect(url).toContain('/pmd/homes/mine');
            expect(init.method).toBe('DELETE');
        });

        it('going private works offline too — the local save is the truth', async () => {
            auth.token = 'abc';
            fetchSpy.mockImplementation(offlineFetch);
            await service.setVisibility('private');
            expect(await service.visibility()).toBe('private');
        });
    });

    it('shows the Friends tab now that doc 19 §4\'s routes exist', () => {
        expect(service.friendsAvailable).toBe(true);
    });
});


function heldHomeResponse() {
    let resolve!: (value: Response) => void;
    const promise = new Promise<Response>(done => { resolve = done; });
    return { promise, resolve };
}

const SESSION_TOKENS = {
    accessToken: `x.${btoa(JSON.stringify({ exp: 4102444800 }))}.y`, refreshToken: 'fixture-refresh',
};
function realSessionHome(signedIn = true) {
    localStorage.clear();
    if (signedIn) localStorage.setItem('pmd-auth-tokens', JSON.stringify(SESSION_TOKENS));
    const currentUser = heldHomeResponse(), home = heldHomeResponse(), refresh = heldHomeResponse();
    const fetchSpy = vi.fn((input: string) => {
        if (input.endsWith('/auth/current-user')) return currentUser.promise;
        if (input.endsWith('/auth/refresh')) return refresh.promise;
        if (input.includes('/pmd/homes')) return home.promise;
        throw new Error(`Unexpected fixture request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchSpy);
    TestBed.configureTestingModule({ providers: [HomeService, PmdAuthService,
        { provide: SaveService, useValue: new FakeSave() },
        { provide: HomeResidentsService, useValue: new FakeResidents() },
        { provide: StoryStateService, useValue: new FakeStory() },
    ] });
    const service = TestBed.inject(HomeService), auth = TestBed.inject(PmdAuthService);
    const waitForHome = () => vi.waitFor(() => expect(fetchSpy.mock.calls.some(([url]) => url.includes('/pmd/homes'))).toBe(true));
    return { service, auth, currentUser, home, refresh, fetchSpy, waitForHome };
}

describe('HomeService actual authenticated-session retirement', () => {
    afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

    it('declines a held PUT success and leaves publication throttle unchanged after background401', async () => {
        const h = realSessionHome(); const version = h.auth.accountVersion;
        const before = Reflect.get(h.service, 'lastPublishAt');
        const publishing = h.service.publishNow(); await h.waitForHome();
        h.currentUser.resolve(jsonResponse({}, false, 401)); await h.auth.sessionReady;
        expect(h.auth.isSignedIn()).toBe(false);
        expect(h.auth.accountVersion).toBe(version);
        h.home.resolve(jsonResponse({}));
        expect(await publishing).toBe(false);
        expect(Reflect.get(h.service, 'lastPublishAt')).toBe(before);
    });

    it('declines a held DELETE success after actual background session loss', async () => {
        const h = realSessionHome(); const removing = h.service.goPrivate(); await h.waitForHome();
        h.currentUser.resolve(jsonResponse({}, false, 401)); await h.auth.sessionReady;
        expect(h.auth.isSignedIn()).toBe(false);
        h.home.resolve(jsonResponse({}));
        expect(await removing).toBe(false);
    });

    it.each(['response', 'json'] as const)('drops a friends-home result held at %s after actual background401', async boundary => {
        const h = realSessionHome(); const visiting = h.service.fetchVisitHome('42'); await h.waitForHome();
        const body = { owner, layout: { ...MODEL_HOMES[0].snapshot, visibility: 'friends' } };
        let release!: (value: typeof body) => void;
        const json = vi.fn(() => new Promise<typeof body>(done => { release = done; }));
        if (boundary === 'json') {
            h.home.resolve({ ok: true, status: 200, json } as unknown as Response);
            await vi.waitFor(() => expect(json).toHaveBeenCalledOnce());
        }
        h.currentUser.resolve(jsonResponse({}, false, 401)); await h.auth.sessionReady;
        expect(h.auth.isSignedIn()).toBe(false);
        if (boundary === 'json') release(body);
        else h.home.resolve(jsonResponse(body));
        expect(await visiting).toBeNull();
    });

    it('retains same-account validation and a successful ordinary token refresh', async () => {
        const h = realSessionHome(); const version = h.auth.accountVersion;
        h.currentUser.resolve(jsonResponse({ id: 7, email: 'fixture@example.com' })); await h.auth.sessionReady;
        const publishing = h.service.publishNow(); await h.waitForHome();
        const clock = vi.spyOn(Date, 'now').mockReturnValue((4102444800 - 10) * 1000);
        try {
            const renewed = { ...SESSION_TOKENS, accessToken: `x.${btoa(JSON.stringify({ exp: 4202444800 }))}.y` };
            h.refresh.resolve(jsonResponse(renewed));
            expect(await h.auth.getValidAccessToken()).toBe(renewed.accessToken);
            expect(h.auth.accountVersion).toBe(version); expect(h.auth.isSignedIn()).toBe(true);
            h.home.resolve(jsonResponse({})); expect(await publishing).toBe(true);
        } finally { clock.mockRestore(); }
    });

    it('accepts stable anonymous public visits', async () => {
        const h = realSessionHome(false); const visiting = h.service.fetchVisitHome('42'); await h.waitForHome();
        h.home.resolve(jsonResponse({ owner, layout: MODEL_HOMES[0].snapshot }));
        expect((await visiting)?.owner).toEqual(owner);
        expect(h.auth.isSignedIn()).toBe(false);
    });

    it('keeps the public directory independent of authenticated session loss', async () => {
        const h = realSessionHome(); const directory = h.service.directory(); await h.waitForHome();
        h.currentUser.resolve(jsonResponse({}, false, 401)); await h.auth.sessionReady;
        h.home.resolve(jsonResponse({ items: [{ owner, tier: 1, updatedAt: '2026-10-14T00:00:00Z' }], nextCursor: null, hasMore: false }));
        const result = await directory;
        expect(result.source).toBe('server'); expect(result.entries.some(entry => entry.owner?.userId === 42)).toBe(true);
    });
});
