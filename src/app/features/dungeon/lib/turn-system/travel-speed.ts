import { BALANCE } from '../../../../shared/config/balance.config';
import type { EntityStats, TravelSpeedChange } from './entity-types';

/**
 * Timed travel speed (owner playtest 2026-10-06).
 *
 * `EntityStats.travelSpeed` is the LEVEL the turn engine reads: 0.5 (acts
 * every other turn), 1, 2, 3 or 4. Before this file, a String Shot or a Slow
 * Trap wrote that number and nothing ever wrote it back. One slow halved the
 * player's turns for the rest of the floor.
 *
 * EoS gives every speed change its own counter. The level is the permanent
 * speed plus the sum of the counters still running, held between half speed
 * and 4x. That is the model here:
 *
 *  - the level ladder is read as STAGES, −1 (0.5) to 3 (4x), so "one slower"
 *    from 1 is 0.5 and "one faster" from 0.5 is 1, as the old step had it;
 *  - `travelSpeedBase` is the level with every timed change taken away. It
 *    is captured when the first timed change lands and dropped with the
 *    last one, so a body with nothing timed running is exactly the plain
 *    `travelSpeed` it always was;
 *  - a change is refused only when the level already sits at the bound it
 *    pushes towards (that is EoS's "can't go any lower"). Several slows
 *    therefore never go below half speed, and each one that did land wears
 *    off on its own clock.
 *
 * Every writer of a TIMED change comes through `addTimedTravelSpeed` /
 * `raiseTimedTravelSpeedTo`. An ABILITY's change is one of the counters
 * too, tagged with the ability's name (#6486, part 10): Slow Start's timed
 * slow, and Quick Feet's HELD rise, which never counts down and is laid and
 * lifted by `holdTravelSpeed` as its condition comes and goes. A PERMANENT source (Unburden, Speed Boost,
 * Steadfast) comes through `raiseTravelSpeedBase`, so it is not lost when a
 * slow underneath it wears off. A wipe (Wonder Tile, a new floor, a spar
 * reset) is `resetTravelSpeed`.
 *
 * No RNG anywhere: a counter is a fixed BALANCE count, so nothing here moves
 * the seeded stream the combat golden pins.
 */

const MIN_STAGE = -1;
const MAX_STAGE = 3;

/** 0.5 → −1, 1 → 0, 2 → 1, 3 → 2, 4 → 3. */
export function travelSpeedStage(level: number): number {
    if (level < 1) return MIN_STAGE;
    return Math.min(MAX_STAGE, Math.max(0, Math.round(level) - 1));
}

/** The inverse of `travelSpeedStage`, held to the ladder. */
export function travelSpeedLevel(stage: number): number {
    if (stage < 0) return 0.5;
    return Math.min(MAX_STAGE, Math.round(stage)) + 1;
}

/** How many ticks a change of this sign lasts (`BALANCE.travelSpeed*Turns`). */
export function travelSpeedChangeTurns(stages: number): number {
    return Math.max(
        1,
        stages < 0 ? BALANCE.travelSpeedSlowTurns : BALANCE.travelSpeedBoostTurns,
    );
}

/** The level the base and the running counters add up to. */
function settledLevel(base: number, changes: readonly TravelSpeedChange[]): number {
    const sum = changes.reduce((total, change) => total + change.stages, 0);
    const stage = Math.max(MIN_STAGE, Math.min(MAX_STAGE, travelSpeedStage(base) + sum));
    return travelSpeedLevel(stage);
}

/**
 * Lay one timed change of `stages` (signed). Returns the sign of what landed
 * (−1, +1) or 0 when the level already sat at the bound it pushes towards.
 * The sign is what replication sends (`applyStatStageDeltas` under `speed`),
 * so a receiving copy lays the same change through this same function.
 */
export function addTimedTravelSpeed(
    stats: EntityStats,
    stages: number,
    turns = travelSpeedChangeTurns(stages),
    /** The ability laying it, which tags the counter (Slow Start's). */
    ability?: string,
): number {
    if (stages === 0) return 0;
    const level = stats.travelSpeed ?? 1;
    const stage = travelSpeedStage(level);
    if (stages < 0 && stage <= MIN_STAGE) return 0;
    if (stages > 0 && stage >= MAX_STAGE) return 0;
    const running = stats.travelSpeedChanges ?? [];
    const base = running.length > 0 ? stats.travelSpeedBase ?? level : level;
    const change: TravelSpeedChange = { stages, turnsLeft: Math.max(1, turns), ...(ability ? { ability } : {}) };
    const changes = [...running, change];
    stats.travelSpeedBase = base;
    stats.travelSpeedChanges = changes;
    stats.travelSpeed = settledLevel(base, changes);
    return Math.sign(stages);
}

