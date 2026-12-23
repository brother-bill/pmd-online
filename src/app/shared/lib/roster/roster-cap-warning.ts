import { BALANCE } from '../../config/balance.config';

/**
 * The warning step a roster of `count` has reached (doc 93 §5.3 item 3), or
 * null while there is room: the first is `belowCap` places short of the cap,
 * then one every `step` Pokémon, and the cap itself is the last. The team
 * desk's meter and the square's notice both read it.
 */
export function rosterCapWarningStep(count: number, cap: number = BALANCE.rosterCap): number | null {
    const { belowCap, step } = BALANCE.rosterCapWarning;
    const first = cap - belowCap;
    if (count < first) return null;
    if (count >= cap) return cap;
    return first + Math.floor((count - first) / step) * step;
}
