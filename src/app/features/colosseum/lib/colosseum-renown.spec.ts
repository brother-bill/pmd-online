import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_ARMY_RUN_KEY } from './colosseum-army-receipt';
import {
    COLOSSEUM_RENOWN_KEY,
    EMPTY_RENOWN,
    RENOWN_FLAG_COLORS,
    RENOWN_FLAG_TINTS,
    RENOWN_LOOKS,
    chooseRenown,
    nextRenownLook,
    openRenownLooks,
    readRenown,
    renownGain,
    renownLookOpened,
    renownMilestones,
    renownStep,
    writeRenown,
    type RenownRecord,
} from './colosseum-renown';

/** Renown's rules (doc 64 §17), pure: the record, the gain, the looks and the two choices. */

const read = (value: unknown) => readRenown({ [COLOSSEUM_RENOWN_KEY]: value });
const at = (points: number): RenownRecord => ({ ...EMPTY_RENOWN, points });

describe('the record', () => {
    it('is a key of its own, and the run keeps its own', () => {
        expect(COLOSSEUM_RENOWN_KEY).toBe('colosseum.renown.v1');
        expect(COLOSSEUM_ARMY_RUN_KEY).toBe('colosseum.run.v3');
    });

    it('is 0 points when the save has none', () => {
        expect(readRenown(undefined)).toEqual({ points: 0, flags: 'painted', fans: false });
        expect(readRenown({ 'colosseum.day.v1': '{}' })).toEqual(EMPTY_RENOWN);
    });

    it('reads back what it writes', () => {
        for (const flags of RENOWN_FLAG_COLORS) {
            const record: RenownRecord = { points: 120, flags, fans: true };
            expect(read(writeRenown(record))).toEqual(record);
        }
    });

    it.each([
        ['not JSON', 'not json'],
        ['a bare number', 37],
        ['null', null],
        ['a list', '[]'],
        ['negative points', '{"points":-1,"flags":"painted","fans":false}'],
        ['part of a point', '{"points":1.5,"flags":"painted","fans":false}'],
        ['points in words', '{"points":"37","flags":"painted","fans":false}'],
        ['no points', '{"flags":"painted","fans":false}'],
        ['an unknown color', '{"points":37,"flags":"plaid","fans":false}'],
        ['no word on the fans', '{"points":37,"flags":"painted"}'],
    ])('is unreadable, not empty: %s', (_, value) => {
        expect(read(value)).toBeNull();
    });
});

describe('what a bout earns', () => {
    it('is its own number for a win, 25 for a perfect run', () => {
        const gains = Array.from({ length: BALANCE.colosseum.bouts }, (_, bout) => renownGain({ bout, outcome: 'win' }));
        expect(gains).toEqual([1, 2, 3, 4, 5, 10]);
        expect(gains.reduce((a, b) => a + b)).toBe(25);
    });

    it('is nothing for a loss or a draw, the Final included', () => {
        for (let bout = 0; bout < BALANCE.colosseum.bouts; bout++) {
            expect(renownGain({ bout, outcome: 'lose' })).toBe(0);
            expect(renownGain({ bout, outcome: 'draw' })).toBe(0);
        }
    });
});

describe('the looks', () => {
    it('open in order at their numbers', () => {
        expect(RENOWN_LOOKS.map(renownStep)).toEqual([10, 40, 100, 250]);
        expect(openRenownLooks(9)).toEqual([]);
        expect(openRenownLooks(10)).toEqual(['flags']);
        expect(openRenownLooks(99)).toEqual(['flags', 'medal']);
        expect(openRenownLooks(250)).toEqual([...RENOWN_LOOKS]);
        expect([0, 10, 40, 100, 250].map(nextRenownLook)).toEqual(['flags', 'medal', 'fans', 'laurel', null]);
    });

    it('say which one a gain just opened', () => {
        expect(renownLookOpened(8, 9)).toBeNull();
        expect(renownLookOpened(9, 10)).toBe('flags');
        expect(renownLookOpened(10, 20)).toBeNull();
        expect(renownLookOpened(38, 43)).toBe('medal');
        expect(renownLookOpened(245, 255)).toBe('laurel');
    });

    it('owe the two worn pieces from their numbers on', () => {
        expect(renownMilestones(39)).toEqual([]);
        expect(renownMilestones(40)).toEqual(['colosseum-medal']);
        expect(renownMilestones(249)).toEqual(['colosseum-medal']);
        expect(renownMilestones(250)).toEqual(['colosseum-medal', 'colosseum-laurel']);
    });
});

describe('the arena choices', () => {
    it('tint every flag color but the painted one, each its own', () => {
        expect(RENOWN_FLAG_TINTS.painted).toBeUndefined();
        const tints = RENOWN_FLAG_COLORS.filter(id => id !== 'painted').map(id => RENOWN_FLAG_TINTS[id]);
        expect(tints).toHaveLength(4);
        expect(new Set(tints).size).toBe(4);
        expect(tints).not.toContain(undefined);
    });

    it('are refused while their look is closed, and keep the points and each other once open', () => {
        expect(chooseRenown(at(9), { flags: 'gold' })).toBeNull();
        expect(chooseRenown(at(10), { flags: 'gold' })).toEqual({ points: 10, flags: 'gold', fans: false });
        expect(chooseRenown(at(99), { fans: true })).toBeNull();
        const seated = chooseRenown({ points: 100, flags: 'teal', fans: false }, { fans: true })!;
        expect(seated).toEqual({ points: 100, flags: 'teal', fans: true });
        expect(chooseRenown(seated, { fans: false })).toEqual({ points: 100, flags: 'teal', fans: false });
    });
});
