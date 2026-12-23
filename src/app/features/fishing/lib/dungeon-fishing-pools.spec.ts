import { mulberry32 } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import {
    FISH_TIERS,
    fishOpen,
    type FishPoolEntry,
    type FishTier,
} from '../../../shared/config/fishing/fishing.config';
import { withGameplayRng } from '../../../shared/lib/util/rng';
import { FISHING_POOLS, FISHING_THEME_POOLS } from '../config/fishing-pools.generated';
import { dungeonFishingPools } from './dungeon-fishing-pools';
import { rollBite } from './fishing-roll';

function names(pools: Record<FishTier, readonly FishPoolEntry[]>): string[] {
    return FISH_TIERS.flatMap(tier => pools[tier].map(entry => entry.species));
}

/** A registry dungeon, checked to still wear the tags the test is about. */
function dungeon(id: string, themeTags: readonly string[]) {
    const def = getDungeonById(id);
    if (!def) throw new Error(`no dungeon '${id}'`);
    expect(def.themeTags, id).toEqual(themeTags);
    return def;
}

describe('dungeonFishingPools', () => {
    it('a water dungeon with a second tag fishes that tag: Craggy Coast (water, rock)', () => {
        const caught = names(dungeonFishingPools(dungeon('craggy-coast', ['water', 'rock'])));
        expect(caught).toEqual(expect.arrayContaining(['Wooper', 'Barboach', 'Binacle']));
        // Pure Water, and Water with a type neither tag lists.
        expect(caught).not.toContain('Magikarp');
        expect(caught).not.toContain('Lotad');
    });

    it('a water-only dungeon fishes the whole pond: Stormy Sea', () => {
        expect(dungeonFishingPools(dungeon('stormy-sea', ['water']))).toBe(FISHING_POOLS);
    });

    it('a cave dungeon fishes the cave tag alone: Western Cave', () => {
        const pools = dungeonFishingPools(dungeon('western-cave', ['cave']));
        for (const tier of FISH_TIERS) {
            expect(pools[tier], tier).toEqual(FISHING_THEME_POOLS.cave[tier]);
        }
        expect(names(pools)).toContain('Wooper');
        expect(names(pools)).not.toContain('Magikarp');
    });

    it('two tags are joined, each species once and in the pond order: Chasm Cave (cave, poison)', () => {
        const pools = dungeonFishingPools(dungeon('chasm-cave', ['cave', 'poison']));
        const either = new Set([
            ...names(FISHING_THEME_POOLS.cave),
            ...names(FISHING_THEME_POOLS.poison),
        ]);
        expect(names(pools)).toEqual(names(FISHING_POOLS).filter(name => either.has(name)));
        // Skrelp (Poison) is in both tags; Surskit (Bug) only in poison, Wooper only in cave.
        expect(names(pools).filter(name => name === 'Skrelp')).toHaveLength(1);
        expect(names(pools)).toEqual(expect.arrayContaining(['Surskit', 'Wooper']));
    });

    it('a dungeon with no common Water species of its own fishes the whole pond: Electric Maze', () => {
        const def = dungeon('electric-maze', ['electric']);
        expect(FISHING_THEME_POOLS.electric.common).toEqual([]);
        expect(dungeonFishingPools(def)).toBe(FISHING_POOLS);
    });

    it('an unknown dungeon fishes the whole pond', () => {
        expect(dungeonFishingPools(undefined)).toBe(FISHING_POOLS);
    });

    it('every registry dungeon has a common species open before the first clear, all from the pond', () => {
        const pond = new Set(names(FISHING_POOLS));
        for (const def of DUNGEON_REGISTRY) {
            const pools = dungeonFishingPools(def);
            expect(pools.common.some(entry => fishOpen(entry, 0)), def.id).toBe(true);
            expect(names(pools).every(name => pond.has(name)), def.id).toBe(true);
        }
    });

    it('a cast at progress level 0 always rolls something from the pool', () => {
        const pools = dungeonFishingPools(dungeon('craggy-coast', ['water', 'rock']));
        const inPool = new Set(names(pools));
        withGameplayRng(mulberry32(7155), () => {
            for (let cast = 0; cast < 200; cast++) {
                const roll = rollBite({ rod: 'old', pools, progressLevel: 0 });
                if (roll.kind === 'pokemon') expect(inPool.has(roll.entry.species)).toBe(true);
            }
        });
    });
});
