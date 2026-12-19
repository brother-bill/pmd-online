import {
    BALANCE,
    applyEnemyDamageTuning,
    type EnemyDamageTuningContext,
} from '../../../../shared/config/balance.config';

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
    /** A burned attacker's physical move, unless it has Guts. */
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
    // Burned attackers deal reduced physical damage (any side).
    const afterBurn = !layers.flat && layers.burnWeakened
        ? Math.max(1, Math.floor(rolled * BALANCE.burnPhysicalScalar))
        : rolled;
    // Enemy tuning layer (balance.config.ts): enemy → player/ally hits only.
    const afterTuning = !layers.flat && layers.enemyTuning
        ? applyEnemyDamageTuning(afterBurn, layers.enemyTuning)
        : afterBurn;
    // Screens, then the floor, then Wide Open: after the tuning layer, so a
    // screen halves what would really have landed. One product, floored,
    // with a 1-damage minimum — halving is a halving, never an immunity.
    const screen = layers.flat ? 1 : layers.screenScalar;
    const floor = layers.flat ? 1 : layers.floorScalar;
    const open = layers.flat ? 1 : layers.wideOpenScalar;
    const factor = screen * floor * open;
    const landed = factor === 1 ? afterTuning : Math.max(1, Math.floor(afterTuning * factor));
    return { roll: rolled, afterBurn, afterTuning, landed };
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
