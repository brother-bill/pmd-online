/**
 * Which of a floor's opening wild Pokémon are asleep when the team arrives
 * (Discord 2026-12-24; owner the same day: "Walking next to a sleeping
 * pokemon would wake them I believe in the original games". They would:
 * doc 02 §5.2, cites the games' code).
 *
 * The status it lays is an ordinary Sleep with no timer
 * (`status-engine.ts`, `layWildSleep`), which ends when a team member stands
 * next to the sleeper or anything takes HP off it. This file only says who
 * gets one.
 *
 * Like a wild moveset (`wild-moveset.ts`) and a guise, it is the FLOOR's:
 * one draw per body on a stream of its own, off the floor's layout seed and
 * the body's id. So every client of a party lays the same sleepers with
 * nothing on the wire, a rescue walks the fallen team's floor, and the
 * gameplay stream every combat golden is pinned on is untouched.
 *
 * Free of Phaser and of Angular.
 */
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { mixSeed } from '../../../shared/lib/util/rng';
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';

/** Salts the sleep streams apart from the moveset, guise and spot streams on the same floor seed and id. */
const WILD_SLEEP_STREAM_SALT = 0x51ee_9e25;

/**
 * The first floor generator with sleepers on its floors.
 *
 * Who is asleep is part of the floor a seed promises, so it may only change
 * with `GENERATOR_VERSION`, whose new number the seeded runs play from the
 * game day pmd-contracts' `SEEDED_GENERATOR_PINS` dates. The bump that
 * reaches this number turns the sleepers on everywhere at once, on that
 * date for a Daily Descent or a Weekly Trial.
 */
export const WILD_SLEEP_GENERATOR = 22;

/** The percent chance that an opening wild Pokémon is asleep at a dungeon level (`BALANCE.wildSleepByDL`). */
export function wildSleepPercent(dungeonLevel: number): number {
    const rows = BALANCE.wildSleepByDL;
    return (rows.find(row => dungeonLevel <= row.maxDL) ?? rows[rows.length - 1]).percent;
}

/** `wildSleepPercent` as a floor of this build plays it: 0 before `WILD_SLEEP_GENERATOR`. */
export function floorWildSleepPercent(dungeonLevel: number, generator: number = GENERATOR_VERSION): number {
    return generator >= WILD_SLEEP_GENERATOR ? wildSleepPercent(dungeonLevel) : 0;
}

/** One body's draw: is it asleep on this floor, at this percent chance? */
export function drawsWildSleep(floorSeed: number, enemyId: string, percent: number): boolean {
    if (percent <= 0) return false;
    const stream = mulberry32(mixSeed(mixSeed(floorSeed, WILD_SLEEP_STREAM_SALT), hashString(enemyId)));
    return stream() * 100 < percent;
}
