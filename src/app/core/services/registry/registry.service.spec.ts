import { attestationBytes, fromBase64, pmdMarket, pmdRegister, registerDexNo, toBase64, type AttestationPayload, type RegisteredPokemon } from '@singularity/pmd-contracts';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import type { HttpRequest } from '@angular/common/http';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { RegistryService, REGISTRY_ATTESTATION_PUBLIC_KEY } from './registry.service';
import { SaveService } from '../save/save.service';
import { DatabaseService } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import { REGISTRY } from '../../../shared/config/balance.config';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import { FakeCollection } from '../database/database.testing';
import { DEVICE_KEY_BACKEND, MemoryDeviceKeyBackend } from './device-key.store';
import { SavePushedEvents } from '../sync/save-pushed';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { SAVE_SLOT_POINTER_KEY } from '../save-slots/save-slot-pointer';
import { REGISTER_OWED_MINTS_FLAG } from './registry.service';

const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: 'pikachu-local',
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

const profile = (overrides: Partial<PmdProfile> = {}): PmdProfile => ({
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

interface ServerCall {
    path: string;
    idempotencyKey: string | null;
    body: Record<string, unknown>;
}

/**
 * How api-time answers each request the route definitions send, as sent.
 * `setup()` installs it behind HttpClient (`answerPmdApiAsSent`), so a case
 * may swap it before or after building the service, the way it once stubbed
 * `fetch`. Unset, every route is a 404.
 */
type Api = (request: HttpRequest<unknown>) => PmdApiReply | Promise<PmdApiReply>;
let api: Api;
beforeEach(() => {
    api = () => ({ status: 404, body: {} });
});
/** Answer every request with `handler` from now on; returns it, for its mock calls. */
function serve<T extends Api>(handler: T): T {
    api = handler;
    return handler;
}
/** A spy-able handler, typed for `mockResolvedValue('offline')` and friends. */
function apiMock(impl: (request: HttpRequest<unknown>) => Promise<PmdApiReply>) {
    return vi.fn<(request: HttpRequest<unknown>) => Promise<PmdApiReply>>(impl);
}

function pokemon(id: string, overrides: Partial<RegisteredPokemon> = {}): RegisteredPokemon {
    return {
        id,
        species: 'Pikachu',
        dexNo: 25,
        shiny: false,
        gender: null,
        origin: 'partner',
        status: 'active',
        holder: 'roster',
        mirror: null,
        mirrorHash: null,
        releasedAt: null,
        createdAt: '2026-09-10T12:00:00.000Z',
        ...overrides,
    };
}

/**
 * A stand-in for the register, with the one property that makes the offline
 * queue safe: uniqueness rows. Repeating an acquisition answers with the
 * row it already minted rather than minting a second Pokémon.
 */
function fakeRegister() {
    const calls: ServerCall[] = [];
    const minted = new Map<string, string>();
    const rows = new Map<string, { id: string; species: string }>();
    let online = true;
    let nextId = 1;

    const handler = async (request: HttpRequest<unknown>): Promise<PmdApiReply> => {
        if (!online) return 'offline';
        const path = request.url;
        const key = request.headers.get('Idempotency-Key');
        const body = (request.body ?? {}) as Record<string, unknown>;
        calls.push({ path, idempotencyKey: key, body });

        const json = (value: unknown): PmdApiReply => ({ body: value });

        if (
            path.endsWith('/pmd/registry/starter') ||
            path.endsWith('/pmd/registry/partner') ||
            path.endsWith('/pmd/raid/claim')
        ) {
            // Backend uniqueness is by origin/nature/week, not the request header.
            const origin = path.endsWith('/starter')
                ? 'starter'
                : path.endsWith('/partner')
                ? 'partner'
                : 'raid';
            const mintKey = `${origin}:${body['nature'] ?? body['weekKey'] ?? 'partner'}`;
            // A repeat answers with the row as it was FIRST minted, whatever
            // species this ask names (the route's "whichever of the pair").
            const existing = rows.get(mintKey);
            const row = existing ?? { id: `uuid-${nextId++}`, species: String(body['species']) };
            rows.set(mintKey, row);
            minted.set(mintKey, row.id);
            return json({
                pokemon: pokemon(
                    row.id,
                    origin === 'raid'
                        ? { origin, species: 'Rayquaza', dexNo: 384, shiny: true }
                        : { origin, species: row.species, dexNo: registerDexNo(row.species) ?? 0 },
                ),
                alreadyMinted: !!existing,
            });
        }
        if (/\/pmd\/registry\/[^/]+\/release$/.test(path)) {
            const id = decodeURIComponent(path.split('/').at(-2)!);
            return json({ pokemon: pokemon(id, { status: 'released' }), alreadyReleased: false });
        }
        return { status: 404, body: {} };
    };

    return {
        calls,
        minted,
        handler,
        /** A row the register already holds, as an earlier mint left it. */
        seed: (mintKey: string, id: string, species: string) => {
            rows.set(mintKey, { id, species });
            minted.set(mintKey, id);
        },
        goOffline: () => (online = false),
        goOnline: () => (online = true),
        install: () => {
            serve(handler);
        },
        registrationCalls: () => calls.filter(c => /\/(starter|partner|claim)$/.test(c.path)),
        releaseCalls: () => calls.filter(c => c.path.endsWith('/release')),
    };
}

function setup(roster: PmdRosterEntry[], opts: {
    signedIn?: boolean; attestationKey?: string; deviceKeys?: MemoryDeviceKeyBackend;
    sessionReady?: Promise<void>;
} = {}) {
    const deviceKeys = opts.deviceKeys ?? new MemoryDeviceKeyBackend();
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            profile() as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdProgress: new FakeCollection('id', []),
    };
    const user = signal<{ id: number } | null>(opts.signedIn === false ? null : { id: 42 });
    const version = signal(0);
    const database = Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
        collections: async () => collections, listRunStates: async () => [],
        saveEpoch: signal(0), saveOperations: Promise.resolve(),
    });
    const auth = {
        user, get accountVersion() { return version(); },
        isSignedIn: () => user() !== null,
        renewSession: async () => false,
        sessionReady: opts.sessionReady ?? Promise.resolve(),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: REGISTRY_ATTESTATION_PUBLIC_KEY, useValue: opts.attestationKey ?? '' },
            { provide: DEVICE_KEY_BACKEND, useValue: deviceKeys },
            {
                provide: DatabaseService,
                useValue: database,
            },
            {
                provide: PmdAuthService,
                useValue: auth,
            },
            answerPmdApiAsSent(request => api(request)),
        ],
    });
    return {
        registry: TestBed.inject(RegistryService),
        save: TestBed.inject(SaveService),
        collections, database, deviceKeys,
        changeAccount: (id: number | null) => { version.update(n => n + 1); user.set(id === null ? null : { id }); },
    };
}


/** A device key already in the store, as a returning player's would be. */
async function seededDeviceKey(deviceKeys: MemoryDeviceKeyBackend, userId: number) {
    const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
    const publicKey = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    return deviceKeys.putIfAbsent({ userId, publicKey, privateKey: pair.privateKey });
}

/** The register's signer: an ephemeral key, never the shipped one. */
async function registerSigner() {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const key = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const sign = async (payload: AttestationPayload) => {
        const bytes = attestationBytes(payload);
        return { payload: toBase64(bytes),
            sig: toBase64(new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, bytes))) };
    };
    return { key, sign };
}

/**
 * A signed attestation for `user`. By default its `holder` is a device key
 * seeded into `deviceKeys` — pass that to `setup` and the proof is ours.
 * `holder: false` is the legacy GET's shape; a string names another key.
 */
async function signedProof(user = 42, expiresIn = 60_000, opts: { holder?: false | string } = {}) {
    const signer = await registerSigner();
    const deviceKeys = new MemoryDeviceKeyBackend();
    const device = await seededDeviceKey(deviceKeys, user);
    const holderKey = opts.holder === undefined ? device.publicKey : opts.holder;
    const payload: AttestationPayload = {
        user, teamName: 'Owned team', rankTier: 1, issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + expiresIn).toISOString(), pokemon: [],
        ...(holderKey ? { holder: { alg: 'Ed25519' as const, key: holderKey } } : {}),
    };
    return { key: signer.key, payload, response: await signer.sign(payload), deviceKeys, device, signer };
}

/** api-time answering the holder-key POST with `body`, recording what was sent. */
function attestationApi(body: (holderKey: string) => unknown | Promise<unknown>) {
    return apiMock(async request => {
        expect(request.url).toMatch(/\/pmd\/registry\/attestation$/);
        expect(request.method).toBe('POST');
        const { holderKey } = request.body as { holderKey: string };
        return { body: await body(holderKey) };
    });
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

/** The background send `release()` leaves running, to its end. */
async function releasesSent(registry: RegistryService): Promise<void> {
    while (registry['releasesInFlight']) await registry['releasesInFlight'];
}

/** `count` queued partner mints, each naming a roster entry that exists. */
function queuedMints(count: number) {
    return Array.from({ length: count }, (_, i) => ({
        idempotencyKey: `mint-${i}`,
        queuedAt: '2026-09-22T09:00:00.000Z',
        body: {
            localId: `local-${i}`,
            species: 'Pikachu',
            dexNo: 25,
            level: 12,
            shiny: false,
            origin: 'partner' as const,
            recruitedAt: '2026-09-01T00:00:00.000Z',
        },
    }));
}

describe('RegistryService — registration (doc 28 §1)', () => {

    it('adopts the register uuid and the seal when the mint lands', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, collections } = setup([entry({ id: 'pikachu-local' })]);

        const sealed = await registry.register(entry({ id: 'pikachu-local' }), 'partner');

        expect(sealed.id).toBe('uuid-1');
        expect(sealed.registered).toBe(true);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['uuid-1']);
        // No legacy Idempotency-Key: api-time deduplicates a mint by the
        // acquisition (origin, nature, week), and the queue keeps its key locally.
        expect(server.registrationCalls()[0].idempotencyKey).toBeNull();
        expect(server.registrationCalls()[0].path).toMatch(/\/pmd\/registry\/partner$/);
        expect(server.registrationCalls()[0].body).toEqual({ species: 'Pikachu' });
    });

    it('queues the mint when the register is unreachable — the Pokémon is kept', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save, collections } = setup([entry({ id: 'pikachu-local' })]);

        const result = await registry.register(entry({ id: 'pikachu-local' }), 'partner');

        // Offline is not an error: the roster entry stands, just unsealed
        expect(result.id).toBe('pikachu-local');
        expect(result.registered).toBeUndefined();
        expect(collections.pmdRoster.rows).toHaveLength(1);
        const records = await save.getTownRecords();
        expect(records.pendingRegistrations).toHaveLength(1);
        expect(records.pendingRegistrations[0].body.localId).toBe('pikachu-local');
    });

    it('does nothing at all when signed out', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save } = setup([entry()], { signedIn: false });

        await registry.register(entry(), 'partner');

        expect(server.calls).toEqual([]);
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
    });
});

