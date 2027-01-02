// PMD type definitions
export type {
    PMDMove,
    PMDMoveRange,
    PMDMoveTarget,
    PMDAnimationType,
    PMDBeamShape,
    PMDVfxAnchor,
    PMDStatStages,
    PMDBattleStats,
    PMDTerrain,
    PMDDamageContext,
    PMDDamageResult,
    PMDSpriteInfo,
} from './pmd-types';
export {
    DEFAULT_PMD_STAT_STAGES,
    defenseStageMultiplier,
    offenseStageMultiplier,
    stageToMultiplier,
    statStageMultiplier,
} from './pmd-types';

// PMD type effectiveness
export {
    toPMDEffectiveness,
    calcPMDTypeEffectiveness,
    pmdCompositeEffectiveness,
    isNearNeutral,
    isLittleEffect,
    PMD_SUPER_EFFECTIVE,
    PMD_NOT_EFFECTIVE,
    PMD_IMMUNE,
    PMD_NEUTRAL,
} from './pmd-type-effectiveness';

// Move adapter
export type { MoveDetails, MoveTextTranslate, StrikeUser } from './pmd-move-adapter';
export {
    getPMDMove,
    describeMove,
    moveDetails,
    classifyMove,
    inferVfxAnchor,
    pmdGenerations,
    userMoveDetails,
    userMoveEffect,
} from './pmd-move-adapter';
// The dex behind `pmdGenerations` is a chunk the front door awaits (PMD-04).
export { isPmdDexLoaded, loadPmdDex, warmPmdDex } from './pmd-generations';
// A move's own critical-hit ratio (high or sure), the crit roll's base
export type { MoveCritRule } from './pmd-move-crit';
export { moveBaseCritRate, moveCritRule } from './pmd-move-crit';
export type { MeasuredMoveRange } from './move-range-tiles';
export { MOVE_RANGE_SHORT_KEYS, MOVE_RANGE_TILES, moveRangeShortKey } from './move-range-tiles';
export type { CanonMoveRange } from './pmd-canon-ranges';
export { CANON_MOVE_RANGES, getCanonMoveRange } from './pmd-canon-ranges';
// Explorers of Sky's per-move AI weight, the wild move draw's (`EnemyAI.eosMoveDraw`)
export { eosMoveAiWeight, PMD_MOVE_AI_WEIGHT } from './pmd-move-ai-weight';

// Species adapter
export { canLiveWild, drawnSpriteId, eosAbilities, getPMDSpriteInfo, getPMDSpecies, rollGender, speciesGenders } from './pmd-species-adapter';
export { isLegendarySpecies, LEGENDARY_TAGS } from './legendary';

// Portraits: the forme's SpriteCollab variant, by dex number
export type { ArrivedFormName, PortraitVariantOptions, PortraitVariants } from './pmd-portrait';
export { arrivedFormVariant, femaleVariantOf, formeFormVariant, portraitShinyOf, portraitVariantsFor, withFemale } from './pmd-portrait';
export type { AltcolorLook, LookKind, LookSource } from './altcolor-look';
export { ALTCOLOR_LOOK_MAX, altcolorLooksOf, lookChoices, lookForm, lookKind, nextLook } from './altcolor-look';

// Formes a held item gives (doc 109)
export type { HeldFormeChange, HeldFormeRow } from './held-formes';
export {
    HELD_FORMES,
    PRIMAL_FORME,
    TOWN_FORMES,
    formeItemBoosting,
    heldFormeByItem,
    heldFormeRowOf,
    heldFormeSpecies,
    isPrimalForme,
    townFormeOf,
    townFormeSpecies,
} from './held-formes';

// Mega evolution (held-stone mode switch)
export type { MegaForme } from './pmd-mega';
export {
    bodyFaceSpecies,
    megaFormes,
    bossMegaFormes,
    megaOffer,
    primalFormes,
    primalSpeciesOf,
    megaStoneId,
    resolveMega,
    megaEligibility,
    megaFormeByDisplayName,
    megaFormeByName,
    megaFormeByStone,
} from './pmd-mega';

