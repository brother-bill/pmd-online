import { addCounts, availableFurniture, loanHosts, loanedCounts, placedCounts } from './plot-loans';
import type { LoanDeed } from './plot-loans';

/**
 * The furniture loan (doc 22 §6.4): available = owned − placed at home −
 * pieces on deeds. Placing at home is a transfer, so the storeroom and the
 * bag ARE "owned − placed at home"; that is the `held` map these take.
 */
const deed = (host: number, slot: number, ...ids: string[]): LoanDeed => ({
    host: { userId: host, name: `Team ${host}` },
    slot,
    placed: ids.map(furnitureId => ({ furnitureId })),
});
const counts = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('the furniture loan (doc 22 §6.4)', () => {
    it('owned − placed at home − pieces on deeds', () => {
        // Five chairs owned, one placed at home: the storeroom holds four.
        const owned = 5, atHome = 1;
        const held = counts({ chair: owned - atHome, lamp: 2 });
        const onDeeds = loanedCounts([deed(7, 0, 'chair', 'chair'), deed(9, 2, 'chair')]);
        expect(availableFurniture(held, onDeeds)).toEqual(counts({ chair: 1, lamp: 2 }));
    });

    it('placing on a deed transfers nothing: held is unchanged, the deed list is what moves', () => {
        const held = counts({ chair: 2 });
        expect(availableFurniture(held, loanedCounts([]))).toEqual(counts({ chair: 2 }));
        expect(availableFurniture(held, loanedCounts([deed(7, 0, 'chair')]))).toEqual(counts({ chair: 1 }));
        expect(held).toEqual(counts({ chair: 2 }));
    });

    it('pack up, eviction and give-up return the pieces because the count is derived', () => {
        const held = counts({ chair: 2, crate: 1 });
        const before = [deed(7, 0, 'chair', 'crate'), deed(9, 1, 'chair')];
        expect(availableFurniture(held, loanedCounts(before))).toEqual(counts({}));
        // Pack up: the deed stays, its pieces go.
        const packed = [deed(7, 0), deed(9, 1, 'chair')];
        expect(availableFurniture(held, loanedCounts(packed))).toEqual(counts({ chair: 1, crate: 1 }));
        // Evicted from one road, given up on the other: the rows go.
        expect(availableFurniture(held, loanedCounts([]))).toEqual(held);
    });

    it('never goes negative, and drops a row that reaches nothing', () => {
        // A piece sold while it stood on a friend's plot: the plot keeps it, the palette offers none.
        expect(availableFurniture(counts({ chair: 1 }), counts({ chair: 3 }))).toEqual(counts({}));
    });

    it('an editor counts its own deed from the working copy, every other deed from the list', () => {
        const deeds = [deed(7, 0, 'chair'), deed(9, 1, 'chair', 'chair')];
        const others = loanedCounts(deeds, { host: 9, slot: 1 });
        expect(others).toEqual(counts({ chair: 1 }));
        const working = placedCounts([{ furnitureId: 'chair' }, { furnitureId: 'lamp' }]);
        expect(addCounts(others, working)).toEqual(counts({ chair: 2, lamp: 1 }));
    });

    it('says where a piece is, host by host, for the inventory line', () => {
        const deeds = [deed(7, 0, 'chair', 'chair', 'lamp'), deed(9, 1, 'chair')];
        expect(loanHosts(deeds, 'chair')).toEqual([{ name: 'Team 7', count: 2 }, { name: 'Team 9', count: 1 }]);
        expect(loanHosts(deeds, 'crate')).toEqual([]);
    });
});
