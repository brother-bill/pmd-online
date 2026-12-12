import type { StatID } from '@pkmn/data';

import {
    eosAbilities,
    getPMDSpecies,
    pmdDefaultMoveset,
    pmdLevelUpMoves,
    rollEosMoveset,
    DEFAULT_PMD_STAT_STAGES,
    pmdGenerations as gens,
    iqGroupFor,
    normalizeIqSkillsOff,
} from '../../../../shared/lib/pokemon-data';
import { KECLEON_SPECIES } from '../../../../shared/config/shops/kecleon-shop.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { traversalFor } from './terrain-traversal';
import { filterImplementedMoves, isMoveImplemented } from './move-support';
import type { EntityStats } from './entity-types';
import { applyIqStatSkills } from './iq-skills';

/** Persisted fields that contribute to a roster member's fresh-run stats. */
export interface RosterStatSource {
    species: string;
    dexNo: number;
    level: number;
    xp: number;
    iq?: number;
    /** IQ skills switched off for it (roster schema v15); absent = all on. */
    iqSkillsOff?: readonly string[];
    gender?: 'M' | 'F';
    statBoosts?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp', number>>;
    /**
     * Set only on a first-clear entrant COPY (`firstClearEntrant`), never on
     * a saved entry: `level` is then the cap, and the stats built here carry
     * the mark so the engine banks XP instead of levelling the body.
     */
    levelCap?: number;
}

/**
 * Apply a roster member's persisted permanent stat boosts (vitamins, doc 06
 * §4) on top of freshly-built stats. Runs once per dungeon entry — floor
 * carry-over stats already include them. maxHp boosts raise current HP too.
 */
/** Track a flat combat-stat bonus so the damage calc can see it. */
export function addCombatBonus(
    stats: EntityStats,
    key: 'atk' | 'def' | 'spAtk' | 'spDef',
    amount: number,
): void {
    if (!amount) return;
    stats.combatBonuses = {
        ...stats.combatBonuses,
        [key]: (stats.combatBonuses?.[key] ?? 0) + amount,
    };
}

export function applyPermanentBoosts(
    stats: EntityStats,
    boosts?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp', number>>,
): void {
    if (!boosts) return;
    for (const [stat, amount] of Object.entries(boosts)) {
        if (!amount) continue;
        if (stat === 'maxHp') {
            stats.maxHp += amount;
            stats.hp += amount;
        } else {
            const key = stat as 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed';
            stats[key] += amount;
            if (key !== 'speed') addCombatBonus(stats, key, amount);
        }
    }
}

/** `ability` and, when the species has one, `secondAbility` (`eosAbilities`). */
function abilitySlots(speciesName: string): Pick<EntityStats, 'ability' | 'secondAbility'> {
    const [ability, secondAbility] = eosAbilities(speciesName);
    return secondAbility ? { ability, secondAbility } : { ability };
}

/**
 * Create real EntityStats for a Pokemon species at a given level.
 * Uses @pkmn/data for base stats, types, and abilities.
 */
export function createEntityStats(speciesName: string, level: number, genNum = 9): EntityStats {
    const gen = gens.get(genNum);
    const species = getPMDSpecies(speciesName, genNum);

    if (!species) {
        // Fallback for unknown species
        return {
            hp: 20 + level * 2,
            maxHp: 20 + level * 2,
            atk: 5 + level,
            def: 5 + level,
            spAtk: 5 + level,
            spDef: 5 + level,
            speed: 5 + level,
            level,
            types: ['Normal'],
            statStages: { ...DEFAULT_PMD_STAT_STAGES },
            travelSpeed: 1,
            traversal: traversalFor(['Normal']),
        };
    }

    const base = species.baseStats;
    // PMD uses lower IVs than the main series; the damage calc gives a side
    // with no body these same stats.
    const iv = BALANCE.statIv;
    const ev = BALANCE.statEv;

    const calcStat = (stat: StatID) => gen.stats.calc(stat, base[stat], iv, ev, level);

    const hp = calcStat('hp');

    return {
        hp,
        maxHp: hp,
        atk: calcStat('atk'),
        def: calcStat('def'),
        spAtk: calcStat('spa'),
        spDef: calcStat('spd'),
        speed: calcStat('spe'),
        level,
        types: species.types,
        // Both of the species' abilities, as Explorers of Sky gives them.
        ...abilitySlots(speciesName),
        statStages: { ...DEFAULT_PMD_STAT_STAGES },
        travelSpeed: 1,
        // Any ability slot counts for Levitate: PMD terrain rules go by what
        // the species can be, not the rolled ability slot.
        traversal: traversalFor(species.types, Object.values(species.abilities)),
    };
}

