import type { StatID } from '@pkmn/data';
import { BALANCE } from '../../config/balance.config';
import type { PermanentStat } from '../../config/item-registry';
import { MAX_LEVEL } from '../../types/pokemon';
import { pmdGenerations } from '../pokemon-data';

/**
 * The limit on permanent boosts: vitamins and the Life Seed (owner,
 * 2026-12-29).
 *
 * A stat takes `BALANCE.boostLimits` less what the species has of its own at
 * level 100, whatever the Pokémon's level is now, so a vitamin that was let
 * in never stops counting. Speed has no vitamin, so its limit is 0. Max HP is
 * held to a total: Life Seeds up to it, and `heldToMaxHp` for everything else
 * that raises it.
 *
 * Every reader of a boost goes through here: what builds a body
 * (`applyPermanentBoosts`), what folds a teammate's (`remote-peer-entity.ts`,
 * `sealed-fighter.ts`), what feeds one, and what gives the extra ones back
 * (`boost-return.ts`).
 */

/** Permanent boosts as a roster row, a mirror or a body holds them. */
export type PermanentBoosts = Partial<Record<PermanentStat, number>>;

export const PERMANENT_STATS: readonly PermanentStat[] = ['atk', 'def', 'spAtk', 'spDef', 'speed', 'maxHp'];

const STAT_IDS: Readonly<Record<PermanentStat, StatID>> = {
    atk: 'atk',
    def: 'def',
    spAtk: 'spa',
    spDef: 'spd',
    speed: 'spe',
    maxHp: 'hp',
};

/** The most a stat comes to at level 100; null for Speed, which nothing raises. */
const MOST: Readonly<Record<PermanentStat, number | null>> = {
    atk: BALANCE.boostLimits.attack,
    spAtk: BALANCE.boostLimits.attack,
    def: BALANCE.boostLimits.defense,
    spDef: BALANCE.boostLimits.defense,
    speed: null,
    maxHp: BALANCE.boostLimits.maxHp,
};

const limits = new Map<string, Readonly<Record<PermanentStat, number>>>();

/**
 * The species a limit is measured on. A form taken only in battle (a Mega, a
 * Primal, Zygarde Complete) is its base species': what the form adds comes on
 * top. A form a Pokémon simply is (Alolan Raichu) is measured as itself.
 */
function measuredSpecies(name: string): string {
    const species = pmdGenerations.get(9).species.get(name);
    if (!species) return name;
    const inBattle = species.isMega || species.isPrimal || species.battleOnly || /(^|-)(Gmax|Eternamax)$/.test(species.forme);
    return inBattle ? species.baseSpecies : species.name;
}

/** A species' own stat at `level`, with no boost (`createEntityStats`' formula); null for one the dex lacks. */
export function ownStat(species: string, stat: PermanentStat, level: number): number | null {
    const gen = pmdGenerations.get(9);
    const base = gen.species.get(species)?.baseStats;
    const id = STAT_IDS[stat];
    return base ? gen.stats.calc(id, base[id], BALANCE.statIv, BALANCE.statEv, level) : null;
}

function limitsOf(species: string): Readonly<Record<PermanentStat, number>> {
    const known = limits.get(species);
    if (known) return known;
    const measured = measuredSpecies(species);
    const made = Object.fromEntries(
        PERMANENT_STATS.map(stat => {
            const most = MOST[stat];
            // A species the dex lacks has the flat curve `createEntityStats` gives it.
            const own = ownStat(measured, stat, MAX_LEVEL) ?? (stat === 'maxHp' ? 20 + 2 * MAX_LEVEL : 5 + MAX_LEVEL);
            return [stat, most === null ? 0 : Math.max(0, most - own)];
        }),
    ) as Record<PermanentStat, number>;
    limits.set(species, made);
    return made;
}

/** The most permanent boost `species` takes in `stat`. */
export function boostLimit(species: string, stat: PermanentStat): number {
    return limitsOf(species)[stat];
}

/** How much of a saved or sent boost counts: never less than none, never past the limit. */
export function countedBoost(species: string, stat: PermanentStat, amount: number | undefined): number {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return 0;
    return Math.max(0, Math.min(Math.floor(amount), boostLimit(species, stat)));
}

/** How much more boost `stat` takes on top of `amount`. */
export function boostRoom(species: string, stat: PermanentStat, amount: number | undefined): number {
    return boostLimit(species, stat) - countedBoost(species, stat, amount);
}

/** How many copies of an item that gives `each` still do something. */
export function boostCopiesThatCount(species: string, stat: PermanentStat, amount: number | undefined, each: number): number {
    return Math.ceil(boostRoom(species, stat, amount) / each);
}

/** Hold a body to the most HP a Pokémon has (`BALANCE.boostLimits.maxHp`). */
export function heldToMaxHp(stats: { hp: number; maxHp: number }): void {
    stats.maxHp = Math.min(stats.maxHp, BALANCE.boostLimits.maxHp);
    stats.hp = Math.min(stats.hp, stats.maxHp);
}

/**
 * Move a body's max HP by `by`, never past the most a Pokémon has. What that
 * limit cuts off is kept on the body (`EntityStats.maxHpCut`) and counts
 * again as soon as there is room, so a forme with more HP gives back exactly
 * what it was given (doc 114 §3.3). A body built with more keeps it. Returns
 * how much its max HP really moved; current HP is the caller's.
 */
export function moveMaxHp(stats: { maxHp: number; maxHpCut?: number }, by: number): number {
    const before = stats.maxHp;
    const whole = before + (stats.maxHpCut ?? 0) + by;
    stats.maxHp = Math.max(1, Math.min(whole, Math.max(BALANCE.boostLimits.maxHp, before)));
    if (whole > stats.maxHp) stats.maxHpCut = whole - stats.maxHp;
    else delete stats.maxHpCut;
    return stats.maxHp - before;
}
