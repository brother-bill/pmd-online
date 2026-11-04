import { describe, expect, it } from 'vitest';
import { bossMatchup, isUnderLevel, teamTopLevel } from './dungeon-entry-info';

describe('dungeon-entry-info', () => {
    it('compares the team’s strongest member, and says nothing without a team', () => {
        expect(teamTopLevel([4, 31, 12])).toBe(31);
        expect(teamTopLevel([])).toBeNull();
        expect(isUnderLevel(29, 30)).toBe(true);
        expect(isUnderLevel(30, 30)).toBe(false);
        expect(isUnderLevel(null, 30)).toBe(false);
        expect(isUnderLevel(5, null)).toBe(false);
    });

    it('reads weaknesses off PMD’s own multipliers, strongest first', () => {
        // Fire/Flying: Rock is doubly super-effective. Ground is NOT here —
        // Flying's mainline immunity is PMD's 0.5x, so 1.4 x 0.5 resists.
        expect(bossMatchup('Ho-Oh')).toEqual({
            types: ['Fire', 'Flying'],
            weakTo: ['Rock', 'Electric', 'Water'],
        });
        expect(bossMatchup('Not A Pokemon')).toBeNull();
    });
});
