import { describe, expect, it, vi } from 'vitest';

import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { BALANCE } from '../../../shared/config/balance.config';
import type { BagRow } from '../../../core/services/save/save.service';
import { CarriedBag, type CarriedRow, carryCustodyFor, type EntryRunBag, type ParkedBagRow } from './carry-bag';

/**
 * `CarriedBag`'s ordering (#6007), over a fake home bag and run bag that log
 * every write. The scene's own wiring is `entry-save.spec.ts`; this file is
 * the edges a floor build cannot easily reach: a save still in flight when
 * the scene goes, a give-back that fails, a removal that throws part-way.
 */

function fixture(rows: BagRow[]) {
    const log: string[] = [];
    let home = rows.map(row => ({ ...row }));
    let stacks: ParkedBagRow[] = [];
    const save = {
        getBag: async () => home.map(row => ({ ...row })),
        getBagCap: async () => 16,
        removeFromBag: vi.fn(async (itemId: string, qty: number) => {
            log.push(`remove ${itemId} ${qty}`);
            home = home.filter(row => row.itemId !== itemId);
            return true;
        }),
    };
    const runBag: EntryRunBag = {
        setBagCap: () => undefined,
        addInventoryStack: (itemKey, count, sticky) => {
            stacks.push({ itemKey, count, ...(sticky ? { sticky: true } : {}) });
            return true;
        },
        inventory: () => stacks,
        restoreInventory: restored => {
            log.push('restore run bag');
            stacks = restored.map(stack => ({ ...stack }));
        },
    };
    const reports: string[] = [];
    const given: CarriedRow[] = [];
    const giveBack = vi.fn(async (back: CarriedRow[]) => {
        log.push(`give back ${back.map(row => row.itemId).join(',')}`);
        given.push(...back);
        home.push(...back.map(row => ({ ...row })));
    });
    const bag = new CarriedBag({ giveBack, report: where => reports.push(where) });
    return { log, save, runBag, bag, giveBack, given, reports, home: () => home, stacks: () => stacks };
}

const ORAN: BagRow = { itemId: 'oran_berry', qty: 4, stickyQty: 0 };
const SEED: BagRow = { itemId: 'reviver_seed', qty: 2, stickyQty: 1 };

describe('carryCustodyFor', () => {
    const run = (over: Partial<{ active: boolean; pit: boolean; tutorial: boolean }>) => ({
        isActive: () => over.active ?? true,
        isPit: () => over.pit ?? false,
        isTutorial: () => over.tutorial ?? false,
    });

    it('saves every floor-saving run, the Pit included, and tracks nothing that does not move the bag', () => {
        expect(carryCustodyFor(run({}))).toBe('save');
        // The Pit saves at every floor since 2026-12-10: a carry held only
        // in memory was lost to a reload mid-run
        expect(carryCustodyFor(run({ pit: true }))).toBe('save');
        expect(carryCustodyFor(run({ tutorial: true }))).toBe('untracked');
        expect(carryCustodyFor(run({ active: false }))).toBe('copy');
    });
});

describe('a resumed Pit run with bag limits on (doc 104 §6)', () => {
    useBagLimits(true);
    const pit = { isActive: () => true, isPit: () => true };

    it('is the one run that leaves the town bag in town', () => {
        expect(carryCustodyFor(pit, true)).toBe('stays');
        expect(carryCustodyFor(pit, false)).toBe('save');
        expect(carryCustodyFor({ ...pit, isPit: () => false }, true)).toBe('save');
        (BALANCE.bagLimits as { enabled: boolean }).enabled = false;
        expect(carryCustodyFor(pit, true)).toBe('save');
    });

    it('reads no home bag, but still sets the rank\'s slots', async () => {
        const f = fixture([ORAN]);
        const getBag = vi.spyOn(f.save, 'getBag');
        const setBagCap = vi.spyOn(f.runBag, 'setBagCap');
        const saveRun = vi.fn(async () => true);
        expect(await f.bag.carryIn(f.save, f.runBag, 'stays', saveRun)).toBe('nothing');
        expect(setBagCap).toHaveBeenCalledExactlyOnceWith(16);
        for (const untouched of [getBag, f.save.removeFromBag, saveRun]) expect(untouched).not.toHaveBeenCalled();
        expect(f.stacks()).toEqual([]);
    });
});

