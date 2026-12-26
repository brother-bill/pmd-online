import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { finishedRunStage, type RunStageHandle as Setup } from '../../../../testing/finished-run-stage';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { PAGE_DIED } from '../../../../testing/stop-at-write';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A finished run's bag comes home once, and whole, whatever write of its
 * return the page dies before.
 *
 * The scene's real `RETURN_TO_HUB` settlement and its real entry build up to
 * the carry (`initTurnSystem`), and the town's real way in
 * (`DistrictScene.finishBagReturnsAtEntry`), over the real save service.
 */
const setup = (tight = false) => finishedRunStage({ tight });

/** What the run carried in, and what it found on its last floor, after it was last saved. */
const CARRIED = { oran_berry: 3, apple_red: 2 };
const FOUND = { joy_ribbon: 1 };

async function playOut(s: Setup, end: 'escape' | 'defeat') {
    for (const [itemId, qty] of Object.entries(CARRIED)) await s.save().addToBag(itemId, qty);
    const dungeon = await s.enter();
    expect((await s.parked())?.inventory).toEqual(expect.arrayContaining([expect.objectContaining({ itemKey: 'oran_berry' })]));
    s.fillHome();
    for (const [itemId, qty] of Object.entries(FOUND)) dungeon.store.addInventoryStack(itemId, qty);
    dungeon.store.setEndReason(end);
    return dungeon;
}

/** Back after the page died: into town, and into the run again if town still has it. */
async function comeBack(s: Setup) {
    s.reload();
    await s.arriveInTown();
    const run = await s.parked();
    if (!run) return;
    const again = await s.enter(run);
    again.store.setEndReason('escape');
    await again.settle();
}

