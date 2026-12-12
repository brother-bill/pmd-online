import { eosMoveAiWeight, PMD_MOVE_AI_WEIGHT } from './pmd-move-ai-weight';
import { pmdGenerations } from './pmd-generations';

/**
 * Explorers of Sky's per-move AI weight (`scripts/generate-move-ai-weights.ts`,
 * docs/audit/wild-move-variance.md §7): ids and numbers, one row for every
 * move of Generations I-IV, which is every mainline move EoS has.
 */

/** The last move of Generation IV (Shadow Force). */
const LAST_GEN4_MOVE_NUM = 467;
const GENS = [9, 8, 7, 6, 5, 4, 3] as const;

function dexMove(id: string) {
    for (const g of GENS) {
        const move = pmdGenerations.get(g).moves.get(id);
        if (move?.id === id) return move;
    }
    return undefined;
}

describe('PMD_MOVE_AI_WEIGHT (generated from the PMD Info Spreadsheet)', () => {
    it('every id is a real @pkmn move from Generations I-IV', () => {
        const bad = Object.keys(PMD_MOVE_AI_WEIGHT).filter(id => {
            const move = dexMove(id);
            return !move || move.num < 1 || move.num > LAST_GEN4_MOVE_NUM;
        });
        expect(bad).toEqual([]);
    });

    it('has a row for every Generation I-IV move, so only later moves fall back', () => {
        const nums = new Set(Object.keys(PMD_MOVE_AI_WEIGHT).map(id => dexMove(id)!.num));
        expect(nums.size).toBe(LAST_GEN4_MOVE_NUM);
    });

    it('every weight is one of the values EoS move data uses here: 10, 15, 20, 25 or 30', () => {
        const bad = Object.entries(PMD_MOVE_AI_WEIGHT).filter(([, w]) => ![10, 15, 20, 25, 30].includes(w));
        expect(bad).toEqual([]);
    });

    it('carries the sheet values, not the orb rows or the charged halves that share a name', () => {
        // Spot rows read off the sheet on 2026-12-12.
        expect(PMD_MOVE_AI_WEIGHT['tackle']).toBe(25);
        expect(PMD_MOVE_AI_WEIGHT['acid']).toBe(30);
        expect(PMD_MOVE_AI_WEIGHT['hyperbeam']).toBe(10);
        expect(PMD_MOVE_AI_WEIGHT['reflect']).toBe(15);
        // Bide, Revenge and Avalanche also name a second, charged row
        // weighted 10; the learnable move is the 15.
        expect(PMD_MOVE_AI_WEIGHT['bide']).toBe(15);
        expect(PMD_MOVE_AI_WEIGHT['revenge']).toBe(15);
        expect(PMD_MOVE_AI_WEIGHT['avalanche']).toBe(15);
        // An orb effect row is named Pounce; the Generation IX move is not EoS's.
        expect(PMD_MOVE_AI_WEIGHT['pounce']).toBeUndefined();
    });

    it('eosMoveAiWeight reads the table by id and has nothing for a later move', () => {
        expect(eosMoveAiWeight('tackle')).toBe(25);
        expect(eosMoveAiWeight('moonblast')).toBeUndefined();
        expect(eosMoveAiWeight('constructor')).toBeUndefined();
    });
});
