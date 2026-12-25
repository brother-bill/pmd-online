import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDMove, moveDetails, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { canLearnMove, eggMovesFor, relearnableMoves } from '../../dungeon/lib/progression/move-learn';
import { isMoveImplemented } from '../../dungeon/lib/turn-system/move-support';
import { tmMoves, tmTutorMoves } from '../../town/lib/tm-tutor';
import { liveSpawnIndex } from '../spawn-finder/spawn-finder-data';
import { BLOCKED_MOVES, MOVE_SUPPORT } from '../wiki.content';
import {
    accuracyText, learnedMoves, MOVE_TYPES, moveAnchor, moveByName, moveFacts, moveLearners, speciesMoves, typeMoves, unlearnedText,
    type HowLearned, type MoveLearner, type SpeciesMove,
} from './move-facts';

/** Every Pokémon the game's wiki lists. */
const SPECIES = liveSpawnIndex(DUNGEON_SPAWN_TABLES).species.map(entry => entry.name);

const sorted = (names: readonly string[]): string[] => [...names].sort();
const namesWhere = (list: readonly SpeciesMove[], wanted: (how: HowLearned) => boolean): string[] =>
    sorted(list.filter(wanted).map(entry => entry.move.name));
const learnedBy = (list: readonly SpeciesMove[], name: string): SpeciesMove | undefined =>
    list.find(entry => entry.move.name === name);

describe('the facts of a move', () => {
    it('has every move of the dex once, as the engine resolves it', () => {
        const dex = [...pmdGenerations.get(9).moves];
        const facts = moveFacts();
        expect(facts).toHaveLength(dex.length);
        expect(facts).toHaveLength(MOVE_SUPPORT.total);
        expect(new Set(facts.map(move => move.id)).size).toBe(facts.length);
        for (const { name } of dex) {
            const move = getPMDMove(name);
            expect(moveByName(name), name).toMatchObject({
                id: moveAnchor(name),
                type: move.type,
                category: move.category,
                accuracy: accuracyText(move.accuracy),
                pp: move.maxPp,
                range: move.range,
                description: moveDetails(name).description,
                implemented: isMoveImplemented(name),
            });
        }
    });

    it('files every move under one of the eighteen types', () => {
        expect(MOVE_TYPES.flatMap(type => typeMoves(type))).toHaveLength(moveFacts().length);
    });

    it('gives a withheld move, and no other, the reason the wiki’s table lists it under', () => {
        const listed = new Map(BLOCKED_MOVES.rows.flatMap(([reason, , names]) =>
            String(names).split(', ').map(name => [name, reason] as const)));
        expect(listed.size).toBeGreaterThan(0);
        for (const move of moveFacts()) {
            expect(move.withheldReason, move.name).toBe(move.implemented ? undefined : listed.get(move.name));
            expect(listed.has(move.name), move.name).toBe(!move.implemented);
        }
    });

    it('says why nobody learns a move: a Max Move, a Z-Move, Struggle, or nothing more', () => {
        const why = (name: string) => unlearnedText(moveByName(name)!);
        expect(why('Max Flare')).toBe('No Pokémon learns it here: it is a Max Move');
        expect(why('Inferno Overdrive')).toBe('No Pokémon learns it here: it is a Z-Move');
        expect(why('Struggle')).toBe('No Pokémon learns it here: it is what a Pokémon does with no PP left');
        expect(why('Heart Stamp')).toBe('No Pokémon learns it here');
    });
});

