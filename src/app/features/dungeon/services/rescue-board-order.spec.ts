import type { RescueJob } from '@singularity/pmd-contracts';
import { rescueOffersItem, rescueSosTimeLeft, sortRescueJobs } from './rescue-board-order';

const job = (id: number, patch: Partial<RescueJob> = {}): RescueJob => ({
    id, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 3, seed: '1', teamName: `T${id}`, leaderSpecies: 'Pikachu',
    status: 'open', createdAt: '2026-12-01T00:00:00.000Z', ...patch,
});

describe('the rescue tab order', () => {
    it('puts an offer first, then the shallower floor, then the soonest to expire', () => {
        const jobs = [
            job(1, { floor: 2, createdAt: '2026-12-01T10:00:00.000Z' }),
            job(2, { floor: 5, rewardItemId: 'oran_berry' }),
            job(3, { floor: 2, createdAt: '2026-12-01T01:00:00.000Z' }),
            job(4, { floor: 1 }),
            job(5, { floor: 1, rewardItemId: 'oran_berry' }),
        ];
        expect(sortRescueJobs(jobs).map(j => j.id)).toEqual([5, 2, 4, 3, 1]);
    });

    it('does not rank an item no rescue can carry as an offer', () => {
        expect(rescueOffersItem({ rewardItemId: 'no_such_item' })).toBe(false);
        expect(sortRescueJobs([job(1, { floor: 1 }), job(2, { floor: 5, rewardItemId: 'no_such_item' })]).map(j => j.id)).toEqual([1, 2]);
    });

    it('keeps the board order for a tie and for an unreadable post time', () => {
        expect(sortRescueJobs([job(1, { createdAt: 'never' }), job(2, { createdAt: 'never' })]).map(j => j.id)).toEqual([1, 2]);
    });

    it('counts down the 48 hours from the post time', () => {
        const posted = job(1, { createdAt: '2026-12-01T00:00:00.000Z' });
        expect(rescueSosTimeLeft(posted, Date.parse('2026-12-02T00:00:00.000Z'))).toBe('24h 0m');
        expect(rescueSosTimeLeft(posted, Date.parse('2026-12-04T00:00:00.000Z'))).toBe('0h 0m');
        expect(rescueSosTimeLeft(job(2, { createdAt: 'never' }), 0)).toBeNull();
    });
});
