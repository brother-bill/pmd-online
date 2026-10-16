import {
    ACQUISITION_CATALOG_VERSION,
    acquisitionSpecies,
    isAcquisitionPoolMember,
    type AcquisitionRunGrant,
    type AcquisitionSlotGrant,
} from '@singularity/pmd-contracts';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DungeonScene } from './dungeon.scene';
import { RegistryService, REGISTRY_ATTESTATION_PUBLIC_KEY } from '../../services/registry/registry.service';
import { SaveService } from '../../services/save/save.service';
import { DatabaseService } from '../../services/database/database.service';
import { PmdAuthService } from '../../services/auth/pmd-auth.service';
import { FakeCollection } from '../../services/database/database.testing';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from '../../services/registry/device-key.store';
import type { PmdProfile, PmdRosterEntry, PmdTownRecords } from '../../services/database/database.service';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { CapRunKind } from '../../../shared/lib/dungeon/progression';
import { enNode } from '../../../../testing/en-pack';

/**
 * The recruit slot's call site (doc 28 §3.1.9, ticket 7): `offerWildRecruit`
 * and the run grant asked on a fresh entry, driven through the prototype over
 * a stand-in, as `boss-recruit-roll-wiring.spec.ts` does. Behind the stand-in
 * are the REAL `RegistryService` and `SaveService` over an in-memory save,
 * and a fake api-time that speaks the protocol's three routes, so what the
 * roster ends up holding is what the client and the server actually agreed.
 *
 * Solo only: a party run asks nothing, and its recruits stay local.
 */

const DUNGEON = 'tiny-woods';
const SPECIES = 'Whismur';
const HOUR = 60 * 60 * 1000;
const HERO = 'hero';

interface Call {
    path: string;
    body: Record<string, unknown>;
}

const reply = (status: number, value: unknown) =>
    ({
        ok: status < 400,
        status,
        json: async () => value,
        headers: { get: () => null },
    }) as unknown as Response;

function fakeServer() {
    const calls: Call[] = [];
    const state = {
        online: true,
        runRefusal: null as string | null,
        slotRefusal: null as string | null,
        redeemRefusal: null as string | null,
        /** Slot answers never arrive (the offer's wait runs out). */
        slotHangs: false,
        shiny: false,
        gender: 'F' as 'M' | 'F' | null,
    };
    const grants = new Map<string, AcquisitionSlotGrant>();
    const now = () => new Date().toISOString();

    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
        if (!state.online) throw new TypeError('Failed to fetch');
        const path = String(url).replace(/^.*?\/pmd\//, '/pmd/');
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        calls.push({ path, body });

        if (path === '/pmd/registry/acquisition/runs') {
            if (state.runRefusal) return reply(409, { statusCode: 409, message: state.runRefusal });
            const run: AcquisitionRunGrant = {
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                runKey: crypto.randomUUID(),
                dungeonId: String(body['dungeonId']),
                floors: 5,
                grantedAt: now(),
                slotsUntil: new Date(Date.now() + 12 * HOUR).toISOString(),
            };
            return reply(201, run);
        }
        const slot = /^\/pmd\/registry\/acquisition\/runs\/([^/]+)\/slots$/.exec(path);
        if (slot) {
            if (state.slotHangs) return new Promise<Response>(() => undefined);
            if (state.slotRefusal) return reply(409, { statusCode: 409, message: state.slotRefusal });
            const grant: AcquisitionSlotGrant = {
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                runKey: decodeURIComponent(slot[1]),
                slotKey: crypto.randomUUID(),
                acquisitionKey: crypto.randomUUID(),
                species: String(body['species']),
                dexNo: acquisitionSpecies(String(body['species']))!.dexNo,
                shiny: state.shiny,
                gender: state.gender,
                floor: Number(body['floor']),
                grantedAt: now(),
                redeemBy: new Date(Date.now() + 48 * HOUR).toISOString(),
            };
            grants.set(grant.slotKey, grant);
            return reply(201, grant);
        }
        if (path === '/pmd/registry/acquisition/redeem') {
            if (state.redeemRefusal) return reply(410, { statusCode: 410, message: state.redeemRefusal });
            const grant = grants.get(String(body['slotKey']))!;
            return reply(201, {
                pokemon: {
                    id: grant.acquisitionKey,
                    holder: 'roster',
                    species: grant.species,
                    dexNo: grant.dexNo,
                    shiny: grant.shiny,
                    gender: grant.gender,
                    origin: 'recruit',
                    status: 'active',
                    mirror: null,
                    mirrorHash: null,
                    releasedAt: null,
                    createdAt: now(),
                },
                alreadyMinted: false,
            });
        }
        return reply(404, {});
    };
    vi.stubGlobal('fetch', vi.fn(fetchImpl));
    const on = (suffix: string) => calls.filter(c => c.path.endsWith(suffix));
    return {
        state,
        runCalls: () => on('/acquisition/runs'),
        slotCalls: () => on('/slots'),
        redeemCalls: () => on('/redeem'),
    };
}

