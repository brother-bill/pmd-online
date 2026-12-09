import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import {
    eligibleItems,
    isJuiceBarItem,
    juiceBarEffect,
    ppAfterSeedMoves,
    seedLevel,
    walkSeedMoves,
} from './stat-item-feed';

/** The juice bar's pure rules (owner, 2026-12-09, #6030): only items already in the game. */
describe('juice bar items', () => {
    it('serves every permanent-stat row and every level-raising seed, nothing else', () => {
        expect([...eligibleItems].sort()).toEqual(
            ['calcium', 'golden_seed', 'iron', 'joy_seed', 'life_seed', 'protein', 'zinc'].sort(),
        );
        for (const id of eligibleItems) {
            const kind = getItemDef(id)?.effect.kind;
            expect(kind === 'permanent-stat' || kind === 'level-change').toBe(true);
        }
    });

    it('the Doom Seed lowers the level, so it is not on the menu', () => {
        expect(getItemDef('doom_seed')?.effect.kind).toBe('level-change');
        expect(isJuiceBarItem('doom_seed')).toBe(false);
        expect(isJuiceBarItem('oran_berry')).toBe(false);
        expect(isJuiceBarItem('no_such_item')).toBe(false);
    });

    it("reads each effect off the registry: the Life Seed's amount is BALANCE's", () => {
        expect(juiceBarEffect('life_seed')).toEqual({ kind: 'permanent-stat', stat: 'maxHp', amount: BALANCE.lifeSeedMaxHp });
        expect(juiceBarEffect('protein')).toEqual({ kind: 'permanent-stat', stat: 'atk', amount: 1 });
        expect(juiceBarEffect('golden_seed')).toEqual({ kind: 'level-change', delta: BALANCE.goldenSeedLevels });
        expect(juiceBarEffect('joy_seed')).toEqual({ kind: 'level-change', delta: 1 });
    });

    it('a seed never takes the level past 100', () => {
        expect(seedLevel(10, 1)).toBe(11);
        expect(seedLevel(98, 5)).toBe(100);
        expect(seedLevel(100, 1)).toBe(100);
    });
});

describe('walkSeedMoves', () => {
    it('walks every level crossed: free slots first, then one prompt per move', async () => {
        // Bulbasaur learns Poison Powder and Sleep Powder at 13, Take Down at 15.
        const forget = vi.fn(async (moves: readonly string[], move: string) =>
            move === 'Take Down' ? null : moves.includes('Growl') ? 'Growl' : 'Tackle',
        );
        const walk = await walkSeedMoves('Bulbasaur', ['Tackle', 'Growl', 'Vine Whip'], 10, 15, forget);
        expect(walk.learned).toEqual(['Poison Powder']);
        expect(walk.replaced).toEqual([{ slot: 1, forgot: 'Growl', move: 'Sleep Powder' }]);
        expect(walk.kept).toEqual(['Take Down']);
        expect(walk.moves).toEqual(['Tackle', 'Sleep Powder', 'Vine Whip', 'Poison Powder']);
        // Each prompt saw the moveset as the walk had left it.
        expect(forget.mock.calls).toEqual([
            [['Tackle', 'Growl', 'Vine Whip', 'Poison Powder'], 'Sleep Powder'],
            [['Tackle', 'Sleep Powder', 'Vine Whip', 'Poison Powder'], 'Take Down'],
        ]);
    });

    it('a move it knows is skipped, and an answer naming no move it has keeps the set', async () => {
        const forget = vi.fn(async () => 'Not A Move');
        const walk = await walkSeedMoves('Bulbasaur', ['Tackle', 'Growl', 'Poison Powder', 'Vine Whip'], 12, 13, forget);
        expect(forget).toHaveBeenCalledTimes(1);
        expect(walk).toEqual({
            moves: ['Tackle', 'Growl', 'Poison Powder', 'Vine Whip'],
            learned: [],
            replaced: [],
            kept: ['Sleep Powder'],
        });
    });
});

describe('ppAfterSeedMoves', () => {
    it('resets each replaced slot to its new move, and leaves absent PP absent', () => {
        const replaced = [{ slot: 1, forgot: 'Growl', move: 'Sleep Powder' }];
        expect(ppAfterSeedMoves([30, 2, 20, 21], replaced, () => 15)).toEqual([30, 15, 20, 21]);
        expect(ppAfterSeedMoves(undefined, replaced, () => 15)).toBeUndefined();
    });
});
