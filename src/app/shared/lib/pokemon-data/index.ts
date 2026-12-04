// PMD type definitions
export type {
    PMDMove,
    PMDMoveRange,
    PMDMoveTarget,
    PMDAnimationType,
    PMDBeamShape,
    PMDVfxAnchor,
    PMDStatStages,
    PMDDamageContext,
    PMDDamageResult,
    PMDSpriteInfo,
} from './pmd-types';
export { DEFAULT_PMD_STAT_STAGES, stageToMultiplier } from './pmd-types';

// PMD type effectiveness
export {
    toPMDEffectiveness,
    calcPMDTypeEffectiveness,
    PMD_SUPER_EFFECTIVE,
    PMD_NOT_EFFECTIVE,
    PMD_IMMUNE,
    PMD_TRUE_IMMUNE,
    PMD_NEUTRAL,
} from './pmd-type-effectiveness';

// Move adapter
export type { MoveDetails } from './pmd-move-adapter';
export {
    getPMDMove,
    describeMove,
    moveDetails,
    classifyMove,
    inferVfxAnchor,
    pmdGenerations,
} from './pmd-move-adapter';
// The dex behind `pmdGenerations` is a chunk the front door awaits (PMD-04).
export { isPmdDexLoaded, loadPmdDex, warmPmdDex } from './pmd-generations';
export type { CanonMoveRange } from './pmd-canon-ranges';
export { CANON_MOVE_RANGES, getCanonMoveRange } from './pmd-canon-ranges';

// Species adapter
export { getPMDSpriteInfo, getPMDSpecies, rollGender, speciesGenders } from './pmd-species-adapter';

// Portraits: the forme's SpriteCollab variant, by dex number
export type { ArrivedFormName, PortraitVariantOptions, PortraitVariants } from './pmd-portrait';
export { arrivedFormVariant, formeFormVariant, portraitShinyOf, portraitVariantsFor } from './pmd-portrait';

// Mega evolution (held-stone mode switch)
export type { MegaForme } from './pmd-mega';
export {
    megaFormes,
    megaStoneId,
    resolveMega,
    megaEligibility,
    megaFormeByName,
    megaFormeByStone,
} from './pmd-mega';

// Ability effects (PMD-authentic descriptions + structured mechanics)
export type { PMDAbilityEffect, PMDAbilityMechanic } from './pmd-ability-effects';
export {
    PMD_ABILITY_EFFECTS,
    getPMDAbilityDesc,
    getPMDAbilityMechanic,
} from './pmd-ability-effects';

// Gummi → IQ (type-derived, all generations)
export {
    GUMMI_TYPES,
    MAX_IQ,
    gummiIqGain,
    iqGainFor,
    clampIq,
    iqStars,
    iqLabel,
} from './pmd-gummi';

// IQ groups + skills
export type { IqSkill } from './pmd-iq';
export { IQ_SKILLS, iqGroupFor, unlockedIqSkills, hasIqSkill } from './pmd-iq';

// Learnsets (PMD level-up moves, @pkmn fallback for gen 5+)
export { pmdLevelUpMoves, pmdMovesLearnedAt, pmdDefaultMoveset } from './pmd-learnset';

// Damage calculator
export { calculatePMDDamage, explainPMDDamage } from './pmd-damage';
export type { PMDDamageExplanation, PMDDamageModifierId, PMDDamageTrace } from './pmd-damage';
export {
    MovePowerError,
    hiddenPowerFor,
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
export {
    EOS_CRINGE_MOVES,
    PMD_MOVE_OVERRIDES,
    PMD_VARIABLE_DAMAGE,
} from './pmd-move-overrides';
