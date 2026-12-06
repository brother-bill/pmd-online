import type { TypeName, MoveCategory } from '@pkmn/data';
import type { HiddenPlace } from './move-rules/mechanics-types';

/** PMD dungeon move range patterns */
export type PMDMoveRange =
    | 'front-1' // melee, 1 tile in front
    | 'front-1-wide' // front tile + two diagonal flanks (3-tile arc, e.g. Razor Leaf)
    | 'front-2' // 2 tiles in front (e.g. some kicks)
    | 'front-area' // 2-row cone: front-1-wide + second row (6 tiles, e.g. Mud Bomb)
    | 'front-10' // line of sight, stops at first target (e.g. Water Gun)
    | 'front-10-piercing' // line of sight, pierces through targets (e.g. Silver Wind)
    | 'front-endlessly' // projectile flies until hitting a wall (no distance cap)
    | 'around-1' // all 8 adjacent tiles
    | 'around-2' // all tiles within 2 range
    | 'room' // entire room
    | 'floor' // entire floor
    | 'self'; // user only (status/buff moves)

/** PMD targeting mode */
export type PMDMoveTarget =
    | 'enemy' // targets foes
    | 'ally' // targets allies (a single one — Heal Pulse, After You)
    | 'party' // the user's whole side INCLUDING the user (Agility, Tailwind)
    | 'allies-only' // the user's side EXCLUDING the user (Helping Hand)
    | 'all' // targets everyone in range except the user (Earthquake, Haze)
    | 'self'; // self-target

/** How this move is visually animated */
export type PMDAnimationType =
    | 'melee' // Attack/Strike/Swing - sprite moves toward target
    | 'projectile' // Shoot - particle travels to target
    | 'special' // Charge/Emit - effect at user then at target
    | 'status' // no attack animation, buff/debuff visual
    | 'beam'; // Head/Body/Tail beam down the hit line (doc 30 §3.3)

/**
 * Where a move's particle plays (`emitMoveVfx`).
 *
 * `target`: on the bodies it reached (Hypnosis, a punch). `user`: once on the
 * Pokémon USING it, never on the victims — Growl's sound waves come out of
 * the one growling; the victim's own feedback is its stat/status badge.
 * Inferred by `inferVfxAnchor` from the move's data, overridable per move.
 */
export type PMDVfxAnchor = 'user' | 'target';

/**
 * Which way a move's beam is drawn (doc 30 §3.3).
 *
 * `line` is the ordinary attacker→impact cast. `column` drops the shaft
 * straight down onto the target instead: Thunder's 32×128 bolt is a strike
 * from ABOVE, and drawing it along the hit line would lay a lightning bolt
 * flat on the floor.
 */
export type PMDBeamShape = 'line' | 'column';

/** A fully resolved PMD move with dungeon-specific properties */
export interface PMDMove {
    id: string;
    name: string;
    type: TypeName;
    category: MoveCategory;
    basePower: number;
    accuracy: number;
    pp: number;
    maxPp: number;
    ginseng: number; // PP boost from ginseng

    // PMD dungeon-specific properties
    range: PMDMoveRange;
    target: PMDMoveTarget;
    cutsCorners: boolean; // can this move hit around corners?
    isTypeless: boolean; // typeless moves ignore type matchups

    // Animation/visual
    animationType: PMDAnimationType;
    particleKey?: string; // key into particle manifest
    /** Played when `particleKey` has no sheet — type-particle-fallback.ts. */
    particleFallbackKey?: string;
    /**
     * A `beam/manifest.json` key drawn along the hit line ALWAYS, under
     * whatever the particle resolves to (doc 30 §3.3). A dedicated sheet and
     * a beam are not alternatives: Signal Beam has both, and the sheet is
     * the impact while the beam is the shot that carried it.
     */
    beamKey?: string;
    /**
     * A beam drawn INSTEAD of `particleFallbackKey`'s type burst when
     * `particleKey` resolves to no sheet. Electric's whole unauthored half
     * lives here (`Lightning`).
     */
    beamFallbackKey?: string;
    /** Line cast (default) or a strike from above — Thunder. */
    beamShape?: PMDBeamShape;
    /** `user`: the particle plays once on the user, not on the victims. Absent = target. */
    vfxAnchor?: PMDVfxAnchor;

    // Flags
    isLinked: boolean; // part of a linked move combo
    isSealable: boolean; // can be sealed by Embargo/etc
}

/** PMD stat stage system: -10 to +10 (neutral = 10 internally) */
export interface PMDStatStages {
    atk: number;
    spAtk: number;
    def: number;
    spDef: number;
    accuracy: number;
    evasion: number;
    speed: number;
}

