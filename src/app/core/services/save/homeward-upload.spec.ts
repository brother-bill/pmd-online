import { describe, expect, it, vi } from 'vitest';
import type { PmdRunState } from '../database/database.service';
import { landedOf, runsWithoutWhatIsHome, withoutLanded } from './homeward-upload';
import { bagHomewardFlag, bagOwedId, bagWayHome, parkedRunItemsFlag } from './suspended-runs';

/** Every write point of a real return is in `bag-return-upload.spec.ts`; these are the corners it does not reach. */
const run = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: 'sky-tower', dungeonId: 'sky-tower', runSeed: 7, floorNumber: 3, belly: 80, status: 'active', rescueJobId: null,
    inventory: [{ itemKey: 'oran_berry', count: 1, sticky: true }, { itemKey: 'oran_berry', count: 4 }, { itemKey: 'egg', count: 1 }],
    updatedAt: '2026-12-29T00:00:00.000Z', ...over,
});
const ITEMS = parkedRunItemsFlag(run());
const PLAYED = { [bagHomewardFlag(run(), { to: 'bag', round: 1 })]: true };
const ENDED = { [bagHomewardFlag(run(), { to: 'bag', round: null })]: true };
const row = (itemId: string, ...receipts: string[]) => ({ itemId, ...landedOf(Object.fromEntries(receipts.map(key => [key, true]))) });
const nothingOwed = async () => null;
const bagOf = ([uploaded]: readonly PmdRunState[]) => uploaded.inventory.map(({ itemKey, count, sticky }) => `${itemKey} ${count}${sticky ? ' stuck' : ''}`);

describe('what an uploaded run leaves out', () => {
    it('a run that is not on its way home goes up as it is, and asks the ledger nothing', async () => {
        const owed = vi.fn(nothingOwed);
        const parked = run();
        const other = row('oran_berry', 'parked.items.sky-tower@2026-12-01T00:00:00.000Z');
        const uploaded = await runsWithoutWhatIsHome([parked], { seen: true }, [other], owed);
        expect(uploaded.runs[0]).toBe(parked);
        expect(uploaded.storyFlags).toEqual({ seen: true });
        expect(owed).not.toHaveBeenCalled();
    });

    it('part of a stack in the bag and part in storage: the rest stays', async () => {
        const home = [row('oran_berry', `${ITEMS}#2`), row('oran_berry', `${ITEMS}#1`)];
        expect(bagOf((await runsWithoutWhatIsHome([run()], ENDED, home, nothingOwed)).runs)).toEqual(['oran_berry 2', 'egg 1']);
    });

    it('a played run\'s stuck copies have landed and its loose ones have not', async () => {
        const home = [row('oran_berry', `${ITEMS}:stuck`)];
        expect(bagOf((await runsWithoutWhatIsHome([run()], PLAYED, home, nothingOwed)).runs)).toEqual(['oran_berry 4', 'egg 1']);
    });

    it('read just before the mark: the receipts alone say what is home', async () => {
        const home = [row('oran_berry', ITEMS)];
        expect(bagOf((await runsWithoutWhatIsHome([run()], {}, home, nothingOwed)).runs)).toEqual(['egg 1']);
    });

    it('in doubt the item stays: an Egg leaves no receipt until all of the bag is home', async () => {
        const home = [row('oran_berry', ITEMS)];
        expect(bagOf((await runsWithoutWhatIsHome([run()], ENDED, home, nothingOwed)).runs)).toEqual(['egg 1']);
        const all = await runsWithoutWhatIsHome([run()], { [ITEMS]: true }, home, nothingOwed);
        expect(bagOf(all.runs)).toEqual([]);
        expect(all.storyFlags).toEqual({ [ITEMS]: true });
    });

    it.each([['queued', ['oran_berry 2', 'egg 1']], ['delivering', ['oran_berry 2', 'egg 1']], ['settled', ['egg 1']]] as const)(
        'what the ledger has as %s', async (status, left) => {
            const owed = async (id: string) => (id === bagOwedId(run(), 1, 'oran_berry') ? { qty: 2, status } : null);
            expect(bagOf((await runsWithoutWhatIsHome([run()], PLAYED, [], owed)).runs)).toEqual(left);
        });

    it('what is still owed once the rest is home goes up as a bag on its way, not as one that is home', async () => {
        const owed = async (id: string) => (id === bagOwedId(run(), null, 'oran_berry') ? { qty: 2, status: 'queued' as const } : null);
        const { runs, storyFlags } = await runsWithoutWhatIsHome([run()], { [ITEMS]: true, seen: true }, [], owed);
        expect(bagOf(runs)).toEqual(['oran_berry 2']);
        expect(storyFlags).toEqual({ ...ENDED, seen: true });
        expect(bagWayHome(storyFlags, runs[0])).toEqual({ to: 'bag', round: null });
    });

    it('the blob\'s rows carry no receipts, nor a row that was listed only for one', () => {
        const landed = { [ITEMS]: true };
        expect(withoutLanded([
            { itemId: 'oran_berry', qty: 3, landed }, { itemId: 'apple_red', qty: 0, landed }, { itemId: 'rubble', qty: 0, lockedQty: 1, landed }, { itemId: 'iron_thorn', qty: 1 },
        ])).toEqual([{ itemId: 'oran_berry', qty: 3 }, { itemId: 'rubble', qty: 0, lockedQty: 1 }, { itemId: 'iron_thorn', qty: 1 }]);
    });
});
