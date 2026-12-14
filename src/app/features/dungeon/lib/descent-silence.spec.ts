import { DESCENT_SILENCE } from '../config/descent-silence.config';
import { STORY_DESCENTS } from '../../story/config/story-descents.config';
import { descentSilence, NO_DESCENT_SILENCE } from './descent-silence';

describe('descentSilence (doc 71 §8, the Chasm loses color, then music)', () => {
    const chasm = (floor: number) => descentSilence('silent-chasm', floor, true);

    it('plays B1F to B24F as ordinary floors', () => {
        for (let floor = 1; floor <= 24; floor++) expect(chasm(floor)).toEqual({ wash: 0, music: true });
    });

    it('washes from B25F, rising every floor to all gray on B39F', () => {
        expect(chasm(25)).toEqual({ wash: 0.3, music: true });
        expect(chasm(29).music).toBe(true);
        expect(chasm(39).wash).toBe(1);
        for (let floor = 26; floor <= 39; floor++) {
            expect(chasm(floor).wash).toBeGreaterThan(chasm(floor - 1).wash);
            expect(chasm(floor).wash).toBeLessThanOrEqual(1);
        }
        expect(chasm(32).wash).toBeCloseTo(0.3 + (0.7 * 7) / 14, 10);
    });

    it('drops the floor music from B30F (§8, not §12\'s B25F)', () => {
        expect(chasm(29).music).toBe(true);
        for (let floor = 30; floor <= 39; floor++) expect(chasm(floor).music).toBe(false);
    });

    it('leaves the Keeper\'s floor alone: B40F has its own scene and music', () => {
        expect(chasm(40)).toEqual(NO_DESCENT_SILENCE);
        expect(chasm(41)).toEqual(NO_DESCENT_SILENCE);
    });

    it('does nothing off the story descent: free play walks the Chasm in color, with its music', () => {
        for (const floor of [1, 25, 30, 35, 39, 40]) {
            expect(descentSilence('silent-chasm', floor, false)).toEqual(NO_DESCENT_SILENCE);
        }
    });

    it('does nothing on another dungeon, a descent or not', () => {
        for (const floor of [25, 30, 39]) {
            expect(descentSilence('apple-woods', floor, true)).toEqual(NO_DESCENT_SILENCE);
            expect(descentSilence('tiny-woods', floor, false)).toEqual(NO_DESCENT_SILENCE);
        }
        expect(descentSilence(undefined, 30, true)).toEqual(NO_DESCENT_SILENCE);
        expect(descentSilence('silent-chasm', Number.NaN, true)).toEqual(NO_DESCENT_SILENCE);
    });

    it('keys every row to a real story descent, its Keeper on the descent\'s last floor', () => {
        for (const row of DESCENT_SILENCE) {
            const descent = STORY_DESCENTS.find(d => d.dungeonId === row.dungeonId);
            expect(descent, row.dungeonId).toBeDefined();
            expect(row.keeperFloor).toBe(descent!.floors);
            expect(row.washFrom).toBeLessThan(row.musicOffFrom);
            expect(row.washFull).toBeLessThan(row.keeperFloor);
        }
    });
});
