import {
    ACQUISITION_CATALOG_VERSION,
    acquisitionSpecies,
    isAcquisitionPoolMember,
    type AcquisitionRunGrant,
    type AcquisitionSlotGrant,
    type RegisteredPokemon,
    type RunNumber,
} from '@singularity/pmd-contracts';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { RegistryService, REGISTRY_ATTESTATION_PUBLIC_KEY, type AcquisitionAnswer } from './registry.service';
import { SaveService } from '../save/save.service';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { DatabaseService } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { ServerClock } from '../clock/server-clock.service';
import { provideGameClock } from '../clock/game-clock';
import { FakeCollection } from '../database/database.testing';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from './device-key.store';
import type { PmdProfile, PmdRosterEntry, PmdTownRecords } from '../database/database.service';
import type { QueuedAcquisition } from '../../../shared/lib/registry/registry-types';
import { SAVE_SLOT_POINTER_KEY } from '../save-slots/save-slot-pointer';
import { AcquisitionCatalogMismatchService } from './acquisition-catalog-mismatch';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { BALANCE } from '../../../shared/config/balance.config';
import { PIT_ID } from '../../../shared/config/pit-config';
import { isSpotSeed } from '../../../shared/lib/sprites/spot-seed';

/**
 * The wild-recruit acquisition client (doc 28 §3.1, ticket 6). The server is
 * a fake with the real protocol's two load-bearing properties: grants and
 * runs are deduplicated by the Idempotency-Key they were asked under, and a
 * redemption is idempotent by slot — a replay answers with the row it
 * already minted. No route of the real api-time is reached: it answers each
 * request the route definitions send, behind HttpClient
 * (`answerPmdApiAsSent`).
 */

const DUNGEON = 'tiny-woods';
const SPECIES = 'Whismur';
const HOUR = 60 * 60 * 1000;

interface Call {
    path: string;
    idempotencyKey: string | null;
    body: Record<string, unknown>;
}

const reply = (status: number, value: unknown): PmdApiReply => ({ status, body: value });

/** The fake server of the case running now; `setup()` puts it behind HttpClient. */
let server: ((request: HttpRequest<unknown>) => Promise<PmdApiReply>) | null = null;