/** Context for a PMD damage calculation */
export interface PMDDamageContext {
    /** Host rolls once per move use; every target reuses this level. */
    magnitudeLevel?: number;
    /**
     * Where the defender is for a two-turn move's charge turn (Dig's
     * underground, Fly's sky): the moves that reach it there and double
     * on it (Earthquake, Gust, Surf) read it (`move-rules/deferred.ts`).
     */
    defenderHiddenIn?: HiddenPlace;
    /** Actual Half Speed status; statStages.speed is not travel speed. */
    attackerHalfSpeed?: boolean;
    /** The user's travel speed is above the target's (Electro Ball's rule). */
    attackerFaster?: boolean;
    /**
     * The user holds an item (Acrobatics' rule doubles only without one).
     * Unset, it is read off `attackerItem`: no item named is an empty hand.
     */
    attackerHoldsItem?: boolean;
    attackerIq?: number;
    /** The user's last move failed (`EntityStats.lastMoveFailed`): Stomping Tantrum's rule. */
    attackerLastMoveFailed?: boolean;
    /** PP fraction at use time, supplied by the turn resolver. */
    movePpFraction?: number;
    /** Caller consumes these stocks after resolving the move. */
    stockpileCount?: number;
    /**
     * The REAL bodies' current HP, for the fixed-damage rules that read it
     * (Super Fang, Endeavor, Final Gambit, the one-hit KOs). The calc's own
     * Pokemon is rebuilt from species and level, so its HP is never the HP
     * the entity on the floor actually has.
     */
    attackerHp?: number;
    defenderHp?: number;
    /**
     * The defender is on the player's team: an explosion takes half a team
     * member's current HP and a flat number from anyone else (EoS). Absent,
     * the defender is taken to be the attacker's foe (`!isTeamMember`).
     */
    defenderOnTeam?: boolean;
    /** Psywave's share of the user's level in 256ths, rolled once per use (`rollPsywave`). */
    psywaveRatio?: number;
    /** Present's gift power for this use (`rollPresent`); the heal never reaches the calc. */
    presentPower?: number;
    /** The dungeon the floor belongs to — Hidden Power's type and power. */
    dungeonId?: string;
    /** The user's held item, by display name — Natural Gift's Berry. */
    naturalGiftItem?: string | null;
    attackerLevel: number;
    defenderLevel: number;
    attackerTypes: TypeName[];
    defenderTypes: TypeName[];
    weather?: string;
    isTeamMember: boolean; // affects Y divisor
    isCritical: boolean;
    attackerAbility?: string;
    defenderAbility?: string;
    /**
     * Every working ability of each side, in slot order. Explorers of Sky
     * gives a Pokémon both of its species' abilities at once, and these win
     * over `attackerAbility` / `defenderAbility` when given. Absent: the
     * single name above is the whole list.
     */
    attackerAbilities?: readonly string[];
    defenderAbilities?: readonly string[];
    /**
     * The defender is Exposed (Foresight, Odor Sleuth): Normal- and
     * Fighting-type moves reach it even if it is a Ghost (EoS).
     */
    defenderExposed?: boolean;
    /**
     * Attacker's current HP as a fraction of max (0-1). Drives the PMD
     * pinch abilities (Torrent/Blaze/Overgrow/Swarm: <25% HP → matching-
     * type moves deal DOUBLE damage) and, for non-pinch abilities, flows
     * into @smogon/calc so its HP-dependent abilities (Defeatist…) fire.
     * Omitted = treated as full HP.
     */
    attackerHpFraction?: number;
    /**
     * Defender's current HP fraction (0-1) → @smogon/calc. Without it the
     * engine assumes FULL HP, which turns full-HP-gated defensive abilities
     * (Multiscale, Shadow Shield) permanently ON. Omitted = full HP.
     */
    defenderHpFraction?: number;
    /**
     * Any PMD status on the attacker/defender. Drives the PMD versions of
     * Guts (attacker statused → physical damage ×1.5) and Marvel Scale
     * (defender statused → physical damage ÷1.5). PMD statuses are NOT
     * passed into @smogon/calc (mainline semantics like burn halving
     * physical attack don't exist in PMD), so these explicit modifiers are
     * the single source and cannot double-apply.
     */
    attackerHasStatus?: boolean;
    defenderHasStatus?: boolean;
    /**
     * The defender is poisoned or badly poisoned: Venoshock's rule (its
     * damage doubles, Gates to Infinity and Super Mystery Dungeon). Narrower
     * than `defenderHasStatus`, which any affliction sets. Omitted = not
     * poisoned.
     */
    defenderPoisoned?: boolean;
    /**
     * Force the smogon Move's hit count (multi-hit handling): the resolver
     * passes 1 and applies per-strike rolls itself — otherwise the calc
     * folds a fixed 3 strikes into one total and the 2-5 spread never runs.
     */
    hitsOverride?: number;
    attackerItem?: string;
    defenderItem?: string;
    /** Flat raw-stat bonuses (vitamins/held bands) folded into the calc as
     *  a ratio against its own species+level stats (0 → exactly ×1.0). */
    attackerCombatBonuses?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef', number>>;
    defenderCombatBonuses?: Partial<Record<'atk' | 'def' | 'spAtk' | 'spDef', number>>;
    attackerStatStages: PMDStatStages;
    defenderStatStages: PMDStatStages;
    iqSkills: string[];
    /**
     * PMD's REGULAR attack is typeless: it neither earns STAB nor reads the
     * defender's types, so a Gengar is hit by it exactly as hard as a
     * Rattata. Set by the resolver for a no-moveName attack, which borrows
     * Tackle's power/accuracy but none of its Normal typing.
     */
    typeless?: boolean;
    /**
     * Rivalry's gender term, threaded INTO @smogon/calc rather than applied
     * on top of it. The calc does implement Rivalry, and a Pokemon built
     * without a gender silently inherits its species' default one — so a
     * holder was already collecting a multiplier off two invented genders,
     * and adding our own would have doubled it. Supplying the real gender
     * makes the calc's rule correct and keeps it the single application.
     *
     * `null` is a real answer (Magnemite, the legendary birds) and switches
     * the ability off in both directions, exactly like Infatuation; omitting
     * the field entirely leaves the calc's species default, which is only
     * right for a caller that has no entity to ask.
     *
     * Sourced from turn-system/gender.ts, which derives rather than rolls, so
     * asking costs no seeded draw.
     */
    attackerGender?: 'M' | 'F' | null;
    defenderGender?: 'M' | 'F' | null;
    /**
     * Plus / Minus: ×1.5 on the attacker's SPECIAL damage while the other
     * half of the pair is alive on the floor. That is a question about the
     * board, which the calc has no way to ask, so the caller resolves it
     * (ability-engine's `abilityPairSpecialScalar`) and passes the answer.
     * 1 — the default — is exactly no change.
     */
    pairSpecialScalar?: number;
    /**
     * The floor conditions the calc itself has to know (dungeon moves 2/2):
     * Gravity grounds the defender (Flying types and Levitate lose their
     * Ground immunity), Wonder Room trades every Defense with its Sp. Def,
     * and `moveType` is the type Ion Deluge resolves a Normal move as.
     * Absent is a floor without them.
     */
    gravity?: boolean;
    wonderRoom?: boolean;
    moveType?: TypeName;
}

