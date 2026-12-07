import { BALANCE } from '../../config/balance.config';
import { pmdGenerations } from './pmd-generations';

/**
 * A move's own critical-hit ratio, read off the gen-9 dex:
 * - `'sure'`: the dex's `willCrit` (Wicked Blow, Surging Strikes), a critical
 *   hit whenever it lands;
 * - `'high'`: the dex's `critRatio` above 1 (the Slash family, Stone Edge,
 *   Night Slash …), Explorers' raised ratio;
 * - `'normal'`: everything else, the regular attack and an unknown name too.
 */
export type MoveCritRule = 'sure' | 'high' | 'normal';

export function moveCritRule(moveName: string): MoveCritRule {
    const dex = pmdGenerations.get(9).moves.get(moveName);
    if (!dex) return 'normal';
    if (dex.willCrit) return 'sure';
    return (dex.critRatio ?? 1) > 1 ? 'high' : 'normal';
}

/**
 * The move's critical chance before the IQ and ability bonuses, 0 to 1:
 * `BALANCE.highCritRate` for a high ratio (Explorers gives Slash, Karate
 * Chop, Night Slash and Razor Leaf 30%), 1 for a sure crit, else
 * `BALANCE.critRate`. The roll that reads it is still one draw.
 */
export function moveBaseCritRate(moveName: string): number {
    switch (moveCritRule(moveName)) {
        case 'sure':
            return 1;
        case 'high':
            return BALANCE.highCritRate;
        case 'normal':
            return BALANCE.critRate;
    }
}
