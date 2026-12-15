import { PMD_LEARNSET } from './pmd-learnset.generated';
import {
    defaultMovesetFrom,
    levelUpLearnset,
    movesLearnedAt,
    pmdDefaultMoveset,
    pmdLevelUpMoves,
    pmdMovesLearnedAt,
} from './pmd-learnset';
import type { LevelUpRow } from './pmd-learnset';

describe('pmd-learnset (generated EoS import)', () => {
    it('imported broadly with ordered [level, move] pairs', () => {
        expect(Object.keys(PMD_LEARNSET).length).toBeGreaterThanOrEqual(480);
        expect(PMD_LEARNSET['bulbasaur'][0]).toEqual([1, 'Tackle']);
        // levels are non-decreasing
        for (const id of ['bulbasaur', 'charmander', 'pikachu']) {
            const levels = PMD_LEARNSET[id].map(([lv]) => lv);
            expect(levels).toEqual([...levels].sort((a, b) => a - b));
        }
    });

    it('resolves the PMD-authentic Charmander learnset', () => {
        expect(pmdMovesLearnedAt('Charmander', 7)).toEqual(['Ember']);
        expect(pmdMovesLearnedAt('Charmander', 25)).toEqual(['Fire Fang']); // PMD-specific
        expect(pmdMovesLearnedAt('Charmander', 4)).toEqual([]); // in-table but nothing at 4
    });

    it('default moveset = most-recent 4 level-up moves at or below the level', () => {
        // Charmander ≤20: Growl,Scratch(1),Ember(7),Smokescreen(10),Dragon Rage(16),Scary Face(19)
        expect(pmdDefaultMoveset('Charmander', 20)).toEqual([
            'Ember',
            'Smokescreen',
            'Dragon Rage',
            'Scary Face',
        ]);
    });

    it('gen 5+ / unknown species return null → caller falls back to @pkmn', () => {
        expect(pmdLevelUpMoves('Snivy')).toBeNull(); // gen 5, not in EoS table
        expect(pmdMovesLearnedAt('Snivy', 5)).toBeNull();
        expect(pmdDefaultMoveset('Snivy', 5)).toBeNull();
        expect(pmdLevelUpMoves('NotARealPokemon')).toBeNull();
    });
});

describe('levelUpLearnset (the newest generation per species, #6785)', () => {
    it('reads Scarlet/Violet for Gardevoir: Moonblast at 49, Dazzling Gleam on evolving', async () => {
        const list = await levelUpLearnset('Gardevoir');
        expect(list).toContainEqual([49, 'Moonblast']);
        expect(list).toContainEqual([0, 'Dazzling Gleam']);
        expect(movesLearnedAt(list, 49)).toEqual(['Moonblast']);
        expect(list[0][0]).toBe(0);
    });

    it('reads Sword/Shield for Lopunny, which is not in Scarlet/Violet', async () => {
        const list = await levelUpLearnset('Lopunny');
        expect(list).toContainEqual([56, 'High Jump Kick']);
        // Generation 8 alone: its gen 6/7 level (66) is not read.
        expect(list).not.toContainEqual([66, 'High Jump Kick']);
    });

    it('reads generation 7 for Chatot, whose newest level-up list it is', async () => {
        const list = await levelUpLearnset('Chatot');
        expect(list.length).toBeGreaterThan(0);
        // Ultra Sun/Moon: Echoed Voice at 37, Roost at 41, Chatter from the start.
        expect(list).toContainEqual([37, 'Echoed Voice']);
        expect(list).toContainEqual([41, 'Roost']);
        expect(movesLearnedAt(list, 1)).toContain('Chatter');
    });

    it('never lists a lower level after a higher one', async () => {
        for (const name of ['Gardevoir', 'Lopunny', 'Chatot', 'Charizard', 'Snivy', 'Raichu-Alola']) {
            const levels = (await levelUpLearnset(name)).map(([lv]) => lv);
            expect(levels).toEqual([...levels].sort((a, b) => a - b));
        }
    });

    it('falls back to the base species for a form with no level-up list of its own', async () => {
        for (const [form, base] of [
            ['Deoxys-Attack', 'Deoxys'],
            ['Rotom-Wash', 'Rotom'],
            ['Shaymin-Sky', 'Shaymin'],
        ] as const) {
            const list = await levelUpLearnset(form);
            expect(list.length, form).toBeGreaterThan(0);
            expect(list, form).toEqual(await levelUpLearnset(base));
        }
    });

    it('keeps the list a form has of its own', async () => {
        const sandy = await levelUpLearnset('Wormadam-Sandy');
        expect(sandy.length).toBeGreaterThan(0);
        expect(sandy).not.toEqual(await levelUpLearnset('Wormadam'));
        const alolan = await levelUpLearnset('Raichu-Alola');
        expect(alolan).toContainEqual([0, 'Psychic']);
        expect(alolan).not.toEqual(await levelUpLearnset('Raichu'));
    });

    it('gives [] for an unknown species', async () => {
        expect(await levelUpLearnset('NotARealPokemon')).toEqual([]);
    });

    it('caches per generation and species', async () => {
        expect(await levelUpLearnset('Gardevoir')).toBe(await levelUpLearnset('Gardevoir'));
        // Generation 8 reads Sword/Shield: Moonblast is not at 49 there.
        const swsh = await levelUpLearnset('Gardevoir', 8);
        expect(swsh).not.toBe(await levelUpLearnset('Gardevoir'));
        expect(swsh).not.toContainEqual([49, 'Moonblast']);
    });
});

describe('movesLearnedAt / defaultMovesetFrom', () => {
    const list: LevelUpRow[] = [
        [0, 'Evo Move'],
        [1, 'Tackle'],
        [1, 'Growl'],
        [5, 'Ember'],
        [9, 'Tackle'],
        [12, 'Smokescreen'],
        [15, 'Bite'],
        [20, 'Flamethrower'],
    ];

    it('movesLearnedAt lists exactly that level, in list order', () => {
        expect(movesLearnedAt(list, 1)).toEqual(['Tackle', 'Growl']);
        expect(movesLearnedAt(list, 0)).toEqual(['Evo Move']);
        expect(movesLearnedAt(list, 3)).toEqual([]);
    });

    it('defaultMovesetFrom keeps the most recent distinct moves, a repeat at its latest level', () => {
        expect(defaultMovesetFrom(list, 12)).toEqual(['Growl', 'Ember', 'Tackle', 'Smokescreen']);
        expect(defaultMovesetFrom(list, 20)).toEqual(['Tackle', 'Smokescreen', 'Bite', 'Flamethrower']);
        expect(defaultMovesetFrom(list, 9, 2)).toEqual(['Ember', 'Tackle']);
    });

    it('dedupes by move id, not by spelling', () => {
        expect(defaultMovesetFrom([[1, 'Double-Edge'], [2, 'Double Edge']], 5)).toEqual(['Double Edge']);
    });

    it('is [] when nothing is learned by the level', () => {
        expect(defaultMovesetFrom([[5, 'Ember']], 4)).toEqual([]);
        expect(defaultMovesetFrom([], 50)).toEqual([]);
    });
});