function services() {
    const collections = {
        // The hero leads (slot 0), so a recruit takes a party slot behind it.
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>('id', [
            {
                id: HERO,
                species: 'Pikachu',
                dexNo: 25,
                level: 5,
                xp: 0,
                moves: [],
                heldItem: null,
                partySlot: 0,
                isBossRecruit: false,
                recruitedAt: '2026-10-01T00:00:00.000Z',
            } as PmdRosterEntry & Record<string, unknown>,
        ]),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            {
                id: 'main',
                teamName: 'Rescue Team',
                heroRosterId: HERO,
                money: 0,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: '2026-10-01T00:00:00.000Z',
            } as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    const user = signal<{ id: number } | null>({ id: 42 });
    const database = Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
        collections: async () => collections,
        listRunStates: async () => [],
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    });
    TestBed.configureTestingModule({
        providers: [
            { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: '' },
            { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
            { provide: DatabaseService, useValue: database },
            {
                provide: PmdAuthService,
                useValue: {
                    user,
                    accountVersion: 0,
                    getValidAccessToken: async () => (user() ? 'access-token' : null),
                },
            },
        ],
    });
    return {
        save: TestBed.inject(SaveService),
        registry: TestBed.inject(RegistryService),
        signOut: () => user.set(null),
    };
}

interface Recruit {
    species: string;
    level: number;
    moves: string[];
    position: { x: number; y: number };
    shiny?: boolean;
}

type Placement = 'party' | 'storage' | null;

interface SceneSeams {
    offerWildRecruit(recruit: Recruit): Promise<Placement>;
    openAcquisitionRun(): void;
    acquisitionRun: { runId: string; grant: AcquisitionRunGrant | null; missed?: unknown } | null;
}

function scene(opts: { kind?: CapRunKind; partyRun?: boolean; answer?: boolean; floor?: number } = {}) {
    const { save, registry, signOut } = services();
    const log: string[] = [];
    const prompts: ConfirmData[] = [];
    const reported: string[] = [];
    let runId = 'run-1';
    const stage = Object.assign(Object.create(DungeonScene.prototype) as object, {
        saveService: save,
        guildRegistry: registry,
        dungeonTurnStore: {
            addMessage: (key: string) => log.push(key),
            floorNumber: () => opts.floor ?? 1,
        },
        dialogService: {
            confirm: async (data: ConfirmData) => {
                prompts.push(data);
                return opts.answer ?? true;
            },
        },
        trans: { instant: (key: string) => key },
        run: {
            isActive: () => true,
            capRunKind: () => opts.kind ?? 'expedition',
            runInstanceId: () => runId,
            dungeon: () => ({ id: DUNGEON }),
            partyRun: () => opts.partyRun ?? false,
        },
        session: { isActive: () => opts.partyRun ?? false, peers: () => (opts.partyRun ? [{}] : []) },
        crashReports: { reportRejection: (where: string) => () => reported.push(where) },
        acquisitionRun: null,
        acquisitionRefusalsSaid: new Set<string>(),
    }) as unknown as SceneSeams;
    return {
        save,
        registry,
        signOut,
        log,
        prompts,
        reported,
        /** The run's fresh entry: asks for the run grant and waits for its answer. */
        async enter() {
            stage.openAcquisitionRun();
            const open = stage.acquisitionRun;
            if (open) await vi.waitFor(() => expect(open.grant ?? open.missed).toBeTruthy());
        },
        offer: (recruit: Partial<Recruit> = {}) =>
            stage.offerWildRecruit({
                species: SPECIES,
                level: 4,
                moves: ['pound'],
                position: { x: 3, y: 3 },
                ...recruit,
            }),
        nextRun: () => {
            runId = 'run-2';
        },
        /** The roster bar the hero: what the run recruited. */
        roster: async () => (await save.getRoster()).filter(entry => entry.id !== HERO),
        queue: async () => ((await save.getTownRecords()) as PmdTownRecords).pendingAcquisitions ?? [],
    };
}

