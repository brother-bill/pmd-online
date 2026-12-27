import { TestBed } from '@angular/core/testing';
import { from } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdPendingGrant, type PmdTownRecords, type PmdTrade } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PartnerLedgerDraft, RequesterLedgerDraft, TradeRow } from '../lib/trade-protocol';
import { TradeLedgerService } from './trade-ledger.service';

/**
 * The trade ledger's write orders (doc 54 §4.2) and what a reload makes of
 * every point between them.
 *
 * A "crash" here is a row seeded in the phase a dead page left it in, with
 * the bag in whatever state the writes before the crash produced, and a
 * fresh service over the SAME collections — exactly what a reload is. The
 * grant service and the save service are the real ones over the fake
 * database, so "credited once" is read off the bag and the grant ledger,
 * not off a mock's call count.
 */

const TIER1 = rankForRp(0);
const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 9, 5, 12);
const ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const PEER_KEY = 'BBBBBBBBBBB';

interface BagSeed { itemId: string; qty: number; stickyQty?: number }

function fill(count: number, prefix: string): BagSeed[] {
    return Array.from({ length: count }, (_, i) => ({ itemId: `${prefix}_${i}`, qty: 1 }));
}

type Choice = { declined: string[] } | undefined;

interface Harness {
    ledger: TradeLedgerService;
    save: SaveService;
    collections: ReturnType<typeof fakeDatabaseService>['collections'];
    /** What each make-room panel was opened with. */
    opened: { key: string; itemId: string; qty: number; source?: string }[][];
    reload(): Harness;
}

function setup(
    seed: { bag?: BagSeed[]; storage?: Record<string, unknown>[]; trades?: PmdTrade[] } = {},
    answers: Choice[] = [],
): Harness {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: (seed.bag ?? []).map(r => ({ ...r })),
        storage: seed.storage ?? [],
        trades: (seed.trades ?? []) as unknown as Record<string, unknown>[],
    });
    const opened: Harness['opened'] = [];
    const build = (): Harness => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: DialogService,
                    useValue: {
                        open: (_c: unknown, config: { data: { incoming: Harness['opened'][number] } }) => {
                            opened.push(config.data.incoming);
                            return { closed: from(Promise.resolve(answers.shift())) };
                        },
                    },
                },
            ],
        });
        return {
            ledger: TestBed.inject(TradeLedgerService),
            save: TestBed.inject(SaveService),
            collections: fake.collections,
            opened,
            reload: build,
        };
    };
    return build();
}

const bag = (h: Harness): Record<string, number> =>
    Object.fromEntries((h.collections.pmdBag.rows as unknown as BagSeed[]).map(r => [r.itemId, r.qty]));
const storage = (h: Harness): Record<string, number> =>
    Object.fromEntries((h.collections.pmdStorage.rows as unknown as BagSeed[]).map(r => [r.itemId, r.qty]));
const stored = (h: Harness, id = ID): PmdTrade | undefined =>
    (h.collections.pmdTrades.rows as unknown as PmdTrade[]).find(r => r.id === id);
const grantRows = (h: Harness): PmdPendingGrant[] => h.collections.pmdPendingGrants.rows as unknown as PmdPendingGrant[];

function requesterDraft(out: TradeRow[], inn: TradeRow[] = [], over: Partial<RequesterLedgerDraft> = {}): RequesterLedgerDraft {
    return {
        id: ID, role: 'requester', phase: 'escrowing', h: 42, out, in: inn, peerKey: PEER_KEY,
        peerName: 'Teddiursa', peerSpecies: 'teddiursa', createdAt: NOW, settledAt: null, ...over,
    };
}

function partnerDraft(out: TradeRow[], inn: TradeRow[] = [], over: Partial<PartnerLedgerDraft> = {}): PartnerLedgerDraft {
    return {
        id: ID, role: 'partner', phase: 'committing', h: 42, out, in: inn,
        peerName: 'Pikachu', peerSpecies: 'pikachu', createdAt: NOW, settledAt: null, ...over,
    };
}

