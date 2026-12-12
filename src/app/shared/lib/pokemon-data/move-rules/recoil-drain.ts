import { BALANCE } from '../../../config/balance.config';
import {
    byId,
    resolveLayers,
    type DamageFraction,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Recoil and drain (doc 83 §3.7). A drain heals the user by a share of the
 * damage dealt, at least 1 (Absorb, Giga Drain, Drain Punch). Recoil hurts
 * the user (Take Down, Double-Edge, Brave Bird). Both apply even on a KO;
 * Rock Head refuses recoil and Liquid Ooze turns a drain around.
 *
 * The EoS facts are read from the ROM's move handlers as the pret/pmd-sky
 * decompilation has them (`asm/overlay_29_*.s`, the functions pmdsky-debug
 * names in `symbols/overlay29/move_effects.yml`):
 *
 * - Every EoS drain heals HALF the damage dealt, at least 1:
 *   `DoMoveDamageDrain` (Mega Drain, Giga Drain, Leech Life, Drain Punch),
 *   `DoMoveAbsorb` and `DoMoveDreamEater`. Liquid Ooze (ability 0x3a)
 *   turns that share into damage to the user.
 * - EoS recoil is NOT a share of the damage. Each handler reads the user's
 *   own max HP (capped at 999) and charges an EIGHTH of it, at least 1,
 *   through `CalcRecoilDamageFixed`: `DoMoveDamageWithRecoil` (Take Down,
 *   Submission, Volt Tackle, Wood Hammer, Brave Bird), `DoMoveDoubleEdge`
 *   and `DoMoveFlareBlitz`. `DoMoveHeadSmash` charges a QUARTER. Rock Head
 *   (ability 7) skips the charge, and nothing is charged when no damage
 *   was dealt.
 *
 * So the drain shares below are the ones combat applies, and the recoil
 * shares are a different quantity: `EOS_RECOIL_MAX_HP_SHARE` and
 * `resolveRecoilMaxHp` record EoS's recoil and doc 83 §4.8's rule for
 * moves EoS never had, but combat still charges `resolveRecoil`'s share of
 * the damage dealt until it reads a max-HP basis (`combat-resolver.ts`,
 * the recoil block after the drain block; the next step of #5461). The
 * damage dealt is the HP the target actually lost, never the rolled number
 * past its last HP (Discord 2026-12-09: a Brave Bird charged 600 for an
 * overkill), so a recoil is at most the move's share of the target's HP.
 */

/** Half the damage dealt: every EoS drain's share. */
const HALF: DamageFraction = Object.freeze([1, 2] as const);
/** An eighth of the user's max HP: EoS's ordinary recoil. */
const EIGHTH: DamageFraction = Object.freeze([1, 8] as const);
/** A quarter of the user's max HP: Head Smash's recoil. */
const QUARTER: DamageFraction = Object.freeze([1, 4] as const);

/**
 * Explorers of Sky's drain share for every drain move it has, of the damage
 * dealt. A dex drain move missing here is one EoS never had, and
 * `drainRuleShare` holds it to `BALANCE.nonEosDrainShareCap`.
 * `recoil-drain-moves.spec.ts` fails when a dex drain move with an EoS PP
 * row is missing.
 */
export const EOS_DRAIN_SHARE: Readonly<Record<string, DamageFraction>> = Object.freeze({
    absorb: HALF, // DoMoveAbsorb
    megadrain: HALF, // DoMoveDamageDrain
    gigadrain: HALF,
    leechlife: HALF,
    drainpunch: HALF,
    dreameater: HALF, // DoMoveDreamEater (a sleeping target only)
});

/**
 * Explorers of Sky's recoil for every recoil move it has, as a share of the
 * USER'S MAX HP (capped at 999 before the share is taken), at least 1. Not
 * a share of the damage: see the file comment. Combat does not read it yet.
 */
export const EOS_RECOIL_MAX_HP_SHARE: Readonly<Record<string, DamageFraction>> = Object.freeze({
    // DoMoveDamageWithRecoil
    takedown: EIGHTH,
    submission: EIGHTH,
    volttackle: EIGHTH,
    woodhammer: EIGHTH,
    bravebird: EIGHTH,
    doubleedge: EIGHTH, // DoMoveDoubleEdge
    flareblitz: EIGHTH, // DoMoveFlareBlitz
    headsmash: QUARTER, // DoMoveHeadSmash
});

function fraction(dex: readonly number[] | undefined): DamageFraction | null {
    return dex ? Object.freeze([dex[0], dex[1]] as const) : null;
}

function share(value: DamageFraction): number {
    return value[0] / value[1];
}

/**
 * Doc 83 §4.8's drain rule for a move EoS never had: the cap
 * (`BALANCE.nonEosDrainShareCap`, half) when the dex share is above it,
 * nothing (the dex share stands) when it is not. Draining Kiss and
 * Oblivion Wing heal half, not three quarters.
 */
export function drainRuleShare(dex: DamageFraction | null): DamageFraction | undefined {
    const cap = BALANCE.nonEosDrainShareCap;
    return dex && share(dex) > share(cap) ? Object.freeze([cap[0], cap[1]] as const) : undefined;
}

/**
 * Doc 83 §4.8's recoil rule for a move EoS never had, as a share of the
 * user's max HP the way EoS charges recoil: a quarter when the dex share of
 * the damage is half or more (Head Smash's tier), an eighth otherwise.
 * `null` for a move with no dex recoil.
 */
export function recoilRuleMaxHpShare(dex: DamageFraction | null): DamageFraction | null {
    if (!dex) return null;
    const rule = BALANCE.nonEosRecoilMaxHpShare;
    const tier = share(dex) >= rule.heavyFromDexShare ? rule.heavy : rule.normal;
    return Object.freeze([tier[0], tier[1]] as const);
}

/** The recoil share OF THE DAMAGE DEALT that combat charges today: override, then the dex. */
export function resolveRecoil(input: MoveRuleInput): Resolved<DamageFraction | null> {
    return resolveLayers({ override: input.mechanics?.recoil, dex: fraction(input.dex?.recoil) });
}

/**
 * The recoil share OF THE USER'S MAX HP, in doc 83 §2's order: EoS's own
 * (`EOS_RECOIL_MAX_HP_SHARE`), then §4.8's rule for a move EoS never had,
 * then nothing. An override that takes recoil away (`mechanics.recoil:
 * null`) takes this away too. Not read by combat yet.
 */
export function resolveRecoilMaxHp(input: MoveRuleInput): Resolved<DamageFraction | null> {
    const own = input.mechanics?.recoil;
    return resolveLayers({
        override: own === null ? null : undefined,
        eos: byId(EOS_RECOIL_MAX_HP_SHARE, input.id),
        rule: input.isEos ? undefined : (recoilRuleMaxHpShare(resolveRecoil(input).value) ?? undefined),
        dex: null,
    });
}

/**
 * The drain share of the damage dealt, in doc 83 §2's order: the override,
 * EoS's own (`EOS_DRAIN_SHARE`), the cap for a move EoS never had, then the
 * dex.
 */
export function resolveDrain(input: MoveRuleInput): Resolved<DamageFraction | null> {
    const dex = fraction(input.dex?.drain);
    return resolveLayers({
        override: input.mechanics?.drain,
        eos: byId(EOS_DRAIN_SHARE, input.id),
        rule: input.isEos ? undefined : drainRuleShare(dex),
        dex,
    });
}

export const recoilDrainRule: MoveCategoryRule = {
    category: 'recoil-drain',
    // Mind Blown's and Struggle's HP-share recoil is the dex's own flag; no
    // turn-system file reads either yet.
    matches: (input, fields) =>
        fields.recoil !== null || fields.drain !== null || !!input.dex?.mindBlownRecoil || !!input.dex?.struggleRecoil,
};
