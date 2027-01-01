import { BALANCE } from '../../../../shared/config/balance.config';
import {
    EOS_MEDIAN_BASE_EXP,
    baseExpOf,
    eosExpToGame,
    eosKillExp,
    levelForXp,
    mainSeriesExp,
    xpForLevel,
    xpToNextLevel,
    xpTotal,
    xpYield,
} from '../../../../shared/lib/xp-engine/xp-engine';
import { DERIVED_BASE_EXP, EOS_BASE_EXP, EOS_EXP_CURVE } from '../../../../shared/lib/xp-engine/eos-exp.generated';
import { applyLevelUps } from './level-up';
import { movesLearnedAtLevel } from './move-learn';
import { levelUpLearnset } from '../../../../shared/lib/pokemon-data';
import { applyPermanentBoosts, createEntityStats } from '../turn-system/entity-stats-factory';
import {
    DUNGEON_REGISTRY,
    clampSpawnLevel,
    dungeonBossLevel,
    dungeonEnemyLevel,
    dungeonExpLadderScale,
    dungeonLevel,
} from '../../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../../config/dungeon-spawn-tables.generated';

describe('xp-engine', () => {
    it("pays EoS's GetExp: base + floor(base × (level − 1) / 10)", () => {
        // Beach Cave's table (Explorers, Mystery Dungeon Franchise Wiki): what each kill paid.
        expect(eosKillExp(baseExpOf('Corsola'), 2)).toBe(13);
        expect(eosKillExp(baseExpOf('Kabuto'), 1)).toBe(11);
        expect(eosKillExp(baseExpOf('Shellder'), 1)).toBe(9);
        expect(eosKillExp(baseExpOf('Shellos-East'), 2)).toBe(16);
        expect(eosKillExp(10, 21)).toBe(30);
    });

    it("reads EoS's base EXP, a forme's from its species, and a derived one for a species EoS never had", () => {
        expect(baseExpOf('Corsola')).toBe(EOS_BASE_EXP['Corsola']);
        expect(baseExpOf('Unown')).toBe(4);
        // Rotom's appliances and a regional form are not in EoS's table: the species' row.
        expect(EOS_BASE_EXP['Rotom-Wash']).toBeUndefined();
        expect(baseExpOf('Rotom-Wash')).toBe(EOS_BASE_EXP['Rotom']);
        expect(baseExpOf('Rattata-Alola')).toBe(EOS_BASE_EXP['Rattata']);
        // Fomantis is Alola's: never in EoS, so the derived row.
        expect(EOS_BASE_EXP['Fomantis']).toBeUndefined();
        expect(baseExpOf('Fomantis')).toBe(DERIVED_BASE_EXP['Fomantis']);
        expect(baseExpOf('Not A Pokemon')).toBe(EOS_MEDIAN_BASE_EXP);
    });

    it("moves the receiver through its level as far as EoS's award moves a Pokémon through EoS's", () => {
        // EoS's whole Lv 5 → 6 step is our whole 125 → 216.
        expect(eosExpToGame(xpForLevel(5), EOS_EXP_CURVE[5] - EOS_EXP_CURVE[4])).toBe(xpForLevel(6) - xpForLevel(5));
        // Across two levels: EoS Lv 5 → 7 is our 125 → 343.
        expect(eosExpToGame(xpForLevel(5), EOS_EXP_CURVE[6] - EOS_EXP_CURVE[4])).toBe(xpForLevel(7) - xpForLevel(5));
        // Half of EoS's Lv 20 step is half of ours.
        const half = (EOS_EXP_CURVE[20] - EOS_EXP_CURVE[19]) / 2;
        expect(eosExpToGame(xpForLevel(20), half)).toBe(Math.round((xpForLevel(21) - xpForLevel(20)) / 2));
        // Never 0 for a real award, 0 for none.
        expect(eosExpToGame(xpForLevel(99), 1)).toBe(1);
        expect(eosExpToGame(xpForLevel(5), 0)).toBe(0);
    });

    it('takes as many kills per level as EoS does, whatever the receiver level', () => {
        for (const level of [5, 8, 15, 30, 60]) {
            const award = eosKillExp(60, level);
            const eosKills = Math.ceil((EOS_EXP_CURVE[level] - EOS_EXP_CURVE[level - 1]) / award);
            let xp = xpForLevel(level);
            let kills = 0;
            while (levelForXp(xp) === level) {
                xp += eosExpToGame(xp, award);
                kills++;
            }
            expect(Math.abs(kills - eosKills), `Lv ${level}`).toBeLessThanOrEqual(1);
        }
    });

    it("pays a share of EoS's award where a run has one, converted at the receiver's total", () => {
        const award = eosKillExp(baseExpOf('Wurmple'), 3);
        for (const xp of [xpForLevel(5), xpForLevel(12) + 40, xpForLevel(40)]) {
            expect(xpYield('Wurmple', 3, xp, BALANCE.eosExpLadderScale)).toBe(eosExpToGame(xp, award * BALANCE.eosExpLadderScale));
            expect(xpYield('Wurmple', 3, xp, 1)).toBe(eosExpToGame(xp, award));
        }
    });

    it("pays the main games' formula where it has none: less above the foe's level, more below it (owner 2026-12-26)", () => {
        const base = baseExpOf('Machoke');
        // Between equals the level term is 1.
        expect(mainSeriesExp(base, 70, 70)).toBeCloseTo((BALANCE.expFormula.scale * base * 70) / 7, 10);
        // A level-25 teammate beside a level-70 leader, on a level-70 foe.
        expect(xpYield('Machoke', 70, xpForLevel(70))).toBe(55);
        expect(xpYield('Machoke', 70, xpForLevel(25))).toBe(133);
        for (let own = 2; own <= 100; own++) {
            expect(mainSeriesExp(base, 50, own), `Lv ${own}`).toBeLessThan(mainSeriesExp(base, 50, own - 1));
        }
        // The level is the one the receiver's total gives, wherever in it the total stands.
        expect(xpYield('Machoke', 70, xpForLevel(26) - 1)).toBe(133);
    });

    it('pays a Lv 5 starter a real share of its bar for a Tiny Woods B1F kill', () => {
        // Owner report 2026-11-03: ~2% of the bar per kill (2 of the 91 XP
        // from Lv 5 to 6), so 45 kills a level. On EoS's numbers, scaled to
        // the ladder, it is under ten kills a level: Beach Cave pays a Lv 5
        // an eighth of EoS's bar a kill.
        const def = DUNGEON_REGISTRY[0];
        const table = DUNGEON_SPAWN_TABLES['tiny-woods'].filter(e => !e.floors || e.floors[0] <= 1);
        const weight = table.reduce((sum, e) => sum + e.weight, 0);
        const average = table.reduce(
            (sum, e) => sum + e.weight * xpYield(e.species, dungeonEnemyLevel(def, 1), xpForLevel(5), dungeonExpLadderScale(def)),
            0,
        ) / weight;
        expect(average / (xpForLevel(6) - xpForLevel(5))).toBeGreaterThanOrEqual(0.1);
    });

    it('inverts the medium-fast curve', () => {
        expect(xpForLevel(10)).toBe(1000);
        expect(levelForXp(1000)).toBe(10);
        expect(levelForXp(999)).toBe(9);
        expect(levelForXp(0)).toBe(1);
        expect(levelForXp(101 ** 3)).toBe(100); // cap
    });
});

