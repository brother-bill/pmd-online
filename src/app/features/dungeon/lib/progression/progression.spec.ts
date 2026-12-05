import { levelForXp, shareXp, xpForLevel, xpToNextLevel, xpYield } from '../../../../shared/lib/xp-engine/xp-engine';
import { applyLevelUps } from './level-up';
import { movesLearnedAtLevel } from './move-learn';
import { applyPermanentBoosts, createEntityStats } from '../turn-system/entity-stats-factory';
import {
    DUNGEON_REGISTRY,
    bossLevel,
    clampSpawnLevel,
    dungeonLevel,
    enemyLevelForFloor,
    recommendedLevel,
} from '../../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';

describe('xp-engine', () => {
    it('yields BST- and level-scaled XP', () => {
        // BST 300 → baseExp 300²/1500 = 60; level 10 → floor(60 × (10 + 6) / 100) + 1 = 10
        // (level offset 6, divisor 100, flat +1 — see xpYield docs)
        expect(xpYield(300, 10)).toBe(10);
        expect(xpYield(300, 1)).toBe(5);
    });

    it('pays a Lv 5 starter a real share of its bar for a Tiny Woods B1F kill', () => {
        // Owner report 2026-11-03: ~2% of the bar per kill (2 of the 91 XP
        // from Lv 5 to 6). B1F enemies are Lv 3; the weighted average over
        // the floor's spawn table is now 4.2 XP — under 22 kills a level.
        const dl = dungeonLevel(1);
        const floors = DUNGEON_REGISTRY[0].floors;
        const table = DUNGEON_SPAWN_TABLES['tiny-woods'].filter(e => !e.floors || e.floors[0] <= 1);
        const weight = table.reduce((sum, e) => sum + e.weight, 0);
        const average = table.reduce((sum, e) => {
            const bst = Object.values(getPMDSpecies(e.species)!.baseStats).reduce((a, b) => a + b, 0);
            return sum + e.weight * xpYield(bst, enemyLevelForFloor(dl, 1, floors), 5);
        }, 0) / weight;
        const bar = xpForLevel(6) - xpForLevel(5);
        expect(average / bar).toBeGreaterThanOrEqual(0.045);
        // A Lv 3 Wurmple (BST 195, base 25): floor(25 × 9 × 0.745 / 100) + 1 = 2
        expect(xpYield(195, 3, 5)).toBe(2);
    });

    it('scales by receiver level (Gen 5/7 scaled experience)', () => {
        // Equal levels → factor 1, same as the two-arg form
        expect(xpYield(300, 10, 10)).toBe(xpYield(300, 10));
        // Overleveled receiver gets less, underleveled gets more
        expect(xpYield(300, 10, 20)).toBeLessThan(xpYield(300, 10));
        expect(xpYield(300, 10, 5)).toBeGreaterThan(xpYield(300, 10));
        // Monotonic damping: more overleveled → strictly less (until the floor)
        expect(xpYield(300, 3, 13)).toBeLessThan(xpYield(300, 3, 8));
        // Never zero, even massively overleveled (floor(0) + 1)
        expect(xpYield(200, 1, 100)).toBe(1);
    });

    it('gives the killer full XP and others half', () => {
        expect(shareXp(100, true)).toBe(100);
        expect(shareXp(100, false)).toBe(50);
        expect(shareXp(1, false)).toBe(1); // never zero
    });

    it('inverts the medium-fast curve', () => {
        expect(xpForLevel(10)).toBe(1000);
        expect(levelForXp(1000)).toBe(10);
        expect(levelForXp(999)).toBe(9);
        expect(levelForXp(0)).toBe(1);
        expect(levelForXp(101 ** 3)).toBe(100); // cap
    });
});

