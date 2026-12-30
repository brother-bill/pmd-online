import { ACQUISITION_CATALOG_VERSION, type RecruitReceipt } from '@singularity/pmd-contracts';
import {
    WAITING_RECEIPTS_MAX,
    idsWaitingToRegister,
    newRecruitId,
    picksToSend,
    receiptItemOf,
    receiptsToAsk,
    recruitRows,
    rowsToJoin,
    waitingRowsOf,
    withJoined,
    withPicks,
    withPicksSettled,
    withReceiptsSettled,
    withRecruit,
    withRunSettled,
    type KeptRecruit,
    type WaitingRow,
    type WaitingRun,
} from './waiting-receipts';

const ME = 42;
const RUN_KEY = crypto.randomUUID();

const recruit = (id: string, over: Partial<KeptRecruit> = {}): KeptRecruit => ({
    kind: 'recruit',
    id,
    at: '2026-12-25T10:00:00.000Z',
    join: { species: 'Whismur', level: 4, moves: ['Pound'], origin: 'wild', gender: 'F' },
    receipt: { account: ME, run: 'entry-1', ask: { kind: 'wild', floor: 2, species: 'Whismur', gender: 'F' } },
    ...over,
});
const run = (key = 'entry-1', account = ME): WaitingRun => ({
    kind: 'run', account, run: key, body: { catalogVersion: ACQUISITION_CATALOG_VERSION, dungeonId: 'tiny-woods' },
});
const receipt = (entryId: string): RecruitReceipt => ({
    receiptKey: crypto.randomUUID(), entryId, runKey: RUN_KEY, kind: 'wild', dungeonId: 'tiny-woods', floor: 2, species: 'Whismur', dexNo: 293,
    shiny: false, gender: 'F', issuedAt: '2026-12-25T10:00:00.000Z', registerBy: '2027-01-24T10:00:00.000Z',
});
const kinds = (rows: readonly WaitingRow[]) => rows.map(row => (row.kind === 'run' ? `run:${row.run}` : row.kind === 'pick' ? `pick:${row.receipt.entryId}` : row.id));