function fakeServer() {
    const calls: Call[] = [];
    const runsByKey = new Map<string, AcquisitionRunGrant>();
    const grants = new Map<string, AcquisitionSlotGrant>();
    const rows = new Map<string, RegisteredPokemon>();
    const state = {
        online: true,
        /** Process the next redemption, then lose its response on the way back. */
        loseNextRedeemResponse: false,
        /** Answer every redemption with this refusal code instead. */
        redeemRefusal: null as string | null,
        /** Answer runs with this refusal code instead. */
        runRefusal: null as string | null,
        /** Extra fields on a run refusal's body (the server's `catalogVersion`, #7062). */
        runRefusalBody: {} as Record<string, unknown>,
        /** Answer slots with this refusal body instead. */
        slotRefusal: null as Record<string, unknown> | null,
        /** Rewrite each slot grant before it is sent. */
        rewriteGrant: (g: AcquisitionSlotGrant): AcquisitionSlotGrant => g,
        /** Rewrite each redemption receipt before it is sent. */
        rewriteRow: (r: RegisteredPokemon): RegisteredPokemon => r,
        /** Hold slot answers this long. */
        slotDelayMs: 0,
        /** Hold run numbers this long. */
        numberDelayMs: 0,
        /** Answer run numbers with this status and refusal code instead. */
        numberRefusal: null as { status: number; code: string } | null,
        /** Rewrite each run number before it is sent. */
        rewriteNumber: (n: RunNumber): unknown => n,
        shiny: false,
        gender: 'F' as 'M' | 'F' | null,
    };
    const now = () => new Date().toISOString();

    const handle = async (request: HttpRequest<unknown>): Promise<PmdApiReply> => {
        if (!state.online) return 'offline';
        const path = request.url.replace(/^.*?\/pmd\//, '/pmd/');
        const idempotencyKey = request.headers.get('Idempotency-Key');
        const body = (request.body ?? {}) as Record<string, unknown>;
        calls.push({ path, idempotencyKey, body });

        if (path === '/pmd/registry/acquisition/runs') {
            if (state.runRefusal) return reply(400, { statusCode: 400, message: state.runRefusal, ...state.runRefusalBody });
            const existing = idempotencyKey ? runsByKey.get(idempotencyKey) : undefined;
            const run: AcquisitionRunGrant = existing ?? {
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                runKey: crypto.randomUUID(),
                dungeonId: String(body['dungeonId']),
                floors: 5,
                grantedAt: now(),
                slotsUntil: new Date(Date.now() + 12 * HOUR).toISOString(),
            };
            if (idempotencyKey) runsByKey.set(idempotencyKey, run);
            return reply(201, run);
        }
        if (path === '/pmd/registry/acquisition/numbers') {
            if (state.numberDelayMs > 0) await new Promise(r => setTimeout(r, state.numberDelayMs));
            if (state.numberRefusal) return reply(state.numberRefusal.status, { statusCode: state.numberRefusal.status, message: state.numberRefusal.code });
            return reply(201, state.rewriteNumber({
                protocolVersion: 1,
                numberKey: crypto.randomUUID(),
                dungeonId: String(body['dungeonId']),
                coatNumber: 987654321,
                issuedAt: now(),
            }));
        }
        const slot = /^\/pmd\/registry\/acquisition\/runs\/([^/]+)\/slots$/.exec(path);
        if (slot) {
            if (state.slotRefusal) return reply(400, { statusCode: 400, ...state.slotRefusal });
            if (state.slotDelayMs > 0) await new Promise(r => setTimeout(r, state.slotDelayMs));
            const grant = state.rewriteGrant({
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
            });
            grants.set(grant.slotKey, grant);
            return reply(201, grant);
        }
        if (path === '/pmd/registry/acquisition/redeem') {
            if (state.redeemRefusal) return reply(400, { statusCode: 400, message: state.redeemRefusal });
            const grant = grants.get(String(body['slotKey']));
            if (!grant || grant.acquisitionKey !== body['acquisitionKey']) {
                return reply(404, { statusCode: 404, message: 'acquisition.grant-unknown' });
            }
            const existing = rows.get(grant.slotKey);
            const row: RegisteredPokemon = existing ?? {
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
            };
            rows.set(grant.slotKey, row);
            if (state.loseNextRedeemResponse) {
                state.loseNextRedeemResponse = false;
                return 'offline';
            }
            return reply(201, { pokemon: state.rewriteRow(row), alreadyMinted: !!existing });
        }
        return reply(404, {});
    };
    server = handle;
    return {
        calls,
        rows,
        state,
        acquisitionCalls: () => calls.filter(c => c.path.startsWith('/pmd/registry/acquisition')),
        redeemCalls: () => calls.filter(c => c.path === '/pmd/registry/acquisition/redeem'),
    };
}

function setup(roster: PmdRosterEntry[] = [], opts: { signedIn?: boolean } = {}) {
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            {
                id: 'main',
                teamName: 'Rescue Team',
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
    const user = signal<{ id: number } | null>(opts.signedIn === false ? null : { id: 42 });
    const database = Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
        collections: async () => collections,
        listRunStates: async () => [],
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    });
    const catalogMismatch = { noticed: vi.fn(async (_server: string | null) => undefined) };
    const auth = {
        user,
        accountVersion: 0,
        isSignedIn: () => user() !== null,
        renewSession: async () => false,
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: '' },
            provideGameClock(),
            { provide: DEVICE_KEY_BACKEND, useValue: new MemoryDeviceKeyBackend() },
            { provide: DatabaseService, useValue: database },
            { provide: PmdAuthService, useValue: auth },
            { provide: AcquisitionCatalogMismatchService, useValue: catalogMismatch },
            answerPmdApiAsSent(request => (server ? server(request) : reply(404, {}))),
        ],
    });
    const save = TestBed.inject(SaveService);
    return {
        registry: TestBed.inject(RegistryService),
        catalogMismatch,
        save,
        clock: TestBed.inject(ServerClock),
        signOut: () => user.set(null),
        queue: async (): Promise<QueuedAcquisition[]> =>
            ((await save.getTownRecords()) as PmdTownRecords).pendingAcquisitions ?? [],
        entry: async (id: string) => (await save.getRoster()).find(r => r.id === id),
    };
}

/** A granted slot through the real client: run, then slot. */
async function grantedSlot(
    registry: RegistryService,
    floor = 1,
    ask: { dungeonId: string; species: string } = { dungeonId: DUNGEON, species: SPECIES },
): Promise<AcquisitionSlotGrant> {
    const run = await registry.requestRunGrant({ dungeonId: ask.dungeonId, requestKey: crypto.randomUUID() });
    if (!run.ok) throw new Error(`no run: ${run.reason}`);
    const slot = await registry.requestSlot({
        run: run.grant,
        floor,
        species: ask.species,
        requestKey: crypto.randomUUID(),
    });
    if (!slot.ok) throw new Error(`no slot: ${slot.reason}`);
    return slot.grant;
}

