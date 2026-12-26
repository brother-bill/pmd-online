import { SEEDED_REVIEW_STATES, SEEDED_TEAM_VERDICTS, type SeededBoardRow, type SeededPublicBoardRow } from '@singularity/pmd-contracts';
import { enInstant, enText } from '../../../../testing/en-pack';
import {
    SEEDED_REVIEW_KEYS,
    seededBoardLines,
    seededBoardOrder,
    seededBoardRunLine,
    seededBoardTeamLine,
    seededPublicBoardLines,
    seededPublicBoardOrder,
} from './seeded-board';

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
            seal: null,
        });
        // The caller's row says so in words, not by color alone.
        expect(lines[1]).toMatchObject({ rank: 2, name: 'Ash (you)', you: true, time: '25:00', end: enText('dungeon.seeded.end.gave_up') });
        expect(lines[2]).toMatchObject({ rank: 2, name: 'Player 9' });
    });

    it('says a weekly row\'s seal in words, with an icon beside them, and nothing where the server sent none (doc 87 §10.5)', () => {
        const seals = seededBoardLines(t, [row(1, 60, 1, { seal: 3 }), row(2, 9, 1, { seal: 0 }), row(3, 5, 1)]).map(line => line.seal);
        expect(seals.map(seal => seal?.text ?? null)).toEqual(['Seal III', 'No seal', null]);
        // Told apart without color twice over: other words, and another icon.
        expect(seals[0]!.icon).not.toBe(seals[1]!.icon);
        expect(seededPublicBoardLines(t, [publicRow(4, 99, 1, { seal: 5 })])[0].seal?.text).toBe('Seal V');
    });

    it('names the board\'s run and its day or week', () => {
        expect(seededBoardRunLine(t, 'daily', '2026-12-15')).toBe('Daily Descent, seed of 2026-12-15');
        expect(seededBoardRunLine(t, 'weekly', '2026-W51')).toBe('Weekly Trial, week 2026-W51');
    });
});

function publicRow(entryId: number, floor: number, timeMs: number, extra: Partial<SeededPublicBoardRow> = {}): SeededPublicBoardRow {
    return {
        rank: 1,
        entryId,
        you: false,
        alias: `Player ${entryId}`,
        aliasAvatar: 'pikachu',
        floor,
        outcome: 'fainted',
        timeMs,
        review: null,
        ...extra,
    };
}

describe('seeded-board: the public board (doc 87 §5.3, SR-7)', () => {
    it('ranks as the friends board does, keyed on the entry', () => {
        const rows = [publicRow(1, 20, 900_000), publicRow(2, 47, 2_400_000), publicRow(3, 47, 2_300_000)];
        expect(seededPublicBoardOrder(rows).map(r => r.entryId)).toEqual([3, 2, 1]);
    });

    it('says the review hold in words, and the caller\'s row with "(you)"', () => {
        const lines = seededPublicBoardLines(t, [
            publicRow(5, 47, 1_000, { review: 'pending' }),
            publicRow(6, 40, 1_000, { review: 'cleared', you: true, alias: 'Ash' }),
            publicRow(7, 30, 1_000),
        ]);
        expect(lines.map(l => [l.id, l.name, l.alias, l.review, l.reviewText])).toEqual([
            [5, 'Player 5', 'Player 5', 'pending', 'Pending review'],
            [6, 'Ash (you)', 'Ash', 'cleared', 'Reviewed'],
            [7, 'Player 7', 'Player 7', null, ''],
        ]);
        expect(lines[0]).toMatchObject({ floor: 'B47F', time: '0:01', end: enText('dungeon.seeded.end.fainted') });
    });

    it('has a line for every review state the contract names', () => {
        for (const state of SEEDED_REVIEW_STATES) expect(enText(SEEDED_REVIEW_KEYS[state])).not.toBe(SEEDED_REVIEW_KEYS[state]);
    });
});

describe('seeded-board: the player\'s own team on the public daily board (doc 87 §5.3.1, SR-8)', () => {
    it('says a held result is on the board, or no longer is', () => {
        expect(seededBoardTeamLine(t, 'held', true)).toBe(enText('dungeon.seeded.team.listed'));
        expect(seededBoardTeamLine(t, 'held', false)).toBe(enText('dungeon.seeded.team.unlisted'));
    });

    it('says why any other verdict keeps it off, each in its own words', () => {
        const others = SEEDED_TEAM_VERDICTS.filter(verdict => verdict !== 'held');
        const lines = others.map(verdict => seededBoardTeamLine(t, verdict, false));
        for (const line of lines) expect(line).toMatch(/^Not on the public board: /);
        expect(new Set(lines).size).toBe(others.length);
    });
});
