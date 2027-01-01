import type { StatID } from '@pkmn/data';

import {
    eosAbilities,
    getPMDSpecies,
    defaultMovesetFrom,
    levelUpLearnset,
    megaFormeByName,
    rollEosMoveset,
    DEFAULT_PMD_STAT_STAGES,
    pmdGenerations as gens,
    iqGroupFor,
    normalizeIqSkillsOff,
} from '../../../../shared/lib/pokemon-data';
import { KECLEON_SPECIES } from '../../../../shared/config/shops/kecleon-shop.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PermanentStat } from '../../../../shared/config/item-registry';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { PERMANENT_STATS, countedBoost, moveMaxHp, type PermanentBoosts } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { traversalFor } from './terrain-traversal';
import { isMoveImplemented } from './move-support';
import type { EntityStats, FoeStrength } from './entity-types';
import { applyIqStatSkills } from './iq-skills';
import { addCombatBonus } from './combat-bonus';

export { addCombatBonus };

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
    statBoosts?: PermanentBoosts;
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
 *
 * Only what `species` can take counts (`countedBoost`), whoever's Pokémon it
 * is and whatever number its save or its seal carries, so every game in a
 * party builds the same body. `species` is the Pokémon's own, never the forme
 * it stands in.
 */
export function applyPermanentBoosts(stats: EntityStats, boosts: PermanentBoosts | undefined, species: string): void {
    if (!boosts) return;
    for (const stat of PERMANENT_STATS) raisePermanently(stats, stat, countedBoost(species, stat, boosts[stat]));
}

/** Raise one stat of a body for good, and note it on the body (`EntityStats.permanentBoosts`). */
export function raisePermanently(stats: EntityStats, stat: PermanentStat, amount: number): void {
    if (amount <= 0) return;
    if (stat === 'maxHp') {
        moveMaxHp(stats, amount);
        stats.hp = Math.min(stats.maxHp, stats.hp + amount);
    } else {
        stats[stat] += amount;
        if (stat !== 'speed') addCombatBonus(stats, stat, amount);
    }
    stats.permanentBoosts = { ...stats.permanentBoosts, [stat]: (stats.permanentBoosts?.[stat] ?? 0) + amount };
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

/**
 * Give a fresh body its floor's strength (doc 106 §3.1): what its species
 * gives each stat is multiplied, and what every body gets for its level (the
 * level and 10 HP, 5 of each other stat) is not. Shedinja's one HP stays one.
 */
export function applyFoeStrength(stats: EntityStats, strength: FoeStrength): void {
    const scaled = (value: number, ofLevel: number) => Math.max(1, Math.round((value - ofLevel) * strength.stats) + ofLevel);
    if (stats.maxHp > 1) stats.maxHp = stats.hp = scaled(stats.maxHp, stats.level + 10);
    for (const key of ['atk', 'def', 'spAtk', 'spDef', 'speed'] as const) stats[key] = scaled(stats[key], 5);
    stats.strength = strength;
}

/** A foe's body at its floor's `strength`, or `createEntityStats` as it is where the floor gives none. */
export function createFoeStats(speciesName: string, level: number, strength?: FoeStrength): EntityStats {
    const stats = createEntityStats(speciesName, level);
    if (strength) applyFoeStrength(stats, strength);
    return stats;
}

/** The terrain flags a forme can be given on top of its species (All-Terrain Hiker, Absolute Mover). */
const EARNED_TRAVERSAL = ['walls', 'breaksWalls', 'water', 'lava', 'chasm'] as const;

/**
 * The same body in another forme: Mega Evolution and its end (2026-12-04,
 * player report: a Mega kept its form after its stone came off).
 *
 * Only the species' share of each stat changes, measured at the body's own
 * level and, on a Pit floor's foe, at the strength its floor gave it. Whatever the body has on top of that share stays: vitamins, IQ
 * stat skills, a held item's flat bonus, the growth of a level gained in
 * the run. So does everything that is not a species number: XP, the level
 * cap, IQ, gender, stat stages, `combatBonuses`. HP keeps its fraction of
 * the new max (a fainted body stays at 0). Types and ability become the new
 * forme's, and so does its terrain, plus any crossing the old forme had
 * that its species did not give it (an IQ skill's).
 *
 * Max HP stops at the most a Pokémon has, and the body keeps what was cut off
 * (`moveMaxHp`).
 *
 * A round trip (A → B → A) gives back the stats it started from, HP's
 * rounding aside, and HP's too when B has the more HP. Aggressor and Defender scale whole stats, so on a body
 * that has one the species share moves by the unscaled amount.
 */
export function reformStats(stats: EntityStats, fromSpecies: string, toSpecies: string): EntityStats {
    const from = createFoeStats(fromSpecies, stats.level, stats.strength);
    const to = createFoeStats(toSpecies, stats.level, stats.strength);
    const shift = (key: 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed'): number =>
        Math.max(1, stats[key] - from[key] + to[key]);
    const pool = { maxHp: stats.maxHp, maxHpCut: stats.maxHpCut };
    moveMaxHp(pool, to.maxHp - from.maxHp);
    const { maxHp, maxHpCut } = pool;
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
        maxHpCut,
        atk: shift('atk'),
        def: shift('def'),
        spAtk: shift('spAtk'),
        spDef: shift('spDef'),
        speed: shift('speed'),
        types: to.types,
        // A type AI Brooch gave the old forme goes with it (doc 88 §8 EX-6g).
        typeShift: undefined,
        ability: to.ability,
        secondAbility: to.secondAbility,
        traversal,
    };
}

/**
 * A body's HP as its own forme has it, which is what a parked run keeps: a
 * resumed run builds everyone in their own forme again, so the HP of a
 * Complete Zygarde would come back as a heal (doc 114 §3.2).
 */
export function ownFormeVitals(body: {
    readonly speciesName: string;
    readonly formeSpecies?: string;
    readonly megaForme?: string;
    readonly stats: EntityStats;
}): { hp: number; maxHp: number } {
    // Mega Zygarde is the one Mega with more HP than its species.
    const mega = body.megaForme ? megaFormeByName(body.speciesName, body.megaForme)?.megaSpecies : undefined;
    const forme = mega ?? body.formeSpecies;
    const { hp, maxHp } = forme ? reformStats(body.stats, forme, body.speciesName) : body.stats;
    return { hp, maxHp };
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
    // Set even when there are none, so the Status panel can say so.
    stats.permanentBoosts = {};
    applyPermanentBoosts(stats, entry.statBoosts, entry.species);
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
 * A mission outlaw's level (doc 05 §1): `BALANCE.outlawLevelBonus` over the
 * floor's enemies (`DungeonRunService.enemyLevelFor`), never past
 * `MAX_LEVEL`. A KO'd outlaw can be recruited like any wild, so its level is
 * the level that joins (a level-101 Pawniard, Discord 2026-12-12).
 */
export function outlawLevel(floorLevel: number): number {
    return Math.min(MAX_LEVEL, floorLevel + BALANCE.outlawLevelBonus);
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
    }, KECLEON_SPECIES);
    stats.travelSpeed = BALANCE.kecleonTravelSpeed;
    return stats;
}