describe('RegistryService — replaying the queue (doc 28 §5)', () => {

    it('replays queued mints on the next sync and rewrites the ids', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save, collections } = setup([
            entry({ id: 'pikachu-local' }),
            entry({ id: 'eevee-local', species: 'Eevee', dexNo: 133 }),
        ]);

        await registry.register(entry({ id: 'pikachu-local' }), 'partner');
        await registry.register(
            entry({ id: 'eevee-local', species: 'Eevee', dexNo: 133 }),
            'quiz',
            { nature: 'Jolly' },
        );
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(2);

        server.goOnline();
        await registry.syncPending();

        expect(collections.pmdRoster.rows.map(r => r.id).sort()).toEqual(['uuid-1', 'uuid-2']);
        expect(collections.pmdRoster.rows.every(r => r.registered === true)).toBe(true);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });

    it('is idempotent — a replay of an already-applied write mints nothing new', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save, collections } = setup([entry({ id: 'pikachu-local' })]);
        await registry.register(entry({ id: 'pikachu-local' }), 'partner');

        const queuedKey = (await save.getTownRecords()).pendingRegistrations[0].idempotencyKey;
        server.goOnline();

        // Drain, then put the same write back and drain again — the "the
        // request landed but the reply didn't" case a reconnect replays.
        await registry.syncPending();
        const replayed = (await save.getTownRecords()).pendingRegistrations;
        expect(replayed).toEqual([]);

        await save.updateTownRecords({
            pendingRegistrations: [
                {
                    idempotencyKey: queuedKey,
                    queuedAt: '2026-09-10T11:00:00.000Z',
                    body: {
                        localId: 'pikachu-local',
                        species: 'Pikachu',
                        dexNo: 25,
                        level: 12,
                        shiny: false,
                        origin: 'partner',
                        recruitedAt: '2026-09-01T00:00:00.000Z',
                    },
                },
            ],
        });
        await registry.syncPending();

        // Same key → same row. One Pokémon, not two.
        expect(server.minted.size).toBe(1);
        expect(collections.pmdRoster.rows).toHaveLength(1);
        expect(collections.pmdRoster.rows[0].id).toBe('uuid-1');
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });

    it('keeps the queue when the register is still down', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save } = setup([entry({ id: 'pikachu-local' })]);
        await registry.register(entry({ id: 'pikachu-local' }), 'partner');

        await registry.syncPending();

        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
    });
});

/**
 * The prod 429 loop (2026-09-22), and the four things that end it.
 *
 * `drain()` used to POST every pending write on every hub entry against a
 * 30/hour bucket and dequeue none of the failures, so one full queue spent
 * the hour, earned a 429, kept the queue whole, and re-fired the identical
 * burst the next time the player walked into the square.
 */
describe('RegistryService — drain pacing (prod 429 loop)', () => {
    afterEach(() => {
       
        // The spacing test runs on a fake clock. Restoring it here rather
        // than only on the happy path keeps it out of whichever spec file
        // shares this worker (see CLAUDE.md on `isolate: false`).
        vi.useRealTimers();
    });

    /** A register that always mints, counting what it was asked and when. */
    function mintingServer() {
        const urls: string[] = [];
        const sentAt: number[] = [];
        serve(async request => {
            urls.push(request.url);
            sentAt.push(Date.now());
            return {
                body: {
                    pokemon: pokemon(`uuid-${urls.length}`),
                    alreadyMinted: false,
                },
            };
        });
        return { urls, sentAt };
    }

    /**
     * Run a drain to completion on the fake clock. The clock only moves when
     * a timer is due, and then exactly to it, so a gap in `sentAt` is the
     * spacing the drain asked for and nothing else. Each pass yields a real
     * macrotask first, which lets the storage and request awaits between the
     * sleeps settle without this loop knowing how many there are.
     */
    async function drainOnFakeClock(drain: Promise<unknown>): Promise<void> {
        let done = false;
        void drain.finally(() => (done = true));
        while (!done) await vi.runAllTimersAsync();
        await drain;
    }

    it('spends a bounded, spaced number of writes per drain and keeps the rest queued', async () => {
        // Only the clock: IndexedDB stand-ins and `Response.json()` keep
        // their real scheduling. This drain used to sleep the real
        // `drainSpacingMs` between writes, 1.6 s of wall clock per run.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const { urls, sentAt } = mintingServer();
        const queue = queuedMints(REGISTRY.drainWriteBudget + 4);
        const { registry, save } = setup(queue.map(q => entry({ id: q.body.localId })));
        await save.updateTownRecords({ pendingRegistrations: queue });

        const start = Date.now();
        await drainOnFakeClock(registry.syncPending());

        expect(urls).toHaveLength(REGISTRY.drainWriteBudget);
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(4);
        expect(registry.syncStatus().pending).toBe(4);
        // Spaced, not burst: one full gap BETWEEN each pair of writes, and
        // none before the first.
        expect(sentAt[0]).toBe(start);
        const gaps = sentAt.slice(1).map((t, i) => t - sentAt[i]);
        expect(gaps).toEqual(Array(REGISTRY.drainWriteBudget - 1).fill(REGISTRY.drainSpacingMs));

        // And the remainder goes out on the next visit rather than being lost.
        await drainOnFakeClock(registry.syncPending());
        expect(urls).toHaveLength(REGISTRY.drainWriteBudget + 4);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
        expect(registry.syncStatus().pending).toBe(0);
    });

    it('stops the drain on a 429, honours Retry-After, and does not re-fire on the next hub entry', async () => {
        const urls: string[] = [];
        serve(async request => {
            urls.push(request.url);
            return { status: 429, body: { statusCode: 429 }, headers: { 'Retry-After': '120' } };
        });
        const queue = queuedMints(3);
        const { registry, save } = setup(queue.map(q => entry({ id: q.body.localId })));
        await save.updateTownRecords({ pendingRegistrations: queue });

        const before = Date.now();
        await registry.syncPending();

        // One refusal answers for the whole queue — the other two are not sent.
        expect(urls).toHaveLength(1);
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(3);
        expect(registry.failure()).toEqual({
            key: 'story.register.sync.rate_limited',
            status: 429,
        });
        const { pending, retryAt } = registry.syncStatus();
        expect(pending).toBe(3);
        expect(retryAt).toBeGreaterThanOrEqual(before + 120_000);

        // This is the loop the bug was: walking back in must send nothing.
        await registry.syncPending();
        await registry.syncPending();
        expect(urls).toHaveLength(1);
    });

    it('parks a direct, player-initiated write too while the cooldown holds', async () => {
        const urls: string[] = [];
        serve(async request => {
            urls.push(request.url);
            return { status: 429, body: {} };
        });
        const { registry, save } = setup([entry()]);

        await registry.register(entry(), 'partner');
        expect(urls).toHaveLength(1);
        // The bucket is per ACCOUNT, so a different path is no more welcome.
        await registry.release([entry({ id: 'uuid-9', registered: true })]);
        await releasesSent(registry);
        expect(urls).toHaveLength(1);
        const records = await save.getTownRecords();
        expect(records.pendingRegistrations).toHaveLength(1);
        expect(records.pendingReleases).toHaveLength(1);
        expect(registry.syncStatus().pending).toBe(2);
    });

    it.each([
        [400, 'dequeues', 0],
        [422, 'dequeues', 0],
        [401, 'keeps', 1],
        [503, 'keeps', 1],
    ])('a replayed mint answered %i %s the queue entry', async (status, _verb, left) => {
        serve(async () => ({ status, body: {} }));
        const queue = queuedMints(1);
        const { registry, save } = setup([entry({ id: 'local-0' })]);
        await save.updateTownRecords({ pendingRegistrations: queue });

        await registry.syncPending();

        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(left);
        expect(registry.syncStatus().pending).toBe(left);
        // Dropping it is a thing the player is told about, not a silent loss.
        if (left === 0) {
            expect(registry.failure()).toEqual({
                key: 'story.register.sync.refused_mint',
                status,
            });
        }
        // The roster entry itself is untouched either way — it just has no seal.
        expect((await TestBed.inject(SaveService).getRoster())[0].registered).toBeUndefined();
    });

    it('retires a release the register will never accept instead of asking forever', async () => {
        const urls: string[] = [];
        serve(async request => {
            urls.push(request.url);
            return { status: 404, body: {} };
        });
        const { registry, save } = setup([]);

        await registry.release([entry({ id: 'uuid-9', registered: true })]);
        await releasesSent(registry);

        expect(urls).toHaveLength(1);
        expect((await save.getTownRecords()).pendingReleases).toEqual([]);
        expect(registry.failure()).toEqual({
            key: 'story.register.sync.refused_release',
            status: 404,
        });
        // Retired means retired: the next visit asks nothing.
        await registry.syncPending();
        expect(urls).toHaveLength(1);
    });

    it('invalidates only the register reads a write changed', async () => {
        const urls: string[] = [];
        serve(async request => {
            urls.push(request.url);
            return request.url.endsWith('/pmd/registry/partner')
                ? { body: { pokemon: pokemon('uuid-1'), alreadyMinted: false } }
                : { body: { ok: true } };
        });
        const { registry } = setup([entry()]);
        const reads = TestBed.inject(PmdReadService);
        const count = (suffix: string) => urls.filter(u => u.endsWith(suffix)).length;
        // Two shared reads through their route definitions, keyed by the
        // paths they request: the Post's vault, and the register's own
        // attestation.
        const http = TestBed.inject(HttpClient);
        const vault = () => reads.read('/pmd/vault', pmdRouteSend(http, pmdMarket.pmdGetVault, {}), body => body);
        const attestation = () => reads.read(
            '/pmd/registry/attestation',
            pmdRouteSend(http, pmdRegister.pmdGetAttestation, {}),
            body => body,
        );

        await vault();
        await attestation();
        expect(count('/pmd/vault')).toBe(1);

        await registry.register(entry(), 'partner');

        await vault();
        await attestation();
        // The Post's listings had nothing to do with a mint, and re-fetching
        // them would spend the same budget the write just spent.
        expect(count('/pmd/vault')).toBe(1);
        expect(count('/pmd/registry/attestation')).toBe(2);
    });
});

