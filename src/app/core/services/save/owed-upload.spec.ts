import { SAVE_LIMITS, serializedSaveBytes } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { OWED_FLAGS_KEPT, owedFlag, withOwedCounted, type OwedCopies } from './owed-upload';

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

    it('a full bag with no room, over a full set of earlier flags, adds under 4 KB and a row an item at most', () => {
        const slots = Math.max(...RANK_TIERS.map(tier => tier.bagSlots));
        const longest = Object.keys(ITEM_REGISTRY).sort((a, b) => b.length - a.length).slice(0, slots);
        const flags = Object.fromEntries(Array.from({ length: OWED_FLAGS_KEPT }, (_, n) => [owedFlag(owed(n)), true]));
        const bag = longest.map((itemId, n) => owed(1_000 + n, { itemId, qty: 99 }));
        const { storage, storyFlags } = withOwedCounted([], flags, bag);
        expect(storage).toHaveLength(slots);
        // The flags are what the worst honest save does not count yet: its every storage row has locked copies
        expect(serializedSaveBytes(storyFlags)).toBeLessThan(4_000);
        expect(Math.max(...Object.keys(storyFlags).map(flag => flag.length))).toBeLessThanOrEqual(SAVE_LIMITS.recordKeyMax);
        console.info(`owed-upload: ${serializedSaveBytes(storyFlags)} bytes of flags, ${serializedSaveBytes(storage)} of rows`);
    });
});
