import { TestBed } from '@angular/core/testing';
import { RegistryService } from './registry.service';
import { MarketService } from '../market/market.service';
import { SaveService } from '../save/save.service';
import { DatabaseService } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { FakeCollection } from '../database/database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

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
 * A stand-in for the register, with the one property that makes the offline
 * queue safe: uniqueness rows. A repeat of an Idempotency-Key answers with
 * the row it already minted rather than minting a second Pokémon.
 */
function fakeRegister() {
    const calls: ServerCall[] = [];
    const minted = new Map<string, string>();
    let online = true;
    let nextId = 1;

    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
        if (!online) throw new TypeError('Failed to fetch');
        const path = String(url);
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const key = headers['Idempotency-Key'] ?? null;
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        calls.push({ path, idempotencyKey: key, body });

        const json = (value: unknown) =>
            ({ ok: true, json: async () => value }) as unknown as Response;

        if (path.endsWith('/pmd/registry/register')) {
            const existing = key ? minted.get(key) : undefined;
            const id = existing ?? `uuid-${nextId++}`;
            if (key) minted.set(key, id);
            return json({
                localId: body['localId'],
                id,
                registeredAt: '2026-09-10T12:00:00.000Z',
            });
        }
        if (path.endsWith('/pmd/registry/release')) {
            return json({ released: (body['ids'] as string[]).length });
        }
        if (path.includes('/pmd/registry/runs/')) {
            return json({ registered: [] });
        }
        return { ok: false, json: async () => ({}) } as unknown as Response;
    };

    return {
        calls,
        minted,
        goOffline: () => (online = false),
        goOnline: () => (online = true),
        install: () => {
            vi.stubGlobal('fetch', vi.fn(fetchImpl));
        },
        registrationCalls: () =>
            calls.filter(c => c.path.endsWith('/pmd/registry/register')),
        releaseCalls: () => calls.filter(c => c.path.endsWith('/pmd/registry/release')),
    };
}

function setup(roster: PmdRosterEntry[], opts: { signedIn?: boolean } = {}) {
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
    };
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
            {
                provide: PmdAuthService,
                useValue: {
                    getValidAccessToken: async () =>
                        opts.signedIn === false ? null : 'access-token',
                },
            },
        ],
    });
    return {
        registry: TestBed.inject(RegistryService),
        save: TestBed.inject(SaveService),
        collections,
    };
}

describe('RegistryService — registration (doc 28 §1)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('adopts the register uuid and the seal when the mint lands', async () => {
        const server = fakeRegister();
        server.install();
        const { registry, collections } = setup([entry({ id: 'pikachu-local' })]);

        const sealed = await registry.register(entry({ id: 'pikachu-local' }), 'wild');

        expect(sealed.id).toBe('uuid-1');
        expect(sealed.registered).toBe(true);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['uuid-1']);
        // Every registry WRITE carries a key, or a replay would duplicate it
        expect(server.registrationCalls()[0].idempotencyKey).toBeTruthy();
        expect(server.registrationCalls()[0].body['origin']).toBe('wild');
    });

    it('queues the mint when the register is unreachable — the Pokémon is kept', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save, collections } = setup([entry({ id: 'pikachu-local' })]);

        const result = await registry.register(entry({ id: 'pikachu-local' }), 'wild');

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

        await registry.register(entry(), 'wild');

        expect(server.calls).toEqual([]);
        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
    });
});

describe('RegistryService — replaying the queue (doc 28 §5)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('replays queued mints on the next sync and rewrites the ids', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save, collections } = setup([
            entry({ id: 'pikachu-local' }),
            entry({ id: 'eevee-local', species: 'Eevee', dexNo: 133 }),
        ]);

        await registry.register(entry({ id: 'pikachu-local' }), 'wild');
        await registry.register(
            entry({ id: 'eevee-local', species: 'Eevee', dexNo: 133 }),
            'boss',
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
        await registry.register(entry({ id: 'pikachu-local' }), 'wild');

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
                        origin: 'wild',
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
        await registry.register(entry({ id: 'pikachu-local' }), 'wild');

        await registry.syncPending();

        expect((await save.getTownRecords()).pendingRegistrations).toHaveLength(1);
    });
});

describe('RegistryService — release (doc 28 §4)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('posts only the seals there are to surrender', async () => {
        const server = fakeRegister();
        server.install();
        const { registry } = setup([]);

        await registry.release([entry({ id: 'unsealed-1' })]);
        expect(server.releaseCalls()).toEqual([]);

        await registry.release([
            entry({ id: 'uuid-1', registered: true }),
            entry({ id: 'unsealed-2' }),
        ]);
        expect(server.releaseCalls()).toHaveLength(1);
        expect(server.releaseCalls()[0].body['ids']).toEqual(['uuid-1']);
    });

    it('queues a release made offline and replays it on the next sync', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry, save } = setup([]);

        await registry.release([entry({ id: 'uuid-9', registered: true })]);
        const queued = (await save.getTownRecords()).pendingReleases;
        expect(queued).toHaveLength(1);
        expect(queued[0].body.ids).toEqual(['uuid-9']);

        server.goOnline();
        await registry.syncPending();

        expect(server.releaseCalls()).toHaveLength(1);
        // The same key rides the replay, so a re-delivered release is a no-op
        expect(server.releaseCalls()[0].idempotencyKey).toBe(queued[0].idempotencyKey);
        expect((await save.getTownRecords()).pendingReleases).toEqual([]);
    });

    it('drains mints before releases — a release needs a row to release', async () => {
        const server = fakeRegister();
        server.install();
        server.goOffline();
        const { registry } = setup([entry({ id: 'pikachu-local' })]);
        await registry.register(entry({ id: 'pikachu-local' }), 'wild');
        await registry.release([entry({ id: 'uuid-old', registered: true })]);

        server.goOnline();
        await registry.syncPending();

        const order = server.calls.map(c => c.path.split('/registry/')[1]);
        expect(order.indexOf('register')).toBeLessThan(order.indexOf('release'));
    });
});

describe('RegistryService — held raid prizes (doc 28 §4)', () => {
    afterEach(() => vi.unstubAllGlobals());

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
        });

        expect(await registry.claimPrize(held.id)).not.toBeNull();
        expect(await registry.claimPrize(held.id)).toBeNull();
    });
});

describe('RegistryService — presence seal flag (doc 28 §2)', () => {
    afterEach(() => vi.unstubAllGlobals());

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
    afterEach(() => vi.unstubAllGlobals());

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

    it('shares attestation reads and respects the Post cooldown on hub re-entry', async () => {
        const { registry } = setup([]);
        const fetchMock = vi.fn().mockImplementation(async () => new Response('', { status: 429 }));
        vi.stubGlobal('fetch', fetchMock);
        await Promise.all([registry.refreshAttestation(), registry.refreshAttestation()]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const market = TestBed.inject(MarketService);
        expect((await market.vault()).source).toBe('local');
        await registry.refreshAttestation();
        expect(fetchMock).toHaveBeenCalledTimes(1);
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
