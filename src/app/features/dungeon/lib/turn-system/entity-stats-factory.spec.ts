import {
    createEntityStats,
    createKecleonStats,
    createRosterStats,
    getDefaultMoveset,
    reformStats,
} from './entity-stats-factory';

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

/**
 * The same body in another forme (2026-12-04, player report: a Mega kept its
 * form after its stone came off). Mega Evolution and its end both go
 * through `reformStats`, so these pin the round trip the report needed.
 */
describe('reformStats', () => {
    function charizard() {
        // Level 30, two vitamins and a Power Band's +5 Attack on top.
        const stats = createRosterStats({
            species: 'Charizard',
            dexNo: 6,
            level: 30,
            xp: 1234,
            iq: 40,
            gender: 'F',
            statBoosts: { atk: 3, spDef: 2 },
        });
        stats.atk += 5;
        return stats;
    }

    it('moves only the species share of each stat, at the body\'s level', () => {
        const base = charizard();
        const mega = reformStats(base, 'Charizard', 'Charizard-Mega-X');
        const speciesBase = createEntityStats('Charizard', 30);
        const speciesMega = createEntityStats('Charizard-Mega-X', 30);

        for (const key of ['atk', 'def', 'spAtk', 'spDef', 'speed'] as const) {
            expect(mega[key] - base[key]).toBe(speciesMega[key] - speciesBase[key]);
        }
        expect(mega.atk).toBeGreaterThan(base.atk);
        expect(mega.types).toEqual(['Fire', 'Dragon']);
        expect(mega.ability).toBe('Tough Claws');
    });

    it('keeps what is not a species number: XP, IQ, gender, stages, bonuses', () => {
        const base = charizard();
        base.statStages = { ...base.statStages, atk: 2 };
        const mega = reformStats(base, 'Charizard', 'Charizard-Mega-X');

        expect(mega.xp).toBe(1234);
        expect(mega.iq).toBe(40);
        expect(mega.gender).toBe('F');
        expect(mega.level).toBe(30);
        expect(mega.statStages.atk).toBe(2);
        expect(mega.combatBonuses).toEqual(base.combatBonuses);
    });

    it('a round trip gives back the body it started from', () => {
        const base = charizard();
        const back = reformStats(reformStats(base, 'Charizard', 'Charizard-Mega-X'), 'Charizard-Mega-X', 'Charizard');

        expect(back).toEqual(base);
    });

    it('HP keeps its fraction, and a fainted body stays down', () => {
        const base = charizard();
        base.hp = Math.round(base.maxHp / 2);
        const mega = reformStats(base, 'Charizard', 'Charizard-Mega-Y');
        expect(mega.hp / mega.maxHp).toBeCloseTo(base.hp / base.maxHp, 1);

        base.hp = 0;
        expect(reformStats(base, 'Charizard', 'Charizard-Mega-Y').hp).toBe(0);
    });

    it('takes the new forme\'s terrain, plus crossings an IQ skill gave the old one', () => {
        const base = createEntityStats('Ampharos', 30);
        expect(base.traversal?.water).toBe(false);
        // All-Terrain Hiker's water and lava, on a forme that cannot swim.
        base.traversal = { ...base.traversal!, water: true, lava: true };

        const mega = reformStats(base, 'Ampharos', 'Ampharos-Mega');
        expect(mega.types).toEqual(['Electric', 'Dragon']);
        expect(mega.traversal).toMatchObject({ water: true, lava: true, walls: false });
    });
});
