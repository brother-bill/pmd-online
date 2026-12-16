import { describe, expect, it } from 'vitest';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { eggItemRow, eggSeed, hatchItem, hatchMoves, hatchRosterId, hatchShiny } from './egg-hatch';

/** Seeds enough to cover both sides of a 50% draw many times over. */
const SEEDS = Array.from({ length: 200 }, (_, i) => eggSeed(`mission:daily-${i}:egg`));

describe('hatchMoves (doc 91 §5.2)', () => {
    const pool = ['Volt Tackle', 'Encore', 'Wish', 'Present', 'Reversal', 'Bide'];

    it('fills every empty slot with a different egg move it does not already know', () => {
        for (const seed of SEEDS.slice(0, 40)) {
            const { moves, eggMoves } = hatchMoves(['Thunder Shock', 'Charm'], [...pool, 'Charm'], seed, true);
            expect(moves.slice(0, 2)).toEqual(['Thunder Shock', 'Charm']);
            expect(eggMoves).toHaveLength(2);
            expect(new Set(moves).size).toBe(4);
            for (const move of eggMoves) expect(pool).toContain(move);
        }
    });

    it('gives a Pokémon that knows four moves at level 1 one egg move, in its last slot', () => {
        const levelOne = ['Tackle', 'Growl', 'Tail Whip', 'Bubble'];
        for (const seed of SEEDS.slice(0, 40)) {
            const { moves, eggMoves } = hatchMoves(levelOne, pool, seed, true);
            expect(eggMoves).toHaveLength(1);
            expect(moves).toEqual(['Tackle', 'Growl', 'Tail Whip', eggMoves[0]]);
        }
    });

    it('draws from the Egg, so the same Egg always hatches the same moves', () => {
        const seed = eggSeed('mission:daily-7:egg');
        expect(hatchMoves(['Tackle'], pool, seed, true)).toEqual(hatchMoves(['Tackle'], pool, seed, true));
        const picks = new Set(SEEDS.map(s => hatchMoves(['Tackle'], pool, s, true).eggMoves.join()));
        expect(picks.size).toBeGreaterThan(1);
    });

    it('teaches no egg move with the flag off, an empty list or nothing new on it', () => {
        expect(hatchMoves(['Tackle'], pool, SEEDS[0], false)).toEqual({ moves: ['Tackle'], eggMoves: [] });
        expect(hatchMoves(['Tackle'], [], SEEDS[0], true)).toEqual({ moves: ['Tackle'], eggMoves: [] });
        expect(hatchMoves(['Tackle'], ['Tackle'], SEEDS[0], true)).toEqual({ moves: ['Tackle'], eggMoves: [] });
    });

    it('fills only as many slots as the list has moves', () => {
        expect(hatchMoves(['Tackle'], ['Wish'], SEEDS[0], true)).toEqual({ moves: ['Tackle', 'Wish'], eggMoves: ['Wish'] });
    });
});

describe('hatchItem (doc 91 §6)', () => {
    it('names the fifteen babies’ items by their registry ids', () => {
        expect(eggItemRow('Pichu')?.name).toBe('Thundershard');
        expect(exclusiveItemId('Thundershard')).toBe('thundershard');
        expect(exclusiveItemId('Fallen Star')).toBe('fallen_star');
        expect(eggItemRow('Pikachu')).toBeNull();
        expect(eggItemRow('Zubat')).toBeNull();
    });

    it('never gives a female Pichu a Thundershard, whatever the draw', () => {
        for (const seed of SEEDS) expect(hatchItem({ species: 'Pichu', gender: 'F' }, seed, 1)).toBeNull();
    });

    it('gives a male Pichu its Thundershard by the chance, and by the chance only', () => {
        expect(hatchItem({ species: 'Pichu', gender: 'M' }, SEEDS[0], 1)).toBe('thundershard');
        expect(hatchItem({ species: 'Pichu', gender: 'M' }, SEEDS[0], 0)).toBeNull();
        const brought = SEEDS.filter(seed => hatchItem({ species: 'Pichu', gender: 'M' }, seed, 0.5) !== null).length;
        expect(brought).toBeGreaterThan(SEEDS.length * 0.3);
        expect(brought).toBeLessThan(SEEDS.length * 0.7);
    });

    it('lets a female-only baby bring hers (Smoochum, Happiny)', () => {
        expect(hatchItem({ species: 'Smoochum', gender: 'F' }, SEEDS[0], 1)).toBe('chic_shard');
        expect(hatchItem({ species: 'Happiny', gender: 'F' }, SEEDS[0], 1)).toBe('white_jewel');
    });

    it('draws once per Egg: the same Egg always brings the same', () => {
        for (const seed of SEEDS.slice(0, 20)) {
            expect(hatchItem({ species: 'Riolu', gender: 'M' }, seed)).toBe(hatchItem({ species: 'Riolu', gender: 'M' }, seed));
        }
    });
});

describe('the coat and the roster id (doc 91 §4)', () => {
    it('rolls a recruit’s coat from the Egg, the same each time', () => {
        expect(hatchShiny(SEEDS[3], 1)).toBe(true);
        expect(hatchShiny(SEEDS[3], 0)).toBe(false);
        for (const seed of SEEDS.slice(0, 20)) expect(hatchShiny(seed)).toBe(hatchShiny(seed));
    });

    it('gives one Egg one roster id, and two Eggs two', () => {
        const egg = { id: 'mission:daily-1:egg', species: 'Mime Jr.' };
        expect(hatchRosterId(egg)).toBe(hatchRosterId({ ...egg }));
        expect(hatchRosterId(egg)).toMatch(/^mime-jr-egg-[0-9a-z]+$/);
        expect(hatchRosterId(egg)).not.toBe(hatchRosterId({ ...egg, id: 'mission:daily-2:egg' }));
    });
});
