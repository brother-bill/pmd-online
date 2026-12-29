import type { ArrivedAs } from '@singularity/pmd-contracts';
import type { Direction8 } from '../../../shared/types/grid';
import type { StatusType } from '../../../shared/types/status';
import type { GridPosition } from '../../../shared/types/grid';

/**
 * The Colosseum's data shapes (doc 64). Pure data: a matchup and a kit are
 * what a bank row, a save receipt and a wire message carry, so nothing here
 * holds a function or a class.
 */

export type ColosseumSide = 'red' | 'blue';

export function otherSide(side: ColosseumSide): ColosseumSide {
    return side === 'red' ? 'blue' : 'red';
}

/**
 * What one of the player's own Pokémon looks like (doc 64 §15.3): the roster
 * fields its coat is read from (`spriteVariantFor`). Drawing only: nothing
 * in the sim reads it, and it never enters the event log.
 */
export interface ColosseumLooks {
    /** Its roster id, which an unseeded Spinda's spots derive from. */
    readonly id: string;
    readonly arrivedAs?: Readonly<ArrivedAs>;
    readonly look?: number;
    readonly spotSeed?: number;
    readonly gender?: 'M' | 'F';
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
    /** The player's own Pokémon's looks; absent on everybody else. */
    looks?: ColosseumLooks;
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
    /**
     * The most fighters a side may reach with a kit's reinforcements; absent
     * is `maxPerSide`. The army run sets `teamCap` (6v6, doc 64 v2 §1.1).
     */
    sideCap?: number;
}

// ─── The kit (doc 64 §4): pieces that change the fight ─────────────────────

/**
 * Rarity means something (owner, 2026-10-27: "err more on the side of
 * fun"): a common is a noticeable number, an uncommon a real held item, a
 * rare a game changer (a revive, a reinforcement, an evolution), and a
 * legendary is the build a run is remembered for. Legendaries come only from
 * the Spoils, never the stall.
 */
export type KitRarity = 'common' | 'uncommon' | 'rare' | 'legendary';

export const KIT_RARITIES: readonly KitRarity[] = ['common', 'uncommon', 'rare', 'legendary'];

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

/**
 * What a piece does beyond numbers, resolved by the sim at the bell
 * (`colosseum-kit-effects.ts`). Pure data, so a receipt can carry it.
 */
export type KitEffect =
    /** Atk (or SpAtk) up, but each fighter repeats the first move it uses. */
    | { kind: 'choice'; stat: 'atk' | 'spAtk'; pct: number }
    /** Each fighter survives its first knock-out blow at 1 HP. */
    | { kind: 'sash' }
    /** No sleep, poison, burn, paralysis, freeze or confusion takes hold. */
    | { kind: 'immune' }
    /** The side strikes first among equals, every turn. */
    | { kind: 'firstStrike' }
    /** Each fighter's weakest move is replaced by `move`. */
    | { kind: 'tutor'; move: string }
    /** The first `share` of the side (at least one) to faint get back up at `hpPct`. */
    | { kind: 'revive'; share: number; hpPct: number }
    /** `count` more fighters join: copies of the side's strongest. */
    | { kind: 'reinforce'; count: number }
    /** Every fighter that can evolve fights as its evolution. */
    | { kind: 'evolve' }
    /** Every fighter turns the one type that best resists the other side's moves. */
    | { kind: 'tera' }
    /** The bout is fought in this weather. */
    | { kind: 'weather'; weather: 'sunny' | 'rain' };

export type KitEffectKind = KitEffect['kind'];

export interface KitPiece {
    id: string;
    rarity: KitRarity;
    /**
     * The template it was rolled from (`KIT_TEMPLATES`): what the receipt
     * stores and re-derives the piece from. Absent on a piece saved before
     * 2026-10-27 (a plain stat piece).
     */
    template?: string;
    /** The numbers it adds (empty for a pure effect). */
    affixes: KitAffix[];
    /** What it does beyond numbers. */
    effects?: KitEffect[];
    /**
     * Self-describing, so the UI can show any piece generically: i18n keys
     * for its name and plain-language text, their params, and an icon key.
     */
    name?: string;
    text?: string;
    params?: Record<string, string | number>;
    icon?: string;
}

/** The kit each side fights with this bout (0–3 pieces each). */
export interface ColosseumKits {
    red?: readonly KitPiece[];
    blue?: readonly KitPiece[];
}

// ─── Seeds and orbs (doc 64 §4.3): one-bout consumables ────────────────────

