import { TestBed } from '@angular/core/testing';
import { GIFT_ERRORS, GIFT_LIMITS, pmdXpForLevel } from '@singularity/pmd-contracts';
import type { AcceptGiftResponse, PlayerGift, RegisteredPokemon } from '@singularity/pmd-contracts';
import { makeDb } from '../../../../testing/fake-save-db';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { GIFT_ACCEPT_LEDGER_KEY, readAcceptLedger, recordAccept } from './gift-rules';
import { GiftService } from './gift.service';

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
 *  - each pending gift is offered once a session.
 *
 * Real SaveService over the in-memory collections, so "the roster entry"
 * means the row a save would actually hold; `fetch` is the only fake wire.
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
    ...overrides,
});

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
    ...overrides,
});

interface Call {
    url: string;
    method: string;
    /** The request body, only when one was sent. */
    body?: string;
    contentType?: string;
}

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

const offline = () => {
    throw new TypeError('Failed to fetch');
};

describe('GiftService (#2662)', () => {
    let db: ReturnType<typeof makeDb>;
    let service: GiftService;
    let save: SaveService;
    let calls: Call[];
    /** The next answers, in order; a function that throws is "offline". */
    let answers: (() => Response)[];
    let signedIn: boolean;
    let settled: boolean;
    let accountVersion: number;
    const sync = {
        markDirty: vi.fn(),
        settled: vi.fn(async () => settled),
    };

    beforeEach(() => {
        db = makeDb();
        calls = [];
        answers = [];
        signedIn = true;
        settled = true;
        accountVersion = 1;
        sync.markDirty.mockClear();

        vi.spyOn(globalThis, 'fetch').mockImplementation(((input: RequestInfo | URL, init?: RequestInit) => {
            const call: Call = { url: String(input), method: init?.method ?? 'GET' };
            if (typeof init?.body === 'string') {
                call.body = init.body;
                call.contentType = (init.headers as Record<string, string> | undefined)?.['Content-Type'];
            }
            calls.push(call);
            const next = answers.shift();
            if (!next) return Promise.reject(new TypeError('no route'));
            try {
                return Promise.resolve(next());
            } catch (error) {
                return Promise.reject(error);
            }
        }) as typeof fetch);

        TestBed.configureTestingModule({
            providers: [
                SaveService,
                { provide: DatabaseService, useValue: db.service },
                { provide: SyncService, useValue: sync },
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
                        getValidAccessToken: async () => (signedIn ? 'access-token' : null),
                    },
                },
            ],
        });
        service = TestBed.inject(GiftService);
        save = TestBed.inject(SaveService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('the mailbox', () => {
        it('lists pending and declined gifts, oldest first', async () => {
            const later = gift({ id: OTHER_ID, status: 'declined', createdAt: '2026-10-17T11:00:00.000Z', declinedAt: '2026-10-17T11:05:00.000Z' });
            answers.push(() => json(200, { gifts: [later, gift()] }));

            expect(await service.refresh()).toBe('ready');
            expect(calls[0]).toEqual({ url: '/api/pmd/gifts', method: 'GET' });
            expect(service.gifts().map(g => g.id)).toEqual([GIFT_ID, OTHER_ID]);
        });

        it('never touches the network signed out', async () => {
            signedIn = false;
            expect(await service.refresh()).toBe('signed-out');
            expect(calls).toHaveLength(0);
        });

        it('says offline, or unavailable, rather than throwing', async () => {
            answers.push(offline);
            expect(await service.refresh()).toBe('offline');
            answers.push(() => json(502, {}));
            expect(await service.refresh()).toBe('unavailable');
            answers.push(() => json(200, { gifts: 'nope' }));
            expect(await service.refresh()).toBe('unavailable');
        });
    });

    describe('accept', () => {
        it('adds the Pokémon as a sealed gift entry in storage, after the 200', async () => {
            answers.push(() => json(200, accepted()));
            const outcome = await service.accept(GIFT_ID);

            expect(outcome.ok).toBe(true);
            expect(calls[0]).toEqual({ url: `/api/pmd/gifts/${GIFT_ID}/accept`, method: 'POST' });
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
            expect(calls).toHaveLength(0);
        });

        it('refuses a full roster before asking the server', async () => {
            vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'roster-full' });
            expect(calls).toHaveLength(0);
        });

        it('takes a withdrawn gift out of the mailbox and says so', async () => {
            answers.push(() => json(200, { gifts: [gift()] }));
            await service.refresh();
            answers.push(() => json(409, { statusCode: 409, code: GIFT_ERRORS.withdrawn, message: GIFT_ERRORS.withdrawn }));

            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'withdrawn' });
            expect(service.gifts()).toEqual([]);
            expect(await save.getRoster()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
        });

        it('keeps an unanswered accept and places it once on the replay', async () => {
            answers.push(offline);
            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'offline' });
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7 }]);

            answers.push(() => json(200, accepted({ alreadyAccepted: true })));
            const placed = await service.recoverAccepts();

            expect(placed.map(entry => entry.id)).toEqual([REGISTER_ID]);
            expect(calls.map(call => call.url)).toEqual([
                `/api/pmd/gifts/${GIFT_ID}/accept`,
                `/api/pmd/gifts/${GIFT_ID}/accept`,
            ]);
            expect(readAcceptLedger()).toEqual([]);

            // A second replay of the same row adds nothing.
            recordAccept(GIFT_ID, 7);
            answers.push(() => json(200, accepted({ alreadyAccepted: true })));
            await service.recoverAccepts();
            expect(await save.getRoster()).toHaveLength(1);
        });

        it('does not replay another account’s accept', async () => {
            localStorage.setItem(GIFT_ACCEPT_LEDGER_KEY, JSON.stringify([{ giftId: GIFT_ID, userId: 99 }]));
            expect(await service.recoverAccepts()).toEqual([]);
            expect(calls).toHaveLength(0);
        });

        it('does not place a Pokémon into a save whose account changed mid-accept', async () => {
            answers.push(() => {
                accountVersion = 2;
                return json(200, accepted());
            });
            expect(await service.accept(GIFT_ID)).toEqual({ ok: false, reason: 'signed-out' });
            expect(await save.getRoster()).toEqual([]);
            // Still owed to the account it was accepted under.
            expect(readAcceptLedger()).toEqual([{ giftId: GIFT_ID, userId: 7 }]);
        });

        it('joins a second press onto the first', async () => {
            answers.push(() => json(200, accepted()));
            const [a, b] = await Promise.all([service.accept(GIFT_ID), service.accept(GIFT_ID)]);
            expect(a).toBe(b);
            expect(calls).toHaveLength(1);
        });
    });

    describe('a message-only gift (#3380)', () => {
        it('accepts with nothing placed, and no roster cap asked', async () => {
            answers.push(() => json(200, { gifts: [note()] }));
            await service.refresh();
            const cap = vi.spyOn(save, 'canAddToRoster').mockResolvedValue(false);
            const read = note({ status: 'accepted' });
            answers.push(() => json(200, { gift: read, pokemon: null, alreadyAccepted: false }));

            expect(await service.accept(GIFT_ID)).toEqual({ ok: true, entry: null, gift: read });
            expect(cap).not.toHaveBeenCalled();
            expect(await save.getRoster()).toEqual([]);
            expect(service.gifts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
            expect(sync.markDirty).not.toHaveBeenCalled();
        });

        it('replays an unanswered accept without placing anything', async () => {
            recordAccept(GIFT_ID, 7);
            answers.push(() => json(200, { gift: note({ status: 'accepted' }), pokemon: null, alreadyAccepted: true }));
            expect(await service.recoverAccepts()).toEqual([]);
            expect(readAcceptLedger()).toEqual([]);
        });
    });

    describe('reply', () => {
        it('sends the trimmed text as JSON and keeps the answer', async () => {
            answers.push(() => json(200, { gifts: [note()] }));
            await service.refresh();
            const replied = note({ reply: { text: 'More dungeons, please!', submittedAt: '2026-10-17T13:00:00.000Z' } });
            answers.push(() => json(200, { gift: replied }));

            expect(await service.reply(GIFT_ID, '  More dungeons, please!  ')).toEqual({ ok: true, gift: replied });
            expect(calls[1]).toEqual({
                url: `/api/pmd/gifts/${GIFT_ID}/reply`,
                method: 'POST',
                body: JSON.stringify({ text: 'More dungeons, please!' }),
                contentType: 'application/json',
            });
            expect(service.gifts()).toEqual([replied]);
        });

        it('refuses an empty, overlong or HTML reply before sending it', async () => {
            expect(await service.reply(GIFT_ID, '   ')).toEqual({ ok: false, reason: 'reply-invalid' });
            expect(await service.reply(GIFT_ID, 'x'.repeat(GIFT_LIMITS.replyMax + 1))).toEqual({ ok: false, reason: 'reply-invalid' });
            expect(await service.reply(GIFT_ID, 'nice <b>game</b>')).toEqual({ ok: false, reason: 'reply-invalid' });
            expect(calls).toHaveLength(0);
        });

        it('reads the reply codes, and keeps the gift', async () => {
            answers.push(() => json(200, { gifts: [note()] }));
            await service.refresh();
            answers.push(() => json(409, { code: GIFT_ERRORS.alreadyReplied }));
            expect(await service.reply(GIFT_ID, 'Hi!')).toEqual({ ok: false, reason: 'already-replied' });
            answers.push(() => json(429, { statusCode: 429, message: GIFT_ERRORS.replyRateLimited }));
            expect(await service.reply(GIFT_ID, 'Hi!')).toEqual({ ok: false, reason: 'reply-rate-limited' });
            answers.push(() => json(400, { code: GIFT_ERRORS.replyNotRequested }));
            expect(await service.reply(GIFT_ID, 'Hi!')).toEqual({ ok: false, reason: 'reply-not-requested' });
            answers.push(offline);
            expect(await service.reply(GIFT_ID, 'Hi!')).toEqual({ ok: false, reason: 'offline' });
            expect(service.gifts()).toHaveLength(1);
        });

        it('says signed-out without touching the network', async () => {
            signedIn = false;
            expect(await service.reply(GIFT_ID, 'Hi!')).toEqual({ ok: false, reason: 'signed-out' });
            expect(calls).toHaveLength(0);
        });
    });

    describe('decline', () => {
        it('keeps the gift in the mailbox as declined', async () => {
            answers.push(() => json(200, { gifts: [gift()] }));
            await service.refresh();
            const declined = gift({ status: 'declined', declinedAt: '2026-10-17T12:00:00.000Z' });
            answers.push(() => json(200, { gift: declined }));

            expect(await service.decline(GIFT_ID)).toEqual({ ok: true, gift: declined });
            expect(calls[1]).toEqual({ url: `/api/pmd/gifts/${GIFT_ID}/decline`, method: 'POST' });
            expect(service.gifts()).toEqual([declined]);
        });

        it('drops a gift that was already accepted elsewhere', async () => {
            answers.push(() => json(200, { gifts: [gift()] }));
            await service.refresh();
            answers.push(() => json(409, { code: GIFT_ERRORS.alreadyAccepted }));

            expect(await service.decline(GIFT_ID)).toEqual({ ok: false, reason: 'already-accepted' });
            expect(service.gifts()).toEqual([]);
        });
    });

    describe('on load', () => {
        it('offers each pending gift once a session, and never a declined one', async () => {
            const declined = gift({ id: OTHER_ID, status: 'declined', declinedAt: '2026-10-17T11:00:00.000Z' });
            answers.push(() => json(200, { gifts: [gift(), declined] }));
            expect((await service.takeArrivals()).map(g => g.id)).toEqual([GIFT_ID]);

            answers.push(() => json(200, { gifts: [gift(), declined] }));
            expect(await service.takeArrivals()).toEqual([]);
        });

        it('offers nothing while the save is unsettled', async () => {
            settled = false;
            expect(await service.takeArrivals()).toEqual([]);
            expect(calls).toHaveLength(0);
        });

        it('announces waiting gifts on the notice banner, and the hub takes it down', async () => {
            answers.push(() => json(200, { gifts: [gift(), gift({ id: OTHER_ID })] }));
            service.checkOnBoot();
            const notices = TestBed.inject(TransferNoticeService);
            await vi.waitFor(() => expect(notices.notice()).toEqual({ key: 'story.gift.notice.arrivedMany', params: { count: 2 } }));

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
            answers.push(() => json(200, { gifts: [gift(), note({ id: OTHER_ID })] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('gift'));
            expect(calls).toEqual([{ url: '/api/pmd/gifts', method: 'GET' }]);
            expect(service.menuPrompt()?.map(g => g.id)).toEqual([GIFT_ID, OTHER_ID]);

            // Back on the menu later in the session: no second read.
            service.promptOnMenu();
            await Promise.resolve();
            expect(calls).toHaveLength(1);
        });

        it('says a message is waiting when every pending gift is a message', async () => {
            answers.push(() => json(200, { gifts: [note()] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('message'));
        });

        it('says nothing for a declined gift', async () => {
            const declined = gift({ status: 'declined', declinedAt: '2026-10-17T11:00:00.000Z' });
            answers.push(() => json(200, { gifts: [declined] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.state()).toBe('ready'));
            expect(service.menuPrompt()).toBeNull();
        });

        it('a failed read is silent and is the session’s one', async () => {
            answers.push(offline);
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.state()).toBe('offline'));
            expect(service.menuPrompt()).toBeNull();
            service.promptOnMenu();
            await Promise.resolve();
            expect(calls).toHaveLength(1);
        });

        it('reads nothing signed out, and reads once signed in', async () => {
            signedIn = false;
            service.promptOnMenu();
            await Promise.resolve();
            await Promise.resolve();
            expect(calls).toHaveLength(0);

            signedIn = true;
            answers.push(() => json(200, { gifts: [gift()] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPromptKind()).toBe('gift'));
        });

        it('dismissed: gone for the session, the gift still pending, and the square does not offer it again', async () => {
            answers.push(() => json(200, { gifts: [gift()] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());

            service.dismissMenuPrompt();
            expect(service.menuPrompt()).toBeNull();
            expect(service.gifts().map(g => [g.id, g.status])).toEqual([[GIFT_ID, 'pending']]);
            expect(calls.filter(call => call.method === 'POST')).toEqual([]);

            answers.push(() => json(200, { gifts: [gift()] }));
            expect(await service.takeArrivals()).toEqual([]);
            service.promptOnMenu();
            expect(service.menuPrompt()).toBeNull();
        });

        it('opened: hands the gifts over once and marks them offered', async () => {
            answers.push(() => json(200, { gifts: [gift()] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());

            expect(service.takeMenuPrompt().map(g => g.id)).toEqual([GIFT_ID]);
            expect(service.menuPrompt()).toBeNull();
            expect(service.takeMenuPrompt()).toEqual([]);

            answers.push(() => json(200, { gifts: [gift()] }));
            expect(await service.takeArrivals()).toEqual([]);
        });

        it('retires when the square offers its gifts first', async () => {
            answers.push(() => json(200, { gifts: [gift()] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());

            answers.push(() => json(200, { gifts: [gift()] }));
            expect((await service.takeArrivals()).map(g => g.id)).toEqual([GIFT_ID]);
            expect(service.menuPrompt()).toBeNull();
        });

        it('speaks instead of the boot banner, never beside it', async () => {
            const notices = TestBed.inject(TransferNoticeService);
            notices.show('story.gift.notice.arrived');
            answers.push(() => json(200, { gifts: [gift()] }));
            service.promptOnMenu();
            await vi.waitFor(() => expect(service.menuPrompt()).not.toBeNull());
            expect(notices.notice()).toBeNull();

            // The boot read landing after it raises nothing either.
            answers.push(() => json(200, { gifts: [gift()] }));
            service.checkOnBoot();
            await vi.waitFor(() => expect(calls).toHaveLength(2));
            await vi.waitFor(() => expect(service.state()).toBe('ready'));
            expect(notices.notice()).toBeNull();
        });
    });
});
