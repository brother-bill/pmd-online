// PMD type definitions
export type {
    PMDMove,
    PMDMoveRange,
    PMDMoveTarget,
    PMDAnimationType,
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
export { getPMDMove, getAllPMDMoves, getPMDMoveOverride, describeMove, classifyMove, pmdGenerations } from './pmd-move-adapter';
export type { CanonMoveRange } from './pmd-canon-ranges';
export { CANON_MOVE_RANGES, getCanonMoveRange } from './pmd-canon-ranges';

// Species adapter
export {
    getPMDSpriteInfo,
    getPMDSpecies,
    rollGender,
    searchPMDSpecies,
    getAllPMDSpecies,
} from './pmd-species-adapter';

// Mega evolution (held-stone mode switch)
export type { MegaForme } from './pmd-mega';
export {
    MEGA_FORMES,
    megaStoneId,
    megaFormeForStone,
    isMegaStone,
    resolveMega,
    megaEligibility,
    speciesDisplayName,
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
    WONDER_GUMMI_IQ,
    NECTAR_IQ,
    MAX_IQ,
    gummiIqGain,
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
export { calculatePMDDamage } from './pmd-damage';

// Move overrides data
export type { PMDMoveOverride } from './pmd-move-overrides';
export { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