describe('RegistryService — wild-recruit acquisition (doc 28 §3.1)', () => {
    beforeAll(() => {
        // The fixtures stand on the generated catalog; fail loudly if it moves.
        expect(isAcquisitionPoolMember(DUNGEON, 1, SPECIES)).toBe(true);
    });

    afterEach(() => {
        server = null;
        TestBed.resetTestingModule();
    });

    describe('run numbers (§3.1.4)', () => {
        const ask = { dungeonId: DUNGEON, layoutSeed: 4242 };

        it('names the dungeon and the floors\' seed, unsigned, and answers with the number', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const number = await registry.requestRunNumber({ dungeonId: DUNGEON, layoutSeed: -1 });
            expect(number).toMatchObject({ dungeonId: DUNGEON, coatNumber: 987654321 });
            expect(server.calls).toEqual([{
                path: '/pmd/registry/acquisition/numbers',
                idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
                body: { protocolVersion: 1, dungeonId: DUNGEON, layoutSeed: 0xffffffff },
            }]);
            // The Pit is no dungeon of the catalog, and has one all the same
            expect(await registry.requestRunNumber({ dungeonId: PIT_ID, layoutSeed: 7 })).toMatchObject({ dungeonId: PIT_ID });
        });

        it('asks nothing when signed out, or for a dungeon the register takes no recruits from', async () => {
            const server = fakeServer();
            const { registry, signOut } = setup();
            expect(await registry.requestRunNumber({ dungeonId: 'secret-room', layoutSeed: 1 })).toBe('refused');
            signOut();
            expect(await registry.requestRunNumber(ask)).toBe('signed-out');
            expect(server.calls).toEqual([]);
        });

        it('is told apart: no answer when offline, and refused for an answer that is no number of this run, with no sync failure', async () => {
            const server = fakeServer();
            const { registry } = setup();
            for (const rewrite of [
                (n: RunNumber) => ({ ...n, coatNumber: 0 }),
                (n: RunNumber) => ({ ...n, numberKey: 'number-1' }),
                (n: RunNumber) => ({ ...n, dungeonId: 'mt-steel' }),
            ]) {
                server.state.rewriteNumber = rewrite;
                expect(await registry.requestRunNumber(ask)).toBe('refused');
            }
            server.state.online = false;
            expect(await registry.requestRunNumber(ask)).toBe('no-answer');
            expect(registry.failure()).toBeNull();
        });

        it.each([
            [409, 'acquisition.run-day-cap', 'day-cap'],
            [400, 'acquisition.protocol-unsupported', 'refused'],
            [422, 'idempotency-mismatch', 'refused'],
            [429, 'slow-down', 'busy'],
            [503, 'down', 'no-answer'],
        ])('a %i %s is said to be %s', async (status, code, why) => {
            const server = fakeServer();
            server.state.numberRefusal = { status, code };
            const { registry } = setup();
            expect(await registry.requestRunNumber(ask)).toBe(why);
        });

        it('waits no longer than it is told, and drops the late answer', async () => {
            const server = fakeServer();
            server.state.numberDelayMs = 50;
            const { registry } = setup();
            expect(await registry.requestRunNumber(ask, 5)).toBe('no-answer');
            expect(await registry.requestRunNumber(ask, 5_000)).toHaveProperty('numberKey');
        });

        it('on the way it names the first floor it is for, and takes the number of a server that does not know the field', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const late = { ...ask, fromFloor: 5 };
            // This one answers without it
            expect(await registry.requestLateRunNumber(late)).toMatchObject({ coatNumber: 987654321 });
            expect(server.calls[0].body).toEqual({ protocolVersion: 1, dungeonId: DUNGEON, layoutSeed: 4242, fromFloor: 5 });
            server.state.rewriteNumber = n => ({ ...n, fromFloor: 5 });
            expect(await registry.requestLateRunNumber(late)).toMatchObject({ coatNumber: 987654321, fromFloor: 5 });
            // Each ask is one of its own
            expect(server.calls[1].idempotencyKey).not.toBe(server.calls[0].idempotencyKey);
            // A number for other floors is none of this ask's
            server.state.rewriteNumber = n => ({ ...n, fromFloor: 6 });
            expect(await registry.requestLateRunNumber(late)).toBe('refused');
            server.state.numberRefusal = { status: 409, code: 'acquisition.run-day-cap' };
            expect(await registry.requestLateRunNumber(late)).toBe('day-cap');
        });

        it('a run opened with a number names it', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const numberKey = crypto.randomUUID();
            await registry.requestRunGrant({ dungeonId: DUNGEON, numberKey, pitDay: '2027-01-04', pitRule: 1, requestKey: 'k' });
            expect(server.calls[0].body).toMatchObject({ dungeonId: DUNGEON, numberKey, pitDay: '2027-01-04', pitRule: 1 });
        });
    });

    describe('run grants', () => {
        it('sends the versions and the dungeon only, and a retry under the same key reopens the same run', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const requestKey = crypto.randomUUID();

            const first = await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey });
            const retry = await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey });

            expect(first.ok && retry.ok && first.grant.runKey === retry.grant.runKey).toBe(true);
            expect(server.calls.map(c => c.idempotencyKey)).toEqual([requestKey, requestKey]);
            expect(server.calls[0].body).toEqual({
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                dungeonId: DUNGEON,
            });
        });

        it('asks nothing for a dungeon outside the catalog, or when signed out', async () => {
            const server = fakeServer();
            const { registry, signOut } = setup();

            expect(await registry.requestRunGrant({ dungeonId: 'secret-room', requestKey: 'k' })).toEqual({
                ok: false,
                reason: 'ineligible',
                code: 'acquisition.dungeon-unknown',
            });
            signOut();
            expect(await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' })).toEqual({
                ok: false,
                reason: 'signed-out',
                code: null,
            });
            expect(server.calls).toEqual([]);
        });

        it('a refused run is an answer to the caller, not a Register sync failure', async () => {
            const server = fakeServer();
            server.state.runRefusal = 'acquisition.run-day-cap';
            const { registry } = setup();

            expect(await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' })).toEqual({
                ok: false,
                reason: 'refused',
                code: 'acquisition.run-day-cap',
            });
            expect(registry.failure()).toBeNull();
        });

        it('a catalog mismatch hands the server\'s catalog on (#7062), or null when the body names none', async () => {
            const server = fakeServer();
            server.state.runRefusal = 'acquisition.catalog-mismatch';
            server.state.runRefusalBody = { catalogVersion: 'c'.repeat(64) };
            const { registry, catalogMismatch } = setup();

            expect(await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k1' })).toEqual({
                ok: false,
                reason: 'refused',
                code: 'acquisition.catalog-mismatch',
            });
            expect(catalogMismatch.noticed).toHaveBeenCalledExactlyOnceWith('c'.repeat(64));

            // An api-time from before #7062 names no catalog; a malformed one is not repeated.
            for (const body of [{}, { catalogVersion: 'not-a-catalog' }]) {
                catalogMismatch.noticed.mockClear();
                server.state.runRefusalBody = body;
                await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: crypto.randomUUID() });
                expect(catalogMismatch.noticed).toHaveBeenCalledExactlyOnceWith(null);
            }

            // Any other refusal, or no answer at all, is not a mismatch.
            catalogMismatch.noticed.mockClear();
            server.state.runRefusal = 'acquisition.run-day-cap';
            await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: crypto.randomUUID() });
            server.state.online = false;
            await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: crypto.randomUUID() });
            expect(catalogMismatch.noticed).not.toHaveBeenCalled();
        });

        it('carries the bag the run took in, and the save slot it was entered from (#6247)', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const loadout = [{ itemId: 'oran_berry', qty: 6 }, { itemId: 'power_band', qty: 1 }];

            await registry.requestRunGrant({ dungeonId: DUNGEON, loadout, requestKey: 'k1' });
            expect(server.calls[0].body).toEqual({
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                dungeonId: DUNGEON,
                loadout,
            });

            // Slot 2: named, so api-time compares the loadout with that slot's save.
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2 }));
            try {
                await registry.requestRunGrant({ dungeonId: DUNGEON, loadout: [], requestKey: 'k2' });
            } finally {
                localStorage.removeItem(SAVE_SLOT_POINTER_KEY);
            }
            expect(server.calls[1].body).toMatchObject({ loadout: [], saveSlot: 2 });
        });

        it('a story descent, the Pit, a raid or a dojo bout asks a loadout-only run under its activity id (job 9023)', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const loadout = [{ itemId: 'oran_berry', qty: 6 }];

            // The Pit's id is in no catalog, and still asked: a loadout-only
            // run is never refused for its id.
            const pit = await registry.requestRunGrant({ dungeonId: 'the-pit', loadout, entryKind: 'pit', requestKey: 'k1' });
            expect(pit.ok).toBe(true);
            expect(server.calls[0].body).toEqual({
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                dungeonId: 'the-pit',
                loadout,
                entryKind: 'pit',
            });
            for (const entryKind of ['story', 'raid', 'dojo'] as const) {
                await registry.requestRunGrant({ dungeonId: DUNGEON, loadout, entryKind, requestKey: `k-${entryKind}` });
            }
            expect(server.calls.slice(1).map(call => call.body['entryKind'])).toEqual(['story', 'raid', 'dojo']);

            // An expedition names no kind: its request is the one it always was.
            await registry.requestRunGrant({ dungeonId: DUNGEON, loadout, entryKind: 'expedition', requestKey: 'k2' });
            expect('entryKind' in server.calls[4].body).toBe(false);
        });

        it('a retry of an unanswered grant is the same request, its loadout included', async () => {
            const server = fakeServer();
            server.state.online = false;
            const { registry } = setup();
            const ask = { dungeonId: DUNGEON, loadout: [{ itemId: 'oran_berry', qty: 6 }], requestKey: 'k' };

            expect((await registry.requestRunGrant(ask)).ok).toBe(false);
            server.state.online = true;
            expect((await registry.requestRunGrant(ask)).ok).toBe(true);

            expect(server.calls).toHaveLength(1);
            expect(server.calls[0]).toMatchObject({ idempotencyKey: 'k', body: { loadout: ask.loadout } });
        });

        it('offline is a missed run, never a throw', async () => {
            const server = fakeServer();
            server.state.online = false;
            const { registry } = setup();

            expect(await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' })).toEqual({
                ok: false,
                reason: 'offline',
                code: null,
            });
        });
    });

    describe('slot grants', () => {
        it('sends only the versions, the floor and the species', async () => {
            const server = fakeServer();
            const { registry } = setup();

            const grant = await grantedSlot(registry, 2);

            const slotCall = server.calls.find(c => c.path.endsWith('/slots'))!;
            expect(slotCall.body).toEqual({
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                floor: 2,
                species: SPECIES,
            });
            expect(grant).toMatchObject({ species: SPECIES, floor: 2 });
        });

        it('a slot refused for its catalog hands the server\'s catalog on too (#7062)', async () => {
            const server = fakeServer();
            const { registry, catalogMismatch } = setup();
            const run = await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' });
            if (!run.ok) throw new Error('no run');
            server.state.slotRefusal = {
                code: 'acquisition.catalog-mismatch',
                message: 'Catalog mismatch',
                catalogVersion: 'd'.repeat(64),
            };

            const slot = await registry.requestSlot({ run: run.grant, floor: 1, species: SPECIES, requestKey: 's' });
            expect(slot).toEqual({ ok: false, reason: 'refused', code: 'acquisition.catalog-mismatch' });
            expect(catalogMismatch.noticed).toHaveBeenCalledExactlyOnceWith('d'.repeat(64));
            expect(registry.failure()).toBeNull();
        });

        it('never asks about a species the floor pool cannot hold', async () => {
            const server = fakeServer();
            const { registry } = setup();
            const run = await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' });
            if (!run.ok) throw new Error('no run');

            const slot = await registry.requestSlot({
                run: run.grant,
                floor: 1,
                species: 'Mewtwo',
                requestKey: 's',
            });

            expect(slot).toEqual({ ok: false, reason: 'ineligible', code: 'acquisition.species-not-in-pool' });
            expect(server.calls.filter(c => c.path.endsWith('/slots'))).toEqual([]);
        });

        it('drops a grant that does not answer the question asked', async () => {
            const server = fakeServer();
            server.state.rewriteGrant = g => ({ ...g, species: 'Loudred' });
            const { registry } = setup();
            const run = await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' });
            if (!run.ok) throw new Error('no run');

            const slot = await registry.requestSlot({ run: run.grant, floor: 1, species: SPECIES, requestKey: 's' });

            expect(slot).toEqual({ ok: false, reason: 'invalid', code: null });
        });

        describe('the offer deadline (on a fake clock)', () => {
            beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
            afterEach(() => vi.useRealTimers());

            /** Ask for a slot with a 20ms deadline; `answer()` is undefined until the client has replied. */
            async function askWithDeadline(serverDelayMs: number) {
                const server = fakeServer();
                server.state.slotDelayMs = serverDelayMs;
                const { registry } = setup();
                const run = await registry.requestRunGrant({ dungeonId: DUNGEON, requestKey: 'k' });
                if (!run.ok) throw new Error('no run');
                let answered: AcquisitionAnswer<AcquisitionSlotGrant> | undefined;
                void registry
                    .requestSlot({ run: run.grant, floor: 1, species: SPECIES, requestKey: 's' }, 20)
                    .then(a => void (answered = a));
                return { server, answer: () => answered };
            }

            it('stops waiting at the offer deadline and drops a grant that lands after it', async () => {
                const { server, answer } = await askWithDeadline(200);

                await vi.advanceTimersByTimeAsync(19);
                expect(answer()).toBeUndefined();
                await vi.advanceTimersByTimeAsync(1);
                expect(answer()).toEqual({ ok: false, reason: 'timeout', code: null });

                // The server's grant lands later; the caller's answer stays the timeout.
                await vi.advanceTimersByTimeAsync(200);
                expect(server.calls.filter(c => c.path.endsWith('/slots'))).toHaveLength(1);
                expect(answer()).toEqual({ ok: false, reason: 'timeout', code: null });
            });

            it('takes a grant that lands inside the deadline', async () => {
                const { answer } = await askWithDeadline(10);

                await vi.advanceTimersByTimeAsync(10);
                expect(answer()).toMatchObject({ ok: true, grant: { species: SPECIES, floor: 1 } });
                // The deadline passing afterwards changes nothing.
                await vi.advanceTimersByTimeAsync(20);
                expect(answer()).toMatchObject({ ok: true });
            });
        });
    });

    describe('accepting a grant', () => {
        it('writes the roster entry FROM the grant, under its key, and seals it in place', async () => {
            const server = fakeServer();
            server.state.shiny = true;
            server.state.gender = 'M';
            const { registry, queue, entry } = setup();
            const grant = await grantedSlot(registry);

            const accepted = await registry.acceptGrant(grant, { level: 4, moves: ['pound'] });

            expect(accepted.seal).toBe('sealed');
            expect(await entry(grant.acquisitionKey)).toMatchObject({
                id: grant.acquisitionKey,
                acquisitionKey: grant.acquisitionKey,
                species: SPECIES,
                shiny: true,
                gender: 'M',
                origin: 'wild',
                moves: ['pound'],
                registered: true,
            });
            expect(await queue()).toEqual([]);
            // Keys only: the redemption never describes a Pokémon.
            expect(server.redeemCalls().map(c => c.body)).toEqual([
                { protocolVersion: 1, slotKey: grant.slotKey, acquisitionKey: grant.acquisitionKey },
            ]);
            expect(registry.syncStatus().pending).toBe(0);
        });

        it('writes a granted genderless recruit with no gender, never a local roll', async () => {
            fakeServer();
            const { registry, entry } = setup();
            const grant = { ...(await grantedSlot(registry)), gender: null };

            await registry.acceptGrant(grant, { level: 4 });

            expect((await entry(grant.acquisitionKey))?.gender).toBeUndefined();
        });

        describe("a Spinda's spots (doc 94 §7)", () => {
            /** Apple Woods holds Spinda on every floor; the fixtures stand on the generated catalog. */
            const SPINDA = { dungeonId: 'apple-woods', species: 'Spinda' };
            beforeAll(() => expect(isAcquisitionPoolMember(SPINDA.dungeonId, 1, SPINDA.species)).toBe(true));

            it('keeps the seed the wild Spinda was seen with, through the seal', async () => {
                fakeServer();
                const { registry, entry } = setup();
                const grant = await grantedSlot(registry, 1, SPINDA);

                const accepted = await registry.acceptGrant(grant, { level: 4, spotSeed: 0x2c05_809a });

                expect(accepted.seal).toBe('sealed');
                expect(accepted.entry).toMatchObject({ species: 'Spinda', spotSeed: 0x2c05_809a });
                expect((await entry(grant.acquisitionKey))?.spotSeed).toBe(0x2c05_809a);
            });

            it('rolls a seed of its own for a Spinda seen with stock spots', async () => {
                fakeServer();
                const { registry, entry } = setup();
                const grant = await grantedSlot(registry, 1, SPINDA);

                await registry.acceptGrant(grant, { level: 4 });

                expect(isSpotSeed((await entry(grant.acquisitionKey))?.spotSeed)).toBe(true);
            });

            it('writes no seed for another species', async () => {
                fakeServer();
                const { registry, entry } = setup();
                const grant = await grantedSlot(registry);

                await registry.acceptGrant(grant, { level: 4, spotSeed: 0x2c05_809a });

                expect((await entry(grant.acquisitionKey))?.spotSeed).toBeUndefined();
            });
        });

        it('writes a recruit over the level cap at MAX_LEVEL, and still seals it (Discord 2026-12-12)', async () => {
            fakeServer();
            const { registry, entry } = setup();
            const grant = await grantedSlot(registry);

            const accepted = await registry.acceptGrant(grant, { level: 105 });

            expect(accepted.seal).toBe('sealed');
            expect((await entry(grant.acquisitionKey))?.level).toBe(MAX_LEVEL);
        });

        describe('a recruit that was written before its grant came', () => {
            /** The recruit as a yes writes it, and the grant that lands after. */
            async function joinedFirst() {
                const server = fakeServer();
                server.state.shiny = true;
                server.state.gender = 'M';
                const all = setup();
                const local = await all.save.addToRoster(SPECIES, 4, { moves: ['pound'], origin: 'wild', gender: 'F' });
                const grant = await grantedSlot(all.registry);
                const roster = async () => (await all.save.getRoster()).filter(row => row.species === SPECIES);
                return { ...all, server, local, grant, roster };
            }

            it('takes the granted identity in place of the local one, and is sealed', async () => {
                const { registry, local, grant, roster, queue } = await joinedFirst();
                const accepted = await registry.acceptGrant(grant, { level: 4, replaces: local.id });
                expect(accepted.seal).toBe('sealed');
                const [entry, ...more] = await roster();
                expect(more).toEqual([]);
                expect(entry).toMatchObject({
                    id: grant.acquisitionKey, acquisitionKey: grant.acquisitionKey, shiny: true, gender: 'M', level: 4,
                    moves: ['pound'], origin: 'wild', partySlot: local.partySlot, recruitedAt: local.recruitedAt, registered: true,
                });
                expect(await queue()).toEqual([]);
            });

            it('a page that closed between the two writes is settled on the next sync, signed out as well', async () => {
                const { registry, save, local, grant, roster, queue } = await joinedFirst();
                const cut = vi.spyOn(save, 'takeGrantedIdentity').mockImplementationOnce(async () => {
                    await save.addToRoster(SPECIES, 4, { id: grant.acquisitionKey, acquisitionKey: grant.acquisitionKey, shiny: true, gender: 'M', origin: 'wild' });
                    return new Promise(() => undefined);
                });
                void registry.acceptGrant(grant, { level: 4, replaces: local.id });
                await vi.waitFor(async () => expect(await roster()).toHaveLength(2));
                cut.mockRestore();

                await registry.settleReplacedRecruits();
                expect((await roster()).map(row => row.id)).toEqual([grant.acquisitionKey]);
                await registry.settleReplacedRecruits();
                expect(await roster()).toHaveLength(1);
                await registry.syncPending();
                expect((await roster())[0]).toMatchObject({ id: grant.acquisitionKey, registered: true });
                expect(await queue()).toEqual([]);
            });

            it('a page that closed before either leaves the local one, unsealed', async () => {
                const { registry, save, local, grant, roster, queue, server } = await joinedFirst();
                vi.spyOn(save, 'takeGrantedIdentity').mockReturnValueOnce(new Promise(() => undefined));
                void registry.acceptGrant(grant, { level: 4, replaces: local.id });
                await vi.waitFor(async () => expect(await queue()).toHaveLength(1));
                await registry.syncPending();
                expect((await roster()).map(row => row.id)).toEqual([local.id]);
                expect(server.redeemCalls()).toEqual([]);
                expect(await queue()).toEqual([]);
            });

            it('one set free meanwhile is not written again', async () => {
                const { registry, save, local, grant, roster, queue } = await joinedFirst();
                await save.removeFromRoster([local.id]);
                await expect(registry.acceptGrant(grant, { level: 4, replaces: local.id })).rejects.toThrow();
                expect(await roster()).toEqual([]);
                expect(await queue()).toEqual([]);
            });
        });

        it('accepting the same grant twice writes and queues it once', async () => {
            const server = fakeServer();
            const { registry, queue, save } = setup();
            const grant = await grantedSlot(registry);
            server.state.online = false;

            await registry.acceptGrant(grant, { level: 4 });
            await registry.acceptGrant(grant, { level: 4 });

            expect(await queue()).toHaveLength(1);
            expect((await save.getRoster()).filter(r => r.id === grant.acquisitionKey)).toHaveLength(1);
        });
    });

    describe('the outbox', () => {
        it('replays a half-delivered redemption with the same keys under the same queue entry, and seals once', async () => {
            const server = fakeServer();
            const { registry, queue, entry } = setup();
            const grant = await grantedSlot(registry);
            server.state.loseNextRedeemResponse = true;

            const accepted = await registry.acceptGrant(grant, { level: 4 });

            // The server minted the row, but this client never heard it.
            expect(server.rows.size).toBe(1);
            expect(accepted.seal).toBe('pending');
            expect((await entry(grant.acquisitionKey))?.registered).toBeUndefined();
            const [queued] = await queue();
            expect(queued.body).toEqual(grant);

            await registry.syncPending();

            const redeems = server.redeemCalls();
            expect(redeems).toHaveLength(2);
            // The redemption is idempotent by its two keys, which are the
            // server's own: api-time declares no Idempotency-Key on it, so
            // none is sent. The queue entry's key stays local, and it is the
            // one entry the replay settles.
            expect(redeems.map(c => c.idempotencyKey)).toEqual([null, null]);
            expect(queued.idempotencyKey).toBeTruthy();
            expect(redeems[1].body).toEqual(redeems[0].body);
            expect(server.rows.size).toBe(1);
            expect((await entry(grant.acquisitionKey))?.registered).toBe(true);
            expect(await queue()).toEqual([]);
        });

        it('a receipt that disagrees with the grant never flips the entry, and seals nothing', async () => {
            const server = fakeServer();
            server.state.rewriteRow = r => ({ ...r, species: 'Loudred', dexNo: 294, shiny: true });
            const { registry, queue, entry } = setup();
            const grant = await grantedSlot(registry);

            const accepted = await registry.acceptGrant(grant, { level: 4 });

            expect(accepted.seal).toBe('pending');
            const kept = await entry(grant.acquisitionKey);
            expect(kept).toMatchObject({ species: SPECIES, gender: grant.gender });
            expect(kept?.shiny).toBeUndefined();
            expect(kept?.registered).toBeUndefined();
            expect(await queue()).toHaveLength(1);
            expect(registry.failure()?.key).toBe('story.register.sync.invalid_response');
        });

        describe('with receipts off', () => {
            useRecruitReceipts(false);

            it('an entry that no longer matches its grant is retired unposted and stays exactly as it is', async () => {
                const server = fakeServer();
                const { registry, queue, entry, save } = setup();
                const grant = await grantedSlot(registry);
                server.state.online = false;
                await registry.acceptGrant(grant, { level: 4 });
                // It evolved while the redemption waited for the network.
                await save.applyEvolution(grant.acquisitionKey, 'Loudred', 294);
                server.state.online = true;

                await registry.syncPending();

                expect(server.redeemCalls()).toHaveLength(0);
                expect(await queue()).toEqual([]);
                expect(await entry(grant.acquisitionKey)).toMatchObject({ species: 'Loudred', dexNo: 294 });
                expect((await entry(grant.acquisitionKey))?.registered).toBeUndefined();
                expect(server.rows.size).toBe(0);
            });
        });

        it('with receipts on, one that evolved meanwhile is sealed as what it is now', async () => {
            const switchable = BALANCE as { recruitReceipts: boolean };
            const shipped = switchable.recruitReceipts;
            switchable.recruitReceipts = true;
            try {
                const server = fakeServer();
                const { registry, queue, entry, save } = setup();
                const grant = await grantedSlot(registry);
                server.state.online = false;
                await registry.acceptGrant(grant, { level: 4 });
                await save.applyEvolution(grant.acquisitionKey, 'Loudred', 294);
                server.state.online = true;
                await registry.syncPending();
                expect(await queue()).toEqual([]);
                expect(await entry(grant.acquisitionKey)).toMatchObject({ species: 'Loudred', dexNo: 294, registered: true });
            } finally {
                switchable.recruitReceipts = shipped;
            }
        });

        it('a final refusal retires the redemption with its keyed line; the recruit stays, unsealed', async () => {
            const server = fakeServer();
            server.state.redeemRefusal = 'acquisition.grant-expired';
            const { registry, queue, entry } = setup();
            const grant = await grantedSlot(registry);

            const accepted = await registry.acceptGrant(grant, { level: 4 });

            expect(accepted.seal).toBe('unsealed');
            expect(await queue()).toEqual([]);
            expect(await entry(grant.acquisitionKey)).toMatchObject({ species: SPECIES, gender: grant.gender });
            expect((await entry(grant.acquisitionKey))?.registered).toBeUndefined();
            expect(registry.failure()).toEqual({ key: 'story.register.acquisition.grant-expired', status: 400 });
        });

        it('a full register keeps the redemption queued until a set-free makes room', async () => {
            const server = fakeServer();
            server.state.redeemRefusal = 'acquisition.roster-cap';
            const { registry, queue } = setup();
            const grant = await grantedSlot(registry);

            const accepted = await registry.acceptGrant(grant, { level: 4 });

            expect(accepted.seal).toBe('pending');
            expect(await queue()).toHaveLength(1);
            expect(registry.failure()?.key).toBe('story.register.acquisition.roster-cap');

            server.state.redeemRefusal = null;
            await registry.syncPending();
            expect(await queue()).toEqual([]);
        });

        it('retires a redemption a day past redeemBy on the server clock, without asking', async () => {
            const server = fakeServer();
            const { registry, queue, clock, entry } = setup();
            const grant = await grantedSlot(registry);
            server.state.online = false;
            await registry.acceptGrant(grant, { level: 4 });
            server.state.online = true;
            const before = server.calls.length;

            clock.pin({ offsetMs: 48 * HOUR + 25 * HOUR });
            await registry.syncPending();

            expect(server.calls.length).toBe(before);
            expect(await queue()).toEqual([]);
            expect(await entry(grant.acquisitionKey)).toBeDefined();
        });
    });

    describe('offline play', () => {
        it('an accepted recruit joins the team offline and its redemption waits', async () => {
            const server = fakeServer();
            const { registry, queue, save } = setup();
            const grant = await grantedSlot(registry);
            server.state.online = false;

            const accepted = await registry.acceptGrant(grant, { level: 4 });

            expect(accepted.seal).toBe('pending');
            expect(accepted.entry).toMatchObject({ id: grant.acquisitionKey, species: SPECIES, partySlot: 0 });
            expect(await save.getLeader()).toMatchObject({ id: grant.acquisitionKey });
            expect(await queue()).toHaveLength(1);
            expect(registry.syncStatus().pending).toBe(1);
        });

        it('signed out, the drain sends nothing and keeps the queue', async () => {
            const server = fakeServer();
            const { registry, queue, signOut } = setup();
            const grant = await grantedSlot(registry);
            server.state.online = false;
            await registry.acceptGrant(grant, { level: 4 });
            server.state.online = true;
            signOut();
            const before = server.calls.length;

            await registry.syncPending();

            expect(server.calls.length).toBe(before);
            expect(await queue()).toHaveLength(1);
        });
    });

    describe('no route seals an existing local Pokémon (§3.1.12)', () => {
        const local = (overrides: Partial<PmdRosterEntry>): PmdRosterEntry => ({
            id: 'whismur-1760000000000',
            species: SPECIES,
            dexNo: 293,
            level: 9,
            xp: 0,
            moves: [],
            heldItem: null,
            partySlot: -1,
            isBossRecruit: false,
            origin: 'wild',
            recruitedAt: '2026-10-01T00:00:00.000Z',
            ...overrides,
        });

        it('the drain posts nothing for roster entries, keyed or not, that no grant queued', async () => {
            const server = fakeServer();
            const uuid = crypto.randomUUID();
            const { registry } = setup([
                local({}),
                // A key on the entry is not a request: only a queued grant is.
                local({ id: uuid, acquisitionKey: uuid }),
            ]);

            await registry.syncPending();

            expect(server.acquisitionCalls()).toEqual([]);
        });

        it('a queue entry aimed at a local Pokémon is retired without a request', async () => {
            const server = fakeServer();
            const uuid = crypto.randomUUID();
            const forged = (body: Record<string, unknown>): QueuedAcquisition =>
                ({ idempotencyKey: crypto.randomUUID(), queuedAt: new Date().toISOString(), body }) as unknown as QueuedAcquisition;
            const grantShape = {
                protocolVersion: 1,
                catalogVersion: ACQUISITION_CATALOG_VERSION,
                runKey: crypto.randomUUID(),
                slotKey: crypto.randomUUID(),
                species: SPECIES,
                dexNo: 293,
                shiny: false,
                gender: null,
                floor: 1,
                grantedAt: new Date().toISOString(),
                redeemBy: new Date(Date.now() + 48 * HOUR).toISOString(),
            };
            const { registry, save, entry } = setup([local({}), local({ id: uuid })]);
            await save.mutateTownRecords(() => ({
                patch: {
                    pendingAcquisitions: [
                        // Names a local id that is no register uuid at all.
                        forged({ ...grantShape, acquisitionKey: 'whismur-1760000000000' }),
                        // Names a uuid entry that no grant ever wrote.
                        forged({ ...grantShape, acquisitionKey: uuid }),
                    ],
                },
                result: null,
            }));

            await registry.syncPending();

            expect(server.acquisitionCalls()).toEqual([]);
            expect((await save.getTownRecords()).pendingAcquisitions).toEqual([]);
            expect((await entry(uuid))?.registered).toBeUndefined();
            expect((await entry('whismur-1760000000000'))?.registered).toBeUndefined();
        });
    });
});