/** Result of a PMD damage calculation */
export interface PMDDamageResult {
    damage: [number, number]; // [min, max] damage range
    damageRolls: number[]; // all 16 possible rolls
    typeEffectiveness: number; // the type multiplier applied
    isCritical: boolean;
    isSTAB: boolean;
    description: string; // human-readable summary
}

/** Sprite resolution result */
export interface PMDSpriteInfo {
    spriteId: string; // 4-digit zero-padded ID
    name: string;
    isSubstitute: boolean; // true if using fallback sprite
    hasSprite: boolean; // whether a real sprite was found
}

/** Default stat stages matching existing DEFAULT_STAT_STAGE = 10 */
export const DEFAULT_PMD_STAT_STAGES: PMDStatStages = {
    atk: 10,
    spAtk: 10,
    def: 10,
    spDef: 10,
    accuracy: 10,
    evasion: 10,
    speed: 1,
};

/** Convert PMD stage (-10 to +10, stored as 0-20) to a multiplier */
export function stageToMultiplier(stage: number): number {
    // PMD EoS stage multipliers from 0 to 20 (neutral = 10)
    // These are the 256-based multipliers divided by 256
    const stageMultipliers = [
        64 / 256, // stage 0 (-10)
        72 / 256, // stage 1 (-9)
        80 / 256, // stage 2 (-8)
        88 / 256, // stage 3 (-7)
        96 / 256, // stage 4 (-6)
        112 / 256, // stage 5 (-5)
        128 / 256, // stage 6 (-4)
        160 / 256, // stage 7 (-3)
        192 / 256, // stage 8 (-2)
        224 / 256, // stage 9 (-1)
        256 / 256, // stage 10 (0) - neutral
        288 / 256, // stage 11 (+1)
        320 / 256, // stage 12 (+2)
        352 / 256, // stage 13 (+3)
        384 / 256, // stage 14 (+4)
        416 / 256, // stage 15 (+5)
        448 / 256, // stage 16 (+6)
        480 / 256, // stage 17 (+7)
        512 / 256, // stage 18 (+8)
        544 / 256, // stage 19 (+9)
        576 / 256, // stage 20 (+10)
    ];

    const clamped = Math.max(0, Math.min(20, stage));
    return stageMultipliers[clamped];
}
