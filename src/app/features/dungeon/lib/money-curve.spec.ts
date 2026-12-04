import { describe, expect, it } from 'vitest';
import { BOARD_REWARD_TUNING, generateDailyBoard } from '@singularity/pmd-contracts';
import { BALANCE, getFloorItemDensity } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../shared/config/dungeon-registry';
import { clearMoney } from '../scenes/expedition-settlement';
import { moneyPileCenter } from './money-curve';

/**
 * Poké rewards scale with the dungeon level, so the first dungeons are not
 * the best farm (owner 2026-12-04, player feedback "money reward scaling
 * with dungeon level, to prevent spamming Tiny Woods"). The reference is the
 * PMD games' per-dungeon "Base Money" tier: 1 in Tiny Woods, 3 in Mt. Steel,
 * 7–8 by Magma Cavern and Sky Tower, 7–12 post-game, climbing inside the
 * long dungeons. `BALANCE.moneyPilePerDL` says more.
 */
describe('money curve (moneyPileCenter, clearMoney)', () => {
    it('a pile is proportional to the dungeon level, with no flat base', () => {
        expect(moneyPileCenter(3)).toBe(18);
        expect(moneyPileCenter(12)).toBe(72);
        expect(moneyPileCenter(100)).toBe(600);
        // Proportional: ten times the level is ten times the pile.
        expect(moneyPileCenter(50) / moneyPileCenter(5)).toBeCloseTo(10, 10);
    });

    it('a deep floor pays a little more than the first, and a short dungeon stays flat', () => {
        expect(moneyPileCenter(100, 98) / moneyPileCenter(100, 1)).toBeCloseTo(1 + 97 * BALANCE.moneyPileDepthBonus, 10);
        expect(moneyPileCenter(100, 98) / moneyPileCenter(100, 1)).toBeLessThan(1.5);
        // Tiny Woods' last regular floor is within 1% of its first.
        expect(moneyPileCenter(3, 3) / moneyPileCenter(3, 1)).toBeLessThan(1.01);
    });

    it('holds the dungeon level and the floor to at least 1', () => {
        expect(moneyPileCenter(0)).toBe(moneyPileCenter(1));
        expect(moneyPileCenter(5, 0)).toBe(moneyPileCenter(5, 1));
        expect(moneyPileCenter(5, Number.NaN)).toBe(moneyPileCenter(5, 1));
    });

    it('a clear pays clearMoneyPerDL a level, with no flat base', () => {
        expect(clearMoney(3)).toBe(75);
        expect(clearMoney(12)).toBe(300);
        expect(clearMoney(100)).toBe(2_500);
    });

    /**
     * What a run is worth a floor, boss floor included: the expected piles
     * (about density + 1 item tiles a floor, a `moneyPileChance` share of
     * them money) plus the clear. A model, not a simulation, and the same
     * model for every dungeon, which is all a comparison needs.
     */
    function moneyPerFloor(index: number): number {
        const def = DUNGEON_REGISTRY[index - 1];
        const dl = dungeonLevel(def.index);
        const piles = (getFloorItemDensity(dl) + 1) * BALANCE.moneyPileChance;
        let total = clearMoney(dl);
        for (let floor = 1; floor <= def.floors; floor++) total += piles * moneyPileCenter(dl, floor);
        return total / (def.floors + 1);
    }

    it('Tiny Woods is the worst place in the registry to farm Poké', () => {
        const tinyWoods = moneyPerFloor(1);
        for (let index = 2; index <= DUNGEON_REGISTRY.length; index++) {
            expect(moneyPerFloor(index), DUNGEON_REGISTRY[index - 1].id).toBeGreaterThan(tinyWoods);
        }
    });

    it('pays about the PMD spread: Tiny Woods a third of Act 1’s last dungeon, a sixth of Sky Tower’s place', () => {
        // PMD: Tiny Woods 1, Mt. Steel 3, Sky Tower 8. Here the tenth dungeon
        // closes Act 1 and the twentieth sits where Sky Tower does (25F).
        expect(moneyPerFloor(1) / moneyPerFloor(10)).toBeLessThan(0.35);
        expect(moneyPerFloor(1) / moneyPerFloor(20)).toBeLessThan(0.2);
    });

    it('every ten dungeons pay more a floor than the ten before them', () => {
        const mean = (from: number, to: number) => {
            let sum = 0;
            for (let i = from; i <= to; i++) sum += moneyPerFloor(i);
            return sum / (to - from + 1);
        };
        for (let from = 11; from + 9 <= DUNGEON_REGISTRY.length; from += 10) {
            expect(mean(from, from + 9), `dungeons ${from}–${from + 9}`).toBeGreaterThan(mean(from - 10, from - 1));
        }
    });
});

/**
 * Job rewards already follow the dungeon: a notice's star rating comes from
 * its dungeon's place in the chain (`board-gen.ts` `difficultyFor`), and its
 * base pay climbs 15× from 1★ to 5★. The board is shared with api-time,
 * which re-runs it to check a claim, and is a fixed set of notices a day, so
 * it cannot be farmed in Tiny Woods. This pins that it keeps scaling.
 */
describe('job rewards follow the dungeon (board-rewards.ts)', () => {
    it('a deeper dungeon’s notice pays more, the first ten pay the least', () => {
        const base = BOARD_REWARD_TUNING.base;
        const stars = [1, 2, 3, 4, 5] as const;
        for (let i = 1; i < stars.length; i++) {
            expect(base[stars[i]].money).toBeGreaterThan(base[stars[i - 1]].money);
        }
        expect(base[5].money / base[1].money).toBeGreaterThanOrEqual(10);

        const days = Array.from({ length: 60 }, (_, d) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10));
        const byStar = new Map<number, number[]>();
        for (const day of days) {
            for (const m of generateDailyBoard(day)) {
                byStar.set(m.difficulty, [...(byStar.get(m.difficulty) ?? []), m.reward.money]);
            }
        }
        const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
        for (let i = 1; i < stars.length; i++) {
            expect(mean(byStar.get(stars[i]) ?? [])).toBeGreaterThan(mean(byStar.get(stars[i - 1]) ?? []));
        }
    });
});