// Formes a move switches (Relic Song: Meloetta's Aria and Pirouette), or an
// ability (Schooling, Shields Down, Hunger Switch, Zero to Hero, Stance Change, Tera Shift,
// Disguise, Ice Face, Gulp Missile)
export type { AbilityFormePair, BattleForme, BattleFormePair, BattleFormeToggle, MoveUser } from './battle-formes';
export {
    abilityFormePair,
    abilityFormeTarget,
    abilityFormeTo,
    formeMoveType,
    oldFormeMoveType,
    isAbilityFormeOf,
    battleFormeDisplayName,
    battleFormeName,
    battleFormeSpecies,
    bodyMoveUser,
    currentFormeSpecies,
    entryFormeSpecies,
    entryMoveUser,
    heldFormeTarget,
    formeAfterMove,
    isBattleFormeOf,
    speciesFormeToggle,
    storedFormeValue,
    townFormeChoices,
} from './battle-formes';

// Two Pokémon in one form (doc 113): Black and White Kyurem, Dusk Mane and Dawn Wings
export type { FusionNote, FusionRow } from './fusions';
export {
    FUSIONS,
    endedFusions,
    fusedFormeSpecies,
    fusedWithWhom,
    fusionLinks,
    fusionOf,
    inFusionMoves,
    moveInForme,
    plainMoves,
    withTrueFusions,
    withoutFusion,
} from './fusions';

// Ability effects (PMD-authentic descriptions + structured mechanics)
export type { PMDAbilityEffect, PMDAbilityMechanic } from './pmd-ability-effects';
export {
    MAJOR_STATUSES_AND_DROWSY,
    PMD_ABILITY_EFFECTS,
    getPMDAbilityDesc,
    getPMDAbilityMechanic,
    getPMDAbilityMechanics,
} from './pmd-ability-effects';

// Gummi → IQ (type-derived, all generations)
export {
    GUMMI_TYPES,
    MAX_IQ,
    gummiIqGain,
    iqGainFor,
    speciesIqGain,
    clampIq,
    iqStars,
    iqLabel,
} from './pmd-gummi';
export { isOneOfSpecies } from './species-gate';

// IQ groups + skills
export type { IqSkill } from './pmd-iq';
export { baseStatTotal } from './base-stat-total';
export { IQ_SKILLS, IQ_SKILLS_OFF_MAX, iqSkillListed, lastIqSkillsOn, listedIqSkills, iqGroupFor, knowsOnlyFirstIqSkills, unlockedIqSkills, hasIqSkill, normalizeIqSkillsOff } from './pmd-iq';

// Level-up learnsets: the newest generation per species (#6785), and
// Explorers of Sky's spawn rule over one
export { rollEosMoveset } from './pmd-learnset';
export { learnsetHas, levelUpLearnset, movesLearnedAt, defaultMovesetFrom } from './pmd-learnset';
export type { LevelUpRow } from './pmd-learnset';
export { EGG_MOVE_POOL } from './egg-moves.generated';

// Move ranks (doc 87 §3): the rules combat and the move lists read
export type { MoveRank, MoveRankPoints, MoveRankStep, MoveRankRule, MoveRankExclusion } from './move-ranks';
export {
    MOVE_RANK_MAX,
    MOVE_RANK_POINTS_CAP,
    addMoveRankPoints,
    clampMoveRank,
    moveRankKey,
    moveRankOf,
    moveRankPointsOf,
    moveRankRule,
    moveRankStep,
    moveRanksFromPoints,
    rankedPower,
} from './move-ranks';
export type { MoveRankProgress, MoveRankText, MoveRankTranslate } from './move-rank-progress';
export { moveRankAria, moveRankDetail, moveRankGains, moveRankProgress, moveRankProgressFor } from './move-rank-progress';

// Damage calculator
export { calculatePMDDamage, explainPMDDamage } from './pmd-damage';
export type { PMDDamageExplanation, PMDDamageModifierId, PMDDamageTrace } from './pmd-damage';
export {
    MovePowerError,
    hiddenPowerFor,
    weatherBallFor,
    moveDamageRule,
    naturalGiftFor,
    rollMagnitude,
    rollPresent,
    rollPsywave,
    variableMoveType,
} from './pmd-move-power';
export type { MoveDamageRule } from './pmd-move-power';