describe('RegistryService — release (doc 28 §4)', () => {

    it('posts only the seals there are to surrender', async () => {
        const server = fakeRegister();
        server.install();
        const { registry } = setup([]);

        await registry.release([entry({ id: 'unsealed-1' })]);
        await releasesSent(registry);
        expect(server.releaseCalls()).toEqual([]);

        await registry.release([
            entry({ id: 'uuid-1', registered: true }),
            entry({ id: 'unsealed-2' }),
        ]);
        await releasesSent(registry);
        expect(server.releaseCalls()).toHaveLength(1);
        expect(server.releaseCalls()[0].path).toMatch(/\/registry\/uuid-1\/release$/);
        expect(server.releaseCalls()[0].body).toEqual({});
    });

    it('queues a release made offline and replays it on the next sync', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save } = setup([]);

        await registry.release([entry({ id: 'uuid-9', registered: true })]);
        await releasesSent(registry);
        const queued = (await save.getTownRecords()).pendingReleases;
        expect(queued).toHaveLength(1);
        expect(queued[0].body.ids).toEqual(['uuid-9']);

        server.goOnline();
        await registry.syncPending();

        expect(server.releaseCalls()).toHaveLength(1);
        // The backend deduplicates by row id: the queue's key names the entry
        // locally and no longer rides the replay as an Idempotency-Key.
        expect(server.releaseCalls()[0].idempotencyKey).toBeNull();
        expect(queued[0].idempotencyKey).toBeTruthy();
        expect((await save.getTownRecords()).pendingReleases).toEqual([]);
    });

    it('drains mints before releases — a release needs a row to release', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry } = setup([entry({ id: 'pikachu-local' })]);
        await registry.register(entry({ id: 'pikachu-local' }), 'partner');
        await registry.release([entry({ id: 'uuid-old', registered: true })]);
        await releasesSent(registry);

        server.goOnline();
        await registry.syncPending();

        const order = server.calls.map(c => c.path.split('/registry/')[1]);
        expect(order).toEqual(['partner', 'uuid-old/release']);
    });
});

describe('RegistryService — a release batch keeps its progress (doc 28 §4)', () => {
    // Only the clock, so the spacing between releases costs no wall time;
    // IndexedDB stand-ins and responses keep their real scheduling.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
    afterEach(() => { vi.useRealTimers(); });

    const uuids = (count: number, prefix = 'uuid') => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);
    const freed = (ids: readonly string[]) => ids.map(id => entry({ id, registered: true }));
    /** A queue entry exactly as the builds before this one stored it. */
    const batch = (ids: string[], idempotencyKey = 'batch') => ({
        idempotencyKey, queuedAt: '2026-12-20T09:00:00.000Z', body: { ids },
    });

    /** Run `work` to its end on the fake clock. */
    async function settle(work: Promise<unknown>): Promise<void> {
        let done = false;
        void work.finally(() => (done = true)).catch(() => undefined);
        while (!done) await vi.runAllTimersAsync();
        await work;
    }

    /** The release route, recording every id asked for; `answer` overrides a reply. */
    function releaseApi(answer: (id: string, asked: string[]) => PmdApiReply | Promise<PmdApiReply> | undefined = () => undefined) {
        const asked: string[] = [];
        const sentAt: number[] = [];
        serve(async request => {
            const id = request.url.split('/').at(-2)!;
            asked.push(id);
            sentAt.push(Date.now());
            return (await answer(id, asked)) ??
                { body: { pokemon: pokemon(id, { status: 'released' }), alreadyReleased: false } };
        });
        return { asked, sentAt };
    }

    const queuedIds = async (save: SaveService) =>
        (await save.getTownRecords()).pendingReleases.map(q => q.body.ids);

    it('finishes a queued batch of 200 over several passes, each id sent once', async () => {
        const { asked, sentAt } = releaseApi();
        const { registry, save } = setup([]);
        const ids = uuids(200);
        // Stored by a build before this one, in the shape it still has.
        await save.updateTownRecords({ pendingReleases: [batch(ids)] });

        await settle(registry.syncPending());
        expect(asked).toEqual(ids.slice(0, REGISTRY.drainReleaseBudget));
        const gaps = sentAt.slice(1).map((t, i) => t - sentAt[i]);
        expect(new Set(gaps)).toEqual(new Set([REGISTRY.drainSpacingMs]));
        // The batch keeps its key and shrinks to what is still to send.
        expect((await save.getTownRecords()).pendingReleases).toEqual([
            batch(ids.slice(REGISTRY.drainReleaseBudget)),
        ]);
        expect(registry.syncStatus().pending).toBe(200 - REGISTRY.drainReleaseBudget);

        let passes = 1;
        while ((await queuedIds(save)).length > 0 && passes < 10) {
            await settle(registry.syncPending());
            passes++;
        }
        expect(passes).toBe(Math.ceil(200 / REGISTRY.drainReleaseBudget));
        expect(asked).toEqual(ids);
        expect(registry.syncStatus().pending).toBe(0);
    });

    it('stores the batch before the first request, and resolves without waiting for one', async () => {
        const held = deferred<PmdApiReply>();
        const { asked } = releaseApi(id => (id === 'uuid-0' ? held.promise : undefined));
        const { registry, save } = setup([]);
        const store = vi.spyOn(save, 'mutateTownRecords');
        const storedAtFirstRequest: boolean[] = [];
        const http = api;
        serve(async request => {
            storedAtFirstRequest.push(store.mock.results.length > 0 && (await queuedIds(save)).flat().length === 3);
            return http(request);
        });

        // No answer has come, and it resolves all the same.
        await registry.release(freed(uuids(3)));
        expect(await queuedIds(save)).toEqual([uuids(3)]);
        expect(registry.syncStatus().pending).toBe(3);

        await vi.waitFor(() => expect(asked).toEqual(['uuid-0']));
        expect(storedAtFirstRequest).toEqual([true]);
        held.resolve({ body: { pokemon: pokemon('uuid-0', { status: 'released' }), alreadyReleased: false } });
        await settle(releasesSent(registry));
        expect(asked).toEqual(uuids(3));
        expect(await queuedIds(save)).toEqual([]);
        expect(registry.syncStatus().pending).toBe(0);
    });

    it('saves each id as it settles, so a tab closed partway loses nothing and repeats nothing', async () => {
        const never = new Promise<PmdApiReply>(() => undefined);
        const { asked } = releaseApi(id => (id === 'uuid-2' ? never : undefined));
        const { registry, save } = setup([]);
        await registry.release(freed(uuids(5)));
        while (asked.length < 3) await vi.advanceTimersByTimeAsync(REGISTRY.drainSpacingMs);
        // What the next session would find on disk.
        expect(await queuedIds(save)).toEqual([['uuid-2', 'uuid-3', 'uuid-4']]);
        await settle(releasesSent(registry));
    });

    it('a 429 partway keeps only the unsent ids, and nothing goes out until Retry-After', async () => {
        let limited = true;
        const { asked } = releaseApi(id =>
            limited && id === 'uuid-3' ? { status: 429, body: {}, headers: { 'Retry-After': '120' } } : undefined);
        const { registry, save } = setup([]);
        await registry.release(freed(uuids(6)));
        await settle(releasesSent(registry));

        expect(asked).toEqual(uuids(4));
        expect(await queuedIds(save)).toEqual([['uuid-3', 'uuid-4', 'uuid-5']]);
        expect(registry.syncStatus().pending).toBe(3);
        expect(registry.syncStatus().retryAt).toBeGreaterThan(Date.now());

        await settle(registry.syncPending());
        expect(asked).toHaveLength(4);

        limited = false;
        await vi.advanceTimersByTimeAsync(120_000);
        await settle(registry.syncPending());
        expect(asked.slice(4)).toEqual(['uuid-3', 'uuid-4', 'uuid-5']);
        expect(await queuedIds(save)).toEqual([]);
    });

    it('drops a permanently refused id, says so once, and sends the rest', async () => {
        const refused = ['uuid-1', 'uuid-2'];
        const { asked } = releaseApi(id => (refused.includes(id) ? { status: 404, body: {} } : undefined));
        const { registry, save } = setup([]);
        await registry.release(freed(uuids(5)));
        await settle(releasesSent(registry));

        expect(asked).toEqual(uuids(5));
        expect(await queuedIds(save)).toEqual([]);
        expect(registry.failure()).toEqual({ key: 'story.register.sync.refused_release', status: 404 });
    });

    it('goes on past an id the register keeps failing on, and stops for an outage', async () => {
        let down = false;
        const { asked } = releaseApi(id => (down || id === 'uuid-0' ? { status: 500, body: {} } : undefined));
        const { registry, save } = setup([]);
        await registry.release(freed(uuids(4)));
        await settle(releasesSent(registry));
        expect(asked).toEqual(uuids(4));
        expect(await queuedIds(save)).toEqual([['uuid-0']]);

        down = true;
        asked.length = 0;
        await registry.release(freed(uuids(20, 'late')));
        await settle(releasesSent(registry));
        expect(asked).toHaveLength(REGISTRY.releaseMissLimit);
        expect((await queuedIds(save)).flat()).toHaveLength(21);
    });

    it('signed out, stores the batch and sends nothing until there is an account', async () => {
        const { asked } = releaseApi();
        const { registry, save, changeAccount } = setup([], { signedIn: false });
        await registry.release(freed(uuids(3)));
        await settle(releasesSent(registry));
        await settle(registry.syncPending());
        expect(asked).toEqual([]);
        expect(await queuedIds(save)).toEqual([uuids(3)]);
        expect(registry.syncStatus().pending).toBe(3);

        changeAccount(42);
        await settle(registry.syncPending());
        expect(asked).toEqual(uuids(3));
    });

    it('never has one id out twice, whoever asks while a pass is running', async () => {
        const { asked } = releaseApi();
        const { registry, save } = setup([]);
        await save.updateTownRecords({ pendingReleases: [batch(uuids(4, 'old'))] });
        await settle(Promise.all([
            registry.syncPending(),
            registry.release(freed(uuids(4, 'a'))),
            registry.release(freed(uuids(4, 'b'))),
            registry.syncPending(),
        ]));
        await settle(releasesSent(registry));
        expect([...asked].sort()).toEqual([...uuids(4, 'a'), ...uuids(4, 'b'), ...uuids(4, 'old')]);
        expect(await queuedIds(save)).toEqual([]);
    });

    it('sends a batch that joins the queue while the last id of a pass is out', async () => {
        const held = deferred<PmdApiReply>();
        const { asked } = releaseApi(id => (id === 'first-0' ? held.promise : undefined));
        const { registry, save } = setup([]);
        await registry.release(freed(['first-0']));
        await vi.waitFor(() => expect(asked).toEqual(['first-0']));
        await registry.release(freed(['second-0']));
        held.resolve({ body: { pokemon: pokemon('first-0', { status: 'released' }), alreadyReleased: false } });
        await vi.waitFor(async () => {
            await vi.advanceTimersByTimeAsync(REGISTRY.drainSpacingMs);
            expect(await queuedIds(save)).toEqual([]);
        });
        expect(asked).toEqual(['first-0', 'second-0']);
    });

    it('stops when the account changes, so another account cannot retire this one\'s ids', async () => {
        const held = deferred<PmdApiReply>();
        const { asked } = releaseApi(() => held.promise);
        const { registry, save, changeAccount } = setup([]);
        await registry.release(freed(uuids(3)));
        await vi.waitFor(() => expect(asked).toEqual(['uuid-0']));
        changeAccount(7);
        held.resolve({ status: 404, body: {} });
        await settle(releasesSent(registry));
        expect(asked).toEqual(['uuid-0']);
        expect(await queuedIds(save)).toEqual([uuids(3)]);
    });

    it('a mint filed while releases are going out neither waits for them nor spends their budget', async () => {
        const { asked } = releaseApi();
        const releases = api;
        serve(request => request.url.endsWith('/pmd/registry/partner')
            ? { body: { pokemon: pokemon('uuid-mint'), alreadyMinted: false } }
            : releases(request));
        const { registry, save } = setup([entry()]);
        const ids = uuids(REGISTRY.drainReleaseBudget);
        await registry.release(freed(ids));
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        // The clock is not moved: a spaced write would never go out here.
        expect((await registry.register(entry(), 'partner')).registered).toBe(true);
        await settle(releasesSent(registry));
        expect(asked).toEqual(ids);
        expect(await queuedIds(save)).toEqual([]);
    });
});

