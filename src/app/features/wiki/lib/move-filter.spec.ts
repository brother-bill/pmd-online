import { moveFacts, moveLearners } from './move-facts';
import { asksWhoLearns, filterMoves, isFiltered, NO_MOVE_FILTERS, type MoveFilters, type MoveLearners } from './move-filter';

const NOBODY: MoveLearners = new Map();
const names = (filters: Partial<MoveFilters>, learners = NOBODY) =>
    filterMoves(moveFacts(), { ...NO_MOVE_FILTERS, ...filters }, learners).map(move => move.name);

describe('the move list’s filters', () => {
    it('lists every move with none set', () => {
        expect(names({})).toHaveLength(moveFacts().length);
        expect(isFiltered(NO_MOVE_FILTERS)).toBe(false);
        expect(isFiltered({ ...NO_MOVE_FILTERS, how: 'egg' })).toBe(true);
    });

    it('finds a name by any part, whatever its case, spaces and hyphens', () => {
        for (const name of ['will-o-wisp', 'Will O Wisp', 'willowisp', 'o-wis']) {
            expect(names({ name }), name).toEqual(['Will-O-Wisp']);
        }
        expect(names({ name: 'no such move' })).toEqual([]);
    });

    it('narrows by type, range and category together', () => {
        const found = filterMoves(moveFacts(), { ...NO_MOVE_FILTERS, type: 'Fire', range: 'front-10', category: 'Special' }, NOBODY);
        expect(found.map(move => move.name)).toContain('Flamethrower');
        for (const move of found) expect(move).toMatchObject({ type: 'Fire', range: 'front-10', category: 'Special' });
    });

    it('asks who learns a move only for the last two, and answers them from the game’s own lists', async () => {
        expect(asksWhoLearns({ ...NO_MOVE_FILTERS, name: 'a', type: 'Fire', range: 'room', category: 'Status' })).toBe(false);
        const learners = await moveLearners(['Charmander', 'Squirtle']);
        const fire = names({ type: 'Fire', learnedBy: 'Charmander' }, learners);
        expect(fire).toContain('Ember');
        expect(fire).not.toContain('Blaze Kick');
        const byLevel = names({ learnedBy: 'Charmander', how: 'level' }, learners);
        expect(byLevel).toContain('Ember');
        // A Charmander gets it from a TM, never from its egg list.
        expect(names({ learnedBy: 'Charmander', how: 'tm' }, learners)).toContain('Fire Blast');
        expect(names({ learnedBy: 'Charmander', how: 'egg' }, learners)).not.toContain('Fire Blast');
        // Without a Pokémon it is anybody's way.
        const anyLevel = names({ how: 'level' }, learners);
        expect(anyLevel).toEqual(expect.arrayContaining([...byLevel, 'Water Gun']));
        expect(anyLevel).not.toContain('Blaze Kick');
    });
});
