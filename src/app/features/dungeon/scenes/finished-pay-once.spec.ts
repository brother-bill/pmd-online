import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DUNGEON, finishedRunStage, type RunStageHandle } from '../../../../testing/finished-run-stage';
import { PAGE_DIED } from '../../../../testing/stop-at-write';
import { BALANCE } from '../../../shared/config/balance.config';
import { dungeonLevel } from '../../../shared/config/dungeon-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { firstClearRp } from '../../../shared/lib/rank/rank-engine';
import { clearMoney } from './expedition-settlement';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A finished run pays its Poké, clear money and rank points once, and none of
 * them is lost, whatever write of its end the page dies before (#7911). A run
 * the page died in is played to the same end again when town still has it.
 */
const DL = dungeonLevel(DUNGEON.index);
const WALLET = 1000;
const FOUND = 120;
const STORY = 270;
const STOLEN = 400;
/** One point short of Bronze: the first clear crosses it, and its prizes are part of the pay. */
const BRONZE = RANK_TIERS[1];
const RP = BRONZE.rpNeeded - 1;

type Run = Awaited<ReturnType<RunStageHandle['enter']>>;
type End = (run: Run) => void | Promise<void>;

const clear: End = run => {
    run.store.earnRunMoney(FOUND);
    return run.winBoss(STORY);
};
const escape: End = run => {
    run.store.earnRunMoney(FOUND);
    run.store.setEndReason('escape');
};
const thief: End = run => {
    run.store.holdForPurchase({ itemKey: 'oran_berry', count: 1, price: STOLEN, from: { x: 1, y: 1 } });
    run.store.setEndReason('escape');
};
const collapse: End = run => {
    run.store.earnRunMoney(FOUND);
    run.store.setEndReason('defeat');
};

async function begin(end: End): Promise<{ s: RunStageHandle; run: Run }> {
    const s = finishedRunStage({ money: WALLET, rankPoints: RP });
    await s.save().addToBag('oran_berry', 4);
    const run = await s.enter();
    await end(run);
    return { s, run };
}

/** Back after the page died: into town, and into the run again if town still has it. */
async function comeBack(s: RunStageHandle, end: End): Promise<void> {
    s.reload();
    s.reports.length = 0;
    await s.arriveInTown();
    const parked = await s.parked();
    if (!parked) return;
    const again = await s.enter(parked);
    await end(again);
    await again.settle();
}

/** Fell the page before each write of the run's end in turn, until one lands them all. */
async function atEveryWrite(end: End, check: (s: RunStageHandle, at: string) => void | Promise<void>, again: End = end): Promise<number> {
    for (let write = 1; ; write++) {
        const { s, run } = await begin(end);
        s.page.dieAt(write);
        await run.settle().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
        const stopped = s.page.died();
        await comeBack(s, again);
        const at = stopped ? `stopped at write ${write}` : 'never stopped';
        await check(s, at);
        expect(await s.parked(), at).toBeNull();
        expect(s.reports, at).toEqual([]);
        if (!stopped) return write;
    }
}

const CLEARED = {
    money: WALLET + clearMoney(DL) + FOUND + STORY + BRONZE.rewardMoney,
    rankPoints: RP + firstClearRp(DL),
};
const paidForClear = (s: RunStageHandle, at: string) => {
    expect(s.purse(), at).toEqual(CLEARED);
    expect(s.cleared(), at).toEqual([DUNGEON.id]);
    expect(s.grants(), at).toEqual(expect.arrayContaining([`clear:${DUNGEON.id}`, ...BRONZE.rewardItems.map(({ itemId }) => `rank:2:${itemId}`)]));
};

describe('a finished run pays once, whatever write the page died before', () => {
    it('a first clear: its money, the boss\'s, the rank points, the rank they reach and the clear itself', async () => {
        expect(await atEveryWrite(clear, paidForClear)).toBeGreaterThan(8);
    });

    it('a first clear stopped, and stopped again at any write of the finish', async () => {
        for (let first = 1, more = true; more; first++) {
            for (let second = 1; ; second++) {
                const { s, run } = await begin(clear);
                s.page.dieAt(first);
                await run.settle().catch(() => undefined);
                more = s.page.died();
                s.reload();
                s.page.dieAt(second);
                await s.arriveInTown();
                const stopped = s.page.died();
                await comeBack(s, clear);
                paidForClear(s, `stopped at write ${first}, then ${second}`);
                if (!stopped) break;
            }
        }
    });

    it('a second clear pays its money again, and the first-clear rewards never', async () => {
        const { s, run } = await begin(clear);
        await run.settle();
        const again = await s.enter();
        await clear(again);
        await again.settle();
        expect(s.purse()).toEqual({ ...CLEARED, money: CLEARED.money + clearMoney(DL) + FOUND });
    });

    it('a walk-out: the Poké it found', async () => {
        await atEveryWrite(escape, (s, at) => expect(s.purse(), at).toEqual({ money: WALLET + FOUND, rankPoints: RP }));
    });

    it('a theft: the rank points it costs', async () => {
        const cost = Math.ceil((STOLEN / 100) * BALANCE.kecleonTheftRpPenaltyPer100);
        await atEveryWrite(thief, (s, at) => expect(s.purse(), at).toEqual({ money: WALLET, rankPoints: RP - cost }));
    });

    it('a collapse takes its share of the purse only once the run is over', async () => {
        const left = WALLET - Math.floor(WALLET * BALANCE.collapseMoneyLossPct);
        await atEveryWrite(collapse, (s, at) => expect(s.purse().money, at).toBe(left));
        // Stopped before the run was marked as over, it is walked out of whole
        const ends: number[] = [];
        await atEveryWrite(collapse, s => void ends.push(s.purse().money), escape);
        const over = ends.indexOf(left);
        expect(over).toBeGreaterThan(0);
        expect(ends.slice(0, over)).toEqual(ends.slice(0, over).map(() => WALLET + FOUND));
        expect(ends.slice(over)).toEqual(ends.slice(over).map(() => left));
    });

    it('leaves no mark of the payment on the save', async () => {
        for (const end of [clear, escape, thief, collapse]) {
            const { s, run } = await begin(end);
            await run.settle();
            expect(s.flags().filter(flag => flag.startsWith('parked.'))).toEqual([]);
        }
    });

    it('marks a stop left behind go with the next run there, and speak for nothing in it', async () => {
        for (let write = 1; ; write++) {
            const { s, run } = await begin(escape);
            s.page.dieAt(write);
            await run.settle().catch(() => undefined);
            expect(s.page.died()).toBe(true);
            if (await s.parked()) continue;
            s.reload();
            expect(s.flags().filter(flag => flag.startsWith('parked.money.'))).toHaveLength(1);
            const next = await s.enter();
            await escape(next);
            await next.settle();
            expect(s.flags().filter(flag => flag.startsWith('parked.'))).toEqual([]);
            expect(s.purse().money).toBe(WALLET + 2 * FOUND);
            return;
        }
    });
});