describe('xpToNextLevel', () => {
    it('counts what is left from the real total to the next level', () => {
        // 5³ = 125 to 6³ = 216
        expect(xpToNextLevel(5, 170)).toEqual({ level: 5, next: 6, remaining: 46, into: 45, span: 91 });
        expect(xpToNextLevel(5, 125)?.remaining).toBe(91);
        expect(xpToNextLevel(5, 215)?.remaining).toBe(1);
    });

    it('reads the level off the XP, so a capped body or a pending level-up counts from its real level', () => {
        // Capped at 5 with 1165 banked: really Lv 10 (1000), 11 is 1331.
        expect(xpToNextLevel(5, 1165)).toEqual({ level: 10, next: 11, remaining: 166, into: 165, span: 331 });
    });

    it('starts a body with no XP at its level, and has nothing to say at the top', () => {
        expect(xpToNextLevel(7, undefined)?.remaining).toBe(xpForLevel(8) - xpForLevel(7));
        expect(xpToNextLevel(100, xpForLevel(100))).toBeNull();
    });
});

describe('first-clear progression simulation', () => {
    const DUNGEONS_TO_SIMULATE = 20;
    const KILLS_PER_FLOOR = 4;
    const STARTING_LEVEL = 5;

    function bstOf(species: string): number {
        const data = getPMDSpecies(species);
        return data ? Object.values(data.baseStats).reduce((sum, value) => sum + value, 0) : 300;
    }

    function simulateFirstClears(): { levels: number[]; xpPerClear: number[] } {
        let xp = xpForLevel(STARTING_LEVEL);
        const levels: number[] = [];
        const xpPerClear: number[] = [];

        for (const dungeon of DUNGEON_REGISTRY.slice(0, DUNGEONS_TO_SIMULATE)) {
            const before = xp;
            const dl = dungeonLevel(dungeon.index);
            const table = DUNGEON_SPAWN_TABLES[dungeon.id];

            for (let floor = 1; floor <= dungeon.floors; floor++) {
                const entries = table.filter(
                    entry => !entry.floors || (floor >= entry.floors[0] && floor <= entry.floors[1]),
                );
                const weight = entries.reduce((sum, entry) => sum + entry.weight, 0);

                for (let kill = 0; kill < KILLS_PER_FLOOR; kill++) {
                    const receiverLevel = levelForXp(xp);
                    const averageGain = entries.reduce((sum, entry) => {
                        const enemyLevel = entry.level === undefined
                            ? enemyLevelForFloor(dl, floor, dungeon.floors)
                            : clampSpawnLevel(entry.level, dl, floor, dungeon.floors);
                        return sum + entry.weight * xpYield(bstOf(entry.species), enemyLevel, receiverLevel);
                    }, 0) / weight;
                    xp += Math.max(1, Math.round(averageGain));
                }
            }

            for (let boss = 0; boss < (dungeon.boss.count ?? 1); boss++) {
                xp += xpYield(bstOf(dungeon.boss.species), bossLevel(dl), levelForXp(xp));
            }

            levels.push(levelForXp(xp));
            xpPerClear.push(xp - before);
        }

        return { levels, xpPerClear };
    }

    it('levels the starter during its first Tiny Woods clear', () => {
        // The doc 03 §5 failure the flat +1 was added for: a whole first
        // clear without a level-up (it recurred when Tiny Woods went to 3F).
        expect(simulateFirstClears().levels[0]).toBeGreaterThan(STARTING_LEVEL);
    });

    it('keeps a typical first-clear lead within three levels of the next dungeon', () => {
        const result = simulateFirstClears();

        for (let i = 0; i < result.levels.length - 1; i++) {
            const lead = result.levels[i];
            const nextRecommended = recommendedLevel(i + 2);
            expect(
                Math.abs(lead - nextRecommended),
                JSON.stringify({
                    dungeon: i + 1,
                    lead,
                    nextRecommended,
                    xpEarned: result.xpPerClear[i],
                }),
            ).toBeLessThanOrEqual(3);
        }
    });
});

