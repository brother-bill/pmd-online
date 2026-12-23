import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { MOVE_RANK_MAX, MOVE_RANK_POINTS_CAP } from './move-ranks';
import { moveRankAria, moveRankDetail, moveRankGains, moveRankProgress, moveRankProgressFor } from './move-rank-progress';

/** A stand-in `t` that shows which key and params a line was built from. */
function t(key: string, params?: Record<string, string | number>): string {
    if (!params) return `<${key}>`;
    const args = Object.entries(params)
        .map(([name, value]) => `${name}=${value}`)
        .join(' ');
    return `<${key} ${args}>`;
}

/** An English `t` over the three keys a reader sees in the detail line, for whole-sentence checks. */
const EN: Record<string, string> = {
    'story.moveRank.excluded': "Doesn't rank",
    'story.moveRank.max': 'Max',
    'story.moveRank.detail.line': 'Rank {{rank}} ({{standing}}): {{bonuses}}',
    'story.moveRank.detail.points': '{{points}} / {{next}}',
    'story.moveRank.detail.joiner': ', ',
    'story.moveRank.detail.power': 'Power {{value}}',
    'story.moveRank.detail.power_bonus': 'Power {{value}} (+{{bonus}})',
    'story.moveRank.detail.power_percent': 'Power +{{percent}}%',
    'story.moveRank.detail.accuracy': 'Accuracy {{value}}',
    'story.moveRank.detail.accuracy_bonus': 'Accuracy {{value}} (+{{bonus}})',
    'story.moveRank.detail.pp': 'PP {{value}}',
    'story.moveRank.detail.pp_bonus': 'PP {{value}} (+{{bonus}})',
};
function en(key: string, params: Record<string, string | number> = {}): string {
    return (EN[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

describe('the exp bar\'s fill (doc 87 §7)', () => {
    it('fills the share of the way from this rank\'s threshold to the next', () => {
        // The doc's own example: 32 points is 17 of the 35 between rank 2
        // (15) and rank 3 (50).
        const progress = moveRankProgress(32);
        expect(progress).toEqual({ rank: 2, points: 32, floor: 15, next: 50, fill: 17 / 35 });
        expect(Math.round(progress.fill * 100)).toBe(49);
    });

    it('is empty on each threshold and nearly full one point short of the next', () => {
        const { thresholds } = BALANCE.moveRanks;
        for (let rank = 1; rank < MOVE_RANK_MAX; rank++) {
            const at = moveRankProgress(thresholds[rank - 1]);
            expect(at.rank).toBe(rank);
            expect(at.fill).toBe(0);
            const short = moveRankProgress(thresholds[rank] - 1);
            expect(short.rank).toBe(rank);
            expect(short.fill).toBeGreaterThan(0.9);
            expect(short.fill).toBeLessThan(1);
        }
    });

    it('is full at rank 5, with no next threshold', () => {
        expect(moveRankProgress(MOVE_RANK_POINTS_CAP)).toEqual({
            rank: 5,
            points: MOVE_RANK_POINTS_CAP,
            floor: MOVE_RANK_POINTS_CAP,
            next: null,
            fill: 1,
        });
    });

    it('reads junk as 0, a fraction rounded down, and past the cap as the cap', () => {
        expect(moveRankProgress(Number.NaN)).toMatchObject({ rank: 1, points: 0, fill: 0 });
        expect(moveRankProgress(-4)).toMatchObject({ rank: 1, points: 0, fill: 0 });
        expect(moveRankProgress(Number.POSITIVE_INFINITY)).toMatchObject({ rank: 1, points: 0 });
        expect(moveRankProgress(15.9)).toMatchObject({ rank: 2, points: 15, fill: 0 });
        expect(moveRankProgress(9_999)).toMatchObject({ rank: 5, points: MOVE_RANK_POINTS_CAP, fill: 1 });
    });

    it('stays between 0 and 1 for every point count', () => {
        for (let points = 0; points <= MOVE_RANK_POINTS_CAP; points++) {
            const { fill } = moveRankProgress(points);
            expect(fill).toBeGreaterThanOrEqual(0);
            expect(fill).toBeLessThanOrEqual(1);
        }
    });
});

describe('which rows show a rank', () => {
    it('a rankable move with points, and with none (rank 1, an empty bar)', () => {
        expect(moveRankProgressFor('Thunderbolt', 32)).toMatchObject({ rank: 2 });
        expect(moveRankProgressFor('tackle', 0)).toMatchObject({ rank: 1, fill: 0 });
    });

    it('no chip and no bar for a move that does not rank (doc 87 §3.5)', () => {
        expect(moveRankProgressFor('Growl', 40)).toBeNull();
        expect(moveRankProgressFor('Seismic Toss', 40)).toBeNull();
        expect(moveRankProgressFor('Fissure', 40)).toBeNull();
    });

    it('none where the list has no points (a guest\'s or an escort\'s moves)', () => {
        expect(moveRankProgressFor('Thunderbolt', undefined)).toBeNull();
    });
});

describe('the bar\'s numbers in words (the row\'s accessible name)', () => {
    it('"Rank 2 of 5, 32 of 50 points"', () => {
        expect(moveRankAria(moveRankProgress(32))).toEqual({
            key: 'story.moveRank.aria',
            params: { rank: 2, max: 5, points: 32, next: 50 },
        });
    });

    it('"Rank 5 of 5, Max" at the top', () => {
        expect(moveRankAria(moveRankProgress(MOVE_RANK_POINTS_CAP))).toEqual({
            key: 'story.moveRank.aria_max',
            params: { rank: 5, max: 5 },
        });
    });
});

describe('the detail line: each bonus in words (doc 87 §7)', () => {
    it('lists power, accuracy and PP with their bonuses at rank 5 (Stone Edge: 100 power, 80 accuracy, 7 PP in Explorers of Sky)', () => {
        expect(moveRankDetail('Stone Edge', MOVE_RANK_POINTS_CAP, en)).toBe(
            'Rank 5 (Max): Power 110 (+10), Accuracy 84 (+4), PP 9 (+2)',
        );
    });

    it('shows the points in text, and writes no bonus of 0 (Thunderbolt at 32 points)', () => {
        // Thunderbolt 90 at rank 2 is 92.25 → 92; its accuracy is 100, so a
        // rank never raises it and the line leaves it to the move's own.
        expect(moveRankDetail('Thunderbolt', 32, en)).toBe('Rank 2 (32 / 50): Power 92 (+2), PP 10');
    });

    it('says rank 1 plainly, with nothing raised', () => {
        expect(moveRankDetail('Tackle', 0, en)).toBe('Rank 1 (0 / 15): Power 40, PP 30');
    });

    it('gives a move with no base power of its own its percent instead (Present)', () => {
        expect(moveRankDetail('Present', MOVE_RANK_POINTS_CAP, t)).toContain('<story.moveRank.detail.power_percent percent=10>');
        expect(moveRankDetail('Present', 0, t)).not.toContain('power');
    });

    it('says "Doesn\'t rank" in words for an excluded move', () => {
        expect(moveRankDetail('Growl', 40, en)).toBe("Doesn't rank");
        expect(moveRankDetail('Night Shade', 0, en)).toBe("Doesn't rank");
    });

    it('is empty where the list has no points', () => {
        expect(moveRankDetail('Thunderbolt', undefined, en)).toBe('');
    });
});

describe('what a rank adds to a move\'s numbers', () => {
    const TOP = BALANCE.moveRanks.thresholds[MOVE_RANK_MAX - 1]!;

    it('is the same numbers the detail line writes, each with its bonus', () => {
        const gains = moveRankGains('Tackle', 32)!;
        expect(gains.progress.rank).toBe(2);
        expect(gains.power).toEqual({ value: 41, bonus: 1 });
        expect(moveRankDetail('Tackle', 32, en)).toContain(`Power ${gains.power!.value} (+${gains.power!.bonus})`);
    });

    it('has no power of its own for a variable-power move, only the percent', () => {
        const gains = moveRankGains('Present', TOP)!;
        expect(gains.power).toBeNull();
        expect(gains.powerPercent).toBeGreaterThan(0);
    });

    it('is null for a move that does not rank', () => {
        expect(moveRankGains('Sand Attack', TOP)).toBeNull();
    });
});