describe('xpTotal', () => {
    it('is the total held, and the floor of the level for one never written or below it', () => {
        expect(xpTotal(30, 27_500)).toBe(27_500);
        expect(xpTotal(30, undefined)).toBe(27_000);
        expect(xpTotal(30, 0)).toBe(27_000);
        expect(xpTotal(30, 12)).toBe(27_000);
        // Capped at 30 with a real total of Lv 40: the real total stands.
        expect(xpTotal(30, 64_100)).toBe(64_100);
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
    /** The dungeons doc 02 §3's band is held over, at four kills a floor. */
    const GUARDED_DUNGEONS = 20;
    const STARTING_LEVEL = 5;

    interface FirstClears {
        /** The team's level after each dungeon's first clear, by registry order. */
        readonly levels: readonly number[];
        /** The average award of a floor kill in each dungeon, to a tenth. */
        readonly expPerKill: readonly number[];
    }

    /**
     * Every dungeon cleared once, in order, at `killsPerFloor` foes a floor,
     * each the floor's spawn-table average, then its boss. No seeds, no
     * boards, no repeats, and no kill by regular attacks alone, which pays
     * half (`BALANCE.regularOnlyExpScale`). The first-clear cap (doc 02 §3.1)
     * is left out: it banks what it holds back.
     */
    function simulateFirstClears(killsPerFloor: number): FirstClears {
        let xp = xpForLevel(STARTING_LEVEL);
        const levels: number[] = [];
        const expPerKill: number[] = [];

        for (const dungeon of DUNGEON_REGISTRY) {
            const before = xp;
            const dl = dungeonLevel(dungeon.index);
            const table = DUNGEON_SPAWN_TABLES[dungeon.id];
            const share = dungeonExpLadderScale(dungeon);

            for (let floor = 1; floor <= dungeon.floors; floor++) {
                const entries = table.filter(
                    entry => !entry.floors || (floor >= entry.floors[0] && floor <= entry.floors[1]),
                );
                const weight = entries.reduce((sum, entry) => sum + entry.weight, 0);

                for (let kill = 0; kill < killsPerFloor; kill++) {
                    const averageGain = entries.reduce((sum, entry) => {
                        const enemyLevel = entry.level === undefined
                            ? dungeonEnemyLevel(dungeon, floor)
                            : clampSpawnLevel(entry.level, dl, floor, dungeon.floors);
                        return sum + entry.weight * xpYield(entry.species, enemyLevel, xp, share);
                    }, 0) / weight;
                    xp += Math.max(1, Math.round(averageGain));
                }
            }
            expPerKill.push(Math.round(((xp - before) / (dungeon.floors * killsPerFloor)) * 10) / 10);

            for (let boss = 0; boss < (dungeon.boss.count ?? 1); boss++) {
                xp += xpYield(dungeon.boss.species, dungeonBossLevel(dungeon), xp, share);
            }
            levels.push(levelForXp(xp));
        }

        return { levels, expPerKill };
    }

    const clears = {
        2: simulateFirstClears(2),
        3: simulateFirstClears(3),
        4: simulateFirstClears(4),
        6: simulateFirstClears(6),
    } as const;

    /** The team's level as it arrives at each dungeon from the second on, less that dungeon's recommended level. */
    const leadOnArrival = (killsPerFloor: 2 | 3 | 4 | 6): { index: number; lead: number }[] =>
        DUNGEON_REGISTRY.slice(1).map((def, i) => ({
            index: def.index,
            lead: clears[killsPerFloor].levels[i] - dungeonLevel(def.index),
        }));

    /**
     * The level a team leaves each dungeon at, ten dungeons a row. A change
     * to the EXP pace, a spawn table, a floor count or a boss moves these:
     * read the new rows against `dungeonLevel` before pinning them.
     */
    const LEVEL_AFTER: Readonly<Record<2 | 3 | 4, readonly (readonly number[])[]>> = {
        2: [
            [8, 9, 10, 11, 12, 12, 13, 13, 14, 15],
            [15, 16, 16, 16, 17, 18, 18, 19, 20, 21],
            [22, 23, 23, 24, 25, 26, 27, 28, 29, 30],
            [31, 31, 32, 33, 33, 34, 35, 36, 36, 37],
            [38, 38, 39, 40, 40, 41, 42, 43, 44, 44],
            [45, 46, 47, 48, 48, 49, 50, 51, 52, 53],
            [54, 55, 56, 57, 58, 58, 59, 60, 61, 62],
            [63, 64, 64, 65, 67, 67, 68, 69, 70, 71],
            [72, 73, 74, 75, 75, 76, 77, 79, 80, 81],
            [81, 82, 83, 84, 85, 86, 87, 89, 90, 90],
            [91, 93, 94, 95],
        ],
        3: [
            [8, 10, 11, 11, 12, 13, 14, 14, 14, 16],
            [16, 17, 17, 18, 18, 19, 20, 21, 22, 23],
            [24, 25, 25, 26, 27, 29, 30, 31, 32, 33],
            [34, 34, 35, 36, 37, 38, 39, 39, 40, 40],
            [41, 42, 43, 44, 45, 46, 46, 47, 48, 49],
            [50, 51, 52, 52, 53, 54, 56, 57, 58, 59],
            [60, 61, 62, 63, 63, 64, 65, 66, 67, 68],
            [70, 71, 71, 72, 73, 74, 75, 76, 77, 79],
            [80, 81, 82, 83, 83, 84, 85, 87, 88, 89],
            [89, 90, 91, 93, 94, 95, 96, 98, 99, 100],
            [100, 100, 100, 100],
        ],
        4: [
            [8, 10, 11, 12, 13, 14, 14, 15, 15, 16],
            [17, 18, 18, 19, 19, 20, 21, 22, 23, 25],
            [26, 27, 27, 28, 29, 31, 32, 33, 34, 35],
            [36, 37, 37, 38, 39, 40, 41, 42, 43, 43],
            [44, 45, 46, 47, 48, 49, 50, 50, 51, 52],
            [53, 54, 55, 56, 57, 58, 59, 61, 62, 63],
            [64, 65, 66, 67, 68, 69, 70, 71, 72, 73],
            [74, 76, 76, 77, 78, 79, 81, 82, 83, 84],
            [85, 87, 88, 88, 89, 90, 91, 93, 94, 95],
            [96, 97, 98, 99, 100, 100, 100, 100, 100, 100],
            [100, 100, 100, 100],
        ],
    };

    for (const kills of [2, 3, 4] as const) {
        it(`leaves each of the ${DUNGEON_REGISTRY.length} dungeons at the pinned level at ${kills} kills a floor`, () => {
            const { levels } = clears[kills];
            const rows = Array.from({ length: Math.ceil(levels.length / 10) }, (_, row) => levels.slice(row * 10, row * 10 + 10));
            expect(rows).toEqual(LEVEL_AFTER[kills]);
        });
    }

    it('arrives near every recommended level at three kills a floor, all the way to dungeon 104 (owner 2026-12-26)', () => {
        const at = [20, 40, 60, 80, 104];
        expect(at.map(index => dungeonLevel(index))).toEqual([21, 40, 59, 78, 100]);
        expect(at.map(index => clears[3].levels[index - 2])).toEqual([22, 40, 58, 77, 100]);
        for (const { index, lead } of leadOnArrival(3)) {
            expect(lead, `dungeon ${index}`).toBeGreaterThanOrEqual(-2);
            expect(lead, `dungeon ${index}`).toBeLessThanOrEqual(5);
        }
    });

    it('stays within reach of the ladder at two kills a floor, and runs up to 14 levels over it at six', () => {
        const at = [20, 40, 60, 80, 104];
        expect(at.map(index => clears[2].levels[index - 2])).toEqual([20, 36, 52, 70, 94]);
        expect(at.map(index => clears[6].levels[index - 2])).toEqual([26, 47, 68, 91, 100]);
        expect(Math.min(...leadOnArrival(2).map(({ lead }) => lead))).toBe(-9);
        expect(Math.max(...leadOnArrival(6).map(({ lead }) => lead))).toBe(14);
    });

    it('pays the least in dungeons 8 and 9, whose spawn tables are the poorest around them', () => {
        // Their foes average a base EXP of about 35, against 50 in the two
        // dungeons before (the last on the opening's pace) and 86 in dungeon 10.
        expect(clears[3].expPerKill.slice(5, 12)).toEqual([14.6, 15.6, 6.4, 7.9, 23.4, 15.5, 12.4]);
    });

    it('levels the starter during its first Tiny Woods clear', () => {
        // The doc 03 §5 failure the flat +1 was added for: a whole first
        // clear without a level-up (it recurred when Tiny Woods went to 3F).
        expect(clears[4].levels[0]).toBeGreaterThan(STARTING_LEVEL);
    });

    it("keeps a typical first-clear lead between the next dungeon's recommended level less three and its boss plus three", () => {
        // Doc 02 §3, as a band since 2026-12-09 (owner, docs/audit/early-xp.md).
        // The ceiling is the next boss, the dungeon's wall: a team three
        // levels past it has overrun the dungeon, which is what the main
        // games' formula guards against: it pays less above the foe's level. The floor is the next recommended
        // level, five under the boss, where its first floors stand. Before,
        // both sides were the recommended level, and the opening's EoS pace
        // (`BALANCE.openingExpPace`) read as a team running away when it
        // reaches each boss at about the boss's level.
        const { levels } = clears[4];

        for (let i = 0; i < GUARDED_DUNGEONS - 1; i++) {
            const lead = levels[i];
            const next = DUNGEON_REGISTRY[i + 1];
            const nextBoss = dungeonBossLevel(next);
            const nextRecommended = dungeonLevel(next.index);
            const detail = JSON.stringify({ dungeon: i + 1, lead, nextRecommended, nextBoss });
            expect(lead, detail).toBeLessThanOrEqual(nextBoss + 3);
            expect(lead, detail).toBeGreaterThanOrEqual(nextRecommended - 3);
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
        applyPermanentBoosts(stats, { atk: 2, maxHp: 5 }, 'Charmander');
        expect(stats.atk).toBe(baseAtk + 2);
        expect(stats.maxHp).toBe(baseMax + 5);
        expect(stats.hp).toBe(baseHp + 5);
    });

    it('is a no-op for undefined or empty boosts', () => {
        const stats = createEntityStats('Charmander', 5);
        const snapshot = { ...stats };
        applyPermanentBoosts(stats, undefined, 'Charmander');
        applyPermanentBoosts(stats, {}, 'Charmander');
        expect(stats.atk).toBe(snapshot.atk);
        expect(stats.maxHp).toBe(snapshot.maxHp);
    });
});

describe('movesLearnedAtLevel', () => {
    it('returns exactly the modern level-up moves for that level (#6785)', async () => {
        // Scarlet/Violet's list: Ember @4, Dragon Breath @12. The Explorers
        // table's Ember @7 and Dragon Rage @16 are no longer taught.
        expect(await movesLearnedAtLevel('Charmander', 4)).toEqual(['Ember']);
        expect(await movesLearnedAtLevel('Charmander', 12)).toEqual(['Dragon Breath']);
        expect(await movesLearnedAtLevel('Charmander', 7)).toEqual([]);
        expect(await movesLearnedAtLevel('Charmander', 16)).toEqual([]);
    });

    it('never teaches a level-0 (on evolving) row on a level-up', async () => {
        // Charizard's list teaches Air Slash at 0, on evolving from Charmeleon.
        expect(await levelUpLearnset('Charizard')).toContainEqual([0, 'Air Slash']);
        expect(await movesLearnedAtLevel('Charizard', 0)).toEqual([]);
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