describe('applyLevelUps', () => {
    it('recomputes stats at the new level and grows current HP by the max-HP delta', () => {
        const stats = createEntityStats('Charmander', 5);
        stats.hp -= 3; // took some damage
        const damagedHp = stats.hp;
        const oldMax = stats.maxHp;
        const oldAtk = stats.atk;

        const result = applyLevelUps(stats, 'Charmander', 10);

        expect(result.levelsGained).toBe(5);
        expect(stats.level).toBe(10);
        expect(stats.maxHp).toBeGreaterThan(oldMax);
        expect(stats.atk).toBeGreaterThan(oldAtk);
        // Damage is preserved: hp rose exactly by the max-HP gain
        expect(stats.hp).toBe(damagedHp + result.hpGained);
        expect(stats.maxHp - stats.hp).toBe(3);
    });

    it('is a no-op for equal or lower levels', () => {
        const stats = createEntityStats('Charmander', 10);
        const result = applyLevelUps(stats, 'Charmander', 10);
        expect(result.levelsGained).toBe(0);
    });

    it('preserves flat bonuses (vitamins, held items) across the level-up', () => {
        // The regression this guards: a recompute-from-base level-up silently
        // wiped vitamin/held/Brick-Tough bonuses sitting on the entity.
        const boosted = createEntityStats('Charmander', 5);
        const plain = createEntityStats('Charmander', 5);
        boosted.atk += 3; // e.g. three Proteins (or a Power Band)
        boosted.maxHp += 10; // e.g. Brick Tough
        boosted.hp = boosted.maxHp;

        applyLevelUps(boosted, 'Charmander', 12);
        applyLevelUps(plain, 'Charmander', 12);

        expect(boosted.atk).toBe(plain.atk + 3);
        expect(boosted.maxHp).toBe(plain.maxHp + 10);
    });

    it('matches a from-scratch build exactly when the entity has no bonuses', () => {
        const leveled = createEntityStats('Charmander', 5);
        applyLevelUps(leveled, 'Charmander', 20);
        const fresh = createEntityStats('Charmander', 20);
        expect(leveled.atk).toBe(fresh.atk);
        expect(leveled.def).toBe(fresh.def);
        expect(leveled.spAtk).toBe(fresh.spAtk);
        expect(leveled.spDef).toBe(fresh.spDef);
        expect(leveled.speed).toBe(fresh.speed);
        expect(leveled.maxHp).toBe(fresh.maxHp);
    });
});

describe('applyPermanentBoosts (vitamin persistence, doc 06 §4)', () => {
    it('adds each boost on top of computed stats; maxHp raises current HP too', () => {
        const stats = createEntityStats('Charmander', 5);
        const baseAtk = stats.atk;
        const baseMax = stats.maxHp;
        const baseHp = stats.hp;
        applyPermanentBoosts(stats, { atk: 2, maxHp: 5 });
        expect(stats.atk).toBe(baseAtk + 2);
        expect(stats.maxHp).toBe(baseMax + 5);
        expect(stats.hp).toBe(baseHp + 5);
    });

    it('is a no-op for undefined or empty boosts', () => {
        const stats = createEntityStats('Charmander', 5);
        const snapshot = { ...stats };
        applyPermanentBoosts(stats, undefined);
        applyPermanentBoosts(stats, {});
        expect(stats.atk).toBe(snapshot.atk);
        expect(stats.maxHp).toBe(snapshot.maxHp);
    });
});

describe('movesLearnedAtLevel', () => {
    it('returns exactly the PMD (Explorers of Sky) level-up moves for that level', async () => {
        // EoS learnset (not mainline): Ember @7, Dragon Rage @16.
        expect(await movesLearnedAtLevel('Charmander', 7)).toEqual(['Ember']);
        expect(await movesLearnedAtLevel('Charmander', 16)).toEqual(['Dragon Rage']);
        expect(await movesLearnedAtLevel('Charmander', 4)).toEqual([]); // nothing at 4 in EoS
    });

    it('returns L1 moves at level 1', async () => {
        const moves = await movesLearnedAtLevel('Charmander', 1);
        expect(moves).toContain('Scratch');
        expect(moves).toContain('Growl');
    });

    it('returns empty for unknown species', async () => {
        expect(await movesLearnedAtLevel('NotARealPokemon', 5)).toEqual([]);
    });
});
