import { describe, expect, it, vi } from 'vitest';
import { teachMoveFromTm } from './move-learn';

/**
 * The TM rule both item uses ask (doc 03 §5): the dungeon's
 * `ItemUseHandler.teachMove` and the town's `TownItemUseService`. Energy
 * Ball is in Bulbasaur's learnset and not Charmander's.
 */
describe('teachMoveFromTm', () => {
    const never = vi.fn(async () => 'Tackle');

    it('appends into a free slot without asking', async () => {
        const outcome = await teachMoveFromTm({ speciesName: 'Bulbasaur', moves: ['Tackle'] }, 'Energy Ball', never);
        expect(outcome).toEqual({ kind: 'learned', moves: ['Tackle', 'Energy Ball'], forgot: null });
        expect(never).not.toHaveBeenCalled();
    });

    it('refuses a move already known, before reading the learnset', async () => {
        const outcome = await teachMoveFromTm({ speciesName: 'Charmander', moves: ['Ember'] }, 'Ember', never);
        expect(outcome).toEqual({ kind: 'knows' });
    });

    it('refuses a species the learnset does not list', async () => {
        const outcome = await teachMoveFromTm({ speciesName: 'Charmander', moves: ['Ember'] }, 'Energy Ball', never);
        expect(outcome).toEqual({ kind: 'cannot' });
    });

    it.each(['Deoxys-Attack', 'Deoxys-Defense', 'Deoxys-Speed'])("teaches %s a TM Deoxys learns, and refuses one it does not", async speciesName => {
        const learner = { speciesName, moves: ['Wrap'] };
        expect(await teachMoveFromTm(learner, 'Ice Beam', never)).toEqual({
            kind: 'learned',
            moves: ['Wrap', 'Ice Beam'],
            forgot: null,
        });
        expect(await teachMoveFromTm(learner, 'Flamethrower', never)).toEqual({ kind: 'cannot' });
    });

    it("refuses a form with its own list a TM only its base species learns", async () => {
        expect(await teachMoveFromTm({ speciesName: 'Ninetales', moves: [] }, 'Flamethrower', never)).toMatchObject({ kind: 'learned' });
        expect(await teachMoveFromTm({ speciesName: 'Ninetales-Alola', moves: [] }, 'Flamethrower', never)).toEqual({ kind: 'cannot' });
    });

    it('a full set replaces the chosen move in place, and leaves the input alone', async () => {
        const moves = ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'];
        const outcome = await teachMoveFromTm({ speciesName: 'Bulbasaur', moves }, 'Energy Ball', async () => 'Growl');
        expect(outcome).toEqual({
            kind: 'learned',
            moves: ['Tackle', 'Energy Ball', 'Vine Whip', 'Razor Leaf'],
            forgot: 'Growl',
        });
        expect(moves).toEqual(['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf']);
    });

    it('null, undefined or a move it does not know keeps the set', async () => {
        const learner = { speciesName: 'Bulbasaur', moves: ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'] };
        for (const answer of [null, undefined, 'Hyper Beam']) {
            expect(await teachMoveFromTm(learner, 'Energy Ball', async () => answer)).toEqual({ kind: 'kept' });
        }
    });
});