describe('the waiting list (doc 28 §3.1.16)', () => {
    it('keeps a yes once, and the run it waits for once', () => {
        let rows = withRecruit([], recruit('a'), run());
        rows = withRecruit(rows, recruit('b'), run());
        rows = withRecruit(rows, recruit('a', { at: 'later' }), run());
        expect(kinds(rows)).toEqual(['run:entry-1', 'a', 'b']);
        expect(recruitRows(rows)[0].at).toBe('2026-12-25T10:00:00.000Z');
    });

    it('lets a row go with its second half, whichever that is', () => {
        const rows = withRecruit([], recruit('a'), run());
        const joined = withJoined(rows, ['a']);
        expect(rowsToJoin(joined)).toEqual([]);
        expect(kinds(joined)).toEqual(['run:entry-1', 'a']);
        expect(withReceiptsSettled(joined, ['a'])).toEqual([]);
        // The receipt first: the Pokémon is still to be written
        const had = withReceiptsSettled(rows, ['a']);
        expect(rowsToJoin(had).map(row => row.id)).toEqual(['a']);
        expect(withJoined(had, ['a'])).toEqual([]);
    });

    it('gives an opened run\'s key to its receipts, and lets the run go', () => {
        const rows = withRecruit(withRecruit([], recruit('a'), run()), recruit('b', {
            receipt: { ...recruit('b').receipt!, run: 'entry-2' },
        }), run('entry-2'));
        const opened = withRunSettled(rows, ME, 'entry-1', RUN_KEY);
        expect(kinds(opened)).toEqual(['a', 'run:entry-2', 'b']);
        const [a, b] = receiptsToAsk(opened, ME);
        expect(receiptItemOf(a)).toEqual({ kind: 'wild', entryId: 'a', runKey: RUN_KEY, floor: 2, species: 'Whismur', gender: 'F' });
        expect(receiptItemOf(b)).toBeNull();
    });

    it('drops the receipts of a run that will never open, and no Pokémon', () => {
        const rows = withRecruit([], recruit('a'), run());
        const refused = withRunSettled(rows, ME, 'entry-1', null);
        expect(kinds(refused)).toEqual(['a']);
        expect(receiptsToAsk(refused, ME)).toEqual([]);
        expect(rowsToJoin(refused)).toHaveLength(1);
    });

    it('keeps two accounts apart, the same entry\'s included', () => {
        const other = recruit('b', { receipt: { ...recruit('b').receipt!, account: 7 } });
        const rows = withRecruit(withRecruit([], recruit('a'), run()), other, run('entry-1', 7));
        expect(kinds(rows)).toEqual(['run:entry-1', 'a', 'run:entry-1', 'b']);
        expect(receiptsToAsk(withRunSettled(rows, ME, 'entry-1', RUN_KEY), 7)[0].receipt.runKey).toBeUndefined();
        expect(receiptsToAsk(rows, ME).map(row => row.id)).toEqual(['a']);
    });

    it('is bounded: the oldest receipts go, a Pokémon still to be written never', () => {
        let rows: WaitingRow[] = [];
        for (let i = 0; i < WAITING_RECEIPTS_MAX; i++) rows = withRecruit(rows, recruit(`r${i}`, i === 0 ? {} : { join: undefined }), run());
        rows = withRecruit(rows, recruit('newest'), run());
        const ids = receiptsToAsk(rows, ME).map(row => row.id);
        expect(ids).toHaveLength(WAITING_RECEIPTS_MAX);
        expect(ids[0]).toBe('r1');
        expect(ids.at(-1)).toBe('newest');
        expect(rowsToJoin(rows).map(row => row.id)).toEqual(['r0', 'newest']);
        // …and as the save stores it, far inside its bound for the records
        expect(JSON.stringify(rows).length).toBeLessThan(100_000);
    });

    it('reads back what it stored, and leaves out what does not read', () => {
        const rows = withRecruit(withRecruit([], recruit('a'), run()), recruit('b', {
            receipt: { ...recruit('b').receipt!, runKey: RUN_KEY },
        }));
        const stored = JSON.parse(JSON.stringify(rows)) as unknown[];
        expect(waitingRowsOf(stored)).toEqual(rows);
        expect(waitingRowsOf([
            null, 'x', { kind: 'newer', id: 'n' }, { kind: 'recruit', id: 'n', at: 'now' },
            { kind: 'recruit', id: 'n', at: 'now', join: { species: 'Whismur' } },
            { ...recruit('n'), join: undefined, receipt: { ...recruit('n').receipt, ask: { kind: 'wild' } } },
            { ...run(), body: { dungeonId: 'tiny-woods' } },
        ])).toEqual([]);
        expect(waitingRowsOf(undefined)).toEqual([]);
        // A receipt that does not read costs the Pokémon nothing
        const odd = { ...recruit('a'), receipt: { account: 'me' } };
        expect(waitingRowsOf([odd])).toEqual([{ ...recruit('a'), receipt: undefined }]);
    });

    it('reads a boss\'s receipt back with the floor it was fought on, and one stored before that was kept without', () => {
        const boss = (floor?: number) => recruit('a', {
            receipt: { account: ME, run: 'entry-1', runKey: RUN_KEY, ask: { kind: 'boss', slot: 0, shiny: true, gender: null, ...(floor ? { floor } : {}) } },
        });
        for (const row of [boss(20), boss()]) {
            const [back] = receiptsToAsk(waitingRowsOf(JSON.parse(JSON.stringify([row]))), ME);
            expect(receiptItemOf(back)).toEqual({ ...row.receipt!.ask, entryId: 'a', runKey: RUN_KEY });
        }
    });

    it('keeps a pick once, for its account, whatever becomes of the others, until it is answered', () => {
        const [a, b] = [receipt('a'), receipt('b')];
        let rows = withPicks(withRecruit([], recruit('c'), run()), ME, [a, b]);
        rows = withPicks(rows, ME, [a]);
        expect(kinds(rows)).toEqual(['run:entry-1', 'c', 'pick:a', 'pick:b']);
        expect(waitingRowsOf(JSON.parse(JSON.stringify(rows)))).toEqual(rows);
        expect(picksToSend(rows, ME).map(row => row.receipt)).toEqual([a, b]);
        expect(picksToSend(rows, 7)).toEqual([]);
        rows = withReceiptsSettled(withJoined(rows, ['c']), ['c']);
        expect(kinds(rows)).toEqual(['pick:a', 'pick:b']);
        expect(kinds(withPicksSettled(rows, [a.receiptKey]))).toEqual(['pick:b']);
        expect(waitingRowsOf([{ kind: 'pick', account: ME, receipt: { ...a, receiptKey: 'x' } }])).toEqual([]);
    });

    it('names each plain recruit apart', () => {
        expect(newRecruitId('Mr. Mime')).toMatch(/^mr-mime-[0-9a-f-]{36}$/);
        expect(newRecruitId('Whismur')).not.toBe(newRecruitId('Whismur'));
    });
});

describe('idsWaitingToRegister', () => {
    it('names every Pokémon whose registration is on its way, and nobody else', () => {
        const queued = (body: object) => ({ idempotencyKey: 'k', queuedAt: '', body }) as never;
        const { receipt: _none, ...joinOnly } = recruit('no-receipt');
        const pick = { kind: 'pick', account: ME, receipt: receipt('picked') } as const;
        expect([...idsWaitingToRegister({
            pendingRegistrations: [queued({ localId: 'starter' })],
            pendingAcquisitions: [queued({ acquisitionKey: 'granted' }), { ...queued({ acquisitionKey: 'uuid' }) as object, replaces: 'local' } as never],
            pendingReceipts: [recruit('asked'), joinOnly, pick],
        })]).toEqual(['starter', 'granted', 'uuid', 'local', 'asked', receipt('picked').entryId]);
        expect(idsWaitingToRegister({ pendingRegistrations: [] }).size).toBe(0);
    });
});
