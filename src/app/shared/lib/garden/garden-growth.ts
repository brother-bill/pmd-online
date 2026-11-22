import { FLOWER_BOOST_MAX_MS } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { FLOWER_SPECIES_DEFS, FLOWER_STAGE_LADDER, flowerSpeciesOf } from '../../config/flower-genetics';
import type { FlowerStage } from '../../config/flower-genetics';
import { CROPS, cropOf } from '../../config/crops.config';

/**
 * A planted bed grows on the SERVER's clock (owner playtest #4607: "should
 * start out as a little dirt mound … grow to a flower after 1 day … real life
 * server time (24 hours)"). A pure module: every function is handed the
 * instant it works at, and none of them reads a clock.
 *
 * ## The rule
 *
 * A bed's growth is `(now - plantedAt + boostMs) / growMs`, clamped to
 * `[0, 1]`. `plantedAt` is the epoch-ms instant it went into the ground on
 * the server's clock, `boostMs` is the growth watering and Compost have taken
 * off it, and `growMs` is its row's `growHours` (`growMsFor`). The rungs are
 * where growth crosses `BALANCE.gardenGrowth.stageAt`: a seed (the mound)
 * below a third, a sprout below two thirds, a bud below 1, and a bloom (a
 * ripe crop) at 1.
 *
 * Stages LATCH: settling only ever moves a bed up the ladder
 * (`settleGrowthFields`), so settling at more instants than another client
 * did cannot leave the two gardens in different places, which is what lets
 * an offline garden equal one visited every morning (`rollGarden` settles at
 * each day boundary of a catch-up). Only a pick moves a bed back down, and it
 * re-anchors `plantedAt` when it does (`pickBloom`).
 *
 * ## Why every arithmetic step is in whole milliseconds
 *
 * A rung starts at a fraction of `growMs` (`thresholdMs`, rounded once), and
 * growth is compared against it in ms. Comparing `8 / 24` against `1 / 3` in
 * floating point happens to agree, but `7 / 21` against a threshold computed
 * another way need not, and a sprout that appears a millisecond late on one
 * client and on time on another is a desync nobody could see.
 */

/** One hour, in ms. */
export const HOUR_MS = 3_600_000;

/** The fields growth reads, on a flower's or a crop's state. */
export interface GrowthFields {
    stage: FlowerStage;
    plantedAt?: number;
    boostMs?: number;
}

/** A bed's time from planting to bloom (ripe), in ms: its row's `growHours`, or the default. */
export function growMsFor(furnitureId: string): number {
    const crop = cropOf(furnitureId);
    const species = crop ? undefined : flowerSpeciesOf(furnitureId);
    const hours = crop ? CROPS[crop].growHours : species ? FLOWER_SPECIES_DEFS[species].growHours : undefined;
    return Math.round((hours ?? BALANCE.gardenGrowth.growHours) * HOUR_MS);
}

/** Seed, sprout and bud grow; a bloom is done and a wilt needs water, not time. */
export function isGrowingStage(stage: FlowerStage): boolean {
    return stage === 'seed' || stage === 'sprout' || stage === 'bud';
}

/** Where `stage` starts, as a fraction of the growing time. A wilt is a bloom that lost its looks. */
export function stageFraction(stage: FlowerStage): number {
    const at = BALANCE.gardenGrowth.stageAt;
    switch (stage) {
        case 'seed':
            return 0;
        case 'sprout':
            return at.sprout;
        case 'bud':
            return at.bud;
        default:
            return at.bloom;
    }
}

/** Where `stage` starts, in ms of growth for a bed that takes `growMs`. */
export function thresholdMs(stage: FlowerStage, growMs: number): number {
    return Math.round(stageFraction(stage) * growMs);
}

/** The rung after a growing one; null for a bloom or a wilt. */
export function nextGrowthStage(stage: FlowerStage): FlowerStage | null {
    if (!isGrowingStage(stage)) return null;
    return FLOWER_STAGE_LADDER[FLOWER_STAGE_LADDER.indexOf(stage) + 1] ?? null;
}

/** Growth reached at `nowMs`, in ms (`now - plantedAt + boostMs`), or null with no `plantedAt`. */
export function grownMs(fields: GrowthFields, nowMs: number): number | null {
    if (fields.plantedAt === undefined) return null;
    return nowMs - fields.plantedAt + (fields.boostMs ?? 0);
}

/** Growth at `nowMs` as a fraction in `[0, 1]`, or null with no `plantedAt`. */
export function growthProgress(fields: GrowthFields, nowMs: number, growMs: number): number | null {
    const grown = grownMs(fields, nowMs);
    if (grown === null) return null;
    return Math.max(0, Math.min(1, grown / growMs));
}

