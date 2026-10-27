import type { Direction8 } from '../dungeon/dungeon-player/pmd-animation-driver';
import type { GridPosition } from '../dungeon/turn-system/entity-types';

/**
 * The Colosseum's data shapes (doc 64). Pure data: a matchup and a kit are
 * what a bank row, a save receipt and a wire message carry, so nothing here
 * holds a function or a class.
 */

export type ColosseumSide = 'red' | 'blue';

export const COLOSSEUM_SIDES: readonly ColosseumSide[] = ['red', 'blue'];

export function otherSide(side: ColosseumSide): ColosseumSide {
    return side === 'red' ? 'blue' : 'red';
}

/** One fighter as a matchup names it. Moves are frozen into the row (§2.3). */
export interface ColosseumFighterSpec {
    species: string;
    level: number;
    moves: string[];
    heldItem?: string;
    /** The shiny coat: cosmetic, the stats are the species' own. */
    shiny?: true;
    /** A mega forme suffix ('Mega', 'Mega-X', 'Mega-Y'): its stats, types and coat. */
    mega?: string;
}

export interface ColosseumMatchup {
    /** Stable id: the bank row's key and the title card's lookup. */
    id: string;
    /** 0-based bout index into `BALANCE.colosseum.ladder` (the last is the Finale). */
    bout: number;
    archetype: string;
    red: ColosseumFighterSpec[];
    blue: ColosseumFighterSpec[];
    /** The pit, in 24px tiles. */
    pit: { w: number; h: number };
}

// ─── The kit (doc 64 §4): small, randomized pieces ─────────────────────────

export type KitRarity = 'common' | 'uncommon' | 'rare';

export type KitAffixKind =
    | 'atkPct'
    | 'spAtkPct'
    | 'defPct'
    | 'spDefPct'
    | 'hpPct'
    | 'regenPct'
    | 'swarmPct'
    | 'titanPct'
    | 'typePct';

export interface KitAffix {
    kind: KitAffixKind;
    /** Percent (or percent of max HP a turn, for regen). */
    value: number;
    /** `typePct` only: the type whose fighters it boosts. */
    type?: string;
}

export interface KitPiece {
    id: string;
    rarity: KitRarity;
    affixes: KitAffix[];
}

/** The kit each side fights with this bout (0–3 pieces each). */
export interface ColosseumKits {
    red?: readonly KitPiece[];
    blue?: readonly KitPiece[];
}

// ─── The event log (doc 64 §3.3) ───────────────────────────────────────────

export interface ColosseumHit {
    id: string;
    dmg: number;
    crit?: true;
    /** PMD type effectiveness multiplier (1 = neutral). */
    eff?: number;
    miss?: true;
    status?: string[];
    healed?: number;
}

export type ColosseumEvent =
    | { k: 'turn'; n: number; hash: number }
    | { k: 'step'; id: string; to: GridPosition; dir: Direction8 }
    | { k: 'strike'; id: string; move: string; dir: Direction8; hits: ColosseumHit[] }
    | { k: 'tick'; id: string; dmg: number; healed?: number }
    | { k: 'faint'; id: string; by?: string }
    | { k: 'end'; winner: ColosseumSide | null; reason: 'ko' | 'turnLimit' | 'double' };

export interface ColosseumResult {
    winner: ColosseumSide | null;
    reason: 'ko' | 'turnLimit' | 'double';
    turns: number;
    /** Team HP% at the end, per side (0..1). */
    hpShare: Record<ColosseumSide, number>;
    survivors: Record<ColosseumSide, number>;
    /** Strikes resolved (the presenter's workload, and the bench's unit). */
    strikes: number;
}
