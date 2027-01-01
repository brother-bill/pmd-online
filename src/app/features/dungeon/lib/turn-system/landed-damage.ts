import {
    BALANCE,
    applyEnemyDamageTuning,
    type EnemyDamageTuningContext,
} from '../../../../shared/config/balance.config';
import { hasActiveAbility } from './ability-engine';
import type { DungeonEntity } from './entity-types';

/**
 * What happens to one picked damage roll before it lands: the layers the
 * combat resolver applies after `calculatePMDDamage`, in its order. A pure
 * function of numbers, so the resolver and the wiki's damage calculator
 * (`features/wiki/damage-calculator/`) run the same arithmetic. The resolver
 * decides each flag from the bodies on the floor; the calculator from the
 * player's inputs.
 */
export interface LandedDamageLayers {
    /**
     * The fixed-damage and one-hit-KO families: the number IS the effect (a
     * Super Fang halves, a Fissure knocks out), so no layer below moves it.
     */
    flat: boolean;
    /** A burned attacker's damaging hit, unless it has Guts (`burnWeakens`). */
    burnWeakened: boolean;
    /** Set when an enemy hits your side; null for every other pairing. */
    enemyTuning: EnemyDamageTuningContext | null;
    /** The target's Reflect or Light Screen (`screenScalar`), 1 without one. */
    screenScalar: number;
    /** The floor conditions' factor and Me First's boost, 1 without them. */
    floorScalar: number;
    /**
     * The target is Wide Open (Glaive Rush, doc 83 §3.11):
     * `BALANCE.wideOpenDamageScalar`, 1 otherwise (`wideOpenScalarFor`).
     */
    wideOpenScalar: number;
    /**
     * What the attacker's exclusive items do to this hit (doc 88 §8 EX-6a,
     * `exclusiveDamageDealtScalar`). Absent or 1 without them, so the wiki's
     * damage calculator, which has no bag, leaves it out, as the next one.
     */
    bagDealtScalar?: number;
    /**
     * What the target's exclusive items let through
     * (`exclusiveDamageTakenScalar`). With a screen up, the two share one
     * limit (`screenAndItemScalar`).
     */
    bagTakenScalar?: number;
    /** The attacker's Giant Toppler IQ (`iqDamageDealtScalar`), absent or 1 without it. */
    iqDealtScalar?: number;
}

/** One roll through each layer: the number after each, the last one landing. */
export interface LandedDamage {
    /** The roll, at least 1. */
    roll: number;
    afterBurn: number;
    afterTuning: number;
    /** After the screen and the floor: the damage the target takes. */
    landed: number;
}

export function landedDamage(roll: number, layers: LandedDamageLayers): LandedDamage {
    const rolled = Math.max(1, roll);
    // A burned attacker's hit is cut, physical or special (any side).
    const afterBurn = !layers.flat && layers.burnWeakened
        ? Math.max(1, Math.floor(rolled * BALANCE.burnDamageScalar))
        : rolled;
    // Enemy tuning layer (balance.config.ts): enemy → player/ally hits only.
    const afterTuning = !layers.flat && layers.enemyTuning
        ? applyEnemyDamageTuning(afterBurn, layers.enemyTuning)
        : afterBurn;
    // Screens, then the floor, then Wide Open, then the bag: after the
    // tuning layer, so a screen halves what would really have landed. One
    // product, floored, with a 1-damage minimum — halving is a halving,
    // never an immunity.
    const guard = layers.flat ? 1 : screenAndItemScalar(layers.screenScalar, layers.bagTakenScalar ?? 1);
    const floor = layers.flat ? 1 : layers.floorScalar;
    const open = layers.flat ? 1 : layers.wideOpenScalar;
    const dealt = layers.flat ? 1 : (layers.bagDealtScalar ?? 1);
    const iq = layers.flat ? 1 : (layers.iqDealtScalar ?? 1);
    const factor = guard * floor * open * dealt * iq;
    const landed = factor === 1 ? afterTuning : Math.max(1, Math.floor(afterTuning * factor));
    return { roll: rolled, afterBurn, afterTuning, landed };
}

/**
 * What a screen and the target's halving item let through together: never
 * under `BALANCE.screenWithItemMinScalar` (owner, 2026-12-29), so Time Shield
 * behind Reflect takes half a physical hit and not a quarter. Either one
 * alone keeps its own number.
 */
function screenAndItemScalar(screen: number, item: number): number {
    if (screen === 1 || item === 1) return screen * item;
    return Math.max(BALANCE.screenWithItemMinScalar, screen * item);
}

/**
 * Does a burn weaken this hit? The one test the combat resolver, the ally's
 * move scoring and the wiki's damage calculator all ask, for the
 * `burnWeakened` layer.
 *
 * Explorers of Sky cuts every damaging hit a burned attacker lands,
 * physical or special (`BURN_DAMAGE_MULTIPLIER`, `BALANCE.burnDamageScalar`,
 * doc 01 row 16). Two exemptions:
 *  - Guts (owner 2026-12-20, #7048 (a)): its holder is not weakened at all,
 *    a recorded departure from EoS, where it is. An ability that is
 *    suppressed (Gastro Acid) is no exemption (`hasActiveAbility`).
 *  - A flat hit (a fixed-damage or one-hit-KO move): `landedDamage` leaves
 *    it alone whatever this says, through `flat`.
 *
 * A status move deals no damage, so it is never weakened. A move the dex
 * lacks (`null`) lands as a placeholder hit and is weakened like any other.
 *
 * Reads `statuses` itself rather than `hasStatus`: status-engine imports
 * this file (`screenScalar`), and the import must not run back.
 */
export function burnWeakens(attacker: DungeonEntity, move: { readonly category?: string } | null | undefined): boolean {
    if (move?.category === 'Status') return false;
    if (!(attacker.statuses ?? []).some(status => status.type === 'burn')) return false;
    return !hasActiveAbility(attacker, 'Guts');
}

/**
 * Reflect / Light Screen (doc 30 §1.1): the target's own screen softens the
 * matching category. `screenScalarFor` (status-engine) asks this with the
 * body's statuses.
 */
export function screenScalar(category: string | undefined, screens: { reflect: boolean; lightScreen: boolean }): number {
    if (category === 'Physical' && screens.reflect) return BALANCE.screenDamageScalar;
    if (category === 'Special' && screens.lightScreen) return BALANCE.screenDamageScalar;
    return 1;
}