describe('what a Pokémon learns, and how', () => {
    let lists: ReadonlyMap<string, readonly SpeciesMove[]>;
    let learners: ReadonlyMap<string, readonly MoveLearner[]>;
    beforeAll(async () => {
        lists = new Map(await Promise.all(SPECIES.map(async name => [name, await speciesMoves(name)] as const)));
        learners = await moveLearners(SPECIES);
    });

    it('is the game’s own answer for every Pokémon: its level-up list, its TM page and its egg moves', async () => {
        for (const species of SPECIES) {
            const list = lists.get(species)!;
            expect(namesWhere(list, how => how.levels.length > 0), species).toEqual(sorted(await relearnableMoves(species, MAX_LEVEL)));
            expect(namesWhere(list, how => how.tm), species).toEqual(sorted(await tmTutorMoves(species)));
            expect(namesWhere(list, how => how.egg), species).toEqual(sorted([...new Set(eggMovesFor(species))]));
        }
    });

    it('lists each move once, with a way to learn it, and never a withheld one', () => {
        for (const [species, list] of lists) {
            expect(new Set(list.map(entry => entry.move.id)).size, species).toBe(list.length);
            const wrong = list.filter(({ move, levels, tm, egg }) => !move.implemented || !(levels.length > 0 || tm || egg));
            expect(wrong.map(entry => entry.move.name), species).toEqual([]);
        }
    });

    it('keeps the levels of the level-up list, the move learned on evolving at 0', async () => {
        const { moves } = await learnedMoves('Venusaur');
        for (const { move, levels } of lists.get('Venusaur')!) {
            expect(levels, move.name).toEqual(moves.filter(entry => entry.move === move).map(entry => entry.level));
        }
        expect(learnedBy(lists.get('Venusaur')!, 'Petal Blizzard')?.levels).toEqual([0]);
    });

    it('says TM only of a disc this game sells, whatever the main games teach', async () => {
        const sold = new Set(tmMoves());
        const taught = new Set([...lists.values()].flatMap(list => namesWhere(list, how => how.tm)));
        expect(taught.size).toBeGreaterThan(200);
        expect([...taught].filter(name => !sold.has(name))).toEqual([]);
        // Compatible by the dex alone, and no TM here teaches it.
        expect(await canLearnMove('Charmander', 'Cut')).toBe(true);
        expect(sold.has('Cut')).toBe(false);
        expect(learnedBy(lists.get('Charmander')!, 'Cut')).toBeUndefined();
    });

    it('gives a whole line its base form’s egg moves', () => {
        expect(learnedBy(lists.get('Charmander')!, 'Belly Drum')?.egg).toBe(true);
        expect(learnedBy(lists.get('Charizard')!, 'Belly Drum')?.egg).toBe(true);
    });

    it('names the page of Electivire’s counter for each way', () => {
        for (const [species, list] of lists) {
            const wrong = list.filter(({ levels, tm, egg, tutor }) =>
                tutor.includes('relearn') !== levels.length > 0
                || tutor.includes('egg') !== egg
                || tutor.includes('tm') !== (tm && BALANCE.tmSupply.tutorEnabled));
            expect(wrong.map(entry => entry.move.name), species).toEqual([]);
        }
    });

    it('drops his TM page, and nothing else, while the page is off', async () => {
        const supply = BALANCE.tmSupply as { tutorEnabled: boolean };
        const was = supply.tutorEnabled;
        supply.tutorEnabled = false;
        try {
            const list = await speciesMoves('Charmander');
            expect(list.some(entry => entry.tm)).toBe(true);
            expect(list.some(entry => entry.tutor.includes('tm'))).toBe(false);
            expect(list.some(entry => entry.tutor.includes('relearn'))).toBe(true);
        } finally {
            supply.tutorEnabled = was;
        }
    });

    it('turns round to who learns each move, in the order it was given', () => {
        const expected = new Map<string, MoveLearner[]>();
        for (const species of SPECIES) {
            for (const { move, ...how } of lists.get(species)!) {
                expected.set(move.id, [...(expected.get(move.id) ?? []), { species, ...how }]);
            }
        }
        expect(sorted([...learners.keys()])).toEqual(sorted([...expected.keys()]));
        for (const [id, list] of learners) expect(list, id).toEqual(expected.get(id));
        expect(learners.get('flamethrower')?.some(learner => learner.species === 'Charmander')).toBe(true);
    });

    it('has nothing for a Pokémon the dex does not know', async () => {
        expect(await speciesMoves('Notamon')).toEqual([]);
        expect((await moveLearners(['Notamon'])).size).toBe(0);
    });
});