/**
 * Lay, change or lift `ability`'s HELD change (Quick Feet's): `stages` 0
 * lifts it. A held change never counts down; it stays until this lifts it
 * or a wipe (`resetTravelSpeed`) takes every change, after which the next
 * call lays it again. It is laid even with the level at a bound, where the
 * sum is held anyway, so a slow wearing off underneath it uncovers it.
 * Returns the level change it made right now.
 */
export function holdTravelSpeed(stats: EntityStats, ability: string, stages: number): number {
    const running = stats.travelSpeedChanges ?? [];
    const current = running.find(change => change.held && change.ability === ability);
    if ((current?.stages ?? 0) === stages) return 0;
    const before = stats.travelSpeed ?? 1;
    const base = running.length > 0 ? stats.travelSpeedBase ?? before : before;
    const rest = running.filter(change => change !== current);
    const changes = stages === 0 ? rest : [...rest, { stages, turnsLeft: 1, ability, held: true }];
    if (changes.length === 0) {
        resetTravelSpeed(stats, base);
    } else {
        stats.travelSpeedBase = base;
        stats.travelSpeedChanges = changes;
        stats.travelSpeed = settledLevel(base, changes);
    }
    return stats.travelSpeed - before;
}

/** Is a change `ability` laid still running on this body (Slow Start's slow, Quick Feet's rise)? */
export function hasAbilityTravelSpeed(stats: EntityStats, ability: string): boolean {
    return (stats.travelSpeedChanges ?? []).some(change => change.ability === ability);
}

/**
 * Raise to `level` for a while, if below it (the Quick Seed, the All-Mach
 * Orb). One counter for the whole climb, so it ends in one go.
 * Returns whether anything landed.
 */
export function raiseTimedTravelSpeedTo(stats: EntityStats, level: number): boolean {
    const climb = travelSpeedStage(level) - travelSpeedStage(stats.travelSpeed ?? 1);
    if (climb <= 0) return false;
    return addTimedTravelSpeed(stats, climb) !== 0;
}

/**
 * A PERMANENT change of `stages` (Unburden, Speed Boost, Steadfast). With
 * timed changes running it moves the base under them, so it outlasts them.
 * Returns the level change it made right now (0 when held at a bound).
 */
export function raiseTravelSpeedBase(stats: EntityStats, stages: number): number {
    const before = stats.travelSpeed ?? 1;
    const running = stats.travelSpeedChanges ?? [];
    if (running.length === 0) {
        stats.travelSpeed = travelSpeedLevel(travelSpeedStage(before) + stages);
        return stats.travelSpeed - before;
    }
    const base = stats.travelSpeedBase ?? before;
    stats.travelSpeedBase = travelSpeedLevel(travelSpeedStage(base) + stages);
    stats.travelSpeed = settledLevel(stats.travelSpeedBase, running);
    return stats.travelSpeed - before;
}

/** Wipe every timed change and set the level outright (Wonder Tile, a new floor). */
export function resetTravelSpeed(stats: EntityStats, level = 1): void {
    stats.travelSpeed = level;
    stats.travelSpeedChanges = undefined;
    stats.travelSpeedBase = undefined;
}

/** What one tick did to the level, when it changed it. */
export interface TravelSpeedTick {
    before: number;
    after: number;
}

/**
 * One world tick of the holder's own clock: every counter but a held one
 * counts down, and the ones that reach zero are taken off. Returns the level change when one
 * ending moved it. A counter can end without moving it: a slow that was
 * already held at half speed by a second slow, say.
 */
export function tickTravelSpeedChanges(stats: EntityStats): TravelSpeedTick | null {
    const running = stats.travelSpeedChanges;
    if (!running || running.length === 0) return null;
    const before = stats.travelSpeed ?? 1;
    const base = stats.travelSpeedBase ?? before;
    // A held change (Quick Feet's) does not count down: its ability lifts it.
    const left = running
        .map(change => (change.held ? change : { ...change, turnsLeft: change.turnsLeft - 1 }))
        .filter(change => change.held || change.turnsLeft > 0);
    if (left.length === 0) {
        resetTravelSpeed(stats, base);
    } else {
        stats.travelSpeedChanges = left;
        stats.travelSpeed = settledLevel(base, left);
    }
    const after = stats.travelSpeed;
    return after === before ? null : { before, after };
}

/** The log line for a tick that moved the level (`tickTravelSpeedChanges`). */
export function travelSpeedRestoredKey({ before, after }: TravelSpeedTick): string {
    if (after === 1) return 'dungeon.log.combat.speed-normal';
    return after > before
        ? 'dungeon.log.combat.speed-slow-faded'
        : 'dungeon.log.combat.speed-boost-faded';
}