// Move overrides data
export type { PMDMoveOverride } from './pmd-move-overrides';
export { PMD_MOVE_OVERRIDES, PMD_VARIABLE_DAMAGE } from './pmd-move-overrides';

// Move mechanics: the one record combat reads instead of the dex (doc 83 §2)
export type { MechanicField, MoveMechanics } from './pmd-move-mechanics';
export { getMoveMechanics, MOVE_CATEGORY_RULES, moveIgnoresAbilities } from './pmd-move-mechanics';
export type {
    DamageFraction,
    GuardPunishment,
    MechanicSource,
    MoveBoosts,
    MoveEffect,
    MoveGuard,
    MoveExplosion,
    MoveHitCount,
    MoveHpCost,
    MoveMechanicCategory,
    MoveMechanicsOverride,
    MoveSelfKo,
    MoveTrap,
    MoveTypeCost,
    StageRider,
    StageSteps,
} from './move-rules/move-rule';
export { MOVE_MECHANIC_CATEGORIES } from './move-rules/move-rule';
export { expectedHitCount, fewestHitCount, rollHitCount, strikeDamageFactor, totalStrikeFactor } from './move-rules/multi-hit';
export {
    FACADE_STATUSES,
    answersAsleep,
    chargeDefenseSteps,
    failsOnTarget,
    leavesOneHp,
    liftedFromTarget,
    liftsTarget,
    needsOppositeGender,
    needsOthersUsed,
    needsSleepingTarget,
    needsTerrain,
} from './move-rules/conditional';
export { EOS_CRINGE_MOVES, EOS_CRINGE_PERCENT } from './move-rules/flinch';
export type { GuardedAttack } from './move-rules/protection';
export {
    GUARD_HOLDING_STATES,
    GUARD_STATES_BY_MOVE,
    guardHolds,
    PROTECTION_STATES,
    PROTECTION_STATES_BY_NAME,
    SCREEN_STATES,
} from './move-rules/protection';
export {
    EOS_STATUS_MOVE_ACCURACY,
    EOS_STATUS_PERCENT,
    EOS_STATUS_UNSOURCED,
    RANDOM_STATUS_EFFECTS,
} from './move-rules/status-chance';
export { EOS_NOT_STAGES, EOS_STAT_STAGES } from './move-rules/stat-stages';
export { EOS_TRAPS, NON_EOS_TRAP_MOVE_IDS } from './move-rules/trapping';
export {
    EOS_DRAIN_SHARE,
    EOS_RECOIL_MAX_HP_CAP,
    EOS_RECOIL_MAX_HP_SHARE,
    recoilDamage,
} from './move-rules/recoil-drain';
export { ohkoAccuracy, ohkoRefusal, type OhkoBody } from './move-rules/ohko';
export {
    DEX_HP_COSTS,
    EOS_EXPLOSION_FOE_DAMAGE,
    EOS_EXPLOSIONS,
    EOS_HP_COSTS,
    explosionDamage,
    guardExplosion,
    hpCostAmount,
    type ExplosionBody,
    type ExplosionGuard,
} from './move-rules/self-ko';
export {
    BIDE_RELEASE_MULTIPLIER,
    COUNTER_EFFECTS,
    ENRAGED_RULE,
    REACTIVE_STATE_RULES,
    REACTIVE_STATES,
    answersWithStrike,
    counterEffect,
    isStoringMove,
    reflectedShare,
    type CounterEffect,
    type ReactiveState,
    type ReactiveStateRule,
} from './move-rules/counter';
export {
    doublesOnHiddenPlace,
    hiddenPlaceOf,
    reachesHiddenPlace,
    weatherSkipsCharge,
    type HiddenPlace,
} from './move-rules/deferred';

// Regional forms (Alolan Raichu): which region a forme is named for, or null
export type { FormRegion, RegionalFormFields, RegionalFormOf } from './regional-form';
export { FORM_REGIONS, regionalFormOf, regionalFormOfSpecies } from './regional-form';
