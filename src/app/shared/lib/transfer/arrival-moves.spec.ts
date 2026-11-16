import { getDefaultMoveset } from '../../../features/dungeon/lib/turn-system/entity-stats-factory';
import { isMoveImplemented } from '../../../features/dungeon/lib/turn-system/move-support';
import { arrivalMoves } from './arrival-moves';

/**
 * A brobot moveset arriving in PMD (doc 46 §3): `@pkmn` ids become PMD move
 * names, and a move PMD does not implement gives its slot to the species' own
 * default moveset rather than to nothing.
 */
describe('arrivalMoves', () => {
    it('turns @pkmn ids into the move names a roster stores', async () => {
        expect(await arrivalMoves('Pikachu', 30, ['thunderbolt', 'quickattack'])).toEqual([
            'Thunderbolt',
            'Quick Attack',
        ]);
    });

    it('is idempotent on its own output — a returning Pokémon keeps its names', async () => {
        const once = await arrivalMoves('Pikachu', 30, ['thunderbolt', 'quickattack']);
        expect(await arrivalMoves('Pikachu', 30, once)).toEqual(once);
    });

    it('fills an unknown or unimplemented move from the species fallback, keeping the slot count', async () => {
        // Stealth Rock is a team-wide field effect: never offered in PMD (move-support.ts).
        expect(isMoveImplemented('Stealth Rock')).toBe(false);
        const moves = await arrivalMoves('Pikachu', 30, ['thunderbolt', 'notamove', 'stealthrock']);
        const fallback = await getDefaultMoveset('Pikachu', 30);

        expect(moves).toHaveLength(3);
        expect(moves[0]).toBe('Thunderbolt');
        for (const name of moves.slice(1)) expect(fallback).toContain(name);
        expect(new Set(moves).size).toBe(moves.length);
        expect(moves.every(name => isMoveImplemented(name))).toBe(true);
    });

    it('never arrives with nothing to use', async () => {
        // Empty is unknown: the species' whole default moveset.
        expect(await arrivalMoves('Pikachu', 30, [])).toEqual(
            await getDefaultMoveset('Pikachu', 30),
        );
        expect(await arrivalMoves('Pikachu', 30, ['notamove'])).toHaveLength(1);
    });

    it('keeps at most four, and no duplicates', async () => {
        const moves = await arrivalMoves('Pikachu', 30, [
            'thunderbolt',
            'thunderbolt',
            'quickattack',
            'irontail',
            'thunder',
            'slam',
        ]);
        expect(moves.length).toBeLessThanOrEqual(4);
        expect(new Set(moves).size).toBe(moves.length);
    });
});