describe('CarriedBag', () => {
    it('saves straight after the removals, before anything else, and holds nothing after', async () => {
        const f = fixture([ORAN, SEED]);
        const saveRun = vi.fn(async () => {
            f.log.push('save run');
            return true;
        });

        expect(await f.bag.carryIn(f.save, f.runBag, 'save', saveRun)).toBe('saved');

        expect(f.log).toEqual(['remove oran_berry 4', 'remove reviver_seed 2', 'save run']);
        expect(f.bag.outstanding()).toEqual([]);
        await f.bag.returnUnsaved();
        expect(f.giveBack).not.toHaveBeenCalled();
    });

    it('a failed save puts the run bag back first, then sends each carried row home, stuck count and all', async () => {
        const f = fixture([ORAN, SEED]);
        f.runBag.addInventoryStack('heal_seed', 1);

        const outcome = await f.bag.carryIn(f.save, f.runBag, 'save', async () => {
            throw new Error('refused');
        });

        expect(outcome).toBe('returned');
        expect(f.log.slice(2)).toEqual(['restore run bag', 'give back oran_berry', 'give back reviver_seed']);
        expect(f.stacks()).toEqual([{ itemKey: 'heal_seed', count: 1 }]);
        expect(f.given).toEqual([ORAN, SEED]);
        expect(f.reports).toEqual(['dungeon/entry-save']);
    });

    it('a shutdown during the entry save waits for it: a save that lands gives nothing back', async () => {
        const f = fixture([ORAN]);
        let land!: (saved: boolean) => void;
        const carrying = f.bag.carryIn(f.save, f.runBag, 'save', () => new Promise<boolean>(r => (land = r)));
        await vi.waitFor(() => expect(f.log).toContain('remove oran_berry 4'));

        const shutdown = f.bag.returnUnsaved();
        land(true);
        await Promise.all([carrying, shutdown]);

        expect(f.giveBack).not.toHaveBeenCalled();
    });

    it('a shutdown during an entry save that fails gives the carry back once, not twice', async () => {
        const f = fixture([ORAN]);
        let fail!: (error: Error) => void;
        const carrying = f.bag.carryIn(
            f.save,
            f.runBag,
            'save',
            () => new Promise<boolean>((_resolve, reject) => (fail = reject)),
        );
        await vi.waitFor(() => expect(f.log).toContain('remove oran_berry 4'));

        const shutdown = f.bag.returnUnsaved();
        fail(new Error('refused'));
        await Promise.all([carrying, shutdown]);

        expect(f.giveBack).toHaveBeenCalledTimes(1);
    });

    it('holds a carry no save took until a settlement releases it, and gives back only what was never released', async () => {
        const f = fixture([ORAN]);
        const saveRun = vi.fn(async () => false);

        expect(await f.bag.carryIn(f.save, f.runBag, 'save', saveRun)).toBe('held');
        expect(saveRun).toHaveBeenCalledTimes(1);
        expect(f.bag.outstanding()).toEqual([ORAN]);

        f.bag.release();
        await f.bag.returnUnsaved();
        expect(f.giveBack).not.toHaveBeenCalled();
    });

    it('a save that writes nothing holds the carry for the shutdown', async () => {
        const f = fixture([ORAN]);

        expect(await f.bag.carryIn(f.save, f.runBag, 'save', async () => false)).toBe('held');
        await f.bag.returnUnsaved();

        expect(f.given).toEqual([ORAN]);
        expect(f.home()).toEqual([ORAN]);
    });

    it('keeps a row whose give-back failed, and gives it back on the next try', async () => {
        const f = fixture([ORAN, SEED]);
        await f.bag.carryIn(f.save, f.runBag, 'save', async () => false);
        f.giveBack.mockImplementationOnce(async () => {
            throw new Error('bag write refused');
        });

        await f.bag.returnUnsaved();
        expect(f.bag.outstanding()).toEqual([ORAN]);
        expect(f.reports).toEqual(['dungeon/carry-give-back']);

        await f.bag.returnUnsaved();
        expect(f.bag.outstanding()).toEqual([]);
        expect(f.given).toEqual([SEED, ORAN]);
        // The retried row is the same return, so a part that landed is not added again
        const returnIds = (f.giveBack.mock.calls as unknown as [CarriedRow[], string][]).map(([[row], id]) => `${row.itemId}:${id}`);
        expect(returnIds[2]).toBe(returnIds[0]);
        expect(new Set(returnIds).size).toBe(2);
    });

    it('answers for the rows that left before a removal threw', async () => {
        const f = fixture([ORAN, SEED]);
        f.save.removeFromBag.mockImplementationOnce(async () => true).mockImplementationOnce(async () => {
            throw new Error('bag write refused');
        });

        expect(await f.bag.carryIn(f.save, f.runBag, 'save', async () => false)).toBe('held');
        expect(f.bag.outstanding()).toEqual([ORAN]);
    });

    it('tracks nothing for the tutorial, a copy, or a bag that was empty', async () => {
        const tutorial = fixture([ORAN]);
        expect(await tutorial.bag.carryIn(tutorial.save, tutorial.runBag, 'untracked', async () => true)).toBe('untracked');
        expect(tutorial.home()).toEqual([]);
        expect(tutorial.bag.outstanding()).toEqual([]);

        const copy = fixture([ORAN]);
        expect(await copy.bag.carryIn(copy.save, copy.runBag, 'copy', async () => true)).toBe('nothing');
        expect(copy.home()).toEqual([ORAN]);
        expect(copy.stacks()).toEqual([{ itemKey: 'oran_berry', count: 4 }]);

        const empty = fixture([]);
        const saveRun = vi.fn(async () => true);
        expect(await empty.bag.carryIn(empty.save, empty.runBag, 'save', saveRun)).toBe('nothing');
        expect(saveRun).not.toHaveBeenCalled();
    });
});