/** A stored row, as a page that died at some write left it. */
function row(over: Partial<PmdTrade> & Pick<PmdTrade, 'role' | 'phase'>): PmdTrade {
    return {
        id: ID, h: 42, out: [], in: [], expectOut: {},
        peerName: 'Teddiursa', peerSpecies: 'teddiursa', createdAt: NOW, settledAt: null,
        ...(over.role === 'requester' ? { peerKey: PEER_KEY } : {}),
        ...over,
    };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('TradeLedgerService — goods received (doc 100 §4.8)', () => {
    const received = (h: Harness) =>
        (h.collections.pmdTownRecords.rows as unknown as PmdTownRecords[])[0]?.daily?.received;
    const berries = { how: 'trade', item: 'oran_berry', count: 3, at: new Date(NOW).toISOString() };

    it('the partner counts and lists what a commit brought, once however often the give repeats', async () => {
        const h = setup({ bag: [{ itemId: 'apple', qty: 2 }] });
        await h.ledger.commit(partnerDraft([['apple', 1]], [['oran_berry', 3]]));
        await h.ledger.commit(partnerDraft([['apple', 1]], [['oran_berry', 3]]));
        expect(received(h)).toMatchObject({ count: 3, list: [{ ...berries, from: 'Pikachu' }] });
    });

    it('the requester counts it when the trade settles, once, and never for its own side coming back', async () => {
        const h = setup({ bag: [{ itemId: 'apple', qty: 2 }] });
        await h.ledger.escrow(requesterDraft([['apple', 1]], [['oran_berry', 3]]));
        expect(received(h)).toBeUndefined();
        await h.ledger.settle(ID, NOW);
        await h.ledger.settle(ID, NOW);
        expect(received(h)).toMatchObject({ count: 3, list: [{ ...berries, from: 'Teddiursa' }] });

        const back = setup({ bag: [{ itemId: 'apple', qty: 2 }] });
        await back.ledger.escrow(requesterDraft([['apple', 1]], [['oran_berry', 3]]));
        await back.ledger.refund(ID, NOW);
        expect(received(back)).toBeUndefined();
    });

    it('a commit a reload cut short is counted when recover() finishes it', async () => {
        const h = setup({ bag: [], trades: [row({ role: 'partner', phase: 'committing', in: [['oran_berry', 3]] })] });
        await h.ledger.recover(NOW);
        await h.reload().ledger.recover(NOW);
        expect(received(h)).toMatchObject({ count: 3 });
    });
});

describe('TradeLedgerService — escrow (requester, doc 54 §4.2)', () => {
    it('writes the row, takes the side out of the bag, and marks it escrowed', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 5 }, { itemId: 'apple', qty: 2 }] });

        await expect(h.ledger.escrow(requesterDraft([['apple', 2], ['oran_berry', 3]], [['big_apple', 1]]))).resolves.toBe('escrowed');

        expect(bag(h)).toEqual({ oran_berry: 2 });
        expect(stored(h)).toMatchObject({
            role: 'requester', phase: 'escrowed', peerKey: PEER_KEY,
            expectOut: { apple: 0, oran_berry: 2 }, outTaken: true, settledAt: null,
        });
        expect(h.ledger.pending().map(r => r.id)).toEqual([ID]);
    });

    it('never spends a sticky copy: a side only stuck copies could cover is refused', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 3, stickyQty: 2 }] });

        await expect(h.ledger.escrow(requesterDraft([['oran_berry', 2]]))).resolves.toBe('escrowRefused');

        expect(bag(h)).toEqual({ oran_berry: 3 });
        expect(stored(h)).toMatchObject({ phase: 'refunded', settledAt: NOW });
    });

    it('a refusal puts back the rows already taken and leaves the row refunded', async () => {
        // The oran stack was eaten since Ready: the apple left first and must come back.
        const h = setup({ bag: [{ itemId: 'apple', qty: 2 }, { itemId: 'oran_berry', qty: 1 }] });

        await expect(h.ledger.escrow(requesterDraft([['apple', 2], ['oran_berry', 3]]))).resolves.toBe('escrowRefused');

        expect(bag(h)).toEqual({ apple: 2, oran_berry: 1 });
        expect(stored(h)?.phase).toBe('refunded');
        expect(grantRows(h).filter(row => row.status !== 'settled')).toEqual([]);
        expect(h.ledger.pending()).toEqual([]);
    });

    it('a repeated escrow command answers from the row instead of taking the side twice', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 5 }] });
        await h.ledger.escrow(requesterDraft([['oran_berry', 3]]));

        await expect(h.ledger.escrow(requesterDraft([['oran_berry', 3]]))).resolves.toBe('escrowed');

        expect(bag(h)).toEqual({ oran_berry: 2 });
    });

    it('a partner row under the same id is refused, and nothing moves', async () => {
        const partner = row({ role: 'partner', phase: 'committed', out: [['apple', 1]], outTaken: true });
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 5 }], trades: [{ ...partner }] });

        await expect(h.ledger.escrow(requesterDraft([['oran_berry', 3]]))).resolves.toBe('escrowRefused');

        expect(bag(h)).toEqual({ oran_berry: 5 });
        expect(stored(h)).toEqual(partner);
        expect(h.ledger.pending()).toEqual([]);
    });
});

