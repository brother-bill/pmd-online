import {
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Charge, recharge and delayed moves (doc 83 §3.8, §3.17): the two-turn
 * moves (Solar Beam, Fly, Dig, Skull Bash), the ones a landed hit costs the
 * user its next turn for (Hyper Beam, Giga Impact, Roar of Time), and the
 * delayed hits (Future Sight, Doom Desire), which land at once today.
 */

/** A two-turn move's charge turn: override, then the dex's `charge` flag. */
export function resolveCharge(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({ override: input.mechanics?.charge, dex: !!input.dex?.flags.charge });
}

/** A landed hit costs the next turn: override, then the dex's `mustrecharge`. */
export function resolveRecharge(input: MoveRuleInput): Resolved<boolean> {
    return resolveLayers({
        override: input.mechanics?.recharge,
        dex: input.dex?.self?.volatileStatus === 'mustrecharge',
    });
}

export const deferredRule: MoveCategoryRule = {
    category: 'deferred',
    matches: (input, fields) => fields.charge || fields.recharge || !!input.dex?.flags.futuremove,
};
