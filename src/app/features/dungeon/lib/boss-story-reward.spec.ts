import { describe, expect, it } from 'vitest';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    BOSS_REWARD_PAID_FLAG_PREFIX,
    bossRewardPaidFlag,
    bossStoryRewardMoney,
    bossStoryRewardOwed,
} from './boss-story-reward';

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

/**
 * Discord feedback via the owner, 2026-12-09: Bidoof's life savings were as
 * large as Mewtwo's. Every boss paid a flat 1,000; the sum follows the
 * boss's dungeon level now.
 */
describe('bossStoryRewardMoney', () => {
    const dlOf = (id: string) => dungeonLevel(getDungeonById(id)!.index);

    it('pays the curve at the bosses the feedback named, and the ones beyond', () => {
        expect({
            bidoof: bossStoryRewardMoney(dlOf('tiny-woods')),
            mewtwo: bossStoryRewardMoney(dlOf('western-cave')),
            lugia: bossStoryRewardMoney(dlOf('surrounded-sea')),
            mesprit: bossStoryRewardMoney(dlOf('quicksand-cave')),
            xerneas: bossStoryRewardMoney(dlOf('treeshroud-forest')),
            blacephalon: bossStoryRewardMoney(dlOf('dark-hill-summit')),
            terapagos: bossStoryRewardMoney(dlOf('crystal-cave-depths')),
        }).toEqual({ bidoof: 270, mewtwo: 580, lugia: 940, mesprit: 1810, xerneas: 3380, blacephalon: 4870, terapagos: 6310 });
    });

    it('never pays a boss less than an easier one, and keeps the first boss meaningful', () => {
        let last = 0;
        for (let dl = 1; dl <= 100; dl++) {
            const money = bossStoryRewardMoney(dl);
            expect(money).toBeGreaterThanOrEqual(last);
            expect(money % BALANCE.bossStoryRewardRoundTo).toBe(0);
            last = money;
        }
        // Bidoof's savings are several Tiny Woods clears, and well under Mewtwo's.
        expect(bossStoryRewardMoney(3)).toBeGreaterThanOrEqual(3 * 3 * BALANCE.clearMoneyPerDL);
        expect(bossStoryRewardMoney(7)).toBeGreaterThan(2 * bossStoryRewardMoney(3));
    });

    it('scales by a share, and holds a bad level to DL 1 and the sum to one step', () => {
        expect(bossStoryRewardMoney(100, 0.5)).toBe(3150);
        expect(bossStoryRewardMoney(0)).toBe(bossStoryRewardMoney(1));
        expect(bossStoryRewardMoney(Number.NaN)).toBe(bossStoryRewardMoney(1));
        expect(bossStoryRewardMoney(1, 0)).toBe(BALANCE.bossStoryRewardRoundTo);
    });
});
