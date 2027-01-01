import type { StatID } from '@pkmn/data';
import { getPMDSpecies, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import type { EntityStats } from '../turn-system/entity-types';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { BALANCE } from '../../../../shared/config/balance.config';
import { moveMaxHp } from '../../../../shared/lib/permanent-boosts/boost-limits';

export interface LevelUpResult {
    levelsGained: number;
    newLevel: number;
    /** Max-HP increase (current HP is raised by the same amount, PMD-style). */
    hpGained: number;
}

const PMD_IV = BALANCE.statIv;
const PMD_EV = BALANCE.statEv;

/**
 * Raise an entity to `newLevel`, ADDING the species-curve growth between the
 * two levels (same formula as entity-stats-factory). Mutates `stats` in place.
 * Growth is delta-based, never a recompute: flat bonuses already sitting on
 * the entity — vitamins (permanent-stat items), held-item bands/scarves,
 * Brick Tough's +10 HP — survive the level-up instead of being wiped by a
 * fresh calc from base stats. For an unboosted entity built by
 * entity-stats-factory the result is identical to a recompute.
 * Current HP grows by the max-HP delta — leveling never heals damage taken.
 *
 * Never past `MAX_LEVEL`: a target above it is read as the cap, so every
 * caller (XP, a Joy or Golden Seed) stops there. A Golden Seed eaten at 100
 * used to raise the level with no limit (Discord report 2026-12-07), and a
 * roster row over 100 fails the save contract, which stops the whole save
 * uploading (`level-cap-repair.ts` mends the saves it reached).
 *
 * Nor does the growth take max HP past the most a Pokémon has
 * (`BALANCE.boostLimits.maxHp`); a boss built with more keeps what it has.
 */
export function applyLevelUps(
    stats: EntityStats,
    speciesName: string,
    newLevel: number,
    genNum = 9,
): LevelUpResult {
    const oldLevel = stats.level;
    newLevel = Math.min(MAX_LEVEL, newLevel);
    if (newLevel <= oldLevel) {
        return { levelsGained: 0, newLevel: oldLevel, hpGained: 0 };
    }

    const species = getPMDSpecies(speciesName, genNum);
    if (!species) {
        // Unknown species: flat +2 HP / +1 stat per level (factory fallback curve)
        const levels = newLevel - oldLevel;
        stats.level = newLevel;
        stats.maxHp += levels * 2;
        stats.hp += levels * 2;
        stats.atk += levels;
        stats.def += levels;
        stats.spAtk += levels;
        stats.spDef += levels;
        stats.speed += levels;
        return { levelsGained: levels, newLevel, hpGained: levels * 2 };
    }

    const gen = pmdGenerations.get(genNum);
    const base = species.baseStats;
    const growth = (stat: StatID) =>
        gen.stats.calc(stat, base[stat], PMD_IV, PMD_EV, newLevel) -
        gen.stats.calc(stat, base[stat], PMD_IV, PMD_EV, oldLevel);

    const hpGained = moveMaxHp(stats, growth('hp'));

    stats.level = newLevel;
    stats.hp = Math.min(stats.maxHp, stats.hp + hpGained);
    stats.atk += growth('atk');
    stats.def += growth('def');
    stats.spAtk += growth('spa');
    stats.spDef += growth('spd');
    stats.speed += growth('spe');

    return { levelsGained: newLevel - oldLevel, newLevel, hpGained };
}
