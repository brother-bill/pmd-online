import { Dex } from '@pkmn/dex';
import { getDefaultMoveset, getWildMoveset } from '../turn-system/entity-stats-factory';
import { isMoveImplemented } from '../turn-system/move-support';
import { evolutionMoves, movesLearnedAtLevel, relearnableMoves } from './move-learn';

/**
 * In-game report, build d678648f8: "Sylveon and other eeveelutions only get an
 * eevee moveset". Every way an evolved Pokémon gets its level-up moves, against
 * the dex's own learnset records, read here without the game's reader
 * (`levelUpLearnset`), for the eight Eevee evolutions and for ten other
 * species that evolve by a stone or by friendship.
 */
const EEVEELUTIONS = ['Vaporeon', 'Jolteon', 'Flareon', 'Espeon', 'Umbreon', 'Leafeon', 'Glaceon', 'Sylveon'];
const OTHERS = ['Raichu', 'Ninetales', 'Arcanine', 'Poliwrath', 'Vileplume', 'Roserade', 'Crobat', 'Blissey', 'Togetic', 'Lucario'];

/** `[level, move]` of the newest generation that teaches the species by level, implemented moves only. */
async function dexRows(species: string): Promise<[number, string][]> {
    const learnset = (await Dex.learnsets.get(species)).learnset ?? {};
    const rows = Object.entries(learnset).flatMap(([id, sources]) =>
        (sources ?? []).flatMap(source => {
            const match = /^(\d)L(\d+)$/.exec(source);
            return match ? [{ gen: Number(match[1]), level: Number(match[2]), move: Dex.moves.get(id).name }] : [];
        }),
    );
    const newest = Math.max(...rows.map(row => row.gen));
    return rows
        .filter(row => row.gen === newest && isMoveImplemented(row.move))
        .map(row => [row.level, row.move]);
}

const namesOf = (rows: [number, string][]) => [...new Set(rows.map(([, move]) => move))].sort();

describe.each([...EEVEELUTIONS, ...OTHERS])('%s learns its own list, not the one it evolved from', species => {
    it('is taught on evolving exactly what the dex teaches on evolving', async () => {
        const rows = await dexRows(species);
        expect([...(await evolutionMoves(species))].sort()).toEqual(namesOf(rows.filter(([level]) => level === 0)));
    });

    it('is taught at every level exactly what the dex teaches there', async () => {
        const rows = await dexRows(species);
        for (let level = 1; level <= 100; level++) {
            const taught = await movesLearnedAtLevel(species, level);
            expect([...taught].sort(), `level ${level}`).toEqual(namesOf(rows.filter(([at]) => at === level)));
        }
    });

    it('can relearn every move of its list up to its level', async () => {
        const rows = await dexRows(species);
        for (const level of [1, 5, 20, 40, 60, 100]) {
            const stock = await relearnableMoves(species, level);
            expect([...stock].sort(), `level ${level}`).toEqual(namesOf(rows.filter(([at]) => at <= level)));
        }
    });

    it('joins, wild or recruited, with moves of its own list, the newest among them', async () => {
        const rows = await dexRows(species);
        for (const level of [5, 20, 25, 40, 60]) {
            const known = rows.filter(([at]) => at <= level);
            const newest = namesOf(known.filter(([at]) => at === Math.max(...known.map(([l]) => l))));
            for (const moves of [
                await getDefaultMoveset(species, level),
                await getWildMoveset(species, level, () => 0),
                await getWildMoveset(species, level, () => 0.99),
            ]) {
                expect(moves).toHaveLength(4);
                expect(namesOf(known)).toEqual(expect.arrayContaining(moves));
                expect(moves.some(move => newest.includes(move)), `${moves.join(', ')} at ${level}`).toBe(true);
            }
        }
    });
});

describe('evolutionMoves', () => {
    it('is the move of its new type for each Eevee evolution', async () => {
        const taught = await Promise.all(EEVEELUTIONS.map(species => evolutionMoves(species)));
        expect(Object.fromEntries(EEVEELUTIONS.map((species, i) => [species, taught[i]]))).toEqual({
            Vaporeon: ['Water Gun'],
            Jolteon: ['Thunder Shock'],
            Flareon: ['Ember'],
            Espeon: ['Confusion'],
            Umbreon: ['Snarl'],
            Leafeon: ['Razor Leaf'],
            Glaceon: ['Icy Wind'],
            Sylveon: ['Disarming Voice'],
        });
    });

    it('is nothing for a species whose list has no such row, or an unknown one', async () => {
        expect(await evolutionMoves('Ninetales')).toEqual([]);
        expect(await evolutionMoves('Eevee')).toEqual([]);
        expect(await evolutionMoves('NotARealPokemon')).toEqual([]);
    });
});
