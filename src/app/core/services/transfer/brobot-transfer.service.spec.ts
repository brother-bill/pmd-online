import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TRANSFER_ERRORS } from '@singularity/pmd-contracts';
import type {
    RegisteredPokemon,
    TransferResponse,
    TravellingPokemon,
} from '@singularity/pmd-contracts';
import { makeDb } from '../../../../testing/fake-save-db';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import type { PmdRosterEntry } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import {
    BrobotTransferService,
    PAGE_NAVIGATOR,
    TWITCH_LINK_RETURN_PATH,
    linkResultKey,
    refusalFromBody,
    refusalKey,
} from './brobot-transfer.service';
import { TransferNoticeService } from './transfer-notice.service';
import { provideArrivalMoves } from '../../../features/dungeon/services/arrival-moves.provider';

/**
 * Travelling Pokémon, the client half (doc 46). What has to hold:
 *
 *  - the roster changes only AFTER api-time answers 200, and exactly as the
 *    response says: the register uuid as the id, `origin: 'brobot'`, sealed,
 *    the mirrored level and XP, moves mapped onto PMD's;
 *  - the refusals this client owns (a full roster, a party member) never
 *    reach the network;
 *  - every write names an Idempotency-Key, and a retry after an unknown
 *    answer reuses it — a lost reply must replay, not move twice;
 *  - no connection is a state the pane can say, never a throw.
 *
 * Real SaveService over the in-memory collections, so "the roster entry"
 * means the row a save would actually hold. The wire is a fake api-time
 * behind HttpClient (`answerPmdApiAsSent`), and `fetch` for the Twitch link's
 * one hand-built request; both answer from the same queue.
 */

const BROBOT_ID = '6f1c2f9e-3a4b-4c5d-8e9f-0a1b2c3d4e5f';
const REGISTER_ID = 'a1b2c3d4-e5f6-4789-8abc-def012345678';

const travelling = (overrides: Partial<TravellingPokemon> = {}): TravellingPokemon => ({
    brobotId: BROBOT_ID,
    species: 'Pikachu',
    dexNo: 25,
    shiny: true,
    gender: 'F',
    brobotLevel: 150,
    pmdLevel: 100,
    levelCapped: true,
    moves: ['thunderbolt', 'quickattack'],
    state: 'in-brobot',
    registerId: null,
    canMove: true,
    blockedReason: null,
    ...overrides,
});

const registered = (overrides: Partial<RegisteredPokemon> = {}): RegisteredPokemon => ({
    id: REGISTER_ID,
    holder: 'roster',
    species: 'Pikachu',
    dexNo: 25,
    shiny: true,
    gender: 'F',
    origin: 'brobot',
    status: 'active',
    mirror: {
        level: 100,
        xp: 1_000_000,
        moves: ['thunderbolt', 'quickattack'],
        iq: 0,
        heldItem: null,
        statBoosts: { atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0, maxHp: 0 },
    },
    mirrorHash: 'hash',
    releasedAt: null,
    createdAt: '2026-09-24T10:00:00.000Z',
    ...overrides,
});

const transferResponse = (direction: 'bring' | 'send-back'): TransferResponse => ({
    direction,
    pokemon: registered({ holder: direction === 'bring' ? 'roster' : 'brobot' }),
    travelling: travelling({
        state: direction === 'bring' ? 'here' : 'in-brobot',
        registerId: REGISTER_ID,
    }),
    replayed: false,
});

const rosterEntry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: REGISTER_ID,
    species: 'Pikachu',
    dexNo: 25,
    level: 100,
    xp: 1_000_000,
    moves: ['Thunderbolt'],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    origin: 'brobot',
    registered: true,
    recruitedAt: '2026-09-24T10:00:00.000Z',
    ...overrides,
});