describe('TradeLedgerService — commit (partner, doc 54 §4.2)', () => {
    it('takes its side, credits the other under trade:<id>:<itemId>, and marks committed', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 4 }] });

        await expect(h.ledger.commit(partnerDraft([['oran_berry', 1]], [['apple', 2]]))).resolves.toBe('committed');

        expect(bag(h)).toEqual({ oran_berry: 3, apple: 2 });
        expect(stored(h)).toMatchObject({ role: 'partner', phase: 'committed', outTaken: true });
        expect(grantRows(h)).toEqual([
            expect.objectContaining({ id: `trade:${ID}:apple`, itemId: 'apple', qty: 2, source: 'generic', status: 'settled', outcome: 'bag' }),
        ]);
        // A partner row is never an open escrow.
        expect(h.ledger.pending()).toEqual([]);
    });

    it('a refused removal puts back what was taken, grants nothing, and leaves the row void', async () => {
        const h = setup({ bag: [{ itemId: 'apple', qty: 1 }] });

        await expect(h.ledger.commit(partnerDraft([['apple', 1], ['oran_berry', 1]], [['big_apple', 1]]))).resolves.toBe('commitRefused');

        expect(bag(h)).toEqual({ apple: 1 });
        expect(stored(h)).toMatchObject({ phase: 'void', settledAt: NOW });
        expect(grantRows(h).filter(row => row.status !== 'settled')).toEqual([]);
        // …and every later commit for that id answers the same way.
        await expect(h.ledger.commit(partnerDraft([['apple', 1]]))).resolves.toBe('commitRefused');
        expect(bag(h)).toEqual({ apple: 1 });
    });

    it('a replayed commit (a repeated give) credits the other side once', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 4 }] });
        await h.ledger.commit(partnerDraft([['oran_berry', 1]], [['apple', 2]]));

        await expect(h.ledger.commit(partnerDraft([['oran_berry', 1]], [['apple', 2]]))).resolves.toBe('committed');
        await h.ledger.apply({ c: 'grant', grants: [{ id: `trade:${ID}:apple`, itemId: 'apple', qty: 2 }] });

        expect(bag(h)).toEqual({ oran_berry: 3, apple: 2 });
    });

    it('two tabs of one save (Sentry PMD-ONLINE-AV): the requester row is refused, not thrown on, and left as it was', async () => {
        // The other tab escrowed an apple from this same bag, then sent give.
        const escrow = row({
            role: 'requester', phase: 'escrowed', out: [['apple', 1]], in: [['oran_berry', 1]],
            expectOut: { apple: 0 }, outTaken: true,
        });
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 4 }], trades: [{ ...escrow }] });

        await expect(h.ledger.commit(partnerDraft([['oran_berry', 1]], [['apple', 1]]))).resolves.toBe('commitRefused');
        await expect(h.ledger.commit(partnerDraft([['oran_berry', 1]], [['apple', 1]]))).resolves.toBe('commitRefused');

        expect(bag(h)).toEqual({ oran_berry: 4 });
        expect(stored(h)).toEqual(escrow);
        expect(grantRows(h)).toEqual([]);
        // The void that refusal answers refunds the escrow: the apple comes back once.
        await expect(h.ledger.refund(ID)).resolves.toBe(true);
        expect(bag(h)).toEqual({ oran_berry: 4, apple: 1 });
        expect(stored(h)).toMatchObject({ role: 'requester', phase: 'refunded', settledAt: NOW });
    });
});