describe('RegistryService — held raid prizes (doc 28 §4)', () => {

    it('holds a prize the roster had no room for, then hands it over', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save, collections } = setup([]);

        const held = await registry.holdPrize({
            species: 'Rayquaza',
            level: 50,
            moves: ['Dragon Ascent'],
            shiny: true,
            isBossRecruit: true,
            weekKey: '2026-W37',
            origin: 'raid',
            prizeSource: 'weekly-raid',
        });
        expect((await registry.pendingPrizes()).map(p => p.id)).toEqual([held.id]);

        const claimed = await registry.claimPrize(held.id);

        expect(claimed?.species).toBe('Rayquaza');
        expect(claimed?.registered).toBe(true);
        expect(collections.pmdRoster.rows[0].shiny).toBe(true);
        expect(collections.pmdRoster.rows[0].origin).toBe('raid');
        // Straight to storage, like every raid prize
        expect(collections.pmdRoster.rows[0].partySlot).toBe(-1);
        expect(await registry.pendingPrizes()).toEqual([]);
        expect((await save.getTownRecords()).pendingPrizes).toEqual([]);
    });

    it('refuses to claim twice', async () => {
        const server = fakeRegister();
        server.install();
        const { registry } = setup([]);
        const held = await registry.holdPrize({
            species: 'Rayquaza',
            level: 50,
            moves: [],
            shiny: true,
            isBossRecruit: true,
            weekKey: '2026-W37',
            origin: 'raid',
            prizeSource: 'weekly-raid',
        });

        expect(await registry.claimPrize(held.id)).not.toBeNull();
        expect(await registry.claimPrize(held.id)).toBeNull();
    });
});

describe("RegistryService — an Egg's 409s (doc 91 §2.1, doc 93 §5.3)", () => {
    const conflict = (message: string) => async (): Promise<PmdApiReply> => ({
        status: 409,
        body: { statusCode: 409, message, error: 'Conflict' },
    });

    it('a full register is the roster, which a Set free can fix', async () => {
        serve(conflict('the roster is full (1000); the Egg waits until there is room'));
        const { registry } = setup([]);
        expect(await registry.mintEgg('daily-2026-12-15-3', 'Pichu')).toEqual({ kind: 'roster-full' });
    });

    it('an Egg before its due instant is not yet', async () => {
        serve(conflict('the Egg from mission daily-2026-12-15-3 hatches at 2026-12-17T07:05:00.000Z'));
        const { registry } = setup([]);
        expect(await registry.mintEgg('daily-2026-12-15-3', 'Pichu')).toEqual({ kind: 'not-yet' });
    });
});

describe('RegistryService: a gender the player changes (doc 111 §4)', () => {
    const ID = '6b0a8f4e-2c1d-4e3f-9a8b-7c6d5e4f3a2b';
    const changed = (over: Partial<RegisteredPokemon> = {}) => ({
        body: { pokemon: pokemon(ID, { species: 'Combee', dexNo: 415, gender: 'F', ...over }), alreadyChanged: false },
    });

    it('names the gender it wants to the row’s route', async () => {
        const handler = serve(apiMock(async () => changed()));
        const { registry } = setup([]);
        expect(await registry.changeGender(ID, 'F')).toEqual({ kind: 'changed' });
        const [request] = handler.mock.calls[0];
        expect([request.method, new URL(request.url, 'http://x').pathname.endsWith(`/pmd/registry/${ID}/gender`), request.body]).toEqual(['POST', true, { gender: 'F' }]);
    });

    it.each<[string, PmdApiReply, unknown]>([
        ['a repeat', { body: { ...changed().body, alreadyChanged: true } }, { kind: 'changed' }],
        ['not on the team', { status: 409, body: { code: 'register.gender.not-on-team' } }, { kind: 'refused', why: 'not-on-team' }],
        ['one gender', { status: 409, body: { code: 'register.gender.one-gender' } }, { kind: 'refused', why: 'one-gender' }],
        ['been in another game', { status: 409, body: { code: 'register.gender.travelled' } }, { kind: 'refused', why: 'travelled' }],
        ['a code from a newer server', { status: 409, body: { code: 'register.gender.new' } }, { kind: 'refused', why: 'unknown' }],
        ['a server without the route', { status: 404, body: {} }, { kind: 'refused', why: 'unknown' }],
        ['no session', { status: 401, body: {} }, { kind: 'signed-out' }],
        ['an outage', { status: 503, body: {} }, { kind: 'unreachable' }],
        ['too many asks', { status: 429, body: {} }, { kind: 'unreachable' }],
        ['offline', 'offline', { kind: 'unreachable' }],
        ['a row with the other gender', changed({ gender: 'M' }), { kind: 'unreachable' }],
        ['another row', { body: { pokemon: pokemon('other', { gender: 'F' }), alreadyChanged: false } }, { kind: 'unreachable' }],
        ['an answer it cannot read', { body: { ok: true } }, { kind: 'unreachable' }],
    ])('reads %s', async (_what, reply, outcome) => {
        serve(async () => reply);
        const { registry } = setup([]);
        expect(await registry.changeGender(ID, 'F')).toEqual(outcome);
    });

    it('asks nothing signed out', async () => {
        const handler = serve(apiMock(async () => changed()));
        const { registry } = setup([], { signedIn: false });
        expect(await registry.changeGender(ID, 'F')).toEqual({ kind: 'signed-out' });
        expect(handler).not.toHaveBeenCalled();
    });
});

describe('RegistryService — presence seal flag (doc 28 §2)', () => {

    it('is 1 only when the LEADER carries the seal', async () => {
        const server = fakeRegister();
        server.install();
        const { registry } = setup([
            entry({ id: 'leader', partySlot: 0 }),
            entry({ id: 'other', partySlot: -1, registered: true }),
        ]);

        // A sealed Pokémon resting in storage says nothing about the leader
        expect(await registry.presenceVerifiedFlag()).toBe(0);

        TestBed.resetTestingModule();
        const sealed = setup([entry({ id: 'leader', partySlot: 0, registered: true })]);
        expect(await sealed.registry.presenceVerifiedFlag()).toBe(1);
    });
});

describe('RegistryService — attestation (doc 28 §7)', () => {

    it('refuses a peer attestation while no public key is published', async () => {
        const server = fakeRegister();
        server.install();
        const { registry } = setup([]);

        // T7a publishes the key; until then verification fails CLOSED, which
        // is the only safe direction for a credential check.
        expect(
            await registry.verifyPeerAttestation(
                {
                    playerId: 'peer-1',
                    registeredCount: 3,
                    issuedAt: '2026-09-10T11:00:00.000Z',
                    expiresAt: '2026-09-10T23:00:00.000Z',
                },
                'c2ln',
            ),
        ).toBe(false);
        expect(await registry.verifyPeerAttestation({ nonsense: true }, 'x')).toBe(false);
    });

    it('reports the missing published key explicitly', async () => {
        const { registry } = setup([]);
        serve(async () => ({ body: {} }));
        await registry.refreshAttestation();
        expect(registry.attestationRejection()).toBe('no-key');
        expect(registry.attestationPayload()).toBeNull();
    });

    it('caches exact Ed25519 bytes, returns the signed roster, and survives outage without progression writes', async () => {
        const signer = await registerSigner();
        const body = (holderKey: string): AttestationPayload => ({
            user: 42, teamName: 'Server Team', rankTier: 2,
            issuedAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            pokemon: [{ id: 'server-id', species: 'Eevee', dexNo: 133, shiny: true,
                mirrorHash: 'hash', level: 50, moves: ['Tackle'] }],
            holder: { alg: 'Ed25519', key: holderKey },
        });
        let signed: { payload: AttestationPayload; response: { payload: string; sig: string } } | null = null;
        const apiCalls = serve(attestationApi(async holderKey => {
            const payload = body(holderKey);
            signed = { payload, response: await signer.sign(payload) };
            return signed.response;
        }));
        const { registry, save, collections, deviceKeys } = setup([entry({ registered: true })], { attestationKey: signer.key });
        const beforeRoster = structuredClone(collections.pmdRoster.rows);
        const beforeProfile = structuredClone(collections.pmdProfile.rows);
        // Old object caches are save-compatible but cannot prove any roster.
        await save.updateTownRecords({ attestation: {
            payload: { playerId: '42', registeredCount: 999 }, sig: 'old',
        } as unknown as { payload: string; sig: string } });
        const first = await registry.refreshAttestation();
        const { payload, response } = signed!;
        expect(first).toEqual(response);
        // The POST carried this device's key, and the key stayed in the store.
        expect(payload.holder?.key).toBe(deviceKeys.records.get(42)?.publicKey);
        expect(deviceKeys.records.get(42)?.privateKey.extractable).toBe(false);
        expect(registry.attestationPayload()).toEqual(payload);
        expect((await save.getTownRecords()).attestation).toEqual(response);
        expect(await registry.checkPeerAttestation(response.payload, response.sig)).toEqual({ ok: true, payload });
        expect(await registry.verifyPeerAttestation({ ...payload, registeredCount: 999 }, response.sig)).toBe(false);
        apiCalls.mockResolvedValue('offline');
        expect(await registry.refreshAttestation()).toEqual(response);
        expect(apiCalls).toHaveBeenCalledTimes(1);
        // A forged expired payload must fail signature checking before expiry.
        const expired = { ...payload, expiresAt: new Date(Date.now() - 1).toISOString() };
        expect(await registry.checkPeerAttestation(toBase64(attestationBytes(expired)), response.sig))
            .toEqual({ ok: false, reason: 'bad-signature' });
        await save.updateTownRecords({ attestation: await signer.sign(expired) });
        expect(await registry.refreshAttestation()).toBeNull();
        expect(registry.attestationRejection()).toBe('malformed');
        expect(registry.hasAttestation()).toBe(false);
        expect(registry.attestationPayload()).toBeNull();
        expect(apiCalls).toHaveBeenCalledTimes(2);
        await registry.refreshAttestation();
        expect(apiCalls).toHaveBeenCalledTimes(2);
        expect(collections.pmdRoster.rows).toEqual(beforeRoster);
        expect(collections.pmdProfile.rows).toEqual(beforeProfile);
        expect(collections.pmdBag.rows).toEqual([]);
        expect(collections.pmdStorage.rows).toEqual([]);
        expect(collections.pmdMissions.rows).toEqual([]);
    });

    it('shares one in-flight POST and honours a 429 Retry-After on hub re-entry', async () => {
        const { registry } = setup([]);
        const apiCalls = serve(apiMock(async () => ({ status: 429, body: null, headers: { 'Retry-After': '120' } })));
        await Promise.all([registry.refreshAttestation(), registry.refreshAttestation()]);
        expect(apiCalls).toHaveBeenCalledTimes(1);
        await registry.refreshAttestation();
        expect(apiCalls).toHaveBeenCalledTimes(1);
        expect(registry.hasAttestation()).toBe(false);
        expect(registry.failure()).toEqual({ key: 'story.register.sync.http_error', status: 429 });
    });

    it('treats a 404 (holder-key route not deployed) as no attestation, and does not fall back to the GET', async () => {
        const { registry } = setup([], { attestationKey: (await registerSigner()).key });
        const apiCalls = serve(apiMock(async () => ({ status: 404, body: null })));
        expect(await registry.refreshAttestation()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
        expect(registry.failure()).toEqual({ key: 'story.register.sync.http_error', status: 404 });
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'no-attestation' });
        // Not re-asked on every walk into the square.
        await registry.refreshAttestation();
        expect(apiCalls).toHaveBeenCalledTimes(1);
    });

    it('does not re-ask on every hub entry once an answer failed to verify', async () => {
        // An answer that fails verification (a build with no register key, or
        // a dev build against a local api-time, fails every one) fails closed
        // and NOTHING caches — which is how hub entry became an unconditional
        // GET on every single walk into the square. The read cache cannot
        // cover this on its own: a registry write clears it.
        const apiCalls = serve(apiMock(async () => ({
            body: {
                payload: {
                    playerId: 'p1',
                    registeredCount: 1,
                    issuedAt: '2026-09-22T09:00:00.000Z',
                    expiresAt: '2026-09-22T21:00:00.000Z',
                },
                sig: 'c2ln',
            },
        })));
        const { registry } = setup([]);
        const reads = TestBed.inject(PmdReadService);

        await registry.refreshAttestation();
        expect(apiCalls).toHaveBeenCalledTimes(1);
        for (let entryNo = 0; entryNo < 3; entryNo++) {
            reads.invalidate();
            await registry.refreshAttestation();
        }
        expect(apiCalls).toHaveBeenCalledTimes(1);
        expect(registry.hasAttestation()).toBe(false);
    });

    it('leaves the hub with no attestation rather than an error when offline', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry } = setup([]);

        await expect(registry.refreshAttestation()).resolves.toBeNull();
        expect(registry.hasAttestation()).toBe(false);
    });
});