/** The terrain flags a forme can be given on top of its species (All-Terrain Hiker, Absolute Mover). */
const EARNED_TRAVERSAL = ['walls', 'breaksWalls', 'water', 'lava', 'chasm'] as const;

/**
 * The same body in another forme: Mega Evolution and its end (2026-12-04,
 * player report: a Mega kept its form after its stone came off).
 *
 * Only the species' share of each stat changes, measured at the body's own
 * level. Whatever the body has on top of that share stays: vitamins, IQ
 * stat skills, a held item's flat bonus, the growth of a level gained in
 * the run. So does everything that is not a species number: XP, the level
 * cap, IQ, gender, stat stages, `combatBonuses`. HP keeps its fraction of
 * the new max (a fainted body stays at 0). Types and ability become the new
 * forme's, and so does its terrain, plus any crossing the old forme had
 * that its species did not give it (an IQ skill's).
 *
 * A round trip (A → B → A) gives back the stats it started from, HP's
 * rounding aside. Aggressor and Defender scale whole stats, so on a body
 * that has one the species share moves by the unscaled amount.
 */
export function reformStats(stats: EntityStats, fromSpecies: string, toSpecies: string): EntityStats {
    const from = createEntityStats(fromSpecies, stats.level);
    const to = createEntityStats(toSpecies, stats.level);
    const shift = (key: 'maxHp' | 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed'): number =>
        Math.max(1, stats[key] - from[key] + to[key]);
    const maxHp = shift('maxHp');
    const hp =
        stats.hp <= 0 ? stats.hp : Math.max(1, Math.round((maxHp * stats.hp) / Math.max(1, stats.maxHp)));
    let traversal = to.traversal;
    if (traversal && stats.traversal && from.traversal) {
        traversal = { ...traversal };
        for (const flag of EARNED_TRAVERSAL) {
            if (stats.traversal[flag] && !from.traversal[flag]) traversal[flag] = true;
        }
    }
    return {
        ...stats,
        hp,
        maxHp,
        atk: shift('atk'),
        def: shift('def'),
        spAtk: shift('spAtk'),
        spDef: shift('spDef'),
        speed: shift('speed'),
        types: to.types,
        ability: to.ability,
        secondAbility: to.secondAbility,
        traversal,
    };
}

/**
 * A roster member at the start of a dungeon visit (leader, ally and town
 * status preview all use this answer). Evolution deliberately stores no
 * derived numbers: changing `species` makes this rebuild at the unchanged
 * level, then legitimate earned vitamin/IQ bonuses are layered back on.
 * Current HP starts at the resulting max HP because no between-run HP is
 * persisted; floor carry-over takes a different path and keeps live damage.
 */
export function createRosterStats(entry: RosterStatSource, statsSpecies = entry.species): EntityStats {
    const stats = createEntityStats(statsSpecies, entry.level);
    if (entry.xp > 0) stats.xp = entry.xp;
    if (entry.levelCap !== undefined) stats.levelCap = entry.levelCap;
    stats.iq = entry.iq ?? 0;
    stats.iqGroup = iqGroupFor(entry.dexNo, getPMDSpecies(entry.species)?.eggGroups ?? []);
    // Before the stat skills below: a switched-off Brick Tough adds no HP.
    setIqSkillsOff(stats, entry.iqSkillsOff);
    stats.gender = entry.gender;
    applyPermanentBoosts(stats, entry.statBoosts);
    applyIqStatSkills(stats);
    return stats;
}

/**
 * The IQ skills switched off for a roster member (schema v15, owner
 * 2026-12-10) onto its dungeon body, read through `normalizeIqSkillsOff`:
 * the key is set only when something is off, so a body with every skill on
 * carries nothing, as one built before the switch existed does. The
 * build-time stat skills (Brick Tough, Aggressor, …) read it when the body
 * is built; every other skill reads it whenever it is asked.
 */
export function setIqSkillsOff(stats: EntityStats, raw: unknown): void {
    const off = normalizeIqSkillsOff(raw);
    if (off.length > 0) stats.iqSkillsOff = off;
    else delete stats.iqSkillsOff;
}

/**
 * A mission outlaw's body (doc 05 §1): its species at `level` with Attack and
 * Defense ×`BALANCE.outlawStatScalar`, which the damage calc reads off the
 * body, so it hits harder and takes less than a wild one of its level.
 */
export function createOutlawStats(species: string, level: number): EntityStats {
    const stats = createEntityStats(species, level);
    stats.atk = Math.round(stats.atk * BALANCE.outlawStatScalar);
    stats.def = Math.round(stats.def * BALANCE.outlawStatScalar);
    return stats;
}

/** The counter and the pursuit share one floor-independent combat profile. */
export function createKecleonStats(): EntityStats {
    const profile = BALANCE.kecleonStats;
    const stats = createEntityStats(KECLEON_SPECIES, profile.level);
    applyPermanentBoosts(stats, {
        maxHp: profile.maxHp - stats.maxHp,
        atk: profile.atk - stats.atk,
        def: profile.def - stats.def,
        spAtk: profile.spAtk - stats.spAtk,
        spDef: profile.spDef - stats.spDef,
    });
    stats.travelSpeed = BALANCE.kecleonTravelSpeed;
    return stats;
}

/**
 * Get the default moveset for a Pokemon species at a given level.
 * Uses @pkmn/data learnsets to find level-up moves the Pokemon would know.
 * Returns the last 4 moves learned at or below the given level.
 */
export async function getDefaultMoveset(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    // PMD-authentic starting moveset (gen 1-4) wins; null → @pkmn (gen 5+).
    // Unimplemented moves (no-mislabel rule, move-support.ts) never get
    // offered — an emptied set falls back to Tackle like a missing one.
    const eos = pmdDefaultMoveset(speciesName, level);
    if (eos) {
        const kept = filterImplementedMoves(eos, genNum);
        return kept.length > 0 ? kept : ['Tackle'];
    }

    const gen = gens.get(genNum);

    try {
        const learnset = await gen.learnsets.get(speciesName);
        if (!learnset?.learnset) return ['Tackle'];

        // Collect level-up moves at or below the entity's level
        const levelMoves: { name: string; learnLevel: number }[] = [];

        for (const [moveId, sources] of Object.entries(learnset.learnset)) {
            for (const source of sources) {
                // Format: "9L15" = Gen 9, Level 15
                const match = source.match(/^\d+L(\d+)$/);
                if (match) {
                    const learnLevel = parseInt(match[1], 10);
                    if (learnLevel <= level) {
                        const moveData = gen.moves.get(moveId);
                        if (moveData) {
                            levelMoves.push({ name: moveData.name, learnLevel });
                        }
                    }
                    break; // Only need one level-up source per move
                }
            }
        }

        // Sort by learn level ascending, take the last 4 IMPLEMENTED moves
        // (most recently learned; unimplemented ones are never offered)
        levelMoves.sort((a, b) => a.learnLevel - b.learnLevel);
        const implemented = filterImplementedMoves(
            levelMoves.map(m => m.name),
            genNum,
        );
        if (implemented.length === 0) return ['Tackle'];
        return implemented.slice(-4);
    } catch {
        return ['Tackle'];
    }
}

/**
 * The implemented level-up moves a species learns, ascending by level, from
 * the same source `getDefaultMoveset` reads: the EoS table for generations
 * 1-4, @pkmn's level-up learnset otherwise (its first level-up source per
 * move). Empty when neither knows the species.
 */
async function implementedLevelUpList(speciesName: string, genNum: number): Promise<[number, string][]> {
    const eos = pmdLevelUpMoves(speciesName);
    if (eos) return eos.filter(([, move]) => isMoveImplemented(move, genNum)).map(([lv, move]) => [lv, move]);
    const gen = gens.get(genNum);
    try {
        const learnset = await gen.learnsets.get(speciesName);
        const out: [number, string][] = [];
        for (const [moveId, sources] of Object.entries(learnset?.learnset ?? {})) {
            for (const source of sources) {
                const match = source.match(/^\d+L(\d+)$/);
                if (!match) continue;
                const move = gen.moves.get(moveId);
                if (move && isMoveImplemented(move.name, genNum)) out.push([parseInt(match[1], 10), move.name]);
                break;
            }
        }
        // Stable: moves learned at one level keep the learnset's order.
        return out.sort((a, b) => a[0] - b[0]);
    } catch {
        return [];
    }
}

/**
 * A wild Pokémon's moveset (owner 2026-12-09, phase 2 of
 * docs/audit/wild-move-variance.md): Explorers of Sky's spawn rule,
 * `rollEosMoveset`, over the species' implemented level-up moves, drawn on
 * `rand` (the spawn's own stream, `wildMovesetRng`, never the gameplay
 * stream). Falls back to Tackle like `getDefaultMoveset` when the species
 * knows nothing by this level.
 */
export async function getWildMoveset(
    speciesName: string,
    level: number,
    rand: () => number,
    genNum = 9,
): Promise<string[]> {
    const moves = rollEosMoveset(await implementedLevelUpList(speciesName, genNum), level, rand);
    return moves.length > 0 ? moves : ['Tackle'];
}

/**
 * Boss moveset: the species' strongest level-up moves regardless of learn
 * level, capped at `bpCap` (defaults to BALANCE.bossMoveBpCap; pass the
 * dungeon-tier cap so late-game guardians keep their big moves). A
 * guardian fights with its real kit — the level-appropriate learnset left
 * a Lv-9 Articuno flailing with 40-BP filler. Pads from the level moveset
 * when fewer than 4 qualify. A guardian the registry holds to its EoS kit
 * (`BossDef.kit`, Frosty Forest's Articuno since 2026-12-06) never comes
 * here: the boss floor asks `bossUsesLevelKit` first.
 */
export async function getBossMoveset(
    speciesName: string,
    level: number,
    genNum = 9,
    bpCap: number = BALANCE.bossMoveBpCap,
): Promise<string[]> {
    const gen = gens.get(genNum);
    try {
        const learnset = await gen.learnsets.get(speciesName);
        if (!learnset?.learnset) return getDefaultMoveset(speciesName, level, genNum);

        const damaging: { name: string; bp: number }[] = [];
        for (const [moveId, sources] of Object.entries(learnset.learnset)) {
            if (!sources.some(s => /^\d+L\d+$/.test(s))) continue;
            const move = gen.moves.get(moveId);
            if (!move?.basePower || move.basePower > bpCap) continue;
            damaging.push({ name: move.name, bp: move.basePower });
        }
        damaging.sort((a, b) => b.bp - a.bp);
        const picks = damaging.slice(0, 4).map(m => m.name);

        for (const move of await getDefaultMoveset(speciesName, level, genNum)) {
            if (picks.length >= 4) break;
            if (!picks.includes(move)) picks.push(move);
        }
        return picks.length > 0 ? picks : ['Tackle'];
    } catch {
        return getDefaultMoveset(speciesName, level, genNum);
    }
}
