import { describe, expect, it } from 'vitest';
import { RECIPES } from '../../../shared/config/cafe/recipes.config';
import { dailySpecial } from './daily-special';

describe('the daily special (doc 45 §1.5)', () => {
    it('is one catalogue dish, the same for everybody on a given UTC day', () => {
        const a = dailySpecial('2026-09-23');
        expect(RECIPES).toContain(a);
        expect(dailySpecial('2026-09-23')).toBe(a);
    });

    it('moves from day to day, and over a month reaches most of the catalogue', () => {
        const days = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
        const picks = new Set(days.map(day => dailySpecial(day).id));
        expect(picks.size).toBeGreaterThanOrEqual(6);
    });
});
