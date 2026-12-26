/**
 * XP engine (design doc 03 §5, doc 01 "EXP"). Pure functions, no Phaser.
 *
 * A defeated Pokémon pays Explorers of Sky's EXP (owner 2026-12-06: "the
 * EXP each foe yields (EoS's base EXP)"), measured in EoS's units and then
 * converted onto this game's level curve:
 *
 * - **What a kill is worth** is EoS's `GetExp` (pret/pmd-sky
 *   `main_0205283C.c`): `base + floor(base * (level - 1) / 10)`, with `base`
 *   the species' EoS base EXP (`EOS_BASE_EXP`). A species EoS never had
 *   takes `DERIVED_BASE_EXP`, a forme EoS lacks its base species' row.
 *   Nothing about the receiver enters it: EoS has no level scaling.
 * - **Who is paid** is every team member, each the whole award (EoS's
 *   defeat handler calls `AddExpSpecial` for the attacker and then for every
 *   other team slot with the same amount, `overlay_29_02308FBC.c`).
 * - **The curve stays level³** (`pmdXpForLevel`, shared with brobot, and
 *   every save's XP total is on it). EoS's curve is cheaper up to Lv 8 and
 *   about 4.5× steeper from Lv 15 (`EOS_EXP_CURVE`), so EoS's EXP is never
 *   added raw: `eosExpToGame` moves the receiver as far through its level as
 *   EoS's award moves a Pokémon through the same level of EoS's curve. Kills
 *   per level follow EoS's at every level; only the number in the log differs.
 * - **One departure**: the award is scaled to this game's dungeon ladder,
 *   which climbs half as fast as EoS's story. The share is the dungeon's
 *   (`dungeonExpLadderScale`): EoS's pace in the opening
 *   (`BALANCE.openingExpPace`), 0.7 through the main quest
 *   (`BALANCE.mainQuestExpPace`), and `BALANCE.eosExpLadderScale` in the
 *   last dungeons and outside a dungeon run. The Pit of 104
 *   Trials pays EoS's whole award and a catch-up on top for a receiver
 *   below the foe's level (`BALANCE.pitExp`, `experienceCatchUp`).
 */

import { pmdXpForLevel } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { MAX_LEVEL } from '../../types/pokemon';
import { pmdGenerations } from '../pokemon-data/pmd-generations';
import { DERIVED_BASE_EXP, EOS_BASE_EXP, EOS_EXP_CURVE } from './eos-exp.generated';

/** The median of `EOS_BASE_EXP`: the fallback for a name no table knows. */
export const EOS_MEDIAN_BASE_EXP = (() => {
    const values = Object.values(EOS_BASE_EXP).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
})();

/**
 * The base EXP a species yields: EoS's own (`EOS_BASE_EXP`), its base
 * species' for a forme EoS did not list (a Mega, a regional form, Rotom's
 * appliances), else the derived row for a species EoS never had. An unknown
 * name gets EoS's median, so a bad name still pays something.
 */
export function baseExpOf(speciesName: string): number {
    const direct = EOS_BASE_EXP[speciesName] ?? DERIVED_BASE_EXP[speciesName];
    if (direct !== undefined) return direct;
    const species = pmdGenerations.get(9).species.get(speciesName);
    if (species) {
        const own = EOS_BASE_EXP[species.name] ?? DERIVED_BASE_EXP[species.name];
        if (own !== undefined) return own;
        const base = EOS_BASE_EXP[species.baseSpecies] ?? DERIVED_BASE_EXP[species.baseSpecies];
        if (base !== undefined) return base;
    }
    return EOS_MEDIAN_BASE_EXP;
}

/** EoS's `GetExp`: what a kill of this base EXP at this level is worth, in EoS's units. */
export function eosKillExp(baseExp: number, level: number): number {
    const lv = Math.max(1, Math.floor(level));
    return baseExp + Math.floor((baseExp * (lv - 1)) / 10);
}

/** EoS's total EXP at a level (1-based), the curve extended past Lv 100 by its last step. */
function eosTotal(level: number): number {
    if (level <= 1) return 0;
    if (level <= MAX_LEVEL) return EOS_EXP_CURVE[level - 1];
    return EOS_EXP_CURVE[MAX_LEVEL - 1] + (level - MAX_LEVEL) * (EOS_EXP_CURVE[MAX_LEVEL - 1] - EOS_EXP_CURVE[MAX_LEVEL - 2]);
}

/** Where a game XP total sits on EoS's curve: the same level, the same share of it. */
function toEosPosition(xp: number): number {
    let level = Math.max(1, Math.floor(Math.cbrt(Math.max(0, xp))));
    // cbrt of an exact cube can land a hair under it (1000 → 9.999…).
    while (pmdXpForLevel(level + 1) <= xp) level++;
    while (level > 1 && pmdXpForLevel(level) > xp) level--;
    const from = pmdXpForLevel(level);
    const share = Math.max(0, (xp - from) / (pmdXpForLevel(level + 1) - from));
    return eosTotal(level) + share * (eosTotal(level + 1) - eosTotal(level));
}

/** The inverse of `toEosPosition`. */
function fromEosPosition(position: number): number {
    let level = 1;
    while (eosTotal(level + 1) <= position) level++;
    const from = eosTotal(level);
    const share = (position - from) / (eosTotal(level + 1) - from);
    return pmdXpForLevel(level) + share * (pmdXpForLevel(level + 1) - pmdXpForLevel(level));
}