describe('RegistryService — shipped route contracts', () => {

    it('persists the quiz nature and sends only the starter contract on replay', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save } = setup([entry()]);
        await registry.register(entry(), 'quiz', { nature: 'Brave' });
        expect((await save.getTownRecords()).pendingRegistrations[0].body.nature).toBe('Brave');
        server.goOnline();
        await registry.syncPending();
        expect(server.registrationCalls()[0]).toMatchObject({
            path: expect.stringMatching(/\/pmd\/registry\/starter$/),
            body: { nature: 'Brave', species: 'Pikachu' },
        });
        expect(registry.failure()).toBeNull();
    });

    it('mints a second save slot its own starter and partner, and slot 1 exactly as before', async () => {
        const server = fakeRegister();
        server.install();
        localStorage.setItem(
            SAVE_SLOT_POINTER_KEY,
            JSON.stringify({ active: 2, started: [1, 2] }),
        );
        const { registry } = setup([entry({ id: 'local-a' }), entry({ id: 'local-b' })]);
        await registry.register(entry({ id: 'local-a' }), 'quiz', { nature: 'Brave' });
        await registry.register(entry({ id: 'local-b' }), 'partner');
        expect(server.registrationCalls().map(call => call.body)).toEqual([
            { nature: 'Brave', species: 'Pikachu', slot: 2 },
            { species: 'Pikachu', slot: 2 },
        ]);

        localStorage.removeItem(SAVE_SLOT_POINTER_KEY);
        await registry.register(entry({ id: 'local-a' }), 'partner');
        expect(server.registrationCalls().at(-1)?.body).toEqual({ species: 'Pikachu' });
    });

    it('sends a raid claim using the acquisition week, including after an offline wait', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const raid = entry({ species: 'Rayquaza', dexNo: 384, shiny: true });
        const { registry, save } = setup([raid]);
        await registry.register(raid, 'raid', { weekKey: '2026-W37' });
        expect((await save.getTownRecords()).pendingRegistrations[0].body.weekKey).toBe('2026-W37');
        server.goOnline();
        await registry.syncPending();
        expect(server.registrationCalls()[0]).toMatchObject({
            path: expect.stringMatching(/\/pmd\/raid\/claim$/),
            body: { weekKey: '2026-W37' },
        });
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });

    describe('what a raid claim paid into the Post Vault (doc 100 §6)', () => {
        const paid = { paid: 2000, reason: null };

        async function told(answer: Record<string, unknown> | 'offline') {
            serve(async () => (answer === 'offline' ? answer : {
                body: { pokemon: pokemon('uuid-1', { origin: 'raid', species: 'Rayquaza', dexNo: 384, shiny: true }), ...answer },
            }));
            const raid = entry({ species: 'Rayquaza', dexNo: 384, shiny: true });
            const { registry } = setup([raid]);
            const onPostCredit = vi.fn();
            await registry.register(raid, 'raid', { weekKey: '2026-W37' }, onPostCredit);
            return onPostCredit;
        }

        it('is told once, from the claim’s own answer', async () => {
            expect(await told({ alreadyMinted: false, postCredit: paid })).toHaveBeenCalledExactlyOnceWith(paid);
        });

        it('is not told by an older server, a replay, or no answer at all', async () => {
            expect(await told({ alreadyMinted: false })).not.toHaveBeenCalled();
            TestBed.resetTestingModule();
            expect(await told({ alreadyMinted: true, postCredit: paid })).not.toHaveBeenCalled();
            TestBed.resetTestingModule();
            expect(await told('offline')).not.toHaveBeenCalled();
        });
    });

    it('does not send or queue ordinary wild and boss recruits', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save } = setup([entry()]);
        for (const origin of ['wild', 'boss'] as const) {
            expect(await registry.register(entry(), origin)).toEqual(entry());
        }
        expect(server.calls).toEqual([]);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });

    it('does not POST legacy run reports or generic recruits and does not guess a missing raid week', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save } = setup([entry()]);
        const queuedAt = new Date().toISOString();
        const records = await save.getTownRecords();
        const pendingRunReports = [
            {
                phase: 'start' as const,
                idempotencyKey: 'start',
                queuedAt,
                body: {
                    runId: 'run',
                    dungeonId: 'beach',
                    seed: 1,
                    floorCount: 3,
                    partyIds: [],
                    startedAt: queuedAt,
                },
            },
            {
                phase: 'end' as const,
                idempotencyKey: 'end',
                queuedAt,
                body: {
                    runId: 'run',
                    outcome: 'clear' as const,
                    floorReached: 3,
                    recruits: [],
                    endedAt: queuedAt,
                },
            },
        ];
        await save.updateTownRecords({
            pendingRegistrations: ['wild', 'quiz', 'raid', 'partner'].map(origin => ({
                idempotencyKey: origin,
                queuedAt,
                body: {
                    localId: entry().id,
                    species: 'Pikachu',
                    dexNo: 25,
                    level: 12,
                    shiny: false,
                    origin: origin as 'wild' | 'quiz' | 'raid' | 'partner',
                    recruitedAt: queuedAt,
                },
            })),
            pendingReleases: [{ idempotencyKey: 'release', queuedAt, body: { ids: ['uuid-old'] } }],
            pendingRunReports,
        });
        await registry.syncPending();
        // The quiz starter without a nature is filed under one that suits it
        // (#5850); the raid claim without its week still cannot be.
        expect(server.calls.map(c => c.path.split('/registry/')[1])).toEqual([
            'starter',
            'partner',
            'uuid-old/release',
        ]);
        expect(server.registrationCalls()[0].body).toEqual({ nature: 'Brave', species: 'Pikachu' });
        const next = await save.getTownRecords();
        expect(next.pendingRegistrations.map(q => q.body.origin)).toEqual(['raid']);
        expect(next.pendingRunReports).toEqual(pendingRunReports);
        expect(next.pendingReleases).toEqual(records.pendingReleases);
    });

    it('surfaces a raid claim missing its week without making a request', async () => {
        const server = fakeRegister();
        server.install();
        const raid = entry({ species: 'Rayquaza', dexNo: 384, shiny: true });
        const { registry, save } = setup([raid]);
        await registry.register(raid, 'raid');
        expect(server.calls).toEqual([]);
        expect(registry.failure()?.key).toBe('story.register.sync.missing_context');
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
    });

    describe.each([
        ['online_banned', 'story.register.sync.raid_account_banned'],
        ['frozen', 'story.register.sync.raid_account_frozen'],
    ])('a raid claim refused 403 %s', (code, key) => {
        const held = { key, status: 403, held: true };
        const refuse = () => serve(async () => ({ status: 403, body: { code, message: 'a sentence for the log' } }));

        it('says so, keeps the prize and its claim, and forgets it once the claim lands', async () => {
            refuse();
            const raid = entry({ species: 'Rayquaza', dexNo: 384, shiny: true });
            const { registry, save } = setup([raid]);
            await registry.register(raid, 'raid', { weekKey: '2026-W37' });
            expect(registry.failure()).toEqual(held);
            await registry.syncPending();
            expect(registry.failure()).toEqual(held);
            expect(await save.getRoster()).toHaveLength(1);
            expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);

            fakeRegister().install();
            await registry.syncPending();
            expect(registry.failure()).toBeNull();
            expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
        });

        it('comes before another failure, and is not the next account\'s to read', async () => {
            const raid = entry({ species: 'Rayquaza', dexNo: 384, shiny: true });
            const { registry, changeAccount } = setup([raid]);
            TestBed.tick();
            serve(async () => ({ status: 404, body: {} }));
            await registry.refreshAttestation();
            refuse();
            await registry.register(raid, 'raid', { weekKey: '2026-W37' });
            expect(registry.failure()).toEqual(held);

            changeAccount(43);
            TestBed.tick();
            expect(registry.failure()?.held).toBeUndefined();
        });
    });

    it('a 403 with no hold code is still the plain HTTP line', async () => {
        serve(async () => ({ status: 403, body: {} }));
        const raid = entry({ species: 'Rayquaza', dexNo: 384, shiny: true });
        const { registry } = setup([raid]);
        await registry.register(raid, 'raid', { weekKey: '2026-W37' });
        expect(registry.failure()).toEqual({ key: 'story.register.sync.http_error', status: 403 });
    });

    // The KEY differs by operation because a write the server permanently
    // refused says something a read's 404 does not: this one has been taken
    // off the queue, so it is not coming back.
    it.each([
        ['mint', 'story.register.sync.refused_mint'],
        ['release', 'story.register.sync.refused_release'],
        ['attestation', 'story.register.sync.http_error'],
    ] as const)('exposes a %s 404 to the Register UI', async (operation, key) => {
        serve(async () => ({ status: 404, body: {} }));
        const { registry, save } = setup([entry()]);
        if (operation === 'mint') await registry.register(entry(), 'partner');
        if (operation === 'release') {
            await registry.release([entry({ registered: true })]);
            await releasesSent(registry);
        }
        if (operation === 'attestation') await registry.refreshAttestation();
        expect(registry.failure()).toEqual({ key, status: 404 });
        // A mint refused on the DIRECT path still queues: the register may be
        // mid-deploy, and the replay is where a second refusal retires it. A
        // release is only ever sent from the queue, so one refusal retires it.
        const records = await save.getTownRecords();
        if (operation === 'mint') expect(records.pendingRegistrations).toHaveLength(1);
        if (operation === 'release') expect(records.pendingReleases).toEqual([]);
    });

    it.each([
        null,
        false,
        { id: 'uuid-1' },
        { pokemon: pokemon('uuid-1', { species: 'Eevee' }), alreadyMinted: false },
    ])(
        'keeps the local entry unsealed for an invalid or incompatible mint response %#',
        async response => {
            serve(async () => ({ body: response }));
            const { registry, save, collections } = setup([entry()]);
            await registry.register(entry(), 'partner');
            expect(collections.pmdRoster.rows[0]).toEqual(entry());
            expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
            expect(registry.failure()?.key).toBe('story.register.sync.invalid_response');
        },
    );

    // The register's row for this acquisition is some OTHER Pokémon, and it
    // answers every repeat with that row: asking again is the forever-retry
    // of #5850. Never sealed, and the drain retires it.
    it.each([
        { pokemon: pokemon('uuid-1', { species: 'Eevee', dexNo: 133 }), alreadyMinted: true },
        { pokemon: pokemon('uuid-1', { shiny: true }), alreadyMinted: true },
        { pokemon: pokemon('uuid-1', { status: 'released' }), alreadyMinted: true },
        { pokemon: pokemon('uuid-1', { holder: 'listing' }), alreadyMinted: true },
    ])('retires a Partner the register already holds another row for %#', async response => {
        const api = serve(apiMock(async () => ({ body: response })));
        const { registry, save, collections } = setup([entry()]);
        await registry.register(entry(), 'partner');
        expect(collections.pmdRoster.rows[0]).toEqual(entry());
        expect(registry.failure()?.key).toBe('story.register.sync.already_filed');
        // Queued on the direct path, as every refusal is; the drain retires it.
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
        await registry.syncPending();
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
        expect(api).toHaveBeenCalledTimes(2);
        await registry.syncPending();
        expect(api).toHaveBeenCalledTimes(2);
    });

    it('files a retake answered with the hero\'s own row under the next nature, never over the hero', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, collections } = setup([entry(), entry({ id: 'quiz-retake' })]);
        await registry.register(entry(), 'quiz', { nature: 'Brave' });
        await registry.register(entry({ id: 'quiz-retake' }), 'quiz', { nature: 'Brave' });
        // Brave's row is the hero (uuid-1, already on the roster), so the
        // retake's Pikachu is filed under Hasty, the other nature it suits.
        expect(server.registrationCalls().map(c => c.body)).toEqual([
            { nature: 'Brave', species: 'Pikachu' },
            { nature: 'Brave', species: 'Pikachu' },
            { nature: 'Hasty', species: 'Pikachu' },
        ]);
        expect(collections.pmdRoster.rows.map(row => [row.id, row.registered])).toEqual([
            ['uuid-1', true],
            ['uuid-2', true],
        ]);
        expect(registry.failure()).toBeNull();
    });

    it('resumes an interrupted release batch at the id it stopped on, clearing the failure only on success', async () => {
        let failSecond = true;
        const released = new Set<string>();
        const releaseApi = serve(apiMock(async request => {
            const id = request.url.split('/').at(-2)!;
            // 503, not 404: this spec is about a batch that is INTERRUPTED and
            // resumes, and a 404 now means "this row will never release",
            // which retires the entry instead of replaying it.
            if (id === 'uuid-2' && failSecond) return { status: 503, body: {} };
            const alreadyReleased = released.has(id);
            released.add(id);
            return {
                body: {
                    pokemon: pokemon(id, { status: 'released' }),
                    alreadyReleased,
                },
            };
        }));
        const { registry, save } = setup([]);
        await registry.release([
            entry({ id: 'uuid-1', registered: true }),
            entry({ id: 'uuid-2', registered: true }),
        ]);
        await releasesSent(registry);
        expect(released.size).toBe(1);
        expect((await save.getTownRecords()).pendingReleases.map(q => q.body.ids)).toEqual([['uuid-2']]);
        expect(registry.failure()?.status).toBe(503);
        failSecond = false;
        await registry.syncPending();
        expect(releaseApi.mock.calls.map(([request]) => request.url.split('/').at(-2))).toEqual([
            'uuid-1',
            'uuid-2',
            'uuid-2',
        ]);
        expect(released.size).toBe(2);
        expect((await save.getTownRecords()).pendingReleases).toEqual([]);
        expect(registry.failure()).toBeNull();
    });

    it('does not dequeue a release on a malformed success response', async () => {
        serve(async () => ({ body: { released: 1 } }));
        const { registry, save } = setup([]);
        await registry.release([entry({ id: 'uuid-1', registered: true })]);
        await releasesSent(registry);
        expect((await save.getTownRecords()).pendingReleases).toHaveLength(1);
        expect(registry.failure()?.key).toBe('story.register.sync.invalid_response');
    });
});


