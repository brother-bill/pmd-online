import { BALANCE } from '../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, type SpawnEntry } from '../../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';
import { speciesInTier, tierForRatio, tierWildlife, wildlifeTiers, WILD_TIERS } from './wildlife-tiers';

const entries = (weights: number[]): SpawnEntry[] => weights.map((weight, i) => ({ species: `S${i}`, weight }));

describe('wildlife tiers (doc 69 §4.1)', () => {
    it('reads its cut points from BALANCE.gate', () => {
        expect(BALANCE.gate.wildlifeTierCuts).toEqual({ common: 0.5, uncommon: 0.2, rare: 0.08 });
    });

    it('maps r to a tier at the documented edges', () => {
        expect(tierForRatio(1)).toBe('common');
        expect(tierForRatio(0.51)).toBe('common');
        expect(tierForRatio(0.5)).toBe('uncommon');
        expect(tierForRatio(0.2)).toBe('uncommon');
        expect(tierForRatio(0.19)).toBe('rare');
        expect(tierForRatio(0.08)).toBe('rare');
        expect(tierForRatio(0.079)).toBe('veryRare');
    });

    it("tiers the generator's 10/5/1 shape as common / uncommon / rare", () => {
        const tiers = tierWildlife(entries([10, 5, 1]), 3).map(e => e.tier);
        expect(tiers).toEqual(['common', 'uncommon', 'rare']);
    });

    it('tiers EoS percentages 30/20/10/5/2 as common, common, uncommon, rare, very rare', () => {
        const tiers = tierWildlife(entries([30, 20, 10, 5, 2]), 5).map(e => e.tier);
        expect(tiers).toEqual(['common', 'common', 'uncommon', 'rare', 'veryRare']);
    });

    it('averages per-floor shares, counting a floor a species is absent from as 0', () => {
        // Floors 1-2: A alone (share 1). Floors 3-4: A and B equal (0.5 each).
        const table: SpawnEntry[] = [
            { species: 'A', weight: 10 },
            { species: 'B', weight: 10, floors: [3, 4] },
        ];
        const [a, b] = tierWildlife(table, 4);
        expect(a).toMatchObject({ species: 'A', share: 0.75, tier: 'common' });
        expect(b).toMatchObject({ species: 'B', share: 0.25, tier: 'uncommon' });
    });

    it('ignores floors that spawn nothing and adds up a species listed twice', () => {
        const table: SpawnEntry[] = [
            { species: 'A', weight: 5, floors: [1, 1] },
            { species: 'A', weight: 5, floors: [1, 1] },
            { species: 'B', weight: 10, floors: [1, 1] },
        ];
        const result = tierWildlife(table, 5);
        expect(result.map(e => e.species)).toEqual(['A', 'B']);
        expect(result.every(e => e.share === 0.5 && e.tier === 'common')).toBe(true);
    });

    it('returns nothing for an empty table or an unknown dungeon', () => {
        expect(tierWildlife([], 3)).toEqual([]);
        expect(wildlifeTiers('no-such-dungeon', DUNGEON_SPAWN_TABLES)).toEqual([]);
    });

    it('memoises per dungeon, and reads the table it is handed', () => {
        const id = DUNGEON_REGISTRY[0].id;
        expect(wildlifeTiers(id, DUNGEON_SPAWN_TABLES)).toBe(wildlifeTiers(id, DUNGEON_SPAWN_TABLES));
        // A different table is its own answer, not the memo of the real one.
        const standIn = { [id]: [{ species: 'Pikachu', weight: 1 }] };
        expect(wildlifeTiers(id, standIn).map(e => e.species)).toEqual(['Pikachu']);
        expect(wildlifeTiers(id, {})).toEqual([]);
    });

    describe('every registry dungeon', () => {
        for (const def of DUNGEON_REGISTRY) {
            const table = DUNGEON_SPAWN_TABLES[def.id];
            if (!table?.length) continue;
            it(`${def.id}: at least one common, no species twice, boss excluded`, () => {
                const tiers = wildlifeTiers(def.id, DUNGEON_SPAWN_TABLES);
                expect(tiers.length).toBeGreaterThan(0);
                expect(speciesInTier(tiers, 'common').length).toBeGreaterThanOrEqual(1);
                const names = tiers.map(e => e.species);
                expect(new Set(names).size).toBe(names.length);
                expect(tiers.every(e => WILD_TIERS.includes(e.tier))).toBe(true);
                // The boss is not a wild spawn unless the table itself lists it.
                if (!table.some(e => e.species === def.boss.species)) {
                    expect(names).not.toContain(def.boss.species);
                }
                // Sorted by tier.
                const order = tiers.map(e => WILD_TIERS.indexOf(e.tier));
                expect([...order].sort((a, b) => a - b)).toEqual(order);
            });
        }
    });

    it('covers every registry dungeon with a table', () => {
        const withTables = DUNGEON_REGISTRY.filter(d => DUNGEON_SPAWN_TABLES[d.id]?.length);
        expect(withTables.length).toBe(DUNGEON_REGISTRY.length);
    });
});
