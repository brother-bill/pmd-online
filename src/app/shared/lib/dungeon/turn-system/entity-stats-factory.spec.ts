import { createEntityStats, createKecleonStats, getDefaultMoveset } from './entity-stats-factory';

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


describe('shopkeeper combat profile', () => {
    it('uses the EoS Lv90 stat row and double-speed pursuit', () => {
        const stats = createKecleonStats();
        expect(stats).toMatchObject({
            level: 90, hp: 330, maxHp: 330,
            atk: 255, def: 255, spAtk: 255, spDef: 255, travelSpeed: 2,
        });
        // Damage rebuilds species stats; every override must reach its bonus channel.
        const ordinary = createEntityStats('Kecleon', 90);
        for (const stat of ['atk', 'def', 'spAtk', 'spDef'] as const) {
            expect(ordinary[stat] + (stats.combatBonuses?.[stat] ?? 0)).toBe(255);
        }
    });
});