describe('self attestation ownership', () => {
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); TestBed.resetTestingModule(); });

    it.each([null, 99])('rejects a genuine cached proof when the local account is %s', async id => {
        const proof = await signedProof();
        const { registry, save, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        changeAccount(id);
        serve(async () => ({ body: {} }));
        expect(await registry.refreshAttestation()).toBeNull();
        expect(registry.attestationPayload()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
        expect((await registry.checkPeerAttestation(proof.response.payload, proof.response.sig)).ok).toBe(true);
    });

    it('clears an adopted proof on sign-out without another refresh', async () => {
        const proof = await signedProof();
        const { registry, save, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        await registry.refreshAttestation();
        expect(registry.hasAttestation()).toBe(true);
        changeAccount(null);
        // Public proof reads fail closed even before the owner effect flushes.
        expect(registry.attestation()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
        TestBed.tick();
        expect(registry.hasAttestation()).toBe(false);
        expect(registry.attestationPayload()).toBeNull();
    });

    it('expires a published proof without another HTTP request', async () => {
        const proof = await signedProof(42, 1000);
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        vi.useFakeTimers();
        await registry.refreshAttestation();
        expect(registry.hasAttestation()).toBe(true);
        await vi.advanceTimersByTimeAsync(1001);
        expect(registry.hasAttestation()).toBe(false);
        expect(registry.attestationPayload()).toBeNull();
    });

    it('does not adopt old HTTP completion or let its finally clear the new account request', async () => {
        const proof = await signedProof();
        const { registry, save, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        const old = deferred<unknown>();
        const next = deferred<unknown>();
        const started = deferred<void>();
        const read = serve(apiMock(async () => ({ status: 404 }))
            .mockImplementationOnce(async () => { started.resolve(); return { body: await old.promise }; })
            .mockImplementationOnce(async () => ({ body: await next.promise })));
        const first = registry.refreshAttestation();
        await started.promise;
        changeAccount(99);
        const second = registry.refreshAttestation();
        old.resolve(proof.response);
        expect(await first).toBeNull();
        expect(registry.refreshAttestation()).toBe(second);
        next.resolve({});
        expect(await second).toBeNull();
        expect(read).toHaveBeenCalledTimes(2);
        expect((await save.getTownRecords()).attestation).toBeNull();
        expect(registry.attestationPayload()).toBeNull();
    });

    it('does not cache verified old work in a replacement save while its mutation is queued', async () => {
        const proof = await signedProof();
        const { registry, save, collections } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        const db = TestBed.inject(DatabaseService);
        const response = deferred<unknown>(); const reading = deferred<void>();
        serve(async () => {
            reading.resolve(); return { body: await response.promise };
        });
        const pending = registry.refreshAttestation(); await reading.promise;
        const held = deferred<void>(); const started = deferred<void>();
        const blocker = db.withSaveMutation(db.saveGeneration, () => true, async () => {
            started.resolve(); await held.promise;
        });
        await started.promise;
        const persist = vi.spyOn(db, 'withSaveMutation');
        response.resolve(proof.response);
        await vi.waitFor(() => expect(persist).toHaveBeenCalled());
        const replacement = db.replaceSave(async () => {
            collections.pmdTownRecords.rows.length = 0;
            await save.updateTownRecords({ attestation: null });
        });
        held.resolve(); await blocker; await replacement;
        expect(await pending).toBeNull();
        expect((await save.getTownRecords()).attestation).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
    });

    it('discards verification that finishes after an account switch', async () => {
        const proof = await signedProof();
        const { registry, save, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        const held = deferred<void>(); const entered = deferred<void>();
        const verify = crypto.subtle.verify.bind(crypto.subtle);
        vi.spyOn(crypto.subtle, 'verify').mockImplementation(async (...args) => {
            entered.resolve(); await held.promise; return verify(...args);
        });
        const pending = registry.refreshAttestation(); await entered.promise;
        changeAccount(99); TestBed.tick(); held.resolve();
        expect(await pending).toBeNull();
        expect(registry.attestationPayload()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
    });

    it('rejects a cache lookup held across account change and leaves replacement state alone', async () => {
        const proof = await signedProof();
        const { registry, save, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        const records = await save.getTownRecords(); const held = deferred<typeof records>();
        vi.spyOn(save, 'getTownRecords').mockReturnValueOnce(held.promise);
        const pending = registry.refreshAttestation(); changeAccount(99); held.resolve(records);
        expect(await pending).toBeNull();
        expect(registry.attestationPayload()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
    });

    it('waits for already-started persistence before replacing the save and never publishes its late proof', async () => {
        const proof = await signedProof();
        const { registry, save, collections } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        const db = TestBed.inject(DatabaseService);
        await save.getTownRecords();
        serve(attestationApi(() => proof.response));
        const held = deferred<void>(); const entered = deferred<void>();
        const upsert = collections.pmdTownRecords.upsert.bind(collections.pmdTownRecords);
        vi.spyOn(collections.pmdTownRecords, 'upsert').mockImplementationOnce(async value => {
            entered.resolve(); await held.promise; return upsert(value);
        });
        const pending = registry.refreshAttestation(); await entered.promise;
        let replaced = false;
        const replacement = db.replaceSave(async () => {
            replaced = true; collections.pmdTownRecords.rows.length = 0;
            await save.updateTownRecords({ attestation: null });
        });
        await Promise.resolve(); expect(replaced).toBe(false);
        held.resolve(); expect(await pending).toBeNull(); await replacement;
        expect((await save.getTownRecords()).attestation).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
    });

    it('owns its expiry callback and clears it on service destruction', async () => {
        const proof = await signedProof();
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        vi.useFakeTimers(); await registry.refreshAttestation();
        expect(vi.getTimerCount()).toBeGreaterThan(0);
        TestBed.resetTestingModule();
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(60_001);
        expect(registry.attestationPayload()).toBeNull();
    });

    it('reads no published proof after save replacement even without an auth signal change', async () => {
        const proof = await signedProof();
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        await registry.refreshAttestation();
        const consumer = computed(() => ({ receipt: registry.attestation(),
            payload: registry.attestationPayload(), ready: registry.hasAttestation() }));
        expect(consumer()).toEqual({ receipt: proof.response, payload: proof.payload, ready: true });
        expect(registry.attestation()).toEqual(proof.response);
        expect(registry.attestationPayload()).toEqual(proof.payload);
        expect(registry.hasAttestation()).toBe(true);
        await TestBed.inject(DatabaseService).replaceSave(async () => undefined);
        expect(consumer()).toEqual({ receipt: null, payload: null, ready: false });
        expect(registry.attestation()).toBeNull();
        expect(registry.attestationPayload()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
    });

    it('queues a new generation cache lookup after held replacement rather than reading its old save', async () => {
        const proof = await signedProof();
        const { registry, save, collections } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        const held = deferred<void>(); const entered = deferred<void>();
        const replacement = TestBed.inject(DatabaseService).replaceSave(async () => {
            entered.resolve(); await held.promise;
            collections.pmdTownRecords.rows.length = 0;
            await save.updateTownRecords({ attestation: null });
        });
        await entered.promise;
        const lookup = vi.spyOn(save, 'getTownRecords');
        serve(async () => ({ status: 404, body: null }));
        const pending = registry.refreshAttestation();
        expect(lookup).not.toHaveBeenCalled();
        expect(registry.hasAttestation()).toBe(false);
        held.resolve(); await replacement;
        expect(await pending).toBeNull();
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(registry.attestationPayload()).toBeNull();
    });

    it('invalidates an external proof consumer immediately even when replacement later fails', async () => {
        const proof = await signedProof();
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        await registry.refreshAttestation();
        const consumer = computed(() => registry.hasAttestation());
        expect(consumer()).toBe(true);
        const db = TestBed.inject(DatabaseService); const before = db.saveGeneration;
        const failure = db.replaceSave(async () => { throw new Error('restore failed'); });
        expect(db.saveGeneration).toBe(before + 1);
        expect(consumer()).toBe(false);
        await expect(failure).rejects.toThrow('restore failed');
        expect(db.saveGeneration).toBe(before + 1);
        expect(consumer()).toBe(false);
    });

});

describe('RegistryService — device key and holder-bound attestation (doc 62 §10.6 lane 3)', () => {
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); TestBed.resetTestingModule(); });
    /** Move the wall clock only — `new Date()` too, which the verifier reads. */
    const clockAt = (ms: number) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(ms); };

    it('mints one non-extractable key, POSTs it, and hands out a signer that verifies under holder.key', async () => {
        const signer = await registerSigner();
        serve(attestationApi(holderKey => signer.sign({
            user: 42, teamName: 'Team', rankTier: 1, issuedAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 60_000).toISOString(), pokemon: [],
            holder: { alg: 'Ed25519', key: holderKey },
        })));
        const { registry, deviceKeys } = setup([], { attestationKey: signer.key });
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'no-key' });
        await registry.refreshAttestation();
        const stored = deviceKeys.records.get(42)!;
        expect(stored.privateKey.extractable).toBe(false);
        await expect(crypto.subtle.exportKey('pkcs8', stored.privateKey)).rejects.toThrow();

        const material = await registry.sealMaterial();
        if (!material.ok) throw new Error(material.reason);
        expect(material.devicePublicKey).toBe(stored.publicKey);
        expect(material.payload.holder).toEqual({ alg: 'Ed25519', key: stored.publicKey });
        expect(material.response).toEqual(registry.attestation());
        expect(Object.values(material as Record<string, unknown>)).not.toContain(stored.privateKey);
        const bytes = new TextEncoder().encode('pmd-dojo-seat/1');
        const sig = await material.sign(bytes);
        const holder = await crypto.subtle.importKey('raw', fromBase64(material.payload.holder!.key),
            { name: 'Ed25519' }, false, ['verify']);
        expect(await crypto.subtle.verify({ name: 'Ed25519' }, holder, sig, bytes)).toBe(true);
    });

    it('drops the key and the attestation on an account swap', async () => {
        const proof = await signedProof();
        const { registry, save, deviceKeys, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        serve(async () => ({ status: 404, body: null }));
        await registry.refreshAttestation();
        expect(registry.hasAttestation()).toBe(true);
        const material = await registry.sealMaterial();
        expect(material.ok).toBe(true);

        changeAccount(99);
        TestBed.tick();
        expect(registry.hasAttestation()).toBe(false);
        await vi.waitFor(() => expect(deviceKeys.records.has(42)).toBe(false));
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'no-key' });
        // A signer handed out before the swap no longer signs.
        if (material.ok) await expect(material.sign(new Uint8Array(4))).rejects.toThrow();
        // The new account gets its own key; 42's cached proof is not its own.
        expect(await registry.refreshAttestation()).toBeNull();
        expect(deviceKeys.records.get(99)?.publicKey).not.toBe(proof.device.publicKey);
        expect(registry.attestationPayload()).toBeNull();
    });

    it('keeps the key through a signed-out (or still-restoring) session', async () => {
        const proof = await signedProof();
        const { registry, deviceKeys, changeAccount } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        TestBed.tick();
        changeAccount(null);
        TestBed.tick();
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'signed-out' });
        changeAccount(42);
        TestBed.tick();
        await Promise.resolve();
        expect(deviceKeys.records.get(42)).toBe(proof.device);
    });

    it('reuses the offline cache while it is unexpired, and only then', async () => {
        const proof = await signedProof(42, 1000);
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        const apiCalls = serve(apiMock(async () => 'offline'));
        expect(await registry.refreshAttestation()).toEqual(proof.response);
        expect(await registry.refreshAttestation()).toEqual(proof.response);
        expect(apiCalls).not.toHaveBeenCalled();
        expect((await registry.sealMaterial()).ok).toBe(true);

        clockAt(Date.parse(proof.payload.expiresAt) + 1);
        expect(await registry.refreshAttestation()).toBeNull();
        expect(apiCalls).toHaveBeenCalledTimes(1);
        expect(registry.hasAttestation()).toBe(false);
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'no-attestation' });
    });

    it('refuses the cached attestation once the key store has been cleared', async () => {
        const proof = await signedProof();
        const { registry, save, deviceKeys } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        deviceKeys.records.clear();
        const apiCalls = serve(apiMock(async () => 'offline'));

        expect(await registry.refreshAttestation()).toBeNull();
        // A fresh key was minted and asked for; the old holder is not it.
        expect(apiCalls).toHaveBeenCalledTimes(1);
        expect(deviceKeys.records.get(42)?.publicKey).not.toBe(proof.device.publicKey);
        expect(registry.hasAttestation()).toBe(false);
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'holder-mismatch' });
    });

    it('refuses a legacy payload (no holder) for sealing, from the cache and from the network', async () => {
        const proof = await signedProof(42, 60_000, { holder: false });
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        // The server answering with the GET's shape is no better.
        const apiCalls = serve(apiMock(async () => ({ body: proof.response })));

        expect(await registry.refreshAttestation()).toBeNull();
        expect(apiCalls).toHaveBeenCalledTimes(1);
        expect(registry.attestationRejection()).toBeNull();
        expect(registry.hasAttestation()).toBe(false);
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'legacy-attestation' });
        // ...and the peer half still verifies it: the signature is genuine.
        expect((await registry.checkPeerAttestation(proof.response.payload, proof.response.sig)).ok).toBe(true);
    });

    it('refuses an attestation whose holder is another device, and re-fetches for ours when online', async () => {
        const foreign = await signedProof();
        const proof = await signedProof(42, 60_000, { holder: foreign.device.publicKey });
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        const apiCalls = attestationApi(holderKey => proof.signer.sign({ ...proof.payload,
            expiresAt: new Date(Date.now() + 60_000).toISOString(), holder: { alg: 'Ed25519', key: holderKey } }));
        serve(apiCalls.mockImplementationOnce(async () => ({ body: proof.response })));

        expect(await registry.refreshAttestation()).toBeNull();
        expect(await registry.sealMaterial()).toEqual({ ok: false, reason: 'holder-mismatch' });
        expect(registry.hasAttestation()).toBe(false);

        // Online again, past the cooldown: ours arrives and replaces it.
        clockAt(Date.now() + REGISTRY.attestationRetryMs + 1);
        const ours = await registry.refreshAttestation();
        expect(ours).not.toBeNull();
        expect(apiCalls).toHaveBeenCalledTimes(2);
        const material = await registry.sealMaterial();
        expect(material.ok && material.payload.holder?.key).toBe(proof.device.publicKey);
        expect((await save.getTownRecords()).attestation).toEqual(ours);
    });

    it('refreshes after a save push, and serves the cache if the refresh does not land', async () => {
        const proof = await signedProof();
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        let mirror = 'before';
        const apiCalls = attestationApi(holderKey => proof.signer.sign({ ...proof.payload,
            pokemon: [{ id: 'p', species: 'Eevee', dexNo: 133, shiny: false, mirrorHash: mirror, level: 5, moves: [] }],
            holder: { alg: 'Ed25519', key: holderKey } }));
        serve(apiCalls);
        expect(await registry.refreshAttestation()).toEqual(proof.response);
        expect(apiCalls).not.toHaveBeenCalled();

        mirror = 'after-push';
        TestBed.inject(SavePushedEvents).emit();
        await vi.waitFor(() => expect(registry.attestationPayload()?.pokemon[0]?.mirrorHash).toBe('after-push'));
        expect(apiCalls).toHaveBeenCalledTimes(1);
        // Fresh now, so the next hub entry is a cache hit again.
        await registry.refreshAttestation();
        expect(apiCalls).toHaveBeenCalledTimes(1);

        // A burst of pushes (dialogs push directly) costs one request.
        const events = TestBed.inject(SavePushedEvents);
        events.emit(); events.emit(); events.emit();
        await vi.waitFor(() => expect(apiCalls).toHaveBeenCalledTimes(2));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(apiCalls).toHaveBeenCalledTimes(2);
        // It was asked after the whole burst, so it is fresh for all three.
        await registry.refreshAttestation();
        expect(apiCalls).toHaveBeenCalledTimes(2);

        // A push whose refresh cannot reach the server keeps the valid one.
        apiCalls.mockResolvedValue('offline');
        TestBed.inject(SavePushedEvents).emit();
        await vi.waitFor(() => expect(apiCalls).toHaveBeenCalledTimes(3));
        await registry.refreshAttestation();
        expect(registry.attestationPayload()?.pokemon[0]?.mirrorHash).toBe('after-push');
    });

    it('refreshes after a row push that changed a sealed Pokémon, which stores no save (doc 96 §14)', async () => {
        const proof = await signedProof();
        const { registry, save } = setup([], { attestationKey: proof.key, deviceKeys: proof.deviceKeys });
        await save.updateTownRecords({ attestation: proof.response });
        const apiCalls = attestationApi(holderKey => proof.signer.sign({ ...proof.payload,
            pokemon: [{ id: 'p', species: 'Eevee', dexNo: 133, shiny: false, mirrorHash: 'after-row', level: 6, moves: [] }],
            holder: { alg: 'Ed25519', key: holderKey } }));
        serve(apiCalls);
        await registry.refreshAttestation();
        expect(apiCalls).not.toHaveBeenCalled();

        TestBed.inject(SavePushedEvents).emitMirror();
        await vi.waitFor(() => expect(registry.attestationPayload()?.pokemon[0]?.mirrorHash).toBe('after-row'));
        expect(apiCalls).toHaveBeenCalledTimes(1);
    });

    it('stops listening for pushes once destroyed', async () => {
        const { registry } = setup([]);
        const refresh = vi.spyOn(registry, 'refreshAttestation');
        const events = TestBed.inject(SavePushedEvents);
        TestBed.resetTestingModule();
        events.emit();
        await Promise.resolve();
        expect(refresh).not.toHaveBeenCalled();
    });
});

