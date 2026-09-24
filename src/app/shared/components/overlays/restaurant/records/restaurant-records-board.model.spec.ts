import { describe, expect, it } from 'vitest';
import { BLUEPRINTS } from '../../../../config/restaurant/blueprints';
import { emptyRestaurantRecord } from '../../../../lib/economy/restaurant-records';
import { recordsBoardOf } from './restaurant-records-board.model';

describe('recordsBoardOf (doc 45 §16.5)', () => {
    it('is an empty board for a new save, with every layout listed as not cooked', () => {
        const board = recordsBoardOf(emptyRestaurantRecord());
        expect(board.empty).toBe(true);
        expect(board.bestRun).toBeNull();
        expect(board.layouts.map(row => row.blueprintId)).toEqual(BLUEPRINTS.map(b => b.id));
        expect(board.layouts.every(row => row.best === null)).toBe(true);
    });

    it('reports exactly what the record holds', () => {
        const record = {
            ...emptyRestaurantRecord(),
            xp: 12,
            best: { diner: { score: 480, stars: 2 } },
            bestRun: { days: 6, takings: 2100, at: '2026-09-23' },
            runsCompleted: 1,
            milestones: ['first_run', 'critic_pleased'],
        };
        const board = recordsBoardOf(record);
        expect(board.empty).toBe(false);
        expect(board.xp).toBe(12);
        expect(board.bestRun).toEqual({ days: 6, of: 10, takings: 2100 });
        expect(board.layouts.find(row => row.blueprintId === 'diner')?.best).toEqual({ score: 480, stars: 2 });
        expect(board.runsCompleted).toBe(1);
        expect(board.milestones).toEqual(['first_run', 'critic_pleased']);
    });
});
