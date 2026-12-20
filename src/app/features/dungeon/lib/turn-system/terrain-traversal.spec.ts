import { burnsOnTile, canEnterTile, curesBurnOnTile, traversalFor, traversalOf } from './terrain-traversal';
import { createEntityStats } from './entity-stats-factory';

describe('terrain-traversal', () => {
    it('Water types cross water but not lava', () => {
        const t = traversalFor(['Water']);
        expect(canEnterTile(1, t, 'water')).toBe(true);
        expect(canEnterTile(1, t, 'lava')).toBe(false);
        expect(canEnterTile(0, t, 'water')).toBe(false);
    });

    it('Fire types cross lava without burning, not water', () => {
        const t = traversalFor(['Fire']);
        expect(canEnterTile(1, t, 'lava')).toBe(true);
        expect(canEnterTile(1, t, 'water')).toBe(false);
        expect(burnsOnTile(1, t, 'lava')).toBe(false);
    });

    it('airborne (Flying or Levitate) crosses both, burns on lava unless Fire', () => {
        const flying = traversalFor(['Normal', 'Flying']);
        expect(canEnterTile(1, flying, 'water')).toBe(true);
        expect(canEnterTile(1, flying, 'lava')).toBe(true);
        expect(burnsOnTile(1, flying, 'lava')).toBe(true);

        const levitator = traversalFor(['Psychic'], ['Levitate']);
        expect(canEnterTile(1, levitator, 'water')).toBe(true);
        expect(burnsOnTile(1, levitator, 'lava')).toBe(true);

        const fireFlyer = traversalFor(['Fire', 'Flying']);
        expect(burnsOnTile(1, fireFlyer, 'lava')).toBe(false);
    });

    it('Ghost types phase through walls and cross liquids and chasms', () => {
        const t = traversalFor(['Ghost']);
        expect(canEnterTile(0, t, 'water')).toBe(true);
        expect(canEnterTile(1, t, 'water')).toBe(true);
        expect(canEnterTile(1, t, 'lava')).toBe(true);
        expect(canEnterTile(1, t, 'chasm')).toBe(true);
    });

    it('a chasm is a hole, not a liquid: fliers and Ghosts only', () => {
        // Doc 30 §1.3 (owner 2026-12-20, #7048 (c)). Swimming and
        // fire-walking are irrelevant to a gap in the floor; flight crosses
        // it, and so does a Ghost's intangible mobility, as in Explorers of
        // Sky (`CannotStandOnTileNoMonsterCheck`). Falling in is not
        // modelled, so it is simply impassable to the rest.
        expect(canEnterTile(1, traversalFor(['Normal', 'Flying']), 'chasm')).toBe(true);
        expect(canEnterTile(1, traversalFor(['Psychic'], ['Levitate']), 'chasm')).toBe(true);
        expect(canEnterTile(1, traversalFor(['Ghost']), 'chasm')).toBe(true);
        expect(canEnterTile(1, traversalFor(['Ghost', 'Dark']), 'chasm')).toBe(true);
        expect(canEnterTile(1, traversalFor(['Water']), 'chasm')).toBe(false);
        expect(canEnterTile(1, traversalFor(['Fire']), 'chasm')).toBe(false);
        expect(canEnterTile(1, traversalFor(['Normal']), 'chasm')).toBe(false);
        // …and a Ghost still phases through the WALL beside the chasm
        expect(canEnterTile(0, traversalFor(['Ghost']), 'chasm')).toBe(true);
        // Nothing burns on one, flier or Ghost
        expect(burnsOnTile(1, traversalFor(['Normal', 'Flying']), 'chasm')).toBe(false);
        expect(burnsOnTile(1, traversalFor(['Ghost']), 'chasm')).toBe(false);
    });

    it('grounded mons only walk plain floor', () => {
        const t = traversalFor(['Normal']);
        expect(canEnterTile(0, t, 'water')).toBe(false);
        expect(canEnterTile(1, t, 'water')).toBe(false);
        expect(canEnterTile(2, t, 'water')).toBe(true);
        // burn only applies to lava secondary tiles
        expect(burnsOnTile(2, t, 'lava')).toBe(false);
        expect(burnsOnTile(1, t, 'water')).toBe(false);
    });

    it('water washes a burn off: only a water secondary tile, never lava, a chasm, floor or wall', () => {
        // #7048 (owner 2026-12-20). EoS reads no mobility for the cure, so
        // the rule takes no traversal: whoever lands there is cured.
        expect(curesBurnOnTile(1, 'water')).toBe(true);
        expect(curesBurnOnTile(1, 'lava')).toBe(false);
        expect(curesBurnOnTile(1, 'chasm')).toBe(false);
        expect(curesBurnOnTile(2, 'water')).toBe(false);
        expect(curesBurnOnTile(0, 'water')).toBe(false);
        // A tile never both burns and cures, whoever stands on it.
        for (const types of [['Normal'], ['Water'], ['Fire'], ['Ghost'], ['Normal', 'Flying']]) {
            const t = traversalFor(types);
            for (const kind of ['water', 'lava', 'chasm'] as const) {
                expect(burnsOnTile(1, t, kind) && curesBurnOnTile(1, kind)).toBe(false);
            }
        }
    });

    it('traversalOf survives stats-less probe objects (grounded default)', () => {
        // AI lookahead once passed {id:'check'} stubs into canMoveTo — a
        // crash here killed the whole turn loop. Must degrade, not throw.
        expect(traversalOf(undefined).water).toBe(false);
        expect(traversalOf({} as never).walls).toBe(false);
        expect(canEnterTile(2, traversalOf(undefined), 'water')).toBe(true);
    });

    it('traversalOf backfills stats missing the field (old snapshots)', () => {
        const stats = { types: ['Water'] as string[], ability: undefined };
        const t = traversalOf(stats);
        expect(t.water).toBe(true);
        expect(stats).toHaveProperty('traversal');
        // memoized: same object on second call
        expect(traversalOf(stats)).toBe(t);
    });

    it('createEntityStats derives traversal from real species data', () => {
        expect(createEntityStats('Piplup', 5).traversal?.water).toBe(true);
        expect(createEntityStats('Piplup', 5).traversal?.lava).toBe(false);
        expect(createEntityStats('Charmander', 5).traversal?.lava).toBe(true);
        expect(createEntityStats('Gastly', 5).traversal?.walls).toBe(true);
        expect(createEntityStats('Pidgey', 5).traversal?.water).toBe(true); // flying
        expect(createEntityStats('Bidoof', 5).traversal?.water).toBe(false);
        // Gengar is Cursed Body now (#7033), not Levitate: it keeps walls
        // as a Ghost,
        expect(createEntityStats('Gengar', 5).traversal?.walls).toBe(true);
        // and still crosses a chasm on its Ghost type (#7048 (c)).
        expect(createEntityStats('Gengar', 5).traversal?.chasm).toBe(true);
        // Chasm rides the same derivation: flight or Ghost type
        expect(createEntityStats('Pidgey', 5).traversal?.chasm).toBe(true);
        expect(createEntityStats('Bronzor', 5).traversal?.chasm).toBe(true); // Levitate
        expect(createEntityStats('Gastly', 5).traversal?.chasm).toBe(true);
        // A Ghost with no Levitate crosses on its type alone
        expect(createEntityStats('Shuppet', 5).traversal?.chasm).toBe(true);
        expect(createEntityStats('Piplup', 5).traversal?.chasm).toBe(false);
    });
});
