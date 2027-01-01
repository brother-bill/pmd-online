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

/**
 * The four stats a hit reads, as a body has them (`EntityStats` carries
 * these four under the same names, so a body's `stats` is one).
 */
export interface PMDBattleStats {
    atk: number;
    def: number;
    spAtk: number;
    spDef: number;
    /**
     * The body's Speed stat (`EntityStats.speed`), never laid on the calc:
     * read only to find the highest stat Protosynthesis and Quark Drive
     * raise (`highestStatOf`). Absent, the species' own build is read.
     */
    speed?: number;
}

/**
 * The terrains a floor can have, by the floor conditions' own tokens
 * (`FloorConditionType` in turn-system's floor-condition-type.ts): what the
 * damage context's `terrain` carries.
 */
export type PMDTerrain = 'electricTerrain' | 'grassyTerrain' | 'mistyTerrain' | 'psychicTerrain';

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
    /** The hits the user has taken on this floor (`EntityStats.hitsTaken`): Rage Fist's rule. Absent is none. */
    attackerHitsTaken?: number;
    /** The user has one of `FACADE_STATUSES` (burn, a poison, paralysis): Facade's rule. */
    attackerFacadeStatus?: boolean;
    /** The defender sleeps, by any of the three sleeps or Comatose: Wake-Up Slap's rule. */
    defenderAsleep?: boolean;
    /** The defender is paralyzed: Smelling Salts' rule. */
    defenderParalyzed?: boolean;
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
    /** The defender's bag item against explosions (doc 88 §8 EX-6f); written only when it has one. */
    defenderExplosionGuard?: 'one' | 'half';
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
    /**
     * The attacker's types when a state (doc 98: Double Shock, Roost, Soak
     * and the rest) or a bag item (doc 88 §8 EX-6g, AI Brooch) changed them,
     * read for the same-type bonus and by every rule that asks its type. An empty list is a typeless body. Absent: the
     * species' own types.
     */
    attackerRetyped?: TypeName[];
    /** The defender's, the same way: every type step reads them, a third type included. */
    defenderRetyped?: TypeName[];
    weather?: string;
    /**
     * The terrain on the floor (#6486, part 15), read by Quark Drive as
     * `weather` is by Protosynthesis, and by Steel Roller, which deals
     * damage only on one. Never handed to the calc: the
     * terrain's own boost to a move is the combat resolver's floor scale
     * (`floorConditionDamageScale`). Absent is a floor without one.
     */
    terrain?: PMDTerrain;
    /**
     * Delta Stream's strong winds (#6486, part 16): a living holder is on
     * the floor, so a Flying slot a move would hit super effectively is
     * rolled neutral. Absent is a floor without one.
     */
    strongWinds?: boolean;
    isTeamMember: boolean; // affects Y divisor
    isCritical: boolean;
    /**
     * Huge Power or Pure Power fired on this hit: the resolver's roll
     * (`BALANCE.abilities.hugePowerChance`, Explorers of Sky's 33 in 100),
     * drawn only for a holder's physical hit. Absent or false: it did not,
     * so an estimate (the AI's, the wiki calculator's) counts the plain hit.
     */
    powerAbilityFired?: boolean;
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
     * The attacker's bag items that let a move type past a target type (doc
     * 88 §8 EX-6c, `exclusiveTypeMatchups`): a move of `moveTypes` reads a
     * `targetType` slot as neutral, as Scrappy reads a Ghost. Absent: none.
     */
    attackerMatchups?: readonly { readonly moveTypes: readonly string[]; readonly targetType: string }[];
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
     * How many strikes the damage counts, in place of the dex's `multihit`.
     * Every caller passes 1 and counts the strikes itself (the resolver rolls
     * each one, the AI multiplies). Omitted, the calc folds the dex's own
     * count into one total.
     */
    hitsOverride?: number;
    attackerItem?: string;
    defenderItem?: string;
    /**
     * Each body's four battle stats as it has them NOW (`EntityStats`):
     * vitamins, a held item's bonus, Aggressor / Defender, an outlaw's ×1.1,
     * a Mega forme, a level-capped build and the Colosseum's kit are all
     * already in them (owner 2026-12-07: damage reads the actual stats).
     * The calc rolls with these in place of the species' own. Absent, a
     * side gets the stats the game builds for its species and level
     * (`BALANCE.statIv`, no EVs), never the main series' IV 31. Stat stages
     * are NOT in them: the calc applies those once, on EoS's table.
     */
    attackerStats?: PMDBattleStats;
    defenderStats?: PMDBattleStats;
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
     * Supreme Overlord (#6486, part 9): how many Pokémon on the attacker's
     * side have fainted on this floor. A count of the board, which the calc
     * cannot keep, so the caller passes it (the turn engine's
     * `faintedTeammates`) and pmd-damage scales the hit by the ability's
     * row. Absent or 0 is exactly no change.
     */
    attackerFaintedTeammates?: number;
    /**
     * Stakeout (#6486, part 14): the defender arrived where it stands this
     * turn (the turn engine's `arrivedThisTurn`), a question about the board
     * the calc cannot ask. pmd-damage scales a holder's hit by the ability's
     * row. Absent is exactly no change.
     */
    defenderArrivedThisTurn?: boolean;
    /**
     * Battery, Power Spot (#6486, part 20): the abilities of the attacker's
     * teammates near it that power its hits (`teamPower`), a question about
     * the board the calc cannot ask (`abilityTeamPowerAround`). Absent or
     * empty is exactly no change.
     */
    attackerTeamAbilities?: readonly string[];
    /**
     * Friend Guard (#6486, part 20): the abilities of the defender's
     * teammates near it that soften the hits it takes (`teamDamageScalar`,
     * `abilityTeamGuardsAround`). Absent or empty is exactly no change.
     */
    defenderTeamAbilities?: readonly string[];
    /**
     * Dark Aura, Fairy Aura, Aura Break and the Ruin four (#6486, part 20):
     * the abilities of the OTHER bodies whose reach this hit is in
     * (`FIELD_AURA_KINDS`, `abilityFieldAurasAround`). The two sides' own are
     * read off `attackerAbilities` and `defenderAbilities`, which are always
     * in reach. Absent or empty is exactly no change.
     */
    fieldAbilities?: readonly string[];
    /**
     * The floor conditions the calc itself has to know (dungeon moves 2/2):
     * Gravity grounds the defender (Flying types and Levitate lose their
     * Ground immunity) and Wonder Room trades every Defense with its Sp. Def.
     * Absent is a floor without them.
     */
    gravity?: boolean;
    /**
     * The defender is Grounded (Smack Down, Thousand Arrows, doc 83 §3.11):
     * what Gravity does to the defender alone. A Flying type takes a Ground
     * move at the chart's neutral, and Levitate stops none. Nothing else
     * Gravity touches (Grav Apple's power) moves. Absent is a body that is
     * not held down.
     */
    defenderGrounded?: boolean;
    wonderRoom?: boolean;
    /** The target holds an item: read by Poltergeist, which the calc gives no damage without one. */
    defenderHoldsItem?: boolean;
    /**
     * The type this use strikes as, when it is not the move's own, for every
     * move: the turn system's answer (`strikeMoveType`). An ability's
     * conversion alone is left out, since pmd-damage makes it itself. Absent,
     * pmd-damage settles what the two species and this context decide.
     */
    moveType?: TypeName;
    /**
     * A Colosseum bout sealed under rules 1 or 2 (`colosseum-rules.ts`): the
     * roll keeps the type the calculator gives a move by its name, and the
     * chart the move's own, as both did then, and a move the calculator has
     * no data for (Cut) still deals 1. Written for nothing else.
     */
    oldMoveTypes?: boolean;
    /**
     * The attacker's rank in this move (doc 87 §3.1), 1 to 5: the resolved
     * power for this use is scaled by the rank's step (`rankedPower`) before
     * the calc sees it. Absent, 1, or a move that does not rank is exactly
     * no change. The caller decides who has a rank (turn-system's
     * `strikeMoveRank`: a called move, a wild body or a guest is rank 1).
     */
    moveRank?: number;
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

/**
 * Explorers of Sky's `OFFENSIVE_STAT_STAGE_MULTIPLIERS` (overlay 10, NA
 * 0x22C4D98; pret/pmd-sky `asm/overlay_10_rodata_022C490C.s`), in 256ths:
 * the Attack or Sp. Atk stage's factor, stages 0–20 with 10 neutral. −10 is
 * ×0.5 and +10 is ×473/256 (about ×1.85).
 */
export const EOS_OFFENSIVE_STAGE_MULTIPLIERS: readonly number[] = Object.freeze([
    0x80, 0x85, 0x8a, 0x8f, 0x94, 0x99, 0xa1, 0xab, 0xb3, 0xcc, 0x100,
    0x133, 0x14c, 0x166, 0x180, 0x199, 0x1a6, 0x1b3, 0x1c0, 0x1cc, 0x1d9,
].map(raw => raw / 256));

const clampStage = (stage: number): number =>
    Math.max(0, Math.min(20, Number.isFinite(stage) ? Math.trunc(stage) : 10));

/**
 * An Attack or Sp. Atk stage (0–20, 10 neutral) as the factor it puts on
 * the damage: Explorers of Sky's own offensive table, read straight.
 *
 * EoS multiplies the stat (and the move's power) by this inside its additive
 * formula, where the attacker's level and the defender's stat take part too.
 * The formula here is the main series' (doc 01, row 1), where damage follows
 * Attack ÷ Defense, so the table is a factor on the damage. Measured over
 * EoS's formula with main-series stats at Lv 5–100, an Attack stage moves
 * EoS's damage a little MORE than the table's own number on an even
 * match-up (+1 about ×1.25, +10 ×1.9–2.4, against the table's ×1.2 and
 * ×1.85). The table is kept as it stands: it errs on the gentle side.
 */
export function offenseStageMultiplier(stage: number): number {
    return EOS_OFFENSIVE_STAGE_MULTIPLIERS[clampStage(stage)];
}

/**
 * A Defense or Sp. Def stage (0–20, 10 neutral) as the factor its HOLDER's
 * stat carries: the hit is divided by it. It is the offensive table read
 * from the other end (`1 / offenseStageMultiplier(20 − stage)`), so −10
 * Defense lets a hit through at about ×1.85 and +10 Defense halves it.
 *
 * Explorers of Sky's own `DEFENSIVE_STAT_STAGE_MULTIPLIERS` (×7/256 at −10,
 * ×844/256 at +10) cannot be used as a divisor: in EoS the Defense only
 * subtracts half of itself from an additive sum, so the stat at ×0.03 gives
 * about ×1.8–2.2 damage, which would be ×37 here. The mirror is what that
 * table does to EoS's damage, measured the same way (drops: −1 about ×1.25,
 * −4 ×1.35–1.75, −10 ×1.5–2.4; the mirror ×1.2, ×1.5, ×1.85). Raises are
 * the one place it is gentler than EoS: there two raises halve a hit and
 * four leave about 1 damage; here +10 halves it (balance pass, 2026-12-07).
 */
export function defenseStageMultiplier(stage: number): number {
    return 1 / EOS_OFFENSIVE_STAGE_MULTIPLIERS[20 - clampStage(stage)];
}

/**
 * The multiplier a stat carries at a stage, the one the status panel prints:
 * Attack and Sp. Atk on the offensive table, Defense and Sp. Def on its
 * mirror (the damage calc's two), accuracy and evasion on the hit-chance
 * table (`stageToMultiplier`). Speed is a travel level, not a stage here.
 */
export function statStageMultiplier(stat: keyof PMDStatStages, stage: number): number {
    switch (stat) {
        case 'atk':
        case 'spAtk':
            return offenseStageMultiplier(stage);
        case 'def':
        case 'spDef':
            return defenseStageMultiplier(stage);
        default:
            return stageToMultiplier(stage);
    }
}

/**
 * The accuracy and evasion stage table (0–20, 10 neutral; ×0.25 at −10,
 * ×2.25 at +10, eighths of the neutral 256). It is this game's own, not
 * Explorers of Sky's: EoS keeps separate accuracy and evasion tables
 * (`MALE_ACCURACY_STAGE_MULTIPLIERS` and the rest). Damage does NOT read it
 * since 2026-12-07: stat stages reach a hit through `offenseStageMultiplier`
 * and `defenseStageMultiplier`.
 */
export function stageToMultiplier(stage: number): number {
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
