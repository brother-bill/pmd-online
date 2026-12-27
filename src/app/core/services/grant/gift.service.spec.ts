import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { GIFT_ERRORS, GIFT_LIMITS, pmdXpForLevel } from '@singularity/pmd-contracts';
import type { AcceptGiftResponse, PlayerGift, RegisteredPokemon } from '@singularity/pmd-contracts';
import { makeDb } from '../../../../testing/fake-save-db';
import { answerPmdApi, failPmdApiOffline, type PmdApiMethod } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { SAVE_SLOT_POINTER_KEY } from '../save-slots/save-slot-pointer';
import { GIFT_ACCEPT_LEDGER_KEY, giftItemGrantId, giftMoneyFlag, readAcceptLedger, recordAccept } from './gift-rules';
import { GiftService, canGrantItems } from './gift.service';
import { ItemGrantService, type GrantRequest, type GrantResult } from './item-grant.service';
import { provideArrivalMoves } from '../../../features/dungeon/services/arrival-moves.provider';

/**
 * Player gifts, the client half (#2662). What has to hold:
 *
 *  - an accepted gift joins the roster exactly as the register row and the
 *    spec say: the row's uuid as its id, `origin: 'gift'`, sealed, in
 *    storage, at the gift's level with its moves, item and boosts;
 *  - nothing is accepted before the save has settled, nor past the roster cap;
 *  - an accept whose answer never arrived is replayed on the next pass and
 *    placed once — never twice, never lost;
 *  - a decline keeps the gift in the mailbox, as `declined`;
 *  - a message-only gift (#3380) accepts with nothing placed and no cap,
 *    and a reply goes out once, as plain text held to the contract's rule;
 *  - each pending gift is offered once a session;
 *  - a money gift (doc 81 §4) is credited once per save, only for this
 *    slot's own accept key, never past a sign-out or a restore;
 *  - an item gift (doc 81 §5) hands each row to `ItemGrantService` under
 *    `gift:<giftId>:<itemId>`, only for this slot's own accept, and says
 *    where each row went. That ledger's own once-per-save rule is
 *    `item-grant.service.spec.ts`; here it is a stand-in that records calls.
 *
 * Real SaveService over the in-memory collections, so "the roster entry"
 * means the row a save would actually hold; Angular's testing backend
 * (`pmd-api-testing.ts`) is the only fake wire, and `http.verify()` after
 * each test fails a request nobody answered — so a test that answers nothing
 * also says nothing was sent.
 */

const GIFT_ID = '2b0f3c1e-8d4a-4f6b-9c2d-1e3f5a7b9c0d';
const OTHER_ID = '7c9e1a3b-5d2f-4e6a-8b0c-2d4f6a8b0c1e';
const REGISTER_ID = 'a1b2c3d4-e5f6-4789-8abc-def012345678';

const gift = (overrides: Partial<PlayerGift> = {}): PlayerGift => ({
    id: GIFT_ID,
    status: 'pending',
    pokemon: {
        species: 'Eevee',
        dexNo: 133,
        shiny: true,
        gender: 'F',
        level: 12,
        moves: ['Quick Attack', 'Bite'],
        heldItem: 'oran-berry',
        iq: 40,
        statBoosts: { atk: 2 },
    },
    message: 'For helping out at the café.',
    replyMode: 'none',
    reply: null,
    createdAt: '2026-10-17T09:00:00.000Z',
    declinedAt: null,
    money: null,
    items: null,
    ...overrides,
});

