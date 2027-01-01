import { BALANCE } from '../../../shared/config/balance.config';
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';

/**
 * Does Power Construct act on a run of this kind, on this build's generator?
 *
 * It draws nothing and moves no tile, so every run has it as soon as
 * `BALANCE.zygardeComplete` is on. A Daily Descent or a Weekly Trial is one
 * contest, though, and waits for the next generator, on which everybody's day
 * starts again (doc 114 §6), as `ALLY_PICKUP_GENERATOR` has it.
 */
export function powerConstructPlays(seeded: boolean, generator: number = GENERATOR_VERSION): boolean {
    return !seeded || generator >= BALANCE.zygardeComplete.seededGenerator;
}