/** Fell the page before each write of the settlement in turn, until one lands them all. */
async function atEveryWrite(
    make: () => Setup,
    end: 'escape' | 'defeat',
    check: (s: Setup, at: string, stopped: boolean) => void | Promise<void>,
): Promise<number> {
    for (let write = 1; ; write++) {
        const s = make();
        const dungeon = await playOut(s, end);
        s.page.dieAt(write);
        await dungeon.settle().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
        const stopped = s.page.died();
        await comeBack(s);
        await check(s, `stopped at write ${write}`, stopped);
        if (!stopped) return write;
    }
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each([false, true])('a finished run\'s bag comes home once (bag limits %s)', limitsOn => {
    useBagLimits(limitsOn);

    /** Nothing of the return is left on the save. */
    const settled = async (s: Setup, at: string, stopped = s.page.died()) => {
        expect(await s.parked(), at).toBeNull();
        expect(s.receipts(), at).toEqual([]);
        // Two marks outlive a stop right after the row's delete, and speak for nothing
        const marks = s.flags().filter(flag => flag.startsWith('parked.'));
        expect(marks.length === 0 || (marks.length === 2 && stopped), `${at}: ${marks.join()}`).toBe(true);
        expect(s.reports, at).toEqual([]);
    };

    it('walked out of: every copy once, whatever write the page died before', async () => {
        const writes = await atEveryWrite(() => setup(), 'escape', async (s, at, stopped) => {
            expect(s.total('oran_berry'), at).toBe(3);
            expect(s.total('apple_red'), at).toBe(2);
            if (!stopped) expect(s.total('joy_ribbon'), at).toBe(1);
            await settled(s, at);
        });
        expect(writes).toBeGreaterThan(5);
    });

    it('with room for some of it: the bag, storage and what is owed add up', async () => {
        await atEveryWrite(() => setup(true), 'escape', async (s, at, stopped) => {
            if (!stopped) expect(s.owed()).toEqual(['joy_ribbon']);
            expect(s.total('oran_berry'), at).toBe(3);
            expect(s.total('apple_red'), at).toBe(2);
            await settled(s, at);
        });
    });

    it('after a collapse: what the collapse left is banked once, or the run goes on', async () => {
        const whole = setup();
        await (await playOut(whole, 'defeat')).settle();
        const left = whole.total('oran_berry');
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThan(3);

        let banked = 0;
        await atEveryWrite(() => setup(), 'defeat', async (s, at) => {
            // Stopped before the run was marked as over, it is resumed whole and walked out of
            const total = s.total('oran_berry');
            expect([3, left], at).toContain(total);
            if (total === left) {
                banked++;
                expect(s.inBag('oran_berry'), at).toBe(0);
            } else expect(banked, `${at}: never whole again once it was marked`).toBe(0);
            await settled(s, at);
        });
        expect(banked).toBeGreaterThan(2);
    });

    it('stopped, and stopped again at any write of the finish', async () => {
        for (let first = 1, more = true; more; first++) {
            for (let second = 1; ; second++) {
                const s = setup(true);
                const dungeon = await playOut(s, 'escape');
                s.page.dieAt(first);
                await dungeon.settle().catch(() => undefined);
                more = s.page.died();
                s.reload();
                s.page.dieAt(second);
                await s.arriveInTown();
                const stopped = s.page.died();
                s.reports.length = 0;
                await comeBack(s);
                const at = `stopped at write ${first}, then ${second}`;
                expect([s.total('oran_berry'), s.total('apple_red')], at).toEqual([3, 2]);
                await settled(s, at, more || stopped);
                if (!stopped) break;
            }
        }
    });

    it('a run already over is not entered again, even when nothing in town finished it', async () => {
        let refused = 0;
        for (let write = 1; ; write++) {
            const s = setup();
            const dungeon = await playOut(s, 'escape');
            const before = (await s.parked())!;
            s.page.dieAt(write);
            await dungeon.settle().catch(() => undefined);
            const stopped = s.page.died();
            s.reload();
            const row = await s.parked();
            if (row && row.updatedAt !== before.updatedAt) {
                expect(await s.guard(row), `write ${write}`).toBe('refused');
                expect([s.total('oran_berry'), s.total('apple_red'), s.total('joy_ribbon')], `write ${write}`).toEqual([3, 2, 1]);
                await settled(s, `write ${write}`);
                refused++;
            }
            if (!stopped) break;
        }
        expect(refused).toBeGreaterThan(2);
    });

    it('no run is entered over a bag that cannot be brought home yet', async () => {
        const s = setup();
        const dungeon = await playOut(s, 'escape');
        // The mark and the row are down, the first copies are not
        s.page.dieAt(3);
        await dungeon.settle().catch(() => undefined);
        s.reload();
        expect(await s.parked()).not.toBeNull();
        const failed = new Error('write refused');
        vi.spyOn(s.save(), 'finishBagReturns').mockRejectedValueOnce(failed);
        expect(await s.guard(null)).toBe('refused');
        expect(s.reports).toEqual([failed]);
        s.reports.length = 0;

        // The next try finishes it, and a fresh run goes in with the bag
        const next = await s.enter();
        expect(Object.fromEntries(next.store.inventory().map(stack => [stack.itemKey, stack.count]))).toEqual({ ...CARRIED, ...FOUND });
        expect(s.total('oran_berry')).toBe(0);
    });

    it.each(['bag', 'storage'] as const)('a parked run ended from town (to the %s) is finished too, not resumed', async to => {
        for (let write = 1; ; write++) {
            const s = setup();
            await s.save().addToBag('oran_berry', 3);
            await s.enter();
            const row = (await s.parked())!;
            s.page.dieAt(write);
            await s.save().returnParkedItems(row, to).catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            await comeBack(s);
            expect(s.total('oran_berry'), `write ${write}`).toBe(3);
            expect(await s.parked(), `write ${write}`).toBeNull();
            expect(s.receipts(), `write ${write}`).toEqual([]);
            if (!stopped) return;
        }
    });

    it('marks a stop left behind go with the next run there', async () => {
        for (let write = 1, left = 0; left === 0; write++) {
            const s = setup();
            const dungeon = await playOut(s, 'escape');
            s.page.dieAt(write);
            await dungeon.settle().catch(() => undefined);
            expect(s.page.died()).toBe(true);
            left = (await s.parked()) === null ? 1 : 0;
            if (left === 0) continue;
            s.reload();
            expect(s.flags().filter(flag => flag.startsWith('parked.'))).toHaveLength(2);
            await (await playOut(s, 'escape')).settle();
            expect(s.flags().filter(flag => flag.startsWith('parked.'))).toEqual([]);
            expect(s.total('oran_berry')).toBe(6);
        }
    });

    it('a second run on the seed is a bag of its own', async () => {
        const s = setup();
        await (await playOut(s, 'escape')).settle();
        await (await playOut(s, 'escape')).settle();
        expect([s.total('oran_berry'), s.total('apple_red'), s.total('joy_ribbon')]).toEqual([6, 4, 2]);
        await settled(s, 'twice');
    });
});
