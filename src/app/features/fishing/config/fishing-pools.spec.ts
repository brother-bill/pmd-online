import { Dex } from '@pkmn/dex';
import { DUNGEON_REGISTRY, dungeonLevel, type ThemeTag } from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { FISH_TIERS, type FishTier } from '../../../shared/config/fishing/fishing.config';
import { FISHING_POOLS, FISHING_THEME_POOLS } from './fishing-pools.generated';
import { hasSprite } from '../../../shared/config/sprite-coverage';
import { TAG_TYPES } from '../../../shared/config/theme-types';

/**
 * Structural proof over the generated pools (doc 27 §4): every entry can
 * actually render, tiers follow the recruitBase BST bands, no legendary is
 * in them, and every species carries the progress gate the owner set on
 * 2026-12-06 (base-stage open from the start, everything else where a
 * dungeon first spawns it).
 */
describe('fishing pools (generated)', () => {
    const allEntries = FISH_TIERS.flatMap(tier => FISHING_POOLS[tier]);

    it('covers every tier with at least one species', () => {
        for (const tier of FISH_TIERS) {
            expect(FISHING_POOLS[tier].length, tier).toBeGreaterThan(0);
        }
    });

    it('every pool entry has a real sprite (never renders as Substitute)', () => {
        for (const entry of allEntries) {
            expect(hasSprite(entry.dexNo), entry.species).toBe(true);
        }
    });

    it('every entry is well-formed (dex range, positive size, bst)', () => {
        for (const entry of allEntries) {
            expect(entry.dexNo).toBeGreaterThanOrEqual(1);
            expect(entry.dexNo).toBeLessThanOrEqual(1025);
            expect(entry.baseSizeCm).toBeGreaterThan(0);
            expect(entry.bst).toBeGreaterThan(100);
        }
    });

    it('tiers follow the recruitBase BST bands', () => {
        const bands: Record<FishTier, (bst: number) => boolean> = {
            common: bst => bst <= 320,
            uncommon: bst => bst > 320 && bst <= 420,
            rare: bst => bst > 420 && bst <= 500,
            veryRare: bst => bst > 500,
        };
        for (const tier of Object.keys(bands) as (keyof typeof bands)[]) {
            for (const entry of FISHING_POOLS[tier]) {
                expect(bands[tier](entry.bst), `${entry.species} in ${tier}`).toBe(true);
            }
        }
    });

    it('holds no legendary or mythical: they are never fishable (owner, 2026-12-06)', () => {
        const names = new Set(allEntries.map(e => e.species));
        for (const keeper of ['Suicune', 'Kyogre', 'Palkia', 'Phione', 'Manaphy', 'Keldeo', 'Volcanion', 'Tapu Fini']) {
            expect(names.has(keeper), keeper).toBe(false);
        }
    });

    it('every base-stage species is open from the first day, and nothing else is', () => {
        for (const entry of allEntries) {
            const baseStage =
                entry.stage === 'basic' || (entry.stage === 'single' && entry.bst <= 350);
            if (baseStage) expect(entry.opensAtLevel, entry.species).toBe(0);
            else expect(entry.opensAtLevel, entry.species).toBeGreaterThan(0);
        }
    });

    it('an evolved species opens where it is first recruitable: the shallowest dungeon spawning it', () => {
        const firstSpawn = new Map<string, number>();
        for (const def of DUNGEON_REGISTRY) {
            const level = dungeonLevel(def.index);
            for (const spawn of DUNGEON_SPAWN_TABLES[def.id] ?? []) {
                firstSpawn.set(spawn.species, Math.min(level, firstSpawn.get(spawn.species) ?? Infinity));
            }
        }
        for (const entry of allEntries.filter(e => e.opensAtLevel > 0)) {
            expect(entry.opensAtLevel, entry.species).toBe(firstSpawn.get(entry.species));
        }
    });

    it('clearing the first dungeon opens no fully evolved species', () => {
        // The Discord report (2026-12): a level-5 Walrein early in a save.
        for (const entry of allEntries.filter(e => e.stage === 'final')) {
            expect(entry.opensAtLevel, entry.species).toBeGreaterThan(dungeonLevel(1));
        }
        const walrein = allEntries.find(e => e.species === 'Walrein');
        expect(walrein?.opensAtLevel).toBeGreaterThan(dungeonLevel(1));
    });

    it('the common tier is never empty on the first day, so a roll always has a tier', () => {
        expect(FISHING_POOLS.common.filter(e => e.opensAtLevel === 0).length).toBeGreaterThan(0);
    });

    it('no species appears in two tiers', () => {
        const names = allEntries.map(e => e.species);
        expect(new Set(names).size).toBe(names.length);
    });
});

/**
 * The per-tag pools a dungeon's water is fished from (doc 27 §2.3). A dungeon
 * catch is saved with `origin: 'pond'`, and pmd-contracts' plausibility check
 * judges it by the pond's rules (no legendary), so every theme entry must be a
 * pond entry.
 */
describe('fishing theme pools (generated)', () => {
    const tags = Object.keys(TAG_TYPES) as ThemeTag[];

    it('has a pool for every theme tag, and no other', () => {
        expect(Object.keys(FISHING_THEME_POOLS).sort()).toEqual([...tags].sort());
    });

    it('every theme entry is the pond entry of the same tier, with a sprite', () => {
        for (const tag of tags) {
            for (const tier of FISH_TIERS) {
                for (const entry of FISHING_THEME_POOLS[tag][tier]) {
                    expect(FISHING_POOLS[tier], `${tag}: ${entry.species}`).toContainEqual(entry);
                    expect(hasSprite(entry.dexNo), `${tag}: ${entry.species}`).toBe(true);
                }
            }
        }
    });

    it("holds exactly the pond species whose other type is in the tag's list", () => {
        for (const tag of tags) {
            for (const tier of FISH_TIERS) {
                const expected = FISHING_POOLS[tier].filter(entry =>
                    Dex.species
                        .get(entry.species)
                        .types.some(type => type !== 'Water' && TAG_TYPES[tag].includes(type)),
                );
                expect(
                    FISHING_THEME_POOLS[tag][tier].map(e => e.species),
                    `${tag} ${tier}`,
                ).toEqual(expected.map(e => e.species));
            }
        }
    });
});
