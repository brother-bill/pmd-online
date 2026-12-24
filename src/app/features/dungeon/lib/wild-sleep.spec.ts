import { BALANCE } from '../../../shared/config/balance.config';
import { WILD_SLEEP_GENERATOR, drawsWildSleep, floorWildSleepPercent, wildSleepPercent } from './wild-sleep';
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';

/** Who is asleep when the team arrives (doc 02 §5.2). */

const FLOOR_SEED = 0x2c05_809a;
const ids = Array.from({ length: 4000 }, (_, i) => `enemy-${i}`);

describe('wildSleepPercent', () => {
    it.each([[1, 12], [5, 12], [6, 10], [14, 10], [15, 8], [100, 8], [120, 8]])('at dungeon level %i is %i', (dl, percent) => {
        expect(wildSleepPercent(dl)).toBe(percent);
    });

    it('covers the trap bands\' last dungeon level, in rising order', () => {
        const maxDLs = BALANCE.wildSleepByDL.map(row => row.maxDL);
        expect(maxDLs).toEqual([...maxDLs].sort((a, b) => a - b));
        expect(maxDLs.at(-1)).toBe(BALANCE.floorHazardsByDL.at(-1)!.maxDL);
    });
});

describe('floorWildSleepPercent', () => {
    it('is off on every generator before its own, and the bands from it on', () => {
        for (const dl of [3, 9, 40]) {
            expect(floorWildSleepPercent(dl, WILD_SLEEP_GENERATOR - 1)).toBe(0);
            expect(floorWildSleepPercent(dl, WILD_SLEEP_GENERATOR)).toBe(wildSleepPercent(dl));
            expect(floorWildSleepPercent(dl, WILD_SLEEP_GENERATOR + 1)).toBe(wildSleepPercent(dl));
        }
    });

    it('reads this build\'s generator, which the seeded runs\' dates follow', () => {
        expect(floorWildSleepPercent(3)).toBe(floorWildSleepPercent(3, GENERATOR_VERSION));
    });
});

describe('drawsWildSleep', () => {
    const share = (percent: number, seed = FLOOR_SEED) =>
        (100 * ids.filter(id => drawsWildSleep(seed, id, percent)).length) / ids.length;

    it('comes up at its chance', () => {
        expect(share(0)).toBe(0);
        expect(share(8)).toBeGreaterThan(6.5);
        expect(share(8)).toBeLessThan(9.5);
        expect(share(100)).toBe(100);
    });

    it('is the body\'s own draw: a higher chance only adds sleepers', () => {
        for (const id of ids.filter(id => drawsWildSleep(FLOOR_SEED, id, 8))) {
            expect(drawsWildSleep(FLOOR_SEED, id, 12)).toBe(true);
        }
    });

    /**
     * What a seeded floor shows. A change here is a floor that moved: see
     * `generator-version.ts`'s list of what a bump covers.
     */
    it('pins the sleepers of fixed floors', () => {
        const asleep = (seed: number) => ids.slice(0, 40).filter(id => drawsWildSleep(seed, id, 12));
        expect(asleep(FLOOR_SEED)).toEqual(['enemy-19', 'enemy-21', 'enemy-34', 'enemy-37', 'enemy-38', 'enemy-39']);
        expect(asleep(7)).toEqual(['enemy-12', 'enemy-17', 'enemy-33']);
    });
});