/**
 * A Colosseum token, named by its `item-registry.ts` id. Never a bag item:
 * it lives in the run's pouch and is gone when the run ends.
 */
export type ConsumableId =
    | 'blast_seed'
    | 'sleep_seed'
    | 'stun_seed'
    | 'heal_seed'
    | 'violent_seed'
    | 'reviver_seed'
    | 'slumber_orb'
    | 'petrify_orb'
    | 'totter_orb'
    | 'all_protect_orb';

/** What a token is aimed at: one fighter by id (a seed), or a tile (an orb's square, by its centre). */
export type ConsumableTarget = string | GridPosition;

/**
 * One saved use: the turn it governs (0 is the bell, n the boundary before
 * turn n), the token and its aim. Pure data, like a hop-in order, so a
 * replay that gives the same uses plays the same bout.
 */
export interface ConsumableUse {
    turn: number;
    item: ConsumableId;
    target: ConsumableTarget;
}

/** What a token did to one fighter. A target with no entry was unaffected. */
export interface ColosseumItemEffect {
    id: string;
    dmg?: number;
    healed?: number;
    /** The status that took hold. */
    status?: StatusType;
    /** Statuses a Heal Seed took off. */
    cured?: StatusType[];
    /** Stages actually moved, by stat (a Violent Seed). */
    stages?: Record<string, number>;
    /** A Reviver Seed, now held. */
    held?: true;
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

/**
 * What one hit of a strike did back to its ATTACKER (doc 64 §11.4): Rough
 * Skin's recoil, Liquid Ooze, a drain, Static's or Flame Body's status, a
 * stage change, settled before the strike's next target was touched. A SIDE
 * record beside the event log (`ColosseumSim.reactions`), never in it: the
 * log is what `simVersion` hashes, and this is only what the screen shows.
 */
export interface ColosseumReaction {
    /** The attacker's HP once the hit settled, when the hit moved it. */
    hp?: number;
    /** Statuses the attacker caught at this hit. */
    status?: string[];
    /** Its stage changes at this hit, keyed like `statStages`. */
    stages?: Record<string, number>;
    /** The defender's ability behind it (Rough Skin, Static, Liquid Ooze), when one fired. */
    ability?: string;
}

/**
 * One turn's reactions: by the strike's index in the turn's log, then by
 * the hit's index in that strike's `hits`. A hit with none is absent.
 */
export type ColosseumReactions = ReadonlyMap<number, ReadonlyMap<number, ColosseumReaction>>;

export type ColosseumEvent =
    | { k: 'turn'; n: number; hash: number }
    | { k: 'step'; id: string; to: GridPosition; dir: Direction8 }
    | { k: 'strike'; id: string; move: string; dir: Direction8; hits: ColosseumHit[] }
    | { k: 'tick'; id: string; dmg: number; healed?: number }
    | { k: 'faint'; id: string; by?: string }
    /**
     * A kit effect fired on fighter `id` (a sash held, a revive, a
     * reinforcement at the bell; a held Reviver Seed is a `revive` too): for
     * the HUD's label. Any HP it moves is also in the hit or `tick` beside
     * it, so a presenter that ignores this event still shows the right bars.
     */
    | { k: 'kit'; id: string; effect: KitEffectKind }
    /**
     * A seed or an orb used by `side` at the start of a turn (doc 64 §4.3),
     * before anyone decides. `at` is where it lands: the target's tile for a
     * seed, the square's centre for an orb. `targets` is every body it
     * reached and `effects` what it did to each. This event carries the HP
     * it moves (no `tick` beside it). A held Reviver Seed firing later is a
     * `kit` event with `revive`, as Sacred Ash's is.
     */
    | { k: 'item'; item: ConsumableId; side: ColosseumSide; at: GridPosition; targets: string[]; effects: ColosseumItemEffect[] }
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

// ─── A run's end ───────────────────────────────────────────────────────────

/**
 * How an army run ends (doc 64 §1.4 R9; the table is `colosseum-army-run.ts`'s).
 * Here, and not beside the reducer, because the Daily Card's record is read
 * from boot on (`ColosseumDailyBoardService`) and the reducer is not.
 */
export type ArmyEndReason = 'champion' | 'cashOut' | 'finalDrawn' | 'betLost' | 'finalLost' | 'hearts' | 'calledOff';

export const ARMY_END_REASONS: readonly ArmyEndReason[] = [
    'champion', 'cashOut', 'finalDrawn', 'betLost', 'finalLost', 'hearts', 'calledOff',
];
