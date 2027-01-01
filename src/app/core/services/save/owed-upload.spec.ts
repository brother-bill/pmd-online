import { SAVE_LIMITS, serializedSaveBytes } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { withinFlagRoom } from './flag-room';
import { OWED_COUNTED_MAX, OWED_FLAGS_KEPT, PAID_FLAGS_KEPT, givenFlag, hadReward, owedFlag, paidFlag, wentWithSave, withOwedCounted, type OwedCopies } from './owed-upload';
import { owedPokeFlag } from './save.service';

const owed = (n: number, over: Partial<OwedCopies> = {}): OwedCopies => ({
    id: `mission:${n}:reward`, itemId: 'oran_berry', qty: 1, createdAt: new Date(Date.parse('2026-12-15T12:00:00.000Z') + n).toISOString(), ...over,
});

describe('items with no room at home, in a copy of the save', () => {
    it('join the locked copies of their row, or get a row in the collection\'s order', () => {
        const rows = [{ itemId: 'apple_red', qty: 2 }, { itemId: 'oran_berry', qty: 3, lockedQty: 1 }, { itemId: 'rubble', qty: 1 }];
        const { storage } = withOwedCounted(rows, {}, [owed(1, { qty: 2 }), owed(2), owed(3, { itemId: 'joy_ribbon' })]);
        expect(storage).toEqual([
            { itemId: 'apple_red', qty: 2 }, { itemId: 'joy_ribbon', qty: 0, lockedQty: 1 }, { itemId: 'oran_berry', qty: 3, lockedQty: 4 }, { itemId: 'rubble', qty: 1 },
        ]);
        expect(rows[1]).toEqual({ itemId: 'oran_berry', qty: 3, lockedQty: 1 });
    });

    it('nothing owed changes nothing', () => {
        const rows = [{ itemId: 'rubble', qty: 1 }, { itemId: 'apple_red', qty: 2 }];
        expect(withOwedCounted(rows, { intro: true }, [])).toEqual({ storage: rows, storyFlags: { intro: true } });
    });

    it('a debt keeps its flag as part of it lands, and a new one under the same id has its own', () => {
        expect(owedFlag(owed(1, { qty: 5 }))).toBe(owedFlag(owed(1, { qty: 2 })));
        expect(owedFlag(owed(1))).not.toBe(owedFlag({ ...owed(1), createdAt: owed(2).createdAt }));
    });

    it('carries on the newest flags of earlier items, all of its own, and every other flag', () => {
        const earlier = Array.from({ length: OWED_FLAGS_KEPT + 5 }, (_, n) => owedFlag(owed(n)));
        const mine = Array.from({ length: 80 }, (_, n) => owed(-1 - n));
        const { storyFlags } = withOwedCounted([], { intro: true, ...Object.fromEntries(earlier.map(flag => [flag, true])) }, mine);
        expect(Object.keys(storyFlags).sort()).toEqual(['intro', ...earlier.slice(5), ...mine.map(owedFlag)].sort());
    });

    it('as many as it counts, over full sets of earlier flags, add under 5.2 KB', () => {
        const flags = Object.fromEntries([
            ...Array.from({ length: OWED_FLAGS_KEPT }, (_, n) => owedFlag(owed(n))),
            ...Array.from({ length: PAID_FLAGS_KEPT }, (_, n) => paidFlag(owed(n))),
        ].map(flag => [flag, true]));
        const longest = Object.keys(ITEM_REGISTRY).sort((a, b) => b.length - a.length).slice(0, OWED_COUNTED_MAX);
        const { storage, storyFlags } = withOwedCounted([], flags, longest.map((itemId, n) => owed(1_000 + n, { itemId, qty: 99 })));
        expect(storage).toHaveLength(OWED_COUNTED_MAX);
        expect(Object.keys(storyFlags)).toHaveLength(OWED_COUNTED_MAX + OWED_FLAGS_KEPT + PAID_FLAGS_KEPT);
        console.info(`owed-upload: ${serializedSaveBytes(storyFlags)} bytes of flags, ${serializedSaveBytes(storage)} of rows`);
        expect(serializedSaveBytes(storyFlags)).toBeLessThan(5_200);
        expect(Math.max(...Object.keys(storyFlags).map(flag => flag.length))).toBeLessThanOrEqual(SAVE_LIMITS.recordKeyMax);
    });

    it('the café\'s pay receipts are not its own, however many there are', () => {
        const receipts = Object.fromEntries(Array.from({ length: 100 }, (_, n) => [owedPokeFlag(`cafe-${n}`), true]));
        expect(withOwedCounted([], receipts, [owed(1)]).storyFlags).toEqual({ ...receipts, [owedFlag(owed(1))]: true });
    });

    describe('a reward the save has had (`hadReward`)', () => {
        const row = owed(1);
        it.each([['owed', owedFlag(row)], ['settled', paidFlag({ ...row, settledAt: '2026-12-16T00:00:00.000Z' })], ['given', givenFlag(row.id)]])(
            'is known by its id from the flag of one that was %s', (_was, flag) => {
                expect(hadReward({ [flag]: true }, row.id)).toBe(true);
                expect(hadReward({ [flag]: true }, owed(2).id)).toBe(false);
            });

        it('but never a run\'s own loot, whose seed can be played twice', () => {
            const loot = owed(1, { id: 'loot:sky-tower:7:oran_berry' });
            expect(hadReward({ [owedFlag(loot)]: true }, loot.id)).toBe(false);
            expect(withOwedCounted([], {}, [], [loot]).storyFlags).toEqual({});
        });
    });

    describe('a row of this device\'s ledger, once a cloud save is taken (`wentWithSave`)', () => {
        const settled = (id: string) => ({ ...owed(1, { id }), status: 'settled' as const });
        const row = settled('rank:3:power_band');
        it('goes when that save never had the reward', () => {
            expect(wentWithSave(row, { intro: true, [paidFlag(owed(2))]: true })).toBe(true);
        });
        it.each([['counted', owedFlag(row)], ['had', paidFlag(row)], ['given', givenFlag(row.id)]])('stays when that save %s it', (_how, flag) => {
            expect(wentWithSave(row, { [flag]: true })).toBe(false);
        });
        it('stays while it is still owed', () => {
            expect(wentWithSave({ ...row, status: 'queued' }, {})).toBe(false);
            expect(wentWithSave({ ...row, status: 'delivering' }, {})).toBe(false);
        });
        it('stays when no flag ever names it: a run\'s own loot, a trade', () => {
            expect(wentWithSave(settled('loot:sky-tower:7:oran_berry'), {})).toBe(false);
            expect(wentWithSave(settled('trade:abc:oran_berry'), {})).toBe(false);
        });
    });
});