/** The rung `grown` ms of growth stands on (bloom at the full `growMs`). */
export function stageForGrown(grown: number, growMs: number): FlowerStage {
    if (grown >= thresholdMs('bloom', growMs)) return 'bloom';
    if (grown >= thresholdMs('bud', growMs)) return 'bud';
    if (grown >= thresholdMs('sprout', growMs)) return 'sprout';
    return 'seed';
}

/**
 * The most `boostMs` may hold at `nowMs`: never more than the whole growing
 * time or the contract's `FLOWER_BOOST_MAX_MS`, and never so much that growth
 * passes 1 at `nowMs` from the boost (a bed already past 1 keeps what it has
 * and gains nothing). A boost can OPEN a bud, and the instant it does is the
 * instant it opened (`bloomedAtMs`).
 */
export function boostCeiling(fields: GrowthFields, nowMs: number, growMs: number): number {
    const current = fields.boostMs ?? 0;
    const elapsed = fields.plantedAt === undefined ? 0 : nowMs - fields.plantedAt;
    const room = Math.max(current, growMs - elapsed);
    return Math.max(0, Math.min(FLOWER_BOOST_MAX_MS, growMs, room));
}

/**
 * `fields` with `addMs` more growth taken off at `nowMs`, within
 * `boostCeiling`. The SAME object when nothing moves: a bed that is not
 * growing, has no `plantedAt` yet (it gets one at its first trusted settle),
 * or is already at its ceiling.
 */
export function withBoost<T extends GrowthFields>(fields: T, addMs: number, nowMs: number, growMs: number): T {
    if (!isGrowingStage(fields.stage) || fields.plantedAt === undefined || !(addMs > 0)) return fields;
    const current = fields.boostMs ?? 0;
    const next = Math.round(Math.min(current + addMs, boostCeiling(fields, nowMs, growMs)));
    return next > current ? { ...fields, boostMs: next } : fields;
}

/** The watered boost in ms (`BALANCE.gardenGrowth.wateredBoostHours`). */
export function wateredBoostMs(): number {
    return Math.round(BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS);
}

/** The Compost boost in ms (`BALANCE.gardenV2.compostBoostHours`). */
export function compostBoostMs(): number {
    return Math.round(BALANCE.gardenV2.compostBoostHours * HOUR_MS);
}

/**
 * The instant a bed reached (or will reach) bloom: `plantedAt + growMs -
 * boostMs`. Exact because a boost never pushes growth past 1 (`boostCeiling`),
 * so the last boost was added at or before this instant. Null with no
 * `plantedAt`: a bloom from before #4607 never says when it opened.
 */
export function bloomedAtMs(fields: GrowthFields, growMs: number): number | null {
    if (fields.plantedAt === undefined) return null;
    return fields.plantedAt + growMs - (fields.boostMs ?? 0);
}

/**
 * When a growing bed reaches its NEXT rung, in epoch ms, or null when it is
 * not growing or has no `plantedAt`. May be in the past for a bed nobody has
 * settled yet.
 */
export function nextStageAtMs(fields: GrowthFields, growMs: number): number | null {
    const next = nextGrowthStage(fields.stage);
    if (!next || fields.plantedAt === undefined) return null;
    return fields.plantedAt - (fields.boostMs ?? 0) + thresholdMs(next, growMs);
}

/**
 * The `plantedAt` that puts a bed at the START of `stage` at `nowMs`: how a
 * bed with no `plantedAt` (planted on an untrusted clock, or growing in a
 * save from before #4607) keeps its stage at its first trusted settle.
 */
export function anchoredPlantedAt(stage: FlowerStage, nowMs: number, growMs: number): number {
    return Math.max(0, Math.round(nowMs) - thresholdMs(stage, growMs));
}

/**
 * `fields` settled at `nowMs`: a growing bed climbs to the rung its growth
 * has reached, never down. The SAME object when it does not move (not
 * growing, no `plantedAt`, or still on its rung).
 */
export function settleGrowthFields<T extends GrowthFields>(fields: T, nowMs: number, growMs: number): T {
    if (!isGrowingStage(fields.stage)) return fields;
    const grown = grownMs(fields, nowMs);
    if (grown === null) return fields;
    const reached = stageForGrown(grown, growMs);
    const ladder = FLOWER_STAGE_LADDER;
    return ladder.indexOf(reached) > ladder.indexOf(fields.stage) ? { ...fields, stage: reached } : fields;
}
