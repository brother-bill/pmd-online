import {
    copyBoosts,
    resolveEffectChance,
    resolveLayers,
    type MoveBoosts,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Stat moves (doc 83 §3.10): a status move's own stages (Swords Dance,
 * Growl, Screech), a move's `self.boosts` (Close Combat, Overheat), and a
 * secondary's stages on the target or the user (Metal Claw, Ancient Power).
 * The stages are mainline's; combat puts them on EoS's 0 to 20 scale.
 */

/** A status move's stages on its target: override, then the dex. */
export function resolveBoosts(input: MoveRuleInput): Resolved<MoveBoosts | null> {
    return resolveLayers({ override: input.mechanics?.boosts, dex: copyBoosts(input.dex?.boosts) });
}

/** The move's own `self.boosts`: override, then the dex. */
export function resolveSelfBoosts(input: MoveRuleInput): Resolved<MoveBoosts | null> {
    return resolveLayers({ override: input.mechanics?.selfBoosts, dex: copyBoosts(input.dex?.self?.boosts) });
}

/**
 * The dungeon's chance for a dex secondary that lays no status (a stage
 * change), 0 to 1, before Serene Grace: the dex's. A user's own boost is
 * never capped (doc 83 §3.10).
 */
export function stageEffectChance(input: MoveRuleInput, dexPercent: number): Resolved<number> {
    return resolveEffectChance(input, null, dexPercent, undefined, undefined);
}

export const statStagesRule: MoveCategoryRule = {
    category: 'stat-stages',
    matches: (_input, fields) =>
        fields.boosts !== null ||
        fields.selfBoosts !== null ||
        fields.effects.some(effect => effect.boosts !== null || effect.selfBoosts !== null),
};