describe('RegistryService — the e2e attestation key (doc 62 §9 lane 7)', () => {
    afterEach(() => { TestBed.resetTestingModule(); });

    it('is the published key until the suite hands over its own', async () => {
        const { registry } = setup([], { attestationKey: 'published-key' });
        expect(registry.attestationPublicKey()).toBe('published-key');
        const signer = await registerSigner();
        registry.useTestAttestationKey(signer.key);
        expect(registry.attestationPublicKey()).toBe(signer.key);
    });

    it('verifies our own attestation and a peer\'s under the handed-over key, after boot', async () => {
        // Under no key at all (this setup's), every answer is refused; the
        // suite's key arrives once the service already exists, as
        // `__pmdTestApi.useRegistryKey` does.
        const proof = await signedProof();
        const { registry } = setup([], { deviceKeys: proof.deviceKeys });
        serve(attestationApi(() => proof.response));
        expect(await registry.refreshAttestation()).toBeNull();
        expect(registry.attestationRejection()).toBe('no-key');

        // The refusal's retry back-off does not outlive the key it was under.
        registry.useTestAttestationKey(proof.key);
        await registry.refreshAttestation();
        expect(registry.attestationPayload()?.user).toBe(42);
        expect((await registry.sealMaterial()).ok).toBe(true);
        expect((await registry.checkPeerAttestation(proof.response.payload, proof.response.sig)).ok).toBe(true);

        // A key the server did not sign with verifies nothing.
        registry.useTestAttestationKey((await registerSigner()).key);
        expect((await registry.checkPeerAttestation(proof.response.payload, proof.response.sig)).ok).toBe(false);
    });

    it('settles by waiting for the session and a load already out, and starts none of its own', async () => {
        // `useRegistryKey` lets old-key work land before the handover; it must
        // not spend a round trip and a save write on an answer the old key refuses.
        const proof = await signedProof();
        const session = deferred<void>();
        const { registry } = setup([], { deviceKeys: proof.deviceKeys, sessionReady: session.promise });
        const answer = deferred<unknown>();
        const asked = deferred<void>();
        const read = serve(apiMock(async () => { asked.resolve(); return { body: await answer.promise }; }));

        let settled = false;
        const first = registry.attestationSettled().then(() => { settled = true; });
        await Promise.resolve();
        expect(settled).toBe(false);
        session.resolve();
        await first;
        expect(read).not.toHaveBeenCalled();

        const hubEntry = registry.refreshAttestation();
        await asked.promise;
        settled = false;
        const second = registry.attestationSettled().then(() => { settled = true; });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(settled).toBe(false);
        answer.resolve(proof.response);
        await second;
        expect(await hubEntry).toBeNull();
        expect(read).toHaveBeenCalledTimes(1);

        // Then the handover and ONE load under the new key publish it.
        registry.useTestAttestationKey(proof.key);
        await registry.refreshAttestation();
        expect(registry.attestationPayload()?.user).toBe(42);
        expect(read).toHaveBeenCalledTimes(2);
    });
});

