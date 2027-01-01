import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MINECRAFT_TRAVEL_ERRORS } from '@singularity/pmd-contracts';
import { onTestFinished } from 'vitest';
import type {
    MinecraftTravelResponse,
    MinecraftTraveller,
    RegisteredPokemon,
} from '@singularity/pmd-contracts';
import { makeDb } from '../../../../testing/fake-save-db';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import type { PmdRosterEntry } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import {
    MinecraftTransferService,
    minecraftRefusalFromBody,
    minecraftRefusalKey,
    minecraftSendBlock,
    rosterOriginFor,
} from './minecraft-transfer.service';
import { fusionLinks } from '../../../shared/lib/pokemon-data/fusions';
import { provideArrivalMoves } from '../../../features/dungeon/services/arrival-moves.provider';

/**
 * Travelling Pokémon, PMD ⇄ Minecraft, the client half. What has to hold:
 *
 *  - the roster changes only AFTER api-time answers 200, and exactly as the
 *    response says: Bring adds the register uuid, `origin: 'minecraft'`,
 *    sealed, with the mirror's level, XP and moves; Send removes the entry;
 *    Cancel puts it back as it was;
 *  - only a registered entry in storage with nothing held can be sent, and
 *    the refusals this client owns never reach the network;
 *  - every write names an Idempotency-Key, reused after an unknown answer;
 *  - `available: false` is its own state (the tab hides), distinct from a
 *    failure and from "not linked".
 *
 * Real SaveService over the in-memory collections; the only fake wire is a
 * fake api-time behind HttpClient (`answerPmdApiAsSent`).
 */

const REGISTER_ID = 'a1b2c3d4-e5f6-4789-8abc-def012345678';
const TRANSFER_ID = '0f9e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f';

const traveller = (overrides: Partial<MinecraftTraveller> = {}): MinecraftTraveller => ({
    registerId: REGISTER_ID,
    transferId: TRANSFER_ID,
    state: 'arrived',
    species: 'Pikachu',
    dexNo: 25,
    shiny: true,
    gender: 'F',
    level: 120,
    pmdLevel: 100,
    levelCapped: true,
    nickname: 'Sparky',
    ...overrides,
});

const registered = (overrides: Partial<RegisteredPokemon> = {}): RegisteredPokemon => ({
    id: REGISTER_ID,
    holder: 'roster',
    species: 'Pikachu',
    dexNo: 25,
    shiny: true,
    gender: 'F',
    origin: 'minecraft',
    status: 'active',
    mirror: {
        level: 100,
        xp: 1_000_000,
        moves: ['thunderbolt', 'quickattack'],
        iq: 12,
        heldItem: null,
        statBoosts: { atk: 2, def: 0, spAtk: 0, spDef: 0, speed: 0, maxHp: 0 },
    },
    mirrorHash: 'hash',
    releasedAt: null,
    createdAt: '2026-10-01T10:00:00.000Z',
    ...overrides,
});

const response = (
    action: MinecraftTravelResponse['action'],
    overrides: Partial<MinecraftTravelResponse> = {},
): MinecraftTravelResponse => ({
    action,
    pokemon: registered({ holder: action === 'send' ? 'minecraft' : 'roster' }),
    traveller:
        action === 'send' ? traveller({ state: 'on-the-way', level: 40, pmdLevel: 40, levelCapped: false }) : null,
    replayed: false,
    ...overrides,
});

const rosterEntry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: REGISTER_ID,
    species: 'Pikachu',
    dexNo: 25,
    level: 40,
    xp: 64_000,
    moves: ['Thunderbolt'],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    origin: 'wild',
    registered: true,
    recruitedAt: '2026-09-24T10:00:00.000Z',
    ...overrides,
});

interface Call {
    url: string;
    method: string;
    headers: Record<string, string>;
    withCredentials: boolean;
}

