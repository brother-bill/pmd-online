import {
    resolveLayers,
    type DamageFraction,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Recoil and drain (doc 83 §3.7): a share of the damage dealt, at least 1,
 * paid by the user (Take Down, Double-Edge, Brave Bird) or healed to it
 * (Absorb, Giga Drain, Drain Punch). Both apply even on a KO; Rock Head
 * refuses recoil and Liquid Ooze turns a drain around.
 */

function fraction(dex: readonly number[] | undefined): DamageFraction | null {
    return dex ? Object.freeze([dex[0], dex[1]] as const) : null;
}

/** The recoil share: override, then the dex. */
export function resolveRecoil(input: MoveRuleInput): Resolved<DamageFraction | null> {
    return resolveLayers({ override: input.mechanics?.recoil, dex: fraction(input.dex?.recoil) });
}

/** The drain share: override, then the dex. */
export function resolveDrain(input: MoveRuleInput): Resolved<DamageFraction | null> {
    return resolveLayers({ override: input.mechanics?.drain, dex: fraction(input.dex?.drain) });
}

export const recoilDrainRule: MoveCategoryRule = {
    category: 'recoil-drain',
    // Mind Blown's and Struggle's HP-share recoil is the dex's own flag; no
    // turn-system file reads either yet.
    matches: (input, fields) =>
        fields.recoil !== null || fields.drain !== null || !!input.dex?.mindBlownRecoil || !!input.dex?.struggleRecoil,
};
