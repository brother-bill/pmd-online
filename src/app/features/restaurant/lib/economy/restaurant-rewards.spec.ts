import { MILESTONES } from '../../config/restaurant-quests.config';
import type { KitchenState } from '../kitchen/kitchen-machine';
import type { DayResult } from '../kitchen/kitchen-run';
import { emptyRestaurantRecord, endRun, payRunDay, restaurantRecordOf, settleDay } from './restaurant-records';
import type { PmdRestaurantRecord } from './restaurant-records';
import {
    addCafeCosmetic,
    awardMilestones,
    cafeStyle,
    milestoneFactsOf,
    wearCafeCosmetic,
} from './restaurant-rewards';

const DAY = '2026-09-23';
const reload = (record: PmdRestaurantRecord) => restaurantRecordOf(JSON.parse(JSON.stringify(record)));

const row = (day: number, stars: number): DayResult => ({
    day,
    takings: 500,
    served: 10,
    lost: 0,
    limit: 4,
    stars,
    mods: [],
});

/** A run's state at a day's close: `ledger` already holds that day (the machine's settle). */
const runState = (day: number, status: 'on' | 'lost' | 'complete', stars: number[], remix = false) =>
    ({
        phase: 'ended',
        score: { stars: stars[stars.length - 1] ?? 0, tally: { critic: 0 } },
        run: { id: 'rnA', day, status, remix, ledger: stars.map((s, i) => row(i + 1, s)) },
    }) as unknown as KitchenState;

/** Settle and pay each day of a run, then end it — the records service's order, pure; `pay` is all of it. */
function playRun(record: PmdRestaurantRecord, days: number, status: 'lost' | 'complete') {
    let pay = 0;
    for (let day = 1; day <= days; day++) {
        const settled = settleDay(record, { key: `rnA:${day}`, blueprintId: 'diner', takings: 500, stars: 2, chefs: 1 }, DAY);
        const today = settled.fresh ? payRunDay(settled.record, 'rnA', day, settled.share, DAY) : { record: settled.record, pay: 0 };
        record = today.record;
        pay += today.pay;
    }
    const end = endRun(record, { runId: 'rnA', daysPlayed: days, completed: status === 'complete', takings: days * 500 }, new Date());
    return { ...end, pay: pay + end.pay };
}

describe('restaurant rewards (doc 45 §16.4)', () => {
    it('pays a lost day-3 run exactly once across a reload', () => {
        const first = playRun(emptyRestaurantRecord(), 3, 'lost');
        expect(first.pay).toBeGreaterThan(0);
        const again = endRun(reload(first.record), { runId: 'rnA', daysPlayed: 3, completed: false, takings: 1500 }, new Date());
        expect(again.pay).toBe(0);
        // Re-settling the same days after the reload pays nothing new either.
        const replay = playRun(reload(first.record), 3, 'lost');
        expect(replay.pay).toBe(0);
    });

    it('pays a completed run exactly once across a reload, and counts it', () => {
        const first = playRun(emptyRestaurantRecord(), 10, 'complete');
        expect(first.pay).toBeGreaterThan(0);
        expect(first.record.runsCompleted).toBe(1);
        const again = playRun(reload(first.record), 10, 'complete');
        expect(again.pay).toBe(0);
        expect(again.record.runsCompleted).toBe(1);
    });

    it('earns milestones once, in table order', () => {
        const done = milestoneFactsOf(runState(10, 'complete', [3, 3, 3, 1, 1, 1, 1, 1, 1, 2], true));
        const first = awardMilestones(emptyRestaurantRecord(), done);
        expect(first.earned.map(m => m.id)).toEqual([
            'first_run',
            'survive_5',
            'three_star_x3',
            'complete',
            'complete_remix',
        ]);
        expect(awardMilestones(reload(first.record), done).earned).toEqual([]);
        expect(first.earned.flatMap(m => [...m.accessories])).toEqual(['chef-toque', 'bow-tie', 'party-hat', 'golden-toque', 'top-hat']);
    });

    it('does not count the lost day as survived', () => {
        const lost5 = milestoneFactsOf(runState(5, 'lost', [2, 2, 2, 2, 0]));
        expect(lost5.survived).toBe(4);
        expect(awardMilestones(emptyRestaurantRecord(), lost5).earned.map(m => m.id)).toEqual(['first_run']);
    });

    it('awards ten runs from the record, whatever the day', () => {
        const record = { ...emptyRestaurantRecord(), runsCompleted: 10, milestones: MILESTONES.map(m => m.id).filter(id => id !== 'runs_10') };
        const facts = milestoneFactsOf(runState(1, 'on', [1]));
        expect(awardMilestones(record, facts).earned.map(m => m.id)).toEqual(['runs_10']);
    });

    it('dresses a new café in the defaults, and wears only what is owned', () => {
        const empty = emptyRestaurantRecord();
        const style = cafeStyle(empty);
        expect([style.awning.id, style.cloth.id, style.sign.id]).toEqual(['awning_cream_red', 'cloth_none', 'sign_painted']);
        expect(wearCafeCosmetic(empty, 'awning_mint')).toBe('not-owned');
        const bought = addCafeCosmetic(empty, 'awning_mint') as PmdRestaurantRecord;
        expect(cafeStyle(reload(bought)).awning.id).toBe('awning_mint');
        expect(addCafeCosmetic(bought, 'awning_mint')).toBe('owned');
        const back = wearCafeCosmetic(bought, 'awning_cream_red') as PmdRestaurantRecord;
        expect(cafeStyle(back).awning.id).toBe('awning_cream_red');
        // A forged choice of something not owned reads as the default.
        expect(cafeStyle({ ...empty, cosmetics: { owned: [], sign: 'sign_chalk' } }).sign.id).toBe('sign_painted');
    });

    it('reads malformed reward fields clean', () => {
        const record = restaurantRecordOf({
            v: 1,
            quests: { dayKey: DAY, progress: { a: 'x', b: 3 }, claimed: [1, 'b'] },
            milestones: 'nope',
            cosmetics: { owned: [null, 'awning_navy'], awning: 7 },
        });
        expect(record.quests).toEqual({ dayKey: DAY, progress: { b: 3 }, claimed: ['b'] });
        expect(record.milestones).toEqual([]);
        expect(record.cosmetics).toEqual({ owned: ['awning_navy'] });
        expect(restaurantRecordOf({ v: 1, quests: 'x' }).quests).toBeUndefined();
    });
});
