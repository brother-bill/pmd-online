import type { RescueJob } from '@singularity/pmd-contracts';
import { rescueFromGuildmate, rescueOffersItem, rescueRewardClaimed, rescuersOnTheWay, rescueSosDeadline, rescueSosTimeLeft, sortRescueJobs } from './rescue-board-order';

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

    it('puts an SOS whose reward is still there before one a first rescue already paid out', () => {
        const jobs = [
            job(1, { floor: 1, rewardClaimed: true, rewardItemId: 'oran_berry' }),
            job(2, { floor: 5 }),
            job(3, { floor: 1, rewardClaimed: false }),
            job(4, { floor: 2, rewardClaimed: true }),
            job(5, { floor: 4, rewardItemId: 'oran_berry' }),
        ];
        // Available: the offer (5), then the shallower floor (3, then 2);
        // claimed after them, by floor alone: the offer went with the reward.
        expect(sortRescueJobs(jobs).map(j => j.id)).toEqual([5, 3, 2, 1, 4]);
        expect(rescueRewardClaimed({ rewardClaimed: true })).toBe(true);
        expect(rescueRewardClaimed({})).toBe(false);
        expect(rescueOffersItem({ rewardItemId: 'oran_berry', rewardClaimed: true })).toBe(false);
    });

    it("puts a guildmate's SOS first, and keeps the board order inside each group", () => {
        const jobs = [
            job(1, { floor: 1, rewardItemId: 'oran_berry', fromGuildmate: false }),
            job(2, { floor: 9, fromGuildmate: true }),
            job(3, { floor: 2 }),
            job(4, { floor: 1, rewardClaimed: true, fromGuildmate: true }),
            job(5, { floor: 4, fromGuildmate: true }),
        ];
        expect(sortRescueJobs(jobs).map(j => j.id)).toEqual([5, 2, 4, 1, 3]);
    });

    it('reads a missing guildmate mark as no, so an older server changes nothing', () => {
        const jobs = [job(1, { floor: 3 }), job(2, { floor: 1 }), job(3, { floor: 2 })];
        expect(sortRescueJobs(jobs)).toEqual(sortRescueJobs(jobs.map(j => ({ ...j, fromGuildmate: false }))).map(({ fromGuildmate: _, ...j }) => j));
        expect(rescueFromGuildmate({})).toBe(false);
        expect(rescueFromGuildmate({ fromGuildmate: false })).toBe(false);
        expect(rescueFromGuildmate({ fromGuildmate: true })).toBe(true);
    });

    it("reads the time left from the server's closesAt when it sends one", () => {
        const posted = job(1, { createdAt: '2026-12-01T00:00:00.000Z', closesAt: '2026-12-01T06:00:00.000Z' });
        expect(rescueSosTimeLeft(posted, Date.parse('2026-12-01T01:00:00.000Z'))).toBe('5h 0m');
        expect(rescueSosDeadline(posted)).toBe(Date.parse('2026-12-01T06:00:00.000Z'));
        // Null, absent or unreadable: the post time's 48 hours, as before.
        for (const closesAt of [null, undefined, 'never']) {
            expect(rescueSosTimeLeft(job(2, { closesAt }), Date.parse('2026-12-02T00:00:00.000Z'))).toBe('24h 0m');
        }
        // The soonest to close sorts first among equals.
        expect(sortRescueJobs([job(1), job(2, { closesAt: '2026-12-01T03:00:00.000Z' })]).map(j => j.id)).toEqual([2, 1]);
    });

    it('counts down the 48 hours from the post time', () => {
        const posted = job(1, { createdAt: '2026-12-01T00:00:00.000Z' });
        expect(rescueSosTimeLeft(posted, Date.parse('2026-12-02T00:00:00.000Z'))).toBe('24h 0m');
        expect(rescueSosTimeLeft(posted, Date.parse('2026-12-04T00:00:00.000Z'))).toBe('0h 0m');
        expect(rescueSosTimeLeft(job(2, { createdAt: 'never' }), 0)).toBeNull();
    });
});

describe('rescuersOnTheWay', () => {
    it('reads the count of other rescuers on the way, and none when the server sends nothing', () => {
        expect(rescuersOnTheWay({})).toBe(0);
        expect(rescuersOnTheWay({ rescuersOnTheWay: 0 })).toBe(0);
        expect(rescuersOnTheWay({ rescuersOnTheWay: 1 })).toBe(1);
        expect(rescuersOnTheWay({ rescuersOnTheWay: 3 })).toBe(3);
    });

    it('reads a count no server should send as none', () => {
        expect(rescuersOnTheWay({ rescuersOnTheWay: -2 })).toBe(0);
        expect(rescuersOnTheWay({ rescuersOnTheWay: 1.5 })).toBe(0);
        expect(rescuersOnTheWay({ rescuersOnTheWay: Number.NaN })).toBe(0);
    });

    it('never changes the board order', () => {
        const jobs = [job(1, { floor: 1, rescuersOnTheWay: 5 }), job(2, { floor: 2 }), job(3, { floor: 3, rescuersOnTheWay: 1 })];
        expect(sortRescueJobs(jobs).map(j => j.id)).toEqual([1, 2, 3]);
    });
});