/** A request as HttpClient sent it: the URL with its query and every header. */
function sent(request: HttpRequest<unknown>): Call {
    return {
        url: request.urlWithParams,
        method: request.method,
        headers: Object.fromEntries(request.headers.keys().map(name => [name, request.headers.get(name) ?? ''])),
        withCredentials: request.withCredentials,
    };
}

function json(status: number, body: unknown): PmdApiReply {
    return { status, body };
}

describe('MinecraftTransferService', () => {
    let db: ReturnType<typeof makeDb>;
    let service: MinecraftTransferService;
    let save: SaveService;
    let calls: Call[];
    /** The next answers, in order; none left is no route (offline). */
    let answers: PmdApiReply[];
    let signedIn: boolean;
    let renewed: boolean;
    const sync = { markDirty: vi.fn(), pushSnapshot: vi.fn(async () => true) };

    beforeEach(() => {
        db = makeDb();
        calls = [];
        answers = [];
        signedIn = true;
        renewed = false;
        sync.markDirty.mockClear();
        sync.pushSnapshot.mockClear();

        TestBed.configureTestingModule({
            providers: [
                answerPmdApiAsSent(request => {
                    calls.push(sent(request));
                    return answers.shift() ?? 'offline';
                }),
                // The moveset rule the app provides: the dungeon's.
                provideArrivalMoves(),
                SaveService,
                { provide: DatabaseService, useValue: db.service },
                { provide: SyncService, useValue: sync },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        renewSession: async () => renewed,
                    },
                },
            ],
        });
        service = TestBed.inject(MinecraftTransferService);
        save = TestBed.inject(SaveService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const offline: PmdApiReply = 'offline';

    describe('the list', () => {
        it('is the travellers, with the linked name, once linked', async () => {
            answers.push(json(200, {
                available: true,
                linked: true,
                minecraftName: 'Steve',
                travellers: [traveller()],
            }));
            expect(await service.list()).toEqual({
                kind: 'linked',
                minecraftName: 'Steve',
                travellers: [traveller()],
            });
            expect(calls[0].url).toBe('/api/pmd/transfer/minecraft');
            // The cookie session: credentials, and no Authorization header.
            expect(calls[0].withCredentials).toBe(true);
            expect(new Headers(calls[0].headers).has('Authorization')).toBe(false);
        });

        it('is the link prompt when no Minecraft account is linked', async () => {
            answers.push(json(200, { available: true, linked: false, minecraftName: null, travellers: [] }));
            expect(await service.list()).toEqual({ kind: 'unlinked' });
        });

        it('is not-available — not unavailable — when the server has no Minecraft travel', async () => {
            answers.push(json(200, { available: false, linked: false, minecraftName: null, travellers: [] }));
            expect(await service.list()).toEqual({ kind: 'not-available' });
            answers.push(json(503, { code: MINECRAFT_TRAVEL_ERRORS.notConfigured }));
            expect(await service.list()).toEqual({ kind: 'not-available' });
        });

        it('says unavailable on another 5xx and on a body off the contract', async () => {
            answers.push(json(502, {}));
            expect(await service.list()).toEqual({ kind: 'unavailable' });
            answers.push(json(200, { available: 'yes' }));
            expect(await service.list()).toEqual({ kind: 'unavailable' });
        });

        it('never touches the network signed out, and says offline when nothing answers', async () => {
            signedIn = false;
            expect(await service.list()).toEqual({ kind: 'signed-out' });
            expect(calls).toHaveLength(0);
            signedIn = true;
            answers.push(offline);
            expect(await service.list()).toEqual({ kind: 'offline' });
        });
    });

    describe('send', () => {
        it('pushes the save, sends, and removes the entry after the 200', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(200, response('send')));

            const outcome = await service.send(REGISTER_ID);

            expect(outcome).toMatchObject({ ok: true, traveller: { state: 'on-the-way' } });
            expect(calls[0].method).toBe('POST');
            expect(calls[0].url).toBe(`/api/pmd/transfer/minecraft/${REGISTER_ID}/send`);
            expect(calls[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
            // The mirror Minecraft builds it from is the last push, so push first.
            expect(sync.pushSnapshot).toHaveBeenCalled();
            expect(await save.getRoster()).toEqual([]);
            expect(sync.markDirty).toHaveBeenCalled();
        });

        it('refuses what cannot travel before asking anyone', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry({ registered: false }) });
            expect(await service.send(REGISTER_ID)).toEqual({ ok: false, reason: 'unregistered' });
            await db.collections.pmdRoster.upsert({ ...rosterEntry({ partySlot: 1 }) });
            expect(await service.send(REGISTER_ID)).toEqual({ ok: false, reason: 'in-party' });
            await db.collections.pmdRoster.upsert({ ...rosterEntry({ heldItem: 'oran-berry' }) });
            expect(await service.send(REGISTER_ID)).toEqual({ ok: false, reason: 'holding' });
            expect(calls).toHaveLength(0);
            expect(sync.pushSnapshot).not.toHaveBeenCalled();
            expect(await save.getRosterCount()).toBe(1);
        });

        it('keeps both of a fusion here until they are separated, and asks nobody (doc 113 §3)', async () => {
            const kyurem = rosterEntry({ id: 'kyurem', species: 'Kyurem', fusedWith: { id: REGISTER_ID, species: 'Zekrom' } });
            await db.collections.pmdRoster.insert({ ...kyurem });
            await db.collections.pmdRoster.insert({ ...rosterEntry({ species: 'Zekrom' }) });
            for (const id of [REGISTER_ID, 'kyurem']) expect(await service.send(id)).toEqual({ ok: false, reason: 'fused' });
            expect(calls).toHaveLength(0);
            expect(sync.pushSnapshot).not.toHaveBeenCalled();
            expect(await save.getRosterCount()).toBe(2);
        });

        it("keeps the entry when the day's sends are used up", async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(409, { code: MINECRAFT_TRAVEL_ERRORS.dailySendLimit }));
            expect(await service.send(REGISTER_ID)).toEqual({ ok: false, reason: 'daily-limit' });
            expect(await save.getRosterCount()).toBe(1);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('keeps the entry when the server refuses', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(409, { code: MINECRAFT_TRAVEL_ERRORS.refused, refusal: 'unknown-species' }));
            expect(await service.send(REGISTER_ID)).toEqual({ ok: false, reason: 'unknown-species' });
            expect(await save.getRosterCount()).toBe(1);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it.each([
            ['online_banned', 'account-banned', 'minecraftTravel.refusal.accountBanned'],
            ['frozen', 'account-frozen', 'minecraftTravel.refusal.accountFrozen'],
        ] as const)('keeps the entry and says why when the account is refused (403 %s)', async (code, reason, key) => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(403, { code, message: 'a sentence for the log' }));
            expect(await service.send(REGISTER_ID)).toEqual({ ok: false, reason });
            expect(minecraftRefusalKey(reason)).toBe(key);
            expect(await save.getRosterCount()).toBe(1);
        });
    });

    describe('bring', () => {
        it('adds the roster entry from the response: minecraft origin, sealed, the mirror', async () => {
            answers.push(json(200, response('bring')));
            const outcome = await service.bring(traveller());

            expect(outcome.ok).toBe(true);
            expect(calls[0].url).toBe(
                `/api/pmd/transfer/minecraft/arrivals/${TRANSFER_ID}/bring`,
            );
            expect(calls[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);

            const [entry] = await save.getRoster();
            expect(entry).toMatchObject({
                id: REGISTER_ID,
                species: 'Pikachu',
                origin: 'minecraft',
                registered: true,
                registeredAt: '2026-10-01T10:00:00.000Z',
                level: 100,
                xp: 1_000_000,
                iq: 12,
                statBoosts: { atk: 2 },
                shiny: true,
                gender: 'F',
                partySlot: -1,
            });
            expect(entry.moves).toEqual(['Thunderbolt', 'Quick Attack']);
            expect(sync.markDirty).toHaveBeenCalled();
        });

        it("copies the form it arrived as from the response's register row onto the entry", async () => {
            const arrivedAs = { id: 'unownb', name: 'Unown-B' };
            answers.push(json(200, response('bring', {
                pokemon: registered({ species: 'Unown', dexNo: 201, shiny: false, gender: null, arrivedAs }),
            })));
            // The traveller's own copy is not where it comes from: the answer is.
            const outcome = await service.bring(traveller({ species: 'Unown', dexNo: 201, arrivedAs: null }));

            expect(outcome.ok).toBe(true);
            const [entry] = await save.getRoster();
            expect(entry).toMatchObject({ species: 'Unown', arrivedAs });
            expect(outcome.ok && outcome.entry?.arrivedAs).toEqual(arrivedAs);
        });

        it('stores no arrivedAs for a Pokémon shown as itself (null or absent in the answer)', async () => {
            answers.push(json(200, response('bring', { pokemon: registered({ arrivedAs: null }) })));
            await service.bring(traveller({ arrivedAs: { id: 'pikachualolabias', name: 'Pikachu-Alola-Bias' } }));
            const [entry] = await save.getRoster();
            expect(entry).not.toHaveProperty('arrivedAs');
        });

        it('refuses a full roster before asking anyone, but lets a replay through', async () => {
            vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            expect(await service.bring(traveller())).toEqual({ ok: false, reason: 'roster-full' });
            expect(calls).toHaveLength(0);

            await db.collections.pmdRoster.insert({ ...rosterEntry({ origin: 'minecraft' }) });
            answers.push(json(200, { ...response('bring'), replayed: true }));
            expect((await service.bring(traveller())).ok).toBe(true);
            expect(await save.getRosterCount()).toBe(1);
        });

        it('reuses the Idempotency-Key after an unknown answer, and mints a new one after a definite one', async () => {
            answers.push(offline);
            expect(await service.bring(traveller())).toEqual({ ok: false, reason: 'offline' });
            answers.push(json(502, {}));
            expect(await service.bring(traveller())).toEqual({ ok: false, reason: 'unavailable' });
            answers.push(json(200, response('bring')));
            await service.bring(traveller());

            const keys = calls.map(call => call.headers['Idempotency-Key']);
            expect(new Set(keys).size).toBe(1);

            answers.push(json(409, { code: MINECRAFT_TRAVEL_ERRORS.inProgress }));
            await service.bring(traveller());
            expect(calls[3].headers['Idempotency-Key']).not.toBe(keys[0]);
        });

        it('only brings an arrival', async () => {
            expect(await service.bring(traveller({ state: 'in-minecraft', transferId: null }))).toEqual({
                ok: false,
                reason: 'not-found',
            });
            expect(calls).toHaveLength(0);
        });
    });

    describe('cancel', () => {
        it('puts a sent Pokémon back with the origin it left with', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry({ origin: 'wild' }) });
            answers.push(json(200, response('send')));
            await service.send(REGISTER_ID);

            answers.push(json(200, response('cancel', { pokemon: registered({ origin: 'recruit' }) })));
            const outcome = await service.cancel(
                traveller({ state: 'on-the-way', levelCapped: false, level: 100 }));

            expect(outcome.ok).toBe(true);
            expect(calls[1].url).toBe(`/api/pmd/transfer/minecraft/${TRANSFER_ID}/cancel`);
            expect(calls[1].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
            const [entry] = await save.getRoster();
            expect(entry).toMatchObject({ id: REGISTER_ID, origin: 'wild', registered: true });
        });

        it('takes the register origin for one sent from another device', async () => {
            answers.push(json(200, response('cancel', { pokemon: registered({ origin: 'starter' }) })));
            await service.cancel(traveller({ state: 'on-the-way' }));
            expect((await save.getRoster())[0].origin).toBe('quiz');
        });

        it('says so when the server has already picked it up', async () => {
            answers.push(json(409, { code: MINECRAFT_TRAVEL_ERRORS.alreadyClaimed }));
            expect(await service.cancel(traveller({ state: 'on-the-way' }))).toEqual({
                ok: false,
                reason: 'claimed',
            });
            expect(await save.getRoster()).toEqual([]);
        });
    });

    describe('the rules', () => {
        it('lets only a registered, benched, empty-handed non-anchor go', () => {
            const anchors = { heroRosterId: 'hero', partnerRosterId: 'partner' };
            expect(minecraftSendBlock(rosterEntry(), anchors, fusionLinks([]))).toBeNull();
            expect(minecraftSendBlock(rosterEntry({ registered: undefined }), anchors, fusionLinks([]))).toBe(
                'unregistered',
            );
            expect(minecraftSendBlock(rosterEntry({ id: 'hero' }), anchors, fusionLinks([]))).toBe('anchor');
            expect(minecraftSendBlock(rosterEntry({ id: 'partner' }), anchors, fusionLinks([]))).toBe('anchor');
            expect(minecraftSendBlock(rosterEntry({ partySlot: 0 }), anchors, fusionLinks([]))).toBe('in-party');
            expect(minecraftSendBlock(rosterEntry({ heldItem: 'apple' }), anchors, fusionLinks([]))).toBe('holding');
            const kyurem = rosterEntry({ id: 'kyurem', species: 'Kyurem', fusedWith: { id: 'zekrom', species: 'Zekrom' } });
            const zekrom = rosterEntry({ id: 'zekrom', species: 'Zekrom', heldItem: 'power_band' });
            for (const one of [kyurem, zekrom]) expect(minecraftSendBlock(one, anchors, fusionLinks([kyurem, zekrom]))).toBe('fused');
        });

        it('maps every server code to its own line', () => {
            expect(minecraftRefusalFromBody({ code: MINECRAFT_TRAVEL_ERRORS.notLinked })).toBe(
                'not-linked',
            );
            expect(
                minecraftRefusalFromBody({ code: MINECRAFT_TRAVEL_ERRORS.transferNotFound }),
            ).toBe('not-found');
            expect(
                minecraftRefusalFromBody({
                    code: MINECRAFT_TRAVEL_ERRORS.blocked,
                    reason: 'held-by-market',
                }),
            ).toBe('held-by-market');
            expect(minecraftRefusalFromBody({ code: MINECRAFT_TRAVEL_ERRORS.refused })).toBe(
                'refused',
            );
            expect(minecraftRefusalFromBody('<html>')).toBe('failed');
            expect(minecraftRefusalKey('holding')).toBe('minecraftTravel.refusal.holding');
            expect(minecraftRefusalKey('claimed')).toBe('minecraftTravel.refusal.claimed');
            expect(minecraftRefusalKey('daily-limit')).toBe('minecraftTravel.refusal.dailyLimit');
            expect(minecraftRefusalFromBody({ code: MINECRAFT_TRAVEL_ERRORS.dailyLegendaryLimit })).toBe('daily-legendary-limit');
            expect(minecraftRefusalKey('daily-legendary-limit')).toBe('minecraftTravel.refusal.dailyLegendaryLimit');
        });

        it('maps register origins onto the nearest roster origin', () => {
            expect(rosterOriginFor('starter')).toBe('quiz');
            expect(rosterOriginFor('brobot')).toBe('brobot');
            expect(rosterOriginFor('minecraft')).toBe('minecraft');
            expect(rosterOriginFor('recruit')).toBe('unfiled');
        });

        it('files a register `egg` row as the hatch files it: `egg` with the switch on, `unfiled` off', () => {
            const eggs = BALANCE.eggs as { saveOriginEgg: boolean };
            const before = eggs.saveOriginEgg;
            onTestFinished(() => void (eggs.saveOriginEgg = before));
            eggs.saveOriginEgg = true;
            expect(rosterOriginFor('egg')).toBe('egg');
            eggs.saveOriginEgg = false;
            expect(rosterOriginFor('egg')).toBe('unfiled');
        });
    });
});