interface Call {
    url: string;
    method: string;
    headers: Record<string, string>;
    /** The cookie session: HttpClient's `withCredentials`, or `fetch`'s `credentials: 'include'`. */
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

/** The same answer as `fetch` gives it, for the Twitch link's request. */
function asResponse(reply: PmdApiReply): Response {
    if (reply === 'offline') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('BrobotTransferService (doc 46)', () => {
    let db: ReturnType<typeof makeDb>;
    let service: BrobotTransferService;
    let save: SaveService;
    let calls: Call[];
    /** The next answers, in order; none left is no route (offline). */
    let answers: PmdApiReply[];
    let signedIn: boolean;
    let renewed: boolean;
    let navigated: string[];
    const sync = { markDirty: vi.fn(), pushSnapshot: vi.fn(async () => true) };

    beforeEach(() => {
        db = makeDb();
        calls = [];
        answers = [];
        signedIn = true;
        renewed = false;
        navigated = [];
        sync.markDirty.mockClear();
        sync.pushSnapshot.mockClear();

        vi.spyOn(globalThis, 'fetch').mockImplementation(((
            input: RequestInfo | URL,
            init?: RequestInit,
        ) => {
            calls.push({
                url: String(input),
                method: init?.method ?? 'GET',
                headers: Object.fromEntries(new Headers(init?.headers).entries()),
                withCredentials: init?.credentials === 'include',
            });
            const next = answers.shift();
            if (!next) return Promise.reject(new TypeError('no route'));
            try {
                return Promise.resolve(asResponse(next));
            } catch (error) {
                return Promise.reject(error);
            }
        }) as typeof fetch);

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
                { provide: PAGE_NAVIGATOR, useValue: (url: string) => navigated.push(url) },
            ],
        });
        service = TestBed.inject(BrobotTransferService);
        save = TestBed.inject(SaveService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const offline: PmdApiReply = 'offline';

    describe('the list', () => {
        it('is the link prompt when api-time says no Twitch account is linked', async () => {
            answers.push(json(200, { linked: false, pokemon: [] }));
            expect(await service.list()).toEqual({ kind: 'unlinked' });
            expect(calls[0].url).toBe('/api/pmd/transfer/brobot');
            // The cookie session: credentials, and no Authorization header.
            expect(calls[0].withCredentials).toBe(true);
            expect(new Headers(calls[0].headers).has('Authorization')).toBe(false);
        });

        it('is the Pokémon, with their state, once linked', async () => {
            answers.push(json(200, { linked: true, pokemon: [travelling()] }));
            expect(await service.list()).toEqual({ kind: 'linked', pokemon: [travelling()] });
        });

        it('never touches the network signed out', async () => {
            signedIn = false;
            expect(await service.list()).toEqual({ kind: 'signed-out' });
            expect(calls).toHaveLength(0);
        });

        it('says offline — not an error, not a throw — when nothing answers', async () => {
            answers.push(offline);
            expect(await service.list()).toEqual({ kind: 'offline' });
        });

        it('renews the session once on a 401 and asks again', async () => {
            renewed = true;
            answers.push(json(401, {}), json(200, { linked: false, pokemon: [] }));
            expect(await service.list()).toEqual({ kind: 'unlinked' });
            expect(calls).toHaveLength(2);
        });

        it('is signed out on a 401 the session cannot be renewed past', async () => {
            answers.push(json(401, {}));
            expect(await service.list()).toEqual({ kind: 'signed-out' });
            expect(calls).toHaveLength(1);
        });

        it('says brobot is unavailable on a 502, and on a body that is not the contract', async () => {
            answers.push(json(502, { code: TRANSFER_ERRORS.brobotUnavailable }));
            expect(await service.list()).toEqual({ kind: 'unavailable' });
            answers.push(json(200, { linked: 'yes' }));
            expect(await service.list()).toEqual({ kind: 'unavailable' });
        });
    });

    describe('bring', () => {
        it('adds the roster entry from the response, after the 200', async () => {
            answers.push(json(200, transferResponse('bring')));
            const outcome = await service.bring(travelling());

            expect(outcome.ok).toBe(true);
            expect(calls[0].method).toBe('POST');
            expect(calls[0].url).toBe(`/api/pmd/transfer/brobot/${BROBOT_ID}/bring`);
            expect(calls[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);

            const [entry] = await save.getRoster();
            expect(entry).toMatchObject({
                id: REGISTER_ID,
                species: 'Pikachu',
                origin: 'brobot',
                registered: true,
                registeredAt: '2026-09-24T10:00:00.000Z',
                level: 100,
                xp: 1_000_000,
                shiny: true,
                gender: 'F',
                // Storage, like a Trade Post withdrawal: the party is the
                // player's to change, at the team desk.
                partySlot: -1,
            });
            // @pkmn ids arrive as PMD's move NAMES.
            expect(entry.moves).toEqual(['Thunderbolt', 'Quick Attack']);
            expect(sync.markDirty).toHaveBeenCalled();
        });

        it('changes nothing locally when the server refuses', async () => {
            answers.push(json(409, { code: TRANSFER_ERRORS.brobotRefused }));
            expect(await service.bring(travelling())).toEqual({ ok: false, reason: 'refused' });
            expect(await save.getRoster()).toEqual([]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('refuses a full roster before asking anyone', async () => {
            vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            expect(await service.bring(travelling())).toEqual({ ok: false, reason: 'roster-full' });
            expect(calls).toHaveLength(0);
        });

        it('lets a replay through a full roster when the entry is already here', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            answers.push(json(200, { ...transferResponse('bring'), replayed: true }));
            const outcome = await service.bring(travelling({ registerId: REGISTER_ID }));
            expect(outcome.ok).toBe(true);
            expect(await save.getRosterCount()).toBe(1);
        });

        it('reuses the Idempotency-Key after an unknown answer, and mints a new one after a definite one', async () => {
            answers.push(offline);
            expect(await service.bring(travelling())).toEqual({ ok: false, reason: 'offline' });
            answers.push(json(503, { code: TRANSFER_ERRORS.brobotNotConfigured }));
            expect(await service.bring(travelling())).toEqual({ ok: false, reason: 'unavailable' });
            answers.push(json(200, transferResponse('bring')));
            await service.bring(travelling());

            const keys = calls.map(call => call.headers['Idempotency-Key']);
            expect(new Set(keys).size).toBe(1);

            answers.push(json(409, { code: TRANSFER_ERRORS.inProgress }));
            await service.bring(travelling({ registerId: REGISTER_ID }));
            expect(calls[3].headers['Idempotency-Key']).not.toBe(keys[0]);
        });
    });

    describe('send back', () => {
        it('removes the roster entry after the 200, and pushes the level first', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(200, transferResponse('send-back')));
            const outcome = await service.sendBack(
                travelling({ state: 'here', registerId: REGISTER_ID }),
            );

            expect(outcome.ok).toBe(true);
            expect(calls[0].url).toBe(`/api/pmd/transfer/brobot/${BROBOT_ID}/send-back`);
            // brobot is handed the MIRRORED level, so the mirror goes first.
            expect(sync.pushSnapshot).toHaveBeenCalled();
            expect(await save.getRoster()).toEqual([]);
            expect(sync.markDirty).toHaveBeenCalled();
        });

        it('refuses a party member with a message, and never asks the server', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry({ partySlot: 1 }) });
            const outcome = await service.sendBack(
                travelling({ state: 'here', registerId: REGISTER_ID }),
            );
            expect(outcome).toEqual({ ok: false, reason: 'in-party' });
            expect(calls).toHaveLength(0);
            expect(await save.getRosterCount()).toBe(1);
        });

        it('keeps both of a fusion here until they are separated, and never asks the server (doc 113 §3)', async () => {
            const other = '0b6b2c1e-7f0e-4d0c-9a56-1f2f3a4b5c6d';
            await db.collections.pmdRoster.insert({ ...rosterEntry({ species: 'Zekrom' }) });
            await db.collections.pmdRoster.insert({ ...rosterEntry({ id: other, species: 'Kyurem', fusedWith: { id: REGISTER_ID, species: 'Zekrom' } }) });
            for (const registerId of [REGISTER_ID, other]) {
                expect(await service.sendBack(travelling({ state: 'here', registerId }))).toEqual({ ok: false, reason: 'fused' });
            }
            expect(calls).toHaveLength(0);
            expect(await save.getRosterCount()).toBe(2);
        });

        it('keeps the entry when brobot cannot be reached', async () => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(502, { code: TRANSFER_ERRORS.brobotUnavailable }));
            const outcome = await service.sendBack(
                travelling({ state: 'here', registerId: REGISTER_ID }),
            );
            expect(outcome).toEqual({ ok: false, reason: 'unavailable' });
            expect(await save.getRosterCount()).toBe(1);
        });

        it.each([
            ['online_banned', 'account-banned', 'transfer.refusal.accountBanned'],
            ['frozen', 'account-frozen', 'transfer.refusal.accountFrozen'],
        ] as const)('keeps the entry and says why when the account is refused (403 %s)', async (code, reason, key) => {
            await db.collections.pmdRoster.insert({ ...rosterEntry() });
            answers.push(json(403, { code, message: 'a sentence for the log' }));
            const outcome = await service.sendBack(travelling({ state: 'here', registerId: REGISTER_ID }));
            expect(outcome).toEqual({ ok: false, reason });
            expect(refusalKey(reason)).toBe(key);
            expect(await save.getRosterCount()).toBe(1);
        });
    });

    describe('the Twitch link', () => {
        it('asks for the authorize URL as JSON and navigates this window to it', async () => {
            answers.push(json(200, { url: 'https://id.twitch.tv/oauth2/authorize?x=1' }));
            expect(await service.startTwitchLink()).toBe('navigating');

            const url = new URL(calls[0].url, 'http://localhost');
            expect(url.pathname).toBe('/api/auth/twitch/link');
            expect(url.searchParams.get('returnUrl')).toBe(TWITCH_LINK_RETURN_PATH);
            expect(url.searchParams.get('origin')).toBe(window.location.origin);
            expect(new Headers(calls[0].headers).get('Accept')).toBe('application/json');
            expect(navigated).toEqual(['https://id.twitch.tv/oauth2/authorize?x=1']);
        });

        it('stays on the page, and says why, when it cannot start', async () => {
            answers.push(offline);
            expect(await service.startTwitchLink()).toBe('offline');
            answers.push(json(503, { code: TRANSFER_ERRORS.twitchNotConfigured }));
            expect(await service.startTwitchLink()).toBe('unavailable');
            signedIn = false;
            expect(await service.startTwitchLink()).toBe('signed-out');
            expect(navigated).toEqual([]);
        });

        it('announces the outcome the callback put on the URL once, and takes it off', () => {
            window.history.replaceState(null, '', '/?title=0&twitchLink=linked');
            const notices = TestBed.inject(TransferNoticeService);

            service.consumeLinkResult();
            expect(notices.notice()).toEqual({ key: 'transfer.link.result.linked' });
            expect(window.location.search).toBe('?title=0');

            notices.dismiss();
            service.consumeLinkResult();
            expect(notices.notice()).toBeNull();
        });
    });

    describe('keyed refusals', () => {
        it('maps every server code to its own line', () => {
            expect(refusalFromBody({ code: TRANSFER_ERRORS.twitchNotLinked })).toBe('not-linked');
            expect(refusalFromBody({ code: TRANSFER_ERRORS.pokemonNotFound })).toBe('not-found');
            expect(refusalFromBody({ code: TRANSFER_ERRORS.inProgress })).toBe('in-progress');
            expect(
                refusalFromBody({ code: TRANSFER_ERRORS.blocked, reason: 'held-by-market' }),
            ).toBe('held-by-market');
            expect(
                refusalFromBody({ code: TRANSFER_ERRORS.blocked, reason: 'away-elsewhere' }),
            ).toBe('away-elsewhere');
            expect(
                refusalFromBody({ code: TRANSFER_ERRORS.blocked, reason: 'in-minecraft' }),
            ).toBe('in-minecraft');
            expect(refusalKey('in-minecraft')).toBe('transfer.refusal.inMinecraft');
            expect(refusalFromBody({ code: TRANSFER_ERRORS.dailySendLimit })).toBe('daily-limit');
            expect(refusalKey('daily-limit')).toBe('transfer.refusal.dailyLimit');
            expect(refusalFromBody({ code: TRANSFER_ERRORS.blocked })).toBe('refused');
            expect(refusalFromBody('<html>')).toBe('failed');
            expect(refusalKey('roster-full')).toBe('transfer.refusal.rosterFull');
        });

        it('turns the callback codes into banner lines', () => {
            expect(linkResultKey('denied')).toBe('transfer.link.result.denied');
            expect(linkResultKey(TRANSFER_ERRORS.twitchAlreadyLinked)).toBe(
                'transfer.link.result.alreadyLinked',
            );
            expect(linkResultKey('anything-else')).toBe('transfer.link.result.failed');
        });
    });
});
