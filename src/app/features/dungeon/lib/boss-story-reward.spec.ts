import { describe, expect, it } from 'vitest';
import { BOSS_REWARD_PAID_FLAG_PREFIX, bossRewardPaidFlag, bossStoryRewardOwed } from './boss-story-reward';

/**
 * Owner 2026-12-06 (Explorers of Sky): a boss's story reward pays on the
 * save's first clear only, and a save that cleared the dungeon before the
 * rule counts as paid.
 */

function save(cleared: string[], flags: string[] = []) {
    return {
        isCleared: (id: string) => cleared.includes(id),
        getStoryFlag: (flag: string) => Promise.resolve(flags.includes(flag)),
    };
}

describe('bossStoryRewardOwed', () => {
    it('is owed on a dungeon the save has never cleared or been paid for', async () => {
        expect(await bossStoryRewardOwed('tiny-woods', save([]))).toBe(true);
    });

    it('is not owed once the paid flag is recorded', async () => {
        expect(await bossStoryRewardOwed('tiny-woods', save([], [bossRewardPaidFlag('tiny-woods')]))).toBe(false);
    });

    it('treats a dungeon cleared before the rule as paid (the migration), with no flag', async () => {
        expect(await bossStoryRewardOwed('tiny-woods', save(['tiny-woods']))).toBe(false);
    });

    it('reads each dungeon on its own', async () => {
        const s = save(['tiny-woods'], [bossRewardPaidFlag('mt-thunder')]);
        expect(await bossStoryRewardOwed('frosty-forest', s)).toBe(true);
        expect(await bossStoryRewardOwed('mt-thunder', s)).toBe(false);
    });

    it('names its flag under its own prefix, apart from the raid claims', () => {
        expect(bossRewardPaidFlag('tiny-woods')).toBe(`${BOSS_REWARD_PAID_FLAG_PREFIX}tiny-woods`);
        expect(BOSS_REWARD_PAID_FLAG_PREFIX.startsWith('raid.')).toBe(false);
    });
});