describe('wild recruit — server-authored identity in a solo run (doc 28 §3.1.9)', () => {
    beforeAll(() => {
        // The fixtures stand on the generated catalog; fail loudly if it moves.
        expect(isAcquisitionPoolMember(DUNGEON, 1, SPECIES)).toBe(true);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it('online: the offer and the roster entry are the granted identity, redeemed and sealed', async () => {
        const server = fakeServer();
        server.state.gender = 'M';
        const s = scene();
        await s.enter();
        const addToRoster = vi.spyOn(s.save, 'addToRoster');

        expect(await s.offer()).toBe('party');

        expect(server.runCalls().map(c => c.body['dungeonId'])).toEqual([DUNGEON]);
        expect(server.slotCalls().map(c => c.body)).toEqual([
            { protocolVersion: 1, catalogVersion: ACQUISITION_CATALOG_VERSION, floor: 1, species: SPECIES },
        ]);
        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body-filed']);
        const [entry] = await s.roster();
        const [redeemed] = server.redeemCalls();
        expect(entry).toMatchObject({
            id: redeemed.body['acquisitionKey'],
            acquisitionKey: redeemed.body['acquisitionKey'],
            species: SPECIES,
            gender: 'M',
            origin: 'wild',
            registered: true,
        });
        expect(entry.shiny).not.toBe(true);
        // Written once, from the grant: no local roll of anything.
        expect(addToRoster).toHaveBeenCalledTimes(1);
        expect(addToRoster.mock.calls[0][2]).toMatchObject({ id: entry.id, gender: 'M' });
        expect(await s.queue()).toEqual([]);
    });

    it('a rare coat granted to a plain wild is shown with its sparkle line, and joins shiny', async () => {
        const server = fakeServer();
        server.state.shiny = true;
        const s = scene();
        await s.enter();

        await s.offer();

        expect(s.prompts[0]).toMatchObject({
            title: 'story.dungeon.recruit.title-shiny',
            body: 'story.dungeon.recruit.body-filed-sparkle',
        });
        expect((await s.roster())[0]).toMatchObject({ shiny: true, registered: true });
    });

    it('a slot refused at the day cap falls back to the local roll, unsealed, and says so once', async () => {
        const server = fakeServer();
        server.state.slotRefusal = 'acquisition.day-cap';
        const s = scene();
        await s.enter();
        // A local recruit's id is its species and Date.now(): two in one ms collide.
        let clock = Date.now();
        vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));

        await s.offer();
        await s.offer();

        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body', 'story.dungeon.recruit.body']);
        const roster = await s.roster();
        expect(roster).toHaveLength(2);
        for (const entry of roster) {
            expect(entry.acquisitionKey).toBeUndefined();
            expect(entry.registered).not.toBe(true);
            expect(entry.origin).toBe('wild');
        }
        expect(s.log.filter(line => line === 'story.register.acquisition.day-cap')).toHaveLength(1);
        expect(server.redeemCalls()).toEqual([]);
        expect(await s.queue()).toEqual([]);
    });

    it('a refused run grant leaves every recruit of the run local, and the first offer says why', async () => {
        const server = fakeServer();
        server.state.runRefusal = 'acquisition.run-day-cap';
        const s = scene();
        await s.enter();

        await s.offer();

        expect(server.slotCalls()).toEqual([]);
        expect(s.log).toContain('story.register.acquisition.run-day-cap');
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    it('offline plays exactly as before: no slot, a local offer, nothing queued, nothing said', async () => {
        const server = fakeServer();
        server.state.online = false;
        const s = scene();
        await s.enter();

        expect(await s.offer()).toBe('party');

        expect(server.slotCalls()).toEqual([]);
        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body']);
        const [entry] = await s.roster();
        expect(entry).toMatchObject({ species: SPECIES, origin: 'wild' });
        expect(entry.acquisitionKey).toBeUndefined();
        expect(entry.id).not.toMatch(/^[0-9a-f]{8}-/);
        expect(s.log).toEqual([]);
        expect(await s.queue()).toEqual([]);
    });

    it('signed out asks nothing at all', async () => {
        const server = fakeServer();
        const s = scene();
        s.signOut();
        await s.enter();

        await s.offer();

        expect(server.runCalls()).toEqual([]);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    it('a slot that does not answer inside the wait is a local offer, never swapped afterwards', async () => {
        const server = fakeServer();
        server.state.slotHangs = true;
        const s = scene();
        await s.enter();

        await s.offer();

        expect(server.slotCalls()).toHaveLength(1);
        expect(s.prompts.map(p => p.body)).toEqual(['story.dungeon.recruit.body']);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
        expect(await s.queue()).toEqual([]);
    });

    it('a wild shown shiny on the floor keeps its coat and is never asked about (C1)', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();

        await s.offer({ shiny: true });

        expect(server.slotCalls()).toEqual([]);
        expect(s.prompts[0]).toMatchObject({
            title: 'story.dungeon.recruit.title-shiny',
            body: 'story.dungeon.recruit.body-shiny',
        });
        const [entry] = await s.roster();
        expect(entry.shiny).toBe(true);
        expect(entry.acquisitionKey).toBeUndefined();
    });

    it('a declined grant writes nothing and queues nothing: the slot is left to expire', async () => {
        const server = fakeServer();
        const s = scene({ answer: false });
        await s.enter();

        expect(await s.offer()).toBeNull();

        expect(server.slotCalls()).toHaveLength(1);
        expect(server.redeemCalls()).toEqual([]);
        expect(await s.roster()).toEqual([]);
        expect(await s.queue()).toEqual([]);
        expect(s.log).toEqual(['dungeon.log.recruit.declined']);
    });

    it('a full roster is refused before any slot is spent', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();
        vi.spyOn(s.save, 'canAddToRoster').mockResolvedValue(false);

        expect(await s.offer()).toBeNull();

        expect(server.slotCalls()).toEqual([]);
        expect(s.prompts).toEqual([]);
        expect(s.log).toEqual(['story.register.cap.wild']);
    });

    it('a party run asks for no run and no slot; its recruits stay local', async () => {
        const server = fakeServer();
        const s = scene({ partyRun: true });
        await s.enter();

        expect(await s.offer()).toBe('party');

        expect(server.runCalls()).toEqual([]);
        expect(server.slotCalls()).toEqual([]);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    it.each(['raid', 'pit', 'dojo', 'tutorial'] as const)('a %s run asks for no run grant', async kind => {
        const server = fakeServer();
        const s = scene({ kind });
        await s.enter();

        expect(server.runCalls()).toEqual([]);
    });

    it('a run grant from an earlier run instance is never used', async () => {
        const server = fakeServer();
        const s = scene();
        await s.enter();
        s.nextRun();

        await s.offer();

        expect(server.slotCalls()).toEqual([]);
        expect((await s.roster())[0].acquisitionKey).toBeUndefined();
    });

    describe('an already-caught recruit is preserved when redemption fails', () => {
        it('refused: stays on the roster as the granted identity, unsealed', async () => {
            const server = fakeServer();
            server.state.gender = 'F';
            server.state.redeemRefusal = 'acquisition.grant-expired';
            const s = scene();
            await s.enter();

            expect(await s.offer()).toBe('party');

            const [entry] = await s.roster();
            const [redeemed] = server.redeemCalls();
            expect(entry).toMatchObject({
                id: redeemed.body['acquisitionKey'],
                species: SPECIES,
                gender: 'F',
            });
            expect(entry.registered).not.toBe(true);
            expect(await s.queue()).toEqual([]);
        });

        it('offline: stays on the roster with its redemption queued', async () => {
            const server = fakeServer();
            const s = scene();
            await s.enter();
            // The connection drops between the grant and the redemption.
            const acceptGrant = s.registry.acceptGrant.bind(s.registry);
            vi.spyOn(s.registry, 'acceptGrant').mockImplementation(async (grant, recruit) => {
                server.state.online = false;
                return acceptGrant(grant, recruit);
            });

            expect(await s.offer()).toBe('party');

            const [entry] = await s.roster();
            expect(entry.registered).not.toBe(true);
            expect((await s.queue()).map(q => q.body.acquisitionKey)).toEqual([entry.id]);
        });

        it('the call throws after the roster write: the written entry still joins', async () => {
            fakeServer();
            const s = scene();
            await s.enter();
            vi.spyOn(s.registry, 'acceptGrant').mockImplementation(async grant => {
                await s.save.addToRoster(grant.species, 4, {
                    id: grant.acquisitionKey,
                    acquisitionKey: grant.acquisitionKey,
                    shiny: grant.shiny,
                    gender: grant.gender,
                    origin: 'wild',
                });
                throw new Error('redeem blew up');
            });

            expect(await s.offer()).toBe('party');

            const roster = await s.roster();
            expect(roster).toHaveLength(1);
            expect(roster[0].acquisitionKey).toBe(roster[0].id);
            expect(s.reported).toEqual(['dungeon/recruit-redeem']);
        });
    });

    it('every offer key has an English row with the name and level in its body', () => {
        for (const key of [
            'title',
            'title-shiny',
            'body',
            'body-shiny',
            'body-filed',
            'body-filed-sparkle',
            'accept',
            'decline',
        ]) {
            const line = enNode(`story.dungeon.recruit.${key}`);
            expect(typeof line).toBe('string');
            if (key.startsWith('body')) {
                expect(String(line)).toContain('{{name}}');
                expect(String(line)).toContain('{{level}}');
            }
        }
    });
});