describe('TradeLedgerService — boot roll-forward (recover)', () => {
    describe('an escrowing row', () => {
        const out: [string, number][] = [['apple', 2], ['oran_berry', 3]];
        const expectOut = { apple: 0, oran_berry: 2 };

        it('died after the insert: every removal is finished, then escrowed', async () => {
            const h = setup({
                bag: [{ itemId: 'apple', qty: 2 }, { itemId: 'oran_berry', qty: 5 }],
                trades: [row({ role: 'requester', phase: 'escrowing', out, expectOut })],
            });

            const rows = await h.ledger.recover();

            expect(bag(h)).toEqual({ oran_berry: 2 });
            expect(rows).toEqual([expect.objectContaining({ id: ID, phase: 'escrowed' })]);
            expect(h.ledger.pending().map(r => r.phase)).toEqual(['escrowed']);
        });

        it('died between two removals: only the one that never landed is taken', async () => {
            const h = setup({
                bag: [{ itemId: 'oran_berry', qty: 5 }], // the apples already left
                trades: [row({ role: 'requester', phase: 'escrowing', out, expectOut })],
            });

            await h.ledger.recover();

            expect(bag(h)).toEqual({ oran_berry: 2 });
            expect(stored(h)?.phase).toBe('escrowed');
        });

        it('died after the last removal: nothing is taken twice', async () => {
            const h = setup({
                bag: [{ itemId: 'oran_berry', qty: 2 }],
                trades: [row({ role: 'requester', phase: 'escrowing', out, expectOut })],
            });

            await h.ledger.recover();

            expect(bag(h)).toEqual({ oran_berry: 2 });
            expect(stored(h)).toMatchObject({ phase: 'escrowed', outTaken: true });
        });

        it('died half way through putting back a refusal: the refusal is finished, everything returns', async () => {
            // Apples taken, oran refused (short), and the page died before
            // the apples went back.
            const h = setup({
                bag: [{ itemId: 'oran_berry', qty: 1 }],
                trades: [row({ role: 'requester', phase: 'escrowing', out, expectOut: { apple: 0, oran_berry: -2 } })],
            });

            await h.ledger.recover();

            expect(bag(h)).toEqual({ apple: 2, oran_berry: 1 });
            expect(stored(h)?.phase).toBe('refunded');
            expect(h.ledger.pending()).toEqual([]);
        });
    });

    describe('a committing row', () => {
        const out: [string, number][] = [['oran_berry', 1]];
        const inn: [string, number][] = [['apple', 2], ['big_apple', 1]];

        it('died after the insert: removals, then grants, then committed', async () => {
            const h = setup({
                bag: [{ itemId: 'oran_berry', qty: 4 }],
                trades: [row({ role: 'partner', phase: 'committing', out, in: inn, expectOut: { oran_berry: 3 } })],
            });

            await h.ledger.recover();

            expect(bag(h)).toEqual({ oran_berry: 3, apple: 2, big_apple: 1 });
            expect(stored(h)?.phase).toBe('committed');
        });

        it('died between two grants: the landed grant is not paid twice', async () => {
            const h = setup({
                bag: [{ itemId: 'oran_berry', qty: 3 }],
                trades: [row({ role: 'partner', phase: 'committing', out, in: inn, expectOut: { oran_berry: 3 }, outTaken: true })],
            });
            await h.ledger.grant([{ id: `trade:${ID}:apple`, itemId: 'apple', qty: 2 }]);
            const reloaded = h.reload();

            await reloaded.ledger.recover();

            expect(bag(h)).toEqual({ oran_berry: 3, apple: 2, big_apple: 1 });
            expect(stored(h)?.phase).toBe('committed');
        });

        it('an item on BOTH sides, its grant already landed: outTaken stops a second removal', async () => {
            // Gave 3 oran (5 → 2), got 2 oran (2 → 4), died before the mark.
            // The grant lifted the stack back above `expectOut`, which alone
            // would read as "never removed" and take three more.
            const h = setup({
                bag: [{ itemId: 'oran_berry', qty: 2 }],
                trades: [row({
                    role: 'partner', phase: 'committing', out: [['oran_berry', 3]], in: [['oran_berry', 2]],
                    expectOut: { oran_berry: 2 }, outTaken: true,
                })],
            });
            await h.ledger.grant([{ id: `trade:${ID}:oran_berry`, itemId: 'oran_berry', qty: 2 }]);
            const reloaded = h.reload();

            await reloaded.ledger.recover();

            expect(bag(h)).toEqual({ oran_berry: 4 });
            expect(stored(h)?.phase).toBe('committed');
        });

        it('boot never opens a panel: an incoming side with no room stays owed', async () => {
            const h = setup({
                bag: [...fill(TIER1.bagSlots - 1, 'filler'), { itemId: 'oran_berry', qty: 2 }],
                storage: [{ itemId: 'rubble', qty: TIER1.storageCap }],
                trades: [row({ role: 'partner', phase: 'committing', out, in: [['apple', 2]], expectOut: { oran_berry: 1 } })],
            });

            await h.ledger.recover();

            expect(h.opened).toEqual([]);
            expect(bag(h)['oran_berry']).toBe(1);
            expect(bag(h)['apple']).toBeUndefined();
            expect(grantRows(h)).toEqual([expect.objectContaining({ id: `trade:${ID}:apple`, status: 'queued' })]);
            expect(stored(h)?.phase).toBe('committed');
        });
    });

    it('leaves settled rows and rows it cannot read alone', async () => {
        const h = setup({
            bag: [{ itemId: 'oran_berry', qty: 5 }],
            trades: [
                row({ role: 'requester', phase: 'escrowed', out: [['oran_berry', 3]], expectOut: { oran_berry: 5 } }),
                row({ id: 'later-build', role: 'partner', phase: 'haggling', out: [['oran_berry', 1]], expectOut: { oran_berry: 0 } }),
            ],
        });

        const rows = await h.ledger.recover();

        expect(bag(h)).toEqual({ oran_berry: 5 });
        expect(rows.map(r => r.id)).toEqual([ID]);
        expect(stored(h, 'later-build')?.phase).toBe('haggling');
    });
});