describe('the story flags of a copy never outnumber what the server takes', () => {
    const many = (n: number, flag: (i: number) => string) => Object.fromEntries(Array.from({ length: n }, (_, i) => [flag(i), true]));
    const RUN = { id: 'sky-tower', dungeonId: 'sky-tower', runSeed: 7, floorNumber: 3, belly: 80, inventory: [], status: 'active' as const, rescueJobId: null, updatedAt: '2020-01-01T00:00:00.000Z' };

    it('under the limit nothing is left out', () => {
        const flags = many(SAVE_LIMITS.recordEntriesMax, i => `guild.night.${i}`);
        expect(withinFlagRoom(flags, [])).toEqual(flags);
    });

    it('over it, receipts of what is long over go, the oldest first, and no more than must', () => {
        const flags = { intro: true, ...many(SAVE_LIMITS.recordEntriesMax + 9, i => `guild.night.${i}`) };
        const kept = withinFlagRoom(flags, []);
        expect(Object.keys(kept)).toHaveLength(SAVE_LIMITS.recordEntriesMax);
        expect(kept['intro']).toBe(true);
        expect(Object.keys(flags).filter(flag => !(flag in kept))).toEqual(Array.from({ length: 10 }, (_, i) => `guild.night.${i}`));
    });

    it('a run still there keeps its receipt, however old', () => {
        const mine = `parked.items.${RUN.dungeonId}@${RUN.updatedAt}`;
        const flags = { [mine]: true, ...many(SAVE_LIMITS.recordEntriesMax + 50, i => `parked.items.tiny-woods@${2021 + i}`) };
        expect(withinFlagRoom(flags, [RUN])[mine]).toBe(true);
    });
});
