import { defaultMovesetFrom, learnsetHas, levelUpLearnset, movesLearnedAt } from './pmd-learnset';
import { pmdGenerations } from './pmd-generations';
import type { LevelUpRow } from './pmd-learnset';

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

    it('puts status moves before damaging ones within a level, each group in the dex order (modern-learnsets.md §2.3)', async () => {
        const pikachu = await levelUpLearnset('Pikachu');
        expect(movesLearnedAt(pikachu, 1)).toEqual([
            'Charm', 'Growl', 'Nasty Plot', 'Play Nice', 'Sweet Kiss', 'Tail Whip',
            'Nuzzle', 'Quick Attack', 'Thunder Shock',
        ]);
        // The last four distinct then lean towards attacks.
        expect(defaultMovesetFrom(pikachu, 5)).toEqual(['Nuzzle', 'Quick Attack', 'Thunder Shock', 'Thunder Wave']);
        expect(defaultMovesetFrom(await levelUpLearnset('Eevee'), 5)).toEqual(['Tail Whip', 'Covet', 'Tackle', 'Sand Attack']);
        expect(defaultMovesetFrom(await levelUpLearnset('Skitty'), 5)).toEqual(['Tail Whip', 'Fake Out', 'Tackle', 'Foresight']);
        // Mewtwo's level 1, which its level kit (Western Cave's guardian) reads.
        expect(movesLearnedAt(await levelUpLearnset('Mewtwo'), 1)).toEqual(['Disable', 'Life Dew', 'Confusion', 'Swift']);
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

describe('learnsetHas (every source, with the same form rule)', () => {
    it.each(['Deoxys-Attack', 'Deoxys-Defense', 'Deoxys-Speed'])('%s learns what Deoxys learns, and no more', async form => {
        for (const move of ['Ice Beam', 'Thunderbolt', 'Energy Ball', 'Brick Break']) {
            expect(await learnsetHas(form, move), move).toBe(true);
        }
        for (const move of ['Flamethrower', 'Surf', 'Earthquake']) {
            expect(await learnsetHas('Deoxys', move), move).toBe(false);
            expect(await learnsetHas(form, move), move).toBe(false);
        }
    });

    it("gives a form the dex lists one move for that move and its base species' own", async () => {
        expect(await learnsetHas('Rotom-Wash', 'Hydro Pump')).toBe(true);
        expect(await learnsetHas('Rotom-Wash', 'Thunderbolt')).toBe(true);
        // Another appliance's move, and a base species never learns its form's.
        expect(await learnsetHas('Rotom-Wash', 'Overheat')).toBe(false);
        expect(await learnsetHas('Rotom', 'Hydro Pump')).toBe(false);
    });

    it('keeps a form with a list of its own to that list', async () => {
        expect(await learnsetHas('Wormadam', 'Energy Ball')).toBe(true);
        expect(await learnsetHas('Wormadam-Sandy', 'Energy Ball')).toBe(false);
        expect(await learnsetHas('Wormadam-Sandy', 'Earthquake')).toBe(true);
        expect(await learnsetHas('Ninetales', 'Flamethrower')).toBe(true);
        expect(await learnsetHas('Ninetales-Alola', 'Flamethrower')).toBe(false);
    });

    it('leaves no form in the dex unable to learn anything its base species can', async () => {
        const stuck: string[] = [];
        for (const species of pmdGenerations.get(9).species) {
            if (species.name === species.baseSpecies) continue;
            const base = (await pmdGenerations.get(9).learnsets.get(species.baseSpecies))?.learnset ?? {};
            const learns = await Promise.all(Object.keys(base).map(move => learnsetHas(species.name, move)));
            if (!learns.includes(true)) stuck.push(species.name);
        }
        expect(stuck).toEqual([]);
    });

    it('is false for an unknown species or move', async () => {
        expect(await learnsetHas('NotARealPokemon', 'Tackle')).toBe(false);
        expect(await learnsetHas('Deoxys-Attack', 'Not A Move')).toBe(false);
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
