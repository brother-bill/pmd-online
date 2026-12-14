import type { SeededBoardRow } from '@singularity/pmd-contracts';
import { enInstant, enText } from '../../../../testing/en-pack';
import { seededBoardLines, seededBoardOrder, seededBoardRunLine } from './seeded-board';

/** The friends board in words (doc 87 §5.2, §7 Q7; SR-5), against the real en.json. */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);

function row(userId: number, floor: number, timeMs: number, extra: Partial<SeededBoardRow> = {}): SeededBoardRow {
    return { rank: 1, userId, you: false, alias: `Player ${userId}`, aliasAvatar: 'pikachu', floor, outcome: 'fainted', timeMs, ...extra };
}

describe('seeded-board (doc 87 §5.2, SR-5)', () => {
    it('ranks depth first, then the server\'s time', () => {
        const rows = [row(1, 20, 900_000), row(2, 47, 2_400_000), row(3, 47, 2_300_000), row(4, 3, 60_000)];
        expect(seededBoardOrder(rows).map(r => r.userId)).toEqual([3, 2, 1, 4]);
        // The input is not reordered in place.
        expect(rows.map(r => r.userId)).toEqual([1, 2, 3, 4]);
    });

    it('keeps the server\'s rank, ties included, and says each row in words', () => {
        const lines = seededBoardLines(t, [
            row(7, 99, (61 * 60 + 2) * 1000, { rank: 1, outcome: 'cleared' }),
            row(8, 40, 1_500_000, { rank: 2, you: true, alias: 'Ash', outcome: 'gave-up' }),
            row(9, 40, 1_500_000, { rank: 2 }),
        ]);
        expect(lines[0]).toEqual({
            id: 7,
            rank: 1,
            name: 'Player 7',
            you: false,
            floor: 'B99F',
            time: '1:01:02',
            end: enText('dungeon.seeded.end.cleared'),
        });
        // The caller's row says so in words, not by color alone.
        expect(lines[1]).toMatchObject({ rank: 2, name: 'Ash (you)', you: true, time: '25:00', end: enText('dungeon.seeded.end.gave_up') });
        expect(lines[2]).toMatchObject({ rank: 2, name: 'Player 9' });
    });

    it('names the board\'s run and its day or week', () => {
        expect(seededBoardRunLine(t, 'daily', '2026-12-15')).toBe('Daily Descent, seed of 2026-12-15');
        expect(seededBoardRunLine(t, 'weekly', '2026-W51')).toBe('Weekly Trial, week 2026-W51');
    });
});