/** A money gift (doc 81): 5,000 Poké and a note. */
const poke = (overrides: Partial<PlayerGift> = {}): PlayerGift =>
    gift({ pokemon: null, money: 5000, message: 'For the café opening.', ...overrides });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A message-only gift that asks for a reply (#3380). */
const note = (overrides: Partial<PlayerGift> = {}): PlayerGift =>
    gift({ pokemon: null, message: 'Thanks for playtesting! What should we build next?', replyMode: 'freeText', ...overrides });

const registered = (overrides: Partial<RegisteredPokemon> = {}): RegisteredPokemon => ({
    id: REGISTER_ID,
    holder: 'roster',
    species: 'Eevee',
    dexNo: 133,
    shiny: true,
    gender: 'F',
    origin: 'filed',
    status: 'active',
    mirror: null,
    mirrorHash: null,
    releasedAt: null,
    createdAt: '2026-10-17T10:00:00.000Z',
    ...overrides,
});

const accepted = (overrides: Partial<AcceptGiftResponse> = {}): AcceptGiftResponse => ({
    gift: gift({ status: 'accepted' }),
    pokemon: registered(),
    alreadyAccepted: false,
    acceptedHere: true,
    ...overrides,
});

const MAILBOX = '/api/pmd/gifts';
const ACCEPT = `/api/pmd/gifts/${GIFT_ID}/accept`;
const DECLINE = `/api/pmd/gifts/${GIFT_ID}/decline`;
const REPLY = `/api/pmd/gifts/${GIFT_ID}/reply`;

describe('GiftService (#2662)', () => {
    let db: ReturnType<typeof makeDb>;
    let service: GiftService;
    let save: SaveService;
    let http: HttpTestingController;
    let signedIn: boolean;
    let settled: boolean;
    let accountVersion: number;
    const sync = {
        markDirty: vi.fn(),
        settled: vi.fn(async () => settled),
    };
    /** `ItemGrantService` as a gift sees it: what it was asked, and what it answers. */
    const grants = {
        grant: vi.fn<(request: GrantRequest) => Promise<GrantResult>>(async () => 'bag'),
        outcomeOf: vi.fn<(id: string) => Promise<GrantResult | null>>(async () => null),
    };

    beforeEach(() => {
        db = makeDb();
        signedIn = true;
        settled = true;
        accountVersion = 1;
        sync.markDirty.mockClear();
        grants.grant.mockReset().mockResolvedValue('bag');
        grants.outcomeOf.mockReset().mockResolvedValue(null);

        TestBed.configureTestingModule({
            providers: [
                // The moveset rule the app provides: the dungeon's.
                provideArrivalMoves(),
                SaveService,
                { provide: DatabaseService, useValue: db.service },
                { provide: SyncService, useValue: sync },
                { provide: ItemGrantService, useValue: grants },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                {
                    provide: PmdAuthService,
                    useValue: {
                        isSignedIn: () => signedIn,
                        user: () => (signedIn ? { id: 7 } : null),
                        get accountVersion() {
                            return accountVersion;
                        },
                        sessionReady: Promise.resolve(),
                        renewSession: async () => false,
                    },
                },
            ],
        });
        service = TestBed.inject(GiftService);
        save = TestBed.inject(SaveService);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        vi.restoreAllMocks();
    });

    /**
     * api-time answers `method url` once the service has sent it: each answer
     * waits for its request, since the service sends only after the session
     * and the save have said yes. Fails when that request never comes.
     */
    const answer = (method: PmdApiMethod, url: string, status: number, body: unknown) =>
        vi.waitFor(() => answerPmdApi(http, method, url, { status, body }), { interval: 1 });
    /** `method url` never reaches api-time. */
    const offline = (method: PmdApiMethod, url: string) => vi.waitFor(() => failPmdApiOffline(http, method, url), { interval: 1 });
    /** Nothing has been sent to api-time, and nothing is waiting for an answer. */
    const nothingSent = () => expect(http.match(() => true)).toEqual([]);

    describe('the mailbox', () => {
        it('lists pending and declined gifts, oldest first', async () => {
            const later = gift({ id: OTHER_ID, status: 'declined', createdAt: '2026-10-17T11:00:00.000Z', declinedAt: '2026-10-17T11:05:00.000Z' });
            const state = service.refresh();
            const request = await answer('GET', MAILBOX, 200, { gifts: [later, gift()] });

            expect(await state).toBe('ready');
            expect(request.request.body).toBeNull();
            expect(service.gifts().map(g => g.id)).toEqual([GIFT_ID, OTHER_ID]);
        });

        it('keeps which report a reply answers, in the mailbox and through the accept (#7515)', async () => {
            const answers = { type: 'ticket', ticketId: 7515, kind: 'bug', quote: 'Stuck.', reportedAt: '2026-12-20T12:00:00.000Z' } as const;
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [note({ answers })] });
            await read;
            expect(service.gifts()[0].answers).toEqual(answers);
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, { gift: note({ status: 'accepted', answers }), pokemon: null, alreadyAccepted: false });
            expect(await pending).toMatchObject({ ok: true, gift: { answers } });
        });

        it('never touches the network signed out', async () => {
            signedIn = false;
            expect(await service.refresh()).toBe('signed-out');
            nothingSent();
        });

        it('says offline, or unavailable, rather than throwing', async () => {
            let state = service.refresh();
            await offline('GET', MAILBOX);
            expect(await state).toBe('offline');
            state = service.refresh();
            await answer('GET', MAILBOX, 502, {});
            expect(await state).toBe('unavailable');
            state = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: 'nope' });
            expect(await state).toBe('unavailable');
        });
    });

    describe('accept', () => {
        it('adds the Pokémon as a sealed gift entry in storage, after the 200', async () => {
            const pending = service.accept(GIFT_ID);
            const request = await answer('POST', ACCEPT, 200, accepted());
            const outcome = await pending;

            expect(outcome.ok).toBe(true);
            // The gift id and this slot's accept key (doc 81 §4).
            expect(request.request.body).toEqual({ acceptKey: expect.stringMatching(UUID) });
            expect(request.request.headers.get('Content-Type')).toBe('application/json');
            const [entry] = await save.getRoster();
            expect(entry).toMatchObject({
                id: REGISTER_ID,
                species: 'Eevee',
                level: 12,
                xp: pmdXpForLevel(12),
                moves: ['Quick Attack', 'Bite'],
                heldItem: 'oran-berry',
                iq: 40,
                statBoosts: { atk: 2 },
                shiny: true,
                gender: 'F',
                partySlot: -1,
                origin: 'gift',
                registered: true,
                registeredAt: '2026-10-17T10:00:00.000Z',
            });
            expect(sync.markDirty).toHaveBeenCalledTimes(1);
            expect(readAcceptLedger()).toEqual([]);
        });

        it('waits for the save to settle — a restore offer on screen refuses it', async () => {
            settled = false;
            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'save-unsettled' });
            nothingSent();
        });

        it('refuses a full roster before asking the server', async () => {
            vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'roster-full' });
            nothingSent();
        });

        it('takes a withdrawn gift out of the mailbox and says so', async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await read;
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 409, { statusCode: 409, code: GIFT_ERRORS.withdrawn, message: GIFT_ERRORS.withdrawn });

            expect(await pending).toEqual({ ok: false, reason: 'withdrawn' });
            expect(service.gifts()).toEqual([]);
            expect(await save.getRoster()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
        });

        it('keeps an unanswered accept and places it once on the replay', async () => {
            const pending = service.accept(GIFT_ID);
            await offline('POST', ACCEPT);
            expect(await pending).toEqual({ ok: false, reason: 'offline' });
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7, acceptKey: expect.stringMatching(UUID) }]);

            // The replay asks for the same gift's accept a second time.
            const replay = service.recoverAccepts();
            await answer('POST', ACCEPT, 200, accepted({ alreadyAccepted: true }));
            const placed = await replay;

            expect(placed.map(entry => entry.id)).toEqual([REGISTER_ID]);
            expect(readAcceptLedger()).toEqual([]);

            // A second replay of the same row adds nothing.
            recordAccept(GIFT_ID, 7);
            const again = service.recoverAccepts();
            await answer('POST', ACCEPT, 200, accepted({ alreadyAccepted: true }));
            await again;
            expect(await save.getRoster()).toHaveLength(1);
        });

        it('does not replay another account’s accept', async () => {
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, JSON.stringify([{ giftId: GIFT_ID, userId: 99 }]));
            expect(await service.recoverAccepts()).toEqual([]);
            nothingSent();
        });

        it('does not place a Pokémon into a save whose account changed mid-accept', async () => {
            const pending = service.accept(GIFT_ID);
            // The account moves while the accept is out, before its answer.
            await vi.waitFor(() => {
                const [request] = http.match({ method: 'POST', url: ACCEPT });
                if (!request) throw new Error('no accept sent yet');
                accountVersion = 2;
                request.flush(accepted(), { status: 200, statusText: 'OK' });
            }, { interval: 1 });
            expect(await pending).toEqual({ ok: false, reason: 'signed-out' });
            expect(await save.getRoster()).toEqual([]);
            // Still owed to the account it was accepted under.
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7, acceptKey: expect.stringMatching(UUID) }]);
        });

        it('joins a second press onto the first', async () => {
            const both = Promise.all([service.accept(GIFT_ID), service.accept(GIFT_ID)]);
            // Exactly one accept is sent: `answer` fails on two.
            await answer('POST', ACCEPT, 200, accepted());
            const [a, b] = await both;
            expect(a).toBe(b);
        });
    });

    describe('a message-only gift (#3380)', () => {
        it('accepts with nothing placed, and no roster cap asked', async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [note()] });
            await read;
            const cap = vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            const acceptedNote = note({ status: 'accepted' });
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, { gift: acceptedNote, pokemon: null, alreadyAccepted: false });

            expect(await pending).toEqual({ ok: true, entry: null, money: null, gift: acceptedNote });
            expect(cap).not.toHaveBeenCalled();
            expect(await save.getRoster()).toEqual([]);
            expect(service.gifts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('replays an unanswered accept without placing anything', async () => {
            recordAccept(GIFT_ID, 7);
            const replay = service.recoverAccepts();
            await answer('POST', ACCEPT, 200, { gift: note({ status: 'accepted' }), pokemon: null, alreadyAccepted: true });
            expect(await replay).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
        });
    });

    describe('a money gift (doc 81 §4)', () => {
        const profile = () => save.getProfile();
        const acceptedPoke = (overrides: Partial<AcceptGiftResponse> = {}): AcceptGiftResponse =>
            accepted({ gift: poke({ status: 'accepted' }), pokemon: null, ...overrides });
        /** The mailbox lists the money gift, so the service knows what it is. */
        const listPoke = async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [poke()] });
            await read;
        };

        it('adds the Poké and its receipt in one save, after the 200, and asks no roster cap', async () => {
            await listPoke();
            const before = (await profile()).money;
            const cap = vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            const pending = service.accept(GIFT_ID);
            const request = await answer('POST', ACCEPT, 200, acceptedPoke());

            expect(await pending).toEqual({ ok: true, entry: null, money: 5000, gift: poke({ status: 'accepted' }) });
            expect(request.request.body).toEqual({ acceptKey: expect.stringMatching(UUID) });
            expect(cap).not.toHaveBeenCalled();
            const after = await profile();
            expect(after.money).toBe(before + 5000);
            expect(after.storyFlags[giftMoneyFlag(GIFT_ID)]).toBe(true);
            expect(await save.getRoster()).toEqual([]);
            expect(service.gifts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).toHaveBeenCalledTimes(1);
        });

        it('a double press sends one accept and credits once', async () => {
            await listPoke();
            const before = (await profile()).money;
            const both = Promise.all([service.accept(GIFT_ID), service.accept(GIFT_ID)]);
            // `answer` fails on a second accept in flight.
            await answer('POST', ACCEPT, 200, acceptedPoke());
            const [a, b] = await both;
            expect(a).toBe(b);
            expect((await profile()).money).toBe(before + 5000);
        });

        it('replays a lost answer under the same key and credits once', async () => {
            await listPoke();
            const before = (await profile()).money;
            const pending = service.accept(GIFT_ID);
            const lost = await offline('POST', ACCEPT);
            const key = (lost.request.body as { acceptKey: string }).acceptKey;
            expect(await pending).toEqual({ ok: false, reason: 'offline' });
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7, acceptKey: key }]);
            expect((await profile()).money).toBe(before);

            // A press again after no answer is the same accept: same key.
            const again = service.accept(GIFT_ID);
            await offline('POST', ACCEPT);
            await again;
            expect(readAcceptLedger()[0].acceptKey).toBe(key);

            // The next load replays it; the server knows the key.
            const replay = service.recoverAccepts();
            const request = await answer('POST', ACCEPT, 200, acceptedPoke({ alreadyAccepted: true }));
            await replay;
            expect(request.request.body).toEqual({ acceptKey: key });
            expect((await profile()).money).toBe(before + 5000);
            expect(readAcceptLedger()).toEqual([]);
        });

        it('a replay after the credit landed but the ledger was not cleared adds nothing', async () => {
            await listPoke();
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedPoke());
            await pending;
            const credited = (await profile()).money;

            // The tab died between the save commit and clearing the ledger.
            recordAccept(GIFT_ID, 7);
            const replay = service.recoverAccepts();
            await answer('POST', ACCEPT, 200, acceptedPoke({ alreadyAccepted: true }));
            await replay;
            expect((await profile()).money).toBe(credited);
            expect(readAcceptLedger()).toEqual([]);
        });

        it("the other save slot's replay is told acceptedHere false and credits nothing there", async () => {
            // Slot 1 accepted it; slot 2 holds its own ledger and key.
            const slotOneKey = recordAccept(GIFT_ID, 7);
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
            const slotTwoKey = recordAccept(GIFT_ID, 7);
            expect(slotTwoKey).not.toBe(slotOneKey);
            const before = (await profile()).money;

            const replay = service.recoverAccepts();
            const request = await answer('POST', ACCEPT, 200, acceptedPoke({ alreadyAccepted: true, acceptedHere: false }));
            await replay;
            expect(request.request.body).toEqual({ acceptKey: slotTwoKey });
            expect((await profile()).money).toBe(before);
            expect((await profile()).storyFlags[giftMoneyFlag(GIFT_ID)]).toBeUndefined();
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).not.toHaveBeenCalled();

            // Slot 1's entry is untouched: its own replay still credits it.
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 1, started: [1, 2] }));
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7, acceptKey: slotOneKey }]);
        });

        it("another device's accept: this press is told acceptedHere false, credits nothing and says where it went", async () => {
            await listPoke();
            const before = (await profile()).money;
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedPoke({ alreadyAccepted: true, acceptedHere: false }));

            expect(await pending).toEqual({ ok: false, reason: 'accepted-elsewhere' });
            expect((await profile()).money).toBe(before);
            expect(service.gifts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('a sign-out mid-accept credits nothing and keeps the entry for that account', async () => {
            await listPoke();
            const before = (await profile()).money;
            const pending = service.accept(GIFT_ID);
            await vi.waitFor(() => {
                const [request] = http.match({ method: 'POST', url: ACCEPT });
                if (!request) throw new Error('no accept sent yet');
                accountVersion = 2;
                request.flush(acceptedPoke(), { status: 200, statusText: 'OK' });
            }, { interval: 1 });

            expect(await pending).toEqual({ ok: false, reason: 'signed-out' });
            expect((await profile()).money).toBe(before);
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7, acceptKey: expect.stringMatching(UUID) }]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('a sign-out while the credit waits on the save barrier writes nothing', async () => {
            await listPoke();
            const before = (await profile()).money;
            const credit = vi.spyOn(save, 'creditGiftMoney');
            // Another save write holds the barrier, so the credit queues behind it.
            let release!: () => void;
            (db.service as unknown as { saveOperations: Promise<void> }).saveOperations = new Promise<void>(resolve => (release = resolve));
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedPoke());
            await vi.waitFor(() => expect(credit).toHaveBeenCalled(), { interval: 1 });
            // The sign-out lands while it waits; the write then finds it is not the owner.
            accountVersion = 2;
            release();

            expect(await pending).toEqual({ ok: false, reason: 'signed-out' });
            expect((await profile()).money).toBe(before);
            expect(readAcceptLedger()).toHaveLength(1);
        });

        it('a restore while the accept was out credits nothing into the replacement save', async () => {
            await listPoke();
            const before = (await profile()).money;
            const pending = service.accept(GIFT_ID);
            await vi.waitFor(() => {
                const [request] = http.match({ method: 'POST', url: ACCEPT });
                if (!request) throw new Error('no accept sent yet');
                // A restore swaps the save in under it (the cloud save's restore offer).
                void TestBed.inject(DatabaseService).replaceSave(async () => undefined);
                request.flush(acceptedPoke(), { status: 200, statusText: 'OK' });
            }, { interval: 1 });

            expect(await pending).toEqual({ ok: false, reason: 'signed-out' });
            expect((await profile()).money).toBe(before);
            expect(readAcceptLedger()).toHaveLength(1);
        });

        it('reads an update-required refusal, clears the entry and keeps the gift', async () => {
            await listPoke();
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 409, { statusCode: 409, message: GIFT_ERRORS.updateRequired });
            expect(await pending).toEqual({ ok: false, reason: 'update-required' });
            expect(service.gifts().map(g => g.id)).toEqual([GIFT_ID]);
            expect(readAcceptLedger()).toEqual([]);
        });

        it('replays an entry written before accept keys under a key minted once', async () => {
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, JSON.stringify([{ giftId: GIFT_ID, userId: 7 }]));
            const minted = readAcceptLedger()[0].acceptKey;
            const replay = service.recoverAccepts();
            const request = await answer('POST', ACCEPT, 200, acceptedPoke({ alreadyAccepted: true }));
            await replay;
            expect(request.request.body).toEqual({ acceptKey: minted });
        });

        it('asks the main menu to say a gift, not a message', async () => {
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [poke()] });
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('gift'));
        });
    });

    describe('an item gift (doc 81 §5)', () => {
        const ROWS = [
            { itemId: 'oran_berry', qty: 3 },
            { itemId: 'reviver_seed', qty: 1 },
        ];
        const items = (overrides: Partial<PlayerGift> = {}) =>
            gift({ pokemon: null, items: ROWS, message: 'Snacks.', ...overrides });
        const acceptedItems = (overrides: Partial<AcceptGiftResponse> = {}): AcceptGiftResponse =>
            accepted({ gift: items({ status: 'accepted' }), pokemon: null, ...overrides });
        const listItems = async (listed: PlayerGift = items()) => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [listed] });
            await read;
        };

        it('grants each row once under its gift id, interactively, and asks no roster cap', async () => {
            await listItems();
            const cap = vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            grants.grant.mockResolvedValueOnce('bag').mockResolvedValueOnce('storage');
            const pending = service.accept(GIFT_ID);
            const request = await answer('POST', ACCEPT, 200, acceptedItems());

            expect(await pending).toEqual({
                ok: true,
                entry: null,
                money: null,
                items: [
                    { itemId: 'oran_berry', qty: 3, outcome: 'bag' },
                    { itemId: 'reviver_seed', qty: 1, outcome: 'storage' },
                ],
                gift: items({ status: 'accepted' }),
            });
            expect(request.request.body).toEqual({ acceptKey: expect.stringMatching(UUID) });
            expect(cap).not.toHaveBeenCalled();
            expect(grants.grant.mock.calls.map(([call]) => call)).toEqual([
                { id: `gift:${GIFT_ID}:oran_berry`, itemId: 'oran_berry', qty: 3, source: 'gift', interactive: true },
                { id: `gift:${GIFT_ID}:reviver_seed`, itemId: 'reviver_seed', qty: 1, source: 'gift', interactive: true },
            ]);
            expect(giftItemGrantId(GIFT_ID, 'oran_berry')).toBe(`gift:${GIFT_ID}:oran_berry`);
            expect(await save.getRoster()).toEqual([]);
            expect(service.gifts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).toHaveBeenCalledTimes(1);
        });

        it('a row with no room stays owed, and one left behind says so: the accept is still done', async () => {
            await listItems();
            grants.grant.mockResolvedValueOnce('pending').mockResolvedValueOnce('declined');
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedItems());

            const outcome = await pending;
            expect(outcome.ok && outcome.items).toEqual([
                { itemId: 'oran_berry', qty: 3, outcome: 'pending' },
                { itemId: 'reviver_seed', qty: 1, outcome: 'declined' },
            ]);
            // Owed in the grant ledger now, which the square's drain offers again.
            expect(readAcceptLedger()).toEqual([]);
        });

        it('a row an earlier pass settled reads as where it went', async () => {
            await listItems();
            grants.grant.mockResolvedValue('already-granted');
            grants.outcomeOf.mockImplementation(async id => (id.endsWith('oran_berry') ? 'storage' : 'declined'));
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedItems({ alreadyAccepted: true }));

            const outcome = await pending;
            expect(outcome.ok && outcome.items?.map(row => row.outcome)).toEqual(['storage', 'declined']);
            expect(grants.outcomeOf).toHaveBeenCalledWith(`gift:${GIFT_ID}:oran_berry`);
        });

        it('a replay nobody pressed for grants without opening the make-room panel', async () => {
            const key = recordAccept(GIFT_ID, 7);
            const replay = service.recoverAccepts();
            const request = await answer('POST', ACCEPT, 200, acceptedItems({ alreadyAccepted: true }));
            await replay;
            expect(request.request.body).toEqual({ acceptKey: key });
            expect(grants.grant).toHaveBeenCalledTimes(2);
            expect(grants.grant.mock.calls.every(([call]) => call.interactive === false)).toBe(true);
            expect(readAcceptLedger()).toEqual([]);
        });

        it("another slot's or device's accept grants nothing here and says where it went", async () => {
            await listItems();
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedItems({ alreadyAccepted: true, acceptedHere: false }));

            expect(await pending).toEqual({ ok: false, reason: 'accepted-elsewhere' });
            expect(grants.grant).not.toHaveBeenCalled();
            expect(service.gifts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('a sign-out between two rows grants no more and keeps the entry for that account', async () => {
            await listItems();
            grants.grant.mockImplementationOnce(async () => {
                accountVersion = 2;
                return 'bag';
            });
            const pending = service.accept(GIFT_ID);
            await answer('POST', ACCEPT, 200, acceptedItems());

            expect(await pending).toEqual({ ok: false, reason: 'signed-out' });
            expect(grants.grant).toHaveBeenCalledTimes(1);
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7, acceptKey: expect.stringMatching(UUID) }]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('a restore while the accept was out grants nothing into the replacement save', async () => {
            await listItems();
            const pending = service.accept(GIFT_ID);
            await vi.waitFor(() => {
                const [request] = http.match({ method: 'POST', url: ACCEPT });
                if (!request) throw new Error('no accept sent yet');
                void TestBed.inject(DatabaseService).replaceSave(async () => undefined);
                request.flush(acceptedItems(), { status: 200, statusText: 'OK' });
            }, { interval: 1 });

            expect(await pending).toEqual({ ok: false, reason: 'signed-out' });
            expect(grants.grant).not.toHaveBeenCalled();
            expect(readAcceptLedger()).toHaveLength(1);
        });

        it('an item this build does not know is not accepted: asked first, it stays in the mailbox', async () => {
            await listItems(items({ items: [{ itemId: 'item_from_a_newer_catalog', qty: 1 }] }));
            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'update-required' });
            expect(service.gifts()).toHaveLength(1);
            expect(readAcceptLedger()).toEqual([]);
            nothingSent();
        });

        it('a replay that turns out to name an unknown item keeps its entry for a build that can grant it', async () => {
            recordAccept(GIFT_ID, 7);
            const replay = service.recoverAccepts();
            const unknown = items({ status: 'accepted', items: [{ itemId: 'item_from_a_newer_catalog', qty: 1 }] });
            await answer('POST', ACCEPT, 200, accepted({ gift: unknown, pokemon: null, alreadyAccepted: true }));
            await replay;
            expect(grants.grant).not.toHaveBeenCalled();
            expect(readAcceptLedger()).toHaveLength(1);
        });

        it('can grant only rows the shared catalog gifts and this build knows', () => {
            expect(canGrantItems(ROWS)).toBe(true);
            expect(canGrantItems([{ itemId: 'item_from_a_newer_catalog', qty: 1 }])).toBe(false);
            expect(canGrantItems([...ROWS, { itemId: 'oran_berry', qty: 1 }])).toBe(false);
        });

        it('is a gift to the main menu', async () => {
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [items()] });
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('gift'));
        });
    });

    describe('reply', () => {
        it('sends the trimmed text as JSON and keeps the answer', async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [note()] });
            await read;
            const replied = note({ reply: { text: 'More dungeons, please!', submittedAt: '2026-10-17T13:00:00.000Z' } });
            const pending = service.reply(GIFT_ID, '  More dungeons, please!  ');
            const request = await answer('POST', REPLY, 200, { gift: replied });

            expect(await pending).toEqual({ ok: true, gift: replied });
            expect(request.request.body).toEqual({ text: 'More dungeons, please!' });
            expect(request.request.headers.get('Content-Type')).toBe('application/json');
            expect(service.gifts()).toEqual([replied]);
        });

        it('refuses an empty, overlong or HTML reply before sending it', async () => {
            expect(await service.reply(GIFT_ID, '   ')).toEqual({ ok: false, reason: 'reply-invalid' });
            expect(await service.reply(GIFT_ID, 'x'.repeat(GIFT_LIMITS.replyMax + 1))).toEqual({ ok: false, reason: 'reply-invalid' });
            expect(await service.reply(GIFT_ID, 'nice <b>game</b>')).toEqual({ ok: false, reason: 'reply-invalid' });
            nothingSent();
        });

        it('reads the reply codes, and keeps the gift', async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [note()] });
            await read;
            let pending = service.reply(GIFT_ID, 'Hi!');
            await answer('POST', REPLY, 409, { code: GIFT_ERRORS.alreadyReplied });
            expect(await pending).toEqual({ ok: false, reason: 'already-replied' });
            pending = service.reply(GIFT_ID, 'Hi!');
            await answer('POST', REPLY, 429, { statusCode: 429, message: GIFT_ERRORS.replyRateLimited });
            expect(await pending).toEqual({ ok: false, reason: 'reply-rate-limited' });
            pending = service.reply(GIFT_ID, 'Hi!');
            await answer('POST', REPLY, 400, { code: GIFT_ERRORS.replyNotRequested });
            expect(await pending).toEqual({ ok: false, reason: 'reply-not-requested' });
            pending = service.reply(GIFT_ID, 'Hi!');
            await offline('POST', REPLY);
            expect(await pending).toEqual({ ok: false, reason: 'offline' });
            expect(service.gifts()).toHaveLength(1);
        });

        it('says signed-out without touching the network', async () => {
            signedIn = false;
            expect(await service.reply(GIFT_ID, 'Hi!')).toEqual({ ok: false, reason: 'signed-out' });
            nothingSent();
        });
    });

    describe('decline', () => {
        it('keeps the gift in the mailbox as declined', async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await read;
            const declined = gift({ status: 'declined', declinedAt: '2026-10-17T12:00:00.000Z' });
            const pending = service.decline(GIFT_ID);
            const request = await answer('POST', DECLINE, 200, { gift: declined });

            expect(await pending).toEqual({ ok: true, gift: declined });
            expect(request.request.body).toBeNull();
            expect(service.gifts()).toEqual([declined]);
        });

        it('drops a gift that was already accepted elsewhere', async () => {
            const read = service.refresh();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await read;
            const pending = service.decline(GIFT_ID);
            await answer('POST', DECLINE, 409, { code: GIFT_ERRORS.alreadyAccepted });

            expect(await pending).toEqual({ ok: false, reason: 'already-accepted' });
            expect(service.gifts()).toEqual([]);
        });
    });

    describe('on load', () => {
        it('offers each pending gift once a session, and never a declined one', async () => {
            const declined = gift({ id: OTHER_ID, status: 'declined', declinedAt: '2026-10-17T11:00:00.000Z' });
            let arrivals = service.takeArrivals();
            await answer('GET', MAILBOX, 200, { gifts: [gift(), declined] });
            expect((await arrivals).map(g => g.id)).toEqual([GIFT_ID]);

            arrivals = service.takeArrivals();
            await answer('GET', MAILBOX, 200, { gifts: [gift(), declined] });
            expect(await arrivals).toEqual([]);
        });

        it('offers nothing while the save is unsettled', async () => {
            settled = false;
            expect(await service.takeArrivals()).toEqual([]);
            nothingSent();
        });

        it.each([
            ['one gift', [gift()], { key: 'story.gift.notice.arrived' }],
            ['two gifts', [gift(), gift({ id: OTHER_ID })], { key: 'story.gift.notice.arrivedMany', params: { count: 2 } }],
            ['one message', [note()], { key: 'story.gift.notice.message' }],
            ['two messages', [note(), note({ id: OTHER_ID })], { key: 'story.gift.notice.messageMany', params: { count: 2 } }],
            ['a gift and a message', [gift(), note({ id: OTHER_ID })], { key: 'story.gift.notice.arrivedMany', params: { count: 2 } }],
        ])('announces %s on the notice banner, and the hub takes it down', async (_, gifts, notice) => {
            service.checkOnBoot();
            await answer('GET', MAILBOX, 200, { gifts });
            const notices = TestBed.inject(TransferNoticeService);
            await vi.waitFor(() => expect(notices.notice()).toEqual(notice));

            service.dismissArrivalNotice();
            expect(notices.notice()).toBeNull();
        });

        it('leaves somebody else’s banner alone', () => {
            const notices = TestBed.inject(TransferNoticeService);
            notices.show('transfer.sync.adopted');
            service.dismissArrivalNotice();
            expect(notices.notice()?.key).toBe('transfer.sync.adopted');
        });
    });
    describe("the main menu's prompt", () => {
        it('reads the mailbox once a session and says a gift is waiting', async () => {
            service.promptOnMenu();
            // The one read is a GET of the mailbox: `answer` fails on any other.
            await answer('GET', MAILBOX, 200, { gifts: [gift(), note({ id: OTHER_ID })] });
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('gift'));
            expect(service.menuPrompt()?.map(g => g.id)).toEqual([GIFT_ID, OTHER_ID]);

            // Back on the menu later in the session: no second read.
            service.promptOnMenu();
            await Promise.resolve();
            nothingSent();
        });

        it('says a message is waiting when every pending gift is a message', async () => {
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [note()] });
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('message'));
        });

        it('says nothing for a declined gift', async () => {
            const declined = gift({ status: 'declined', declinedAt: '2026-10-17T11:00:00.000Z' });
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [declined] });
            await vi.waitFor(() => expect(service.state()).toBe('ready'));
            expect(service.menuPrompt()).toBeNull();
        });

        it('a failed read is silent and is the session’s one', async () => {
            service.promptOnMenu();
            await offline('GET', MAILBOX);
            await vi.waitFor(() => expect(service.state()).toBe('offline'));
            expect(service.menuPrompt()).toBeNull();
            service.promptOnMenu();
            await Promise.resolve();
            nothingSent();
        });

        it('reads nothing signed out, and reads once signed in', async () => {
            signedIn = false;
            service.promptOnMenu();
            await Promise.resolve();
            await Promise.resolve();
            nothingSent();

            signedIn = true;
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('gift'));
        });

        it('dismissed: gone for the session, the gift still pending, and the square does not offer it again', async () => {
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());

            service.dismissMenuPrompt();
            expect(service.menuPrompt()).toBeNull();
            expect(service.gifts().map(g => [g.id, g.status])).toEqual([[GIFT_ID, 'pending']]);
            expect(http.match(request => request.method === 'POST')).toEqual([]);

            const arrivals = service.takeArrivals();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            expect(await arrivals).toEqual([]);
            service.promptOnMenu();
            expect(service.menuPrompt()).toBeNull();
        });

        it('opened: hands the gifts over once and marks them offered', async () => {
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());

            expect(service.takeMenuPrompt().map(g => g.id)).toEqual([GIFT_ID]);
            expect(service.menuPrompt()).toBeNull();
            expect(service.takeMenuPrompt()).toEqual([]);

            const arrivals = service.takeArrivals();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            expect(await arrivals).toEqual([]);
        });

        it('retires when the square offers its gifts first', async () => {
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());

            const arrivals = service.takeArrivals();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            expect((await arrivals).map(g => g.id)).toEqual([GIFT_ID]);
            expect(service.menuPrompt()).toBeNull();
        });

        it('speaks instead of the boot banner, never beside it', async () => {
            const notices = TestBed.inject(TransferNoticeService);
            notices.show('story.gift.notice.arrived');
            service.promptOnMenu();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());
            expect(notices.notice()).toBeNull();

            // The boot read landing after it raises nothing either.
            service.checkOnBoot();
            await answer('GET', MAILBOX, 200, { gifts: [gift()] });
            await vi.waitFor(() => expect(service.state()).toBe('ready'));
            expect(notices.notice()).toBeNull();
        });
    });
});