/**
 * An award of `eosExp` (EoS's units) to a receiver holding `receiverXp`
 * (this game's), in this game's units: the receiver ends as far through its
 * level as EoS's award would take it through the same level of EoS's curve,
 * across level boundaries too. At least 1 for any award above 0.
 */
export function eosExpToGame(receiverXp: number, eosExp: number): number {
    if (eosExp <= 0) return 0;
    const start = Math.max(0, receiverXp);
    const gained = Math.round(fromEosPosition(toEosPosition(start) + eosExp) - start);
    return Math.max(1, gained);
}

/**
 * The XP one team member receives for a defeat: EoS's award for the species
 * at `enemyLevel`, scaled to this game's dungeon ladder (`ladderScale`, the
 * one departure, and why: `BALANCE.eosExpLadderScale`), converted for a
 * receiver holding `receiverXp` (its REAL total — a first-clear-capped
 * body's banked one, doc 02 §3.1). A run passes its dungeon's share
 * (`dungeonExpLadderScale`); anywhere else pays the base share.
 */
export function xpYield(
    speciesName: string,
    enemyLevel: number,
    receiverXp: number,
    ladderScale: number = BALANCE.eosExpLadderScale,
): number {
    // At least 1, as EoS's defeat handler raises a 0 award (Shaymin's base is 0).
    return Math.max(1, eosExpToGame(receiverXp, eosKillExp(baseExpOf(speciesName), enemyLevel) * ladderScale));
}

/** A catch-up on a kill's award for a receiver below the foe's level (`BALANCE.pitExp.catchUp`). */
export interface ExperienceCatchUp {
    /** The award doubles for every this many levels the receiver trails the foe. */
    readonly levelsPerDoubling: number;
    /** The most the catch-up multiplies an award by. */
    readonly maxMultiplier: number;
}

/**
 * What a catch-up multiplies a kill's award by: 1 for a receiver at the
 * foe's level or above it, doubling for every `levelsPerDoubling` levels it
 * trails, never past `maxMultiplier`. `receiverLevel` is the receiver's REAL
 * level (a first-clear-capped body's banked one), as `xpYield` converts at.
 */
export function experienceCatchUp(foeLevel: number, receiverLevel: number, rule: ExperienceCatchUp): number {
    const trails = foeLevel - receiverLevel;
    if (!(trails > 0)) return 1;
    return Math.min(Math.max(1, rule.maxMultiplier), 2 ** (trails / rule.levelsPerDoubling));
}

/**
 * Total XP required to reach a level (medium-fast curve). The contract's
 * curve, not a copy of it: a Pokémon brought over from brobot starts at
 * `pmdXpForLevel(level)`, so the two cannot be allowed to drift.
 */
export { pmdXpForLevel as xpForLevel } from '@singularity/pmd-contracts';

/** Level reached with the given total XP (inverse of xpForLevel, capped at MAX_LEVEL). */
export function levelForXp(xp: number): number {
    if (xp <= 0) return 1;
    return Math.min(MAX_LEVEL, Math.max(1, Math.floor(Math.cbrt(xp))));
}

/**
 * A Pokémon's XP total as every reader and every award must take it: never
 * below its level's floor. A total is only written once XP is earned, so a
 * recruit, a gift or a hatchling holds 0 (or none, on a dungeon body) and
 * stands at the start of its level.
 *
 * Add an award to this, never to a bare `xp ?? 0`. Joy Ribbon did that until
 * 2026-12-22: the first hit a new recruit took left it a total of a few
 * points, and it then earned a low level's EXP and gained no level until the
 * total had climbed all the way back ("my Noibat doesn't seem to be gaining
 * EXP"). A save holding such a total is put right by its next award.
 */
export function xpTotal(level: number, xp: number | undefined): number {
    return Math.max(xp ?? 0, pmdXpForLevel(level));
}

/** Where a Pokémon stands between two levels: what `xpToNextLevel` returns. */
export interface XpToNextLevel {
    /** The level it is really at, read off its total (a capped body's real one). */
    readonly level: number;
    /** The level it is filling toward. */
    readonly next: number;
    /** EXP still to earn before `next`: at least 1. */
    readonly remaining: number;
    /** EXP earned since `level` began. */
    readonly into: number;
    /** EXP between `level` and `next`. */
    readonly span: number;
}

/**
 * EXP toward the next level, from the Pokémon's REAL total, or null at the
 * top level. A first-clear-capped body fights at `level` (the cap) while `xp`
 * keeps banking its real total, so the level is read off the XP, never below
 * `level`. `xp` is lazily seeded, so a body without one sits at the start of
 * its level. The dungeon HUD's EXP bar and the log's EXP line both read this.
 */
export function xpToNextLevel(level: number, xp: number | undefined): XpToNextLevel | null {
    const total = xpTotal(level, xp);
    const real = Math.max(level, levelForXp(total));
    if (real >= MAX_LEVEL) return null;
    const floor = pmdXpForLevel(real);
    const ceil = pmdXpForLevel(real + 1);
    const into = total - floor;
    const span = ceil - floor;
    return { level: real, next: real + 1, remaining: Math.max(1, span - into), into, span };
}