/**
 * A species' level-up list, cut to the moves this engine implements: the
 * one source every dungeon reader of level-up moves shares (#6785). The list
 * is `levelUpLearnset`'s, the newest generation that teaches the species
 * anything by level, for every species (the Explorers of Sky table and the
 * mixed-generation @pkmn walk are gone from here). An unimplemented move is
 * cut BEFORE any slot is picked (no-mislabel rule, move-support.ts), so it
 * never takes a slot or leaves one empty. Empty when the dex does not know
 * the species.
 */
async function implementedLevelUpList(speciesName: string, genNum: number): Promise<[number, string][]> {
    try {
        const list = await levelUpLearnset(speciesName, genNum);
        // `filterImplementedMoves`' predicate, applied to the rows so each keeps its level.
        return list.filter(([, move]) => isMoveImplemented(move, genNum)).map(([lv, move]) => [lv, move]);
    } catch {
        return [];
    }
}

/**
 * The default moveset for a species at a level: the most recently learned
 * distinct implemented level-up moves at or below it, up to four
 * (`defaultMovesetFrom` over `implementedLevelUpList`). Tackle when the
 * species knows nothing by this level.
 */
export async function getDefaultMoveset(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    const moves = defaultMovesetFrom(await implementedLevelUpList(speciesName, genNum), level);
    return moves.length > 0 ? moves : ['Tackle'];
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
 * when fewer than 4 qualify. A guardian the registry holds to its level kit
 * (`BossDef.kit`: Frosty Forest's Articuno since 2026-12-06, Mt. Blaze's
 * Moltres since 2026-12-09) or to a named one (Western Cave's Mewtwo, its
 * Explorers kit since 2026-12-16) never comes here: the boss floor asks
 * `bossUsesLevelKit` first.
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
