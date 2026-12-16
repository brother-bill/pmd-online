import { rollEosMoveset } from '../../../shared/lib/pokemon-data/pmd-learnset';
import { levelUpLearnset } from '../../../shared/lib/pokemon-data';
import { getDefaultMoveset, getWildMoveset } from './turn-system/entity-stats-factory';
import { spawnMovesetFor } from './turn-system/enemy-spawner';
import { wildMovesetRng, wildMovesetSeed } from './wild-moveset';

/**
 * Wild movesets (owner 2026-12-09, phase 2 of docs/audit/wild-move-variance.md).
 *
 * Explorers of Sky fills a spawn's moves in level-up order and, once four
 * slots are full, lets each newer move overwrite a RANDOM slot
 * (`GetMonsterMoves`, pmdsky-debug overlay29). Before this, every wild
 * Pokémon of a species and level knew the same last four moves: 0 of 220
 * species-floor pairs on Lush Prairie had a second moveset.
 *
 * The draws are the floor's, per body (`wild-moveset.ts`), so every client
 * gives a body the same moves and the gameplay stream is untouched.
 */

const LIST: readonly (readonly [number, string])[] = [
    [1, 'A'],
    [3, 'B'],
    [5, 'C'],
    [7, 'D'],
    [9, 'E'],
    [11, 'F'],
];

describe('rollEosMoveset (EoS GetMonsterMoves)', () => {
    it('fills the slots in level-up order and draws nothing while they are not full', () => {
        const rand = vi.fn(() => 0.5);
        expect(rollEosMoveset(LIST, 7, rand)).toEqual(['A', 'B', 'C', 'D']);
        expect(rollEosMoveset(LIST, 4, rand)).toEqual(['A', 'B']);
        expect(rand).not.toHaveBeenCalled();
    });

    it('lets each newer move overwrite the slot its draw names', () => {
        // E takes slot 0 (draw 0), then F takes slot 3 (draw 0.99).
        const draws = [0, 0.99];
        expect(rollEosMoveset(LIST, 11, () => draws.shift()!)).toEqual(['E', 'B', 'C', 'F']);
    });

    it('always keeps the latest move it has learned', () => {
        for (let i = 0; i < 50; i++) {
            const rand = () => Math.random();
            expect(rollEosMoveset(LIST, 11, rand)).toContain('F');
            expect(rollEosMoveset(LIST, 10, rand)).toContain('E');
        }
    });

    it('never holds a move twice, and a relisted held move takes no draw', () => {
        const relisting: (readonly [number, string])[] = [[1, 'A'], [2, 'B'], [3, 'A'], [4, 'C']];
        const rand = vi.fn(() => 0);
        expect(rollEosMoveset(relisting, 4, rand)).toEqual(['A', 'B', 'C']);
        expect(rand).not.toHaveBeenCalled();
    });
});

describe('a wild body moveset stream', () => {
    it('is a pure function of the floor seed and the body id', () => {
        expect(wildMovesetSeed(123, 'enemy-0')).toBe(wildMovesetSeed(123, 'enemy-0'));
        expect(wildMovesetSeed(123, 'enemy-0')).not.toBe(wildMovesetSeed(123, 'enemy-1'));
        expect(wildMovesetSeed(123, 'enemy-0')).not.toBe(wildMovesetSeed(124, 'enemy-0'));
    });

    it('gives one species at one level many movesets on a floor, each with its latest move', async () => {
        // Beautifly at 38, Lush Prairie's opening floors (the audit's example).
        const latest = (await levelUpLearnset('Beautifly')).filter(([lv]) => lv <= 38).at(-1)![1];
        const sets = new Set<string>();
        for (let i = 0; i < 40; i++) {
            const moves = await getWildMoveset('Beautifly', 38, wildMovesetRng(0x5eed, `enemy-${i}`));
            expect(moves).toHaveLength(4);
            expect(new Set(moves).size).toBe(4);
            expect(moves).toContain(latest);
            sets.add([...moves].sort().join('/'));
        }
        expect(sets.size).toBeGreaterThan(5);
    });

    it('also rolls the generation 5+ species, from the same modern lists', async () => {
        const sets = new Set<string>();
        for (let i = 0; i < 40; i++) {
            sets.add((await getWildMoveset('Emolga', 40, wildMovesetRng(1, `enemy-${i}`))).join('/'));
        }
        expect(sets.size).toBeGreaterThan(5);
    });

    it('gives a body the same moves on every client: the host spawn and a follower roster repair agree', async () => {
        const host = await spawnMovesetFor('Beautifly', 38, 'enemy-3', { movesetSeed: 99 });
        const follower = await spawnMovesetFor('Beautifly', 38, 'enemy-3', { movesetSeed: 99 });
        expect(follower).toEqual(host);
    });

    it('is the level kit when no floor seed is given (free-roam, debug, the specs)', async () => {
        expect(await spawnMovesetFor('Beautifly', 38, 'enemy-3')).toEqual(await getDefaultMoveset('Beautifly', 38));
    });

    it('a Pokémon that has learned four moves or fewer has one moveset, as in EoS', async () => {
        const sets = new Set<string>();
        for (let i = 0; i < 20; i++) {
            sets.add((await getWildMoveset('Wingull', 2, wildMovesetRng(5, `enemy-${i}`))).join('/'));
        }
        expect(sets.size).toBe(1);
    });
});
