import { getDefaultMoveset } from './entity-stats-factory';

describe('getDefaultMoveset', () => {
    it('only rolls level-up moves learnable at or below the level', async () => {
        const moves = await getDefaultMoveset('Dratini', 5);

        expect(moves.length).toBeGreaterThan(0);
        expect(moves.length).toBeLessThanOrEqual(4);
        // High-level / TM / egg nukes must never appear on a low-level spawn
        expect(moves).not.toContain('Draco Meteor');
        expect(moves).not.toContain('Outrage');
        expect(moves).not.toContain('Hyper Beam');
    });

    it('gives higher-level spawns their later learnset moves', async () => {
        const low = await getDefaultMoveset('Charmander', 4);
        const high = await getDefaultMoveset('Charmander', 40);

        expect(low).not.toContain('Flamethrower');
        // The rolled window (last 4 learned) must shift as the level rises
        expect(high).not.toEqual(low);
    });

    it('falls back to Tackle for unknown species', async () => {
        const moves = await getDefaultMoveset('NotARealPokemon', 10);
        expect(moves).toEqual(['Tackle']);
    });
});