describe('TradeLedgerService — settle and refund (requester)', () => {
    const escrowed = (over: Partial<PmdTrade> = {}) =>
        row({ role: 'requester', phase: 'escrowed', out: [['oran_berry', 3]], in: [['apple', 2]], expectOut: { oran_berry: 0 }, outTaken: true, ...over });

    it('settle credits the partner side under trade:<id>:<itemId> and marks done', async () => {
        const h = setup({ trades: [escrowed()] });

        await expect(h.ledger.settle(ID)).resolves.toBe(true);

        expect(bag(h)).toEqual({ apple: 2 });
        expect(stored(h)).toMatchObject({ phase: 'done', settledAt: NOW });
        expect(grantRows(h).map(g => g.id)).toEqual([`trade:${ID}:apple`]);
        expect(h.ledger.pending()).toEqual([]);
    });

    it('a crash between the settle grant and its mark: the replayed grant credits once', async () => {
        const h = setup({ trades: [escrowed()] });
        await h.ledger.apply({ c: 'grant', grants: [{ id: `trade:${ID}:apple`, itemId: 'apple', qty: 2 }] });

        const reloaded = h.reload();
        await expect(reloaded.ledger.settle(ID)).resolves.toBe(true);
        await expect(reloaded.ledger.settle(ID)).resolves.toBe(false);

        expect(bag(h)).toEqual({ apple: 2 });
        expect(stored(h)?.phase).toBe('done');
    });

    it('refund gives my side back under trade:<id>:refund:<itemId> and marks refunded', async () => {
        const h = setup({ trades: [escrowed()] });

        await expect(h.ledger.refund(ID)).resolves.toBe(true);
        await expect(h.ledger.refund(ID)).resolves.toBe(false);

        expect(bag(h)).toEqual({ oran_berry: 3 });
        expect(stored(h)).toMatchObject({ phase: 'refunded', settledAt: NOW });
        expect(grantRows(h).map(g => g.id)).toEqual([`trade:${ID}:refund:oran_berry`]);
    });

    it('a full bag sends the incoming side to storage', async () => {
        const h = setup({ bag: fill(TIER1.bagSlots, 'filler'), trades: [escrowed()] });

        await h.ledger.settle(ID);

        expect(bag(h)['apple']).toBeUndefined();
        expect(storage(h)).toEqual({ apple: 2 });
        expect(grantRows(h)[0]).toMatchObject({ status: 'settled', outcome: 'storage' });
    });

    it('a full bag and full storage: the make-room panel, then owed if dismissed', async () => {
        const h = setup(
            { bag: fill(TIER1.bagSlots, 'filler'), storage: [{ itemId: 'rubble', qty: TIER1.storageCap }], trades: [escrowed()] },
            [undefined],
        );

        await expect(h.ledger.settle(ID)).resolves.toBe(true);

        expect(h.opened).toEqual([[{ key: `trade:${ID}:apple`, itemId: 'apple', qty: 2, source: 'generic' }]]);
        expect(grantRows(h)[0]).toMatchObject({ id: `trade:${ID}:apple`, status: 'queued' });
        // The trade is settled all the same: the item is the grant ledger's to deliver now.
        expect(stored(h)?.phase).toBe('done');
    });

    it('a mark command patches the phase the machine decided', async () => {
        const h = setup({ trades: [row({ role: 'partner', phase: 'committed' })] });

        await expect(h.ledger.apply({ c: 'mark', id: ID, phase: 'done', settledAt: NOW })).resolves.toBeNull();

        expect(stored(h)).toMatchObject({ phase: 'done', settledAt: NOW });
    });
});

