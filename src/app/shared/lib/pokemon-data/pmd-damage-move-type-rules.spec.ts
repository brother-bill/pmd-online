import { describe, expect, it } from 'vitest';
import { calculatePMDDamage } from './pmd-damage';
import type { PMDDamageContext } from './pmd-types';

/**
 * A move with its own type rule in the main series (Flying Press, Freeze-Dry,
 * Thousand Arrows) is read through the dungeon chart slot by slot, the same
 * rule @smogon/calc rolls, so the damage and the reported effectiveness
 * agree. Before, the ratio that swaps the main-series factor for the chart's
 * read `move.type` alone, and the move's own factor leaked through: Freeze-Dry
 * into a Water type dealt 2.8 times the neutral hit while reporting 0.7.
 *
 * Each hit is measured against the same move, attacker and target with the
 * types neutralized (`typeless`), so the ratio is the type factor alone. The
 * attacker is Mew, which shares a type with none of these moves.
 */
describe('a move\'s own type rule goes through the dungeon chart', () => {
    const base: Partial<PMDDamageContext> = { attackerLevel: 50, defenderLevel: 50, isCritical: false, isTeamMember: true };

    /** The hit's damage over the same hit with the types neutralized, and the reported factor. */
    function measure(defender: string, move: string): { ratio: number; reported: number } {
        const hit = calculatePMDDamage('Mew', defender, move, base);
        const neutral = calculatePMDDamage('Mew', defender, move, { ...base, typeless: true });
        const sum = (range: readonly number[]): number => range[0] + range[1];
        return { ratio: sum(hit.damage) / sum(neutral.damage), reported: hit.typeEffectiveness };
    }

    it.each([
        // Freeze-Dry is ×2 into a Water type: the chart's super effective.
        ['Freeze-Dry', 'Squirtle', 1.4],
        // Flying Press multiplies Flying's factor in: Grass ×2, Electric ×0.5.
        ['Flying Press', 'Tangela', 1.4],
        ['Flying Press', 'Pikachu', 0.7],
        // Fighting × Flying into a Ghost is a main-series 0: the chart halves it.
        ['Flying Press', 'Misdreavus', 0.5],
        // Thousand Arrows reaches a Flying slot at ×1, and the other slot still counts.
        ['Thousand Arrows', 'Pidgey', 1],
        ['Thousand Arrows', 'Moltres', 1.4],
        // Unchanged: a move with no rule of its own is its type's row.
        ['Ice Beam', 'Squirtle', 0.7],
        ['Sky Uppercut', 'Tangela', 1],
        ['Sky Uppercut', 'Pikachu', 1],
    ] as const)('%s into %s is ×%s, dealt and reported', (move, defender, factor) => {
        const { ratio, reported } = measure(defender, move);
        expect(reported).toBeCloseTo(factor, 10);
        // Within the rounding of two floored damage ranges.
        expect(Math.abs(ratio - factor)).toBeLessThan(0.02);
    });
});
