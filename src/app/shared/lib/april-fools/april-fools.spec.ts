import { describe, expect, it } from 'vitest';
import { gameDayKey } from '@singularity/pmd-contracts';
import { logText } from '../../../../testing/log-text';
import { logLine, translateLine } from '../log-line/log-line';
import { APRIL_FOOLS_KEYS, aprilFoolsTranslate, isAprilFools } from './april-fools';

const REINFORCEMENT = logLine('dungeon.log.floor.reinforcement');
const read = (gameDay: string, line = REINFORCEMENT) =>
    translateLine(line, aprilFoolsTranslate((key, params) => logText(key, params), gameDay));

describe("April Fools' lines (doc 99)", () => {
    it('is April 1 and no other day, in any year', () => {
        expect(isAprilFools('2027-04-01')).toBe(true);
        expect(isAprilFools('2031-04-01')).toBe(true);
        for (const day of ['2027-03-31', '2027-04-02', '2027-01-04', '2027-04-10', '2027-04-11']) {
            expect(isAprilFools(day), day).toBe(false);
        }
    });

    it('follows the GAME day, which turns over at 02:00 in New York', () => {
        expect(isAprilFools(gameDayKey(new Date('2027-04-01T05:59:00Z')))).toBe(false);
        expect(isAprilFools(gameDayKey(new Date('2027-04-01T06:00:00Z')))).toBe(true);
        expect(isAprilFools(gameDayKey(new Date('2027-04-02T05:59:00Z')))).toBe(true);
        expect(isAprilFools(gameDayKey(new Date('2027-04-02T06:00:00Z')))).toBe(false);
    });

    it('rewords the reinforcement line for the day, misspelling and all', () => {
        expect(read('2027-03-31')).toBe('Something is stirring...');
        expect(read('2027-04-01')).toBe('your taking too long');
        expect(read('2027-04-02')).toBe('Something is stirring...');
    });

    it('leaves every other line and its parameters alone', () => {
        const line = logLine('dungeon.log.floor.resumed', { floor: 3 });
        expect(read('2027-04-01', line)).toBe(read('2027-03-31', line));
    });

    it('swaps only keys that have words, for keys that have words', () => {
        for (const [plain, joke] of APRIL_FOOLS_KEYS) {
            expect(logText(plain), plain).not.toBe(plain);
            expect(logText(joke), joke).not.toBe(joke);
        }
    });
});