describe('TradeLedgerService — reclaim (doc 54 §4.4, owner Q5)', () => {
    const created = NOW - BALANCE.trade.reclaimAfterDays * DAY_MS;
    const escrowed = () =>
        row({ role: 'requester', phase: 'escrowed', out: [['oran_berry', 3]], in: [['apple', 2]], expectOut: { oran_berry: 0 }, createdAt: created });

    it('is refused a moment before the window, and changes nothing', async () => {
        const h = setup({ trades: [escrowed()] });

        await expect(h.ledger.reclaim(ID, NOW - 1)).resolves.toBe(false);

        expect(bag(h)).toEqual({});
        expect(stored(h)?.phase).toBe('escrowed');
        expect(grantRows(h)).toEqual([]);
    });

    it('gives my side back once the window has passed', async () => {
        const h = setup({ trades: [escrowed()] });

        await expect(h.ledger.reclaim(ID, NOW)).resolves.toBe(true);

        expect(bag(h)).toEqual({ oran_berry: 3 });
        expect(stored(h)).toMatchObject({ phase: 'reclaimed', settledAt: NOW });
        expect(grantRows(h).map(g => g.id)).toEqual([`trade:${ID}:refund:oran_berry`]);
        // A late take then settles nothing.
        await expect(h.ledger.settle(ID)).resolves.toBe(false);
        expect(bag(h)).toEqual({ oran_berry: 3 });
    });
});

describe('TradeLedgerService — tombstones', () => {
    const keep = BALANCE.trade.tombstoneDays * DAY_MS;

    it('prunes settled rows past tombstoneDays and keeps everything still owed', async () => {
        const h = setup({
            trades: [
                row({ id: 'r-old-done', role: 'requester', phase: 'done', settledAt: NOW - keep }),
                row({ id: 'r-new-done', role: 'requester', phase: 'refunded', settledAt: NOW - keep + 1 }),
                row({ id: 'r-old-open', role: 'requester', phase: 'escrowed', createdAt: NOW - 2 * keep }),
                row({ id: 'p-old-committed', role: 'partner', phase: 'committed', createdAt: NOW - keep }),
                row({ id: 'p-old-done', role: 'partner', phase: 'done', createdAt: NOW - 2 * keep, settledAt: NOW - keep + 1 }),
                row({ id: 'p-old-committing', role: 'partner', phase: 'committing', createdAt: NOW - 2 * keep }),
                row({ id: 'unknown', role: 'partner', phase: 'haggling', createdAt: 0, settledAt: 0 }),
            ],
        });

        await expect(h.ledger.prune(NOW)).resolves.toBe(2);

        expect((h.collections.pmdTrades.rows as unknown as PmdTrade[]).map(r => r.id).sort()).toEqual([
            'p-old-committing', 'p-old-done', 'r-new-done', 'r-old-open', 'unknown',
        ]);
    });

    it('recover prunes too', async () => {
        const h = setup({ trades: [row({ role: 'requester', phase: 'done', settledAt: NOW - keep })] });

        await expect(h.ledger.recover(NOW)).resolves.toEqual([]);

        expect(h.collections.pmdTrades.rows).toEqual([]);
    });
});

describe('TradeLedgerService — the machine seam', () => {
    it('answers escrow and commit commands with the event the machine expects', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 2 }] });

        await expect(h.ledger.apply({ c: 'escrow', row: requesterDraft([['oran_berry', 3]]) })).resolves.toEqual({ e: 'escrowRefused' });
        await expect(
            h.ledger.apply({ c: 'commit', row: partnerDraft([['oran_berry', 1]], [], { id: 'other' }), grants: [] }),
        ).resolves.toEqual({ e: 'committed' });
    });

    it('a new game wipes the ledger', async () => {
        const h = setup({ trades: [row({ role: 'requester', phase: 'escrowed' })] });

        await h.save.resetSave();

        expect(h.collections.pmdTrades.rows).toEqual([]);
    });
});
