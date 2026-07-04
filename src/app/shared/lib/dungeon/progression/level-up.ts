import type { StatID } from '@pkmn/data';
import { getPMDSpecies, pmdGenerations } from '../../pokemon-data';
import type { EntityStats } from '../turn-system/entity-types';

export interface LevelUpResult {
    levelsGained: number;
    newLevel: number;
    /** Max-HP increase (current HP is raised by the same amount, PMD-style). */
    hpGained: number;
}

const PMD_IV = 15;
const PMD_EV = 0;

/**
 * Raise an entity to `newLevel`, recomputing stats from species base stats
 * (same formula as entity-stats-factory). Mutates `stats` in place.
 * Current HP grows by the max-HP delta — leveling never heals damage taken.
 */
export function applyLevelUps(
    stats: EntityStats,
    speciesName: string,
    newLevel: number,
    genNum = 9,
): LevelUpResult {
    const oldLevel = stats.level;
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
    const calcStat = (stat: StatID) => gen.stats.calc(stat, base[stat], PMD_IV, PMD_EV, newLevel);

    const newMaxHp = calcStat('hp');
    const hpGained = Math.max(0, newMaxHp - stats.maxHp);

    stats.level = newLevel;
    stats.maxHp = newMaxHp;
    stats.hp = Math.min(newMaxHp, stats.hp + hpGained);
    stats.atk = calcStat('atk');
    stats.def = calcStat('def');
    stats.spAtk = calcStat('spa');
    stats.spDef = calcStat('spd');
    stats.speed = calcStat('spe');

    return { levelsGained: newLevel - oldLevel, newLevel, hpGained };
}