/**
 * #5850's "Registered fairness" split (2026-12-07): the starter was left
 * unregistered while the Partner beside it was sealed. A free pick outside
 * the verdict's pair was never filed, and a starter whose nature the register
 * held for another Pokémon was asked about forever.
 */
describe('RegistryService — every starter is filed (#5850)', () => {
    const quizBody = (overrides: Record<string, unknown> = {}) => ({
        localId: 'treecko-local',
        species: 'Treecko',
        dexNo: 252,
        level: 5,
        shiny: false,
        origin: 'quiz' as const,
        recruitedAt: '2026-12-06T03:48:00.000Z',
        ...overrides,
    });

    it('files a free pick with no nature of its own under one that suits it', async () => {
        const server = fakeRegister();
        server.install();
        const riolu = entry({ id: 'riolu-local', species: 'Riolu', dexNo: 447, origin: 'quiz' });
        const { registry, collections } = setup([riolu]);

        const sealed = await registry.register(riolu, 'quiz');

        // Riolu is only Sassy's.
        expect(server.registrationCalls()[0].body).toEqual({ nature: 'Sassy', species: 'Riolu' });
        expect(sealed).toMatchObject({ id: 'uuid-1', registered: true });
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['uuid-1']);
    });

    it('takes a legacy queue entry\'s missing nature from the profile when it suits', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save } = setup([entry()]);
        await save.mutateProfile(() => ({ patch: { quizNature: 'Hasty' }, result: null }));
        await save.updateTownRecords({
            pendingRegistrations: [{ idempotencyKey: 'legacy', queuedAt: '2026-09-01T00:00:00.000Z',
                body: quizBody({ localId: 'pikachu-local', species: 'Pikachu', dexNo: 25 }) }],
        });

        await registry.syncPending();

        expect(server.registrationCalls().map(c => c.body)).toEqual([{ nature: 'Hasty', species: 'Pikachu' }]);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });

    it('moves on when a replay returns a different Pokémon, and keeps the nature it reached', async () => {
        const server = fakeRegister();
        server.install();
        // Hardy's row is a Torchic from a first pick the save no longer holds.
        server.seed('starter:Hardy', 'uuid-torchic', 'Torchic');
        let calls = 0;
        serve(async request => (++calls === 1 ? server.handler(request) : 'offline'));
        const { registry, save, collections } = setup([
            entry({ id: 'treecko-local', species: 'Treecko', dexNo: 252, origin: 'quiz' }),
        ]);
        await save.updateTownRecords({
            pendingRegistrations: [{ idempotencyKey: 'q', queuedAt: '2026-12-06T03:48:00.000Z',
                body: quizBody({ nature: 'Hardy' }) }],
        });

        await registry.syncPending();

        // Hardy answered with uuid-torchic, not this Treecko: never adopted.
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['treecko-local']);
        expect((await save.getTownRecords()).pendingRegistrations.map(q => q.body)).toEqual([
            quizBody({ nature: 'Quiet', takenNatures: ['Hardy'] }),
        ]);

        server.install();
        await registry.syncPending();

        expect(server.registrationCalls().map(c => c.body)).toEqual([
            { nature: 'Hardy', species: 'Treecko' },
            { nature: 'Quiet', species: 'Treecko' },
        ]);
        expect(collections.pmdRoster.rows.map(r => [r.id, r.registered])).toEqual([['uuid-1', true]]);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });

    it('retires a starter once every nature it suits holds another Pokémon, and never asks again', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save, collections } = setup([
            entry({ id: 'uuid-brave', registered: true }),
            entry({ id: 'uuid-hasty', registered: true }),
            entry({ id: 'third-local' }),
        ]);
        server.seed('starter:Brave', 'uuid-brave', 'Pikachu');
        server.seed('starter:Hasty', 'uuid-hasty', 'Pikachu');

        await registry.register(entry({ id: 'third-local' }), 'quiz', { nature: 'Brave' });

        expect(registry.failure()?.key).toBe('story.register.sync.already_filed');
        expect(server.registrationCalls()).toHaveLength(2);
        await registry.syncPending();
        expect(server.registrationCalls()).toHaveLength(2);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['uuid-brave', 'uuid-hasty', 'third-local']);
    });

    it('files an unsealed hero once, beside a sealed Partner, on the next sync', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save, collections } = setup([
            entry({ id: 'riolu-local', species: 'Riolu', dexNo: 447, origin: 'quiz', partySlot: 0 }),
            entry({ id: 'uuid-partner', species: 'Eevee', dexNo: 133, origin: 'partner', partySlot: 1,
                registered: true }),
        ]);
        await save.mutateProfile(() => ({
            patch: { heroRosterId: 'riolu-local', partnerRosterId: 'uuid-partner' }, result: null,
        }));

        await registry.syncPending();

        expect(server.registrationCalls().map(c => c.body)).toEqual([{ nature: 'Sassy', species: 'Riolu' }]);
        expect(collections.pmdRoster.rows.map(r => [r.id, r.partySlot, r.registered])).toEqual([
            ['uuid-partner', 1, true],
            ['uuid-1', 0, true],
        ]);
        const profile = await save.getProfile();
        expect(profile.heroRosterId).toBe('uuid-1');
        expect(profile.storyFlags[REGISTER_OWED_MINTS_FLAG]).toBe(true);

        // Once per save: an entry unsealed later is not swept again.
        await collections.pmdRoster.insert(entry({ id: 'later-local', origin: 'quiz' }) as PmdRosterEntry & Record<string, unknown>);
        await registry.syncPending();
        expect(server.registrationCalls()).toHaveLength(1);
    });

    it('files an evolved hero as its line\'s starter, and passes over Klefki', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, save, collections } = setup([
            entry({ id: 'raichu-local', species: 'Raichu', dexNo: 26, origin: 'quiz', partySlot: 0 }),
            entry({ id: 'klefki-local', species: 'Klefki', dexNo: 707, origin: 'quiz' }),
        ]);
        await save.mutateProfile(() => ({ patch: { heroRosterId: 'raichu-local' }, result: null }));

        await registry.syncPending();

        expect(server.registrationCalls().map(c => c.body)).toEqual([{ nature: 'Brave', species: 'Pikachu' }]);
        expect(collections.pmdRoster.rows.map(r => [r.id, r.species, r.registered])).toEqual([
            ['klefki-local', 'Klefki', undefined],
            ['uuid-1', 'Raichu', true],
        ]);
        expect((await save.getTownRecords()).pendingRegistrations).toEqual([]);
    });
});
