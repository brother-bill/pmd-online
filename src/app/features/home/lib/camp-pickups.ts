import { parseDayKey } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CampPickupNode } from '../config/camp-pickups.config';
import { isRecord } from '../../../shared/lib/util/is-record';
import { dayKeyAdd, daysBetweenKeys, laterDayKey } from './garden';

/**
 * Ground pickups' regrowth (ticket #3303, step 6) — a PURE module, in the
 * shape `garden.ts` set: the caller passes the garden day it resolved and the
 * stamps it read, and gets back an answer or a new set of stamps.
 *
 * ## The day is the garden's
 *
 * A node regrows `BALANCE.campPickups.regrowGameDays` garden days after it
 * was taken, and the garden day is the one `GardenService` keeps: the game
 * day on a trusted clock, never behind the garden's stored pointer, and the
 * pointer itself while the clock is untrusted. So winding the device clock
 * forward regrows nothing (the pointer does not move), and winding it back
 * reopens nothing either: a stamp AHEAD of the day reads as days not yet
 * passed, and a take never moves a stamp backwards (`laterDayKey`).
 *
 * ## The record
 *
 * `pmdTownRecords.home.pickups`, terrain → node id → the garden day the node
 * was last taken. Per terrain because a node's id is only unique within its
 * terrain, and because moving the base to another camp and back must not
 * hand the old camp's nodes back early. `home` is free-form in the schema,
 * so the stored value is read through `pickupStamps`, which keeps only what
 * parses.
 */

/** Node id → the garden day key it was last taken on. One terrain's stamps. */
export type PickupStamps = Readonly<Record<string, string>>;

/** `home.pickups` as stored: terrain id → that terrain's stamps. */
export type PmdPickupsRecord = Readonly<Record<string, PickupStamps>>;

/** A stamp is a real calendar day, or it is no stamp at all. */
function validDay(key: unknown): key is string {
    return typeof key === 'string' && parseDayKey(key) !== null;
}

/**
 * One terrain's stamps out of a stored `home.pickups`, whatever shape it is
 * in. A stamp that is not a day key is dropped rather than kept: an
 * unparseable stamp would otherwise read as "no time has passed"
 * (`daysBetweenKeys`) and hold its node bare forever.
 */
export function pickupStamps(stored: unknown, terrain: string): PickupStamps {
    const row = isRecord(stored) ? stored[terrain] : undefined;
    if (!isRecord(row)) return {};
    const out: Record<string, string> = {};
    for (const [id, day] of Object.entries(row)) {
        if (validDay(day)) out[id] = day;
    }
    return out;
}

/**
 * Is this node lying there to be taken on `gardenDay`? Never taken, or taken
 * at least `regrowGameDays` garden days ago. A stamp ahead of `gardenDay` (a
 * clock wound back since) is not yet regrown.
 */
export function isAvailable(
    node: Pick<CampPickupNode, 'id'>,
    record: PickupStamps,
    gardenDay: string,
): boolean {
    const taken = record[node.id];
    if (!validDay(taken)) return true;
    if (!validDay(gardenDay)) return false;
    return daysBetweenKeys(taken, gardenDay) >= BALANCE.campPickups.regrowGameDays;
}

/** The garden day a taken node is back, or undefined for one never taken. */
export function regrowsOn(node: Pick<CampPickupNode, 'id'>, record: PickupStamps): string | undefined {
    const taken = record[node.id];
    return validDay(taken) ? dayKeyAdd(taken, BALANCE.campPickups.regrowGameDays) : undefined;
}

/**
 * Take a node on `day`: the stamps with this node stamped, or null when it is
 * still regrowing (which is the whole once-a-day guard — the caller writes
 * the result and pays only when this is not null).
 *
 * The new stamp is the later of the old one and `day`, so a stamp never moves
 * backwards even if a caller skips the availability read.
 */
export function take(record: PickupStamps, nodeId: string, day: string): PickupStamps | null {
    if (!validDay(day) || !isAvailable({ id: nodeId }, record, day)) return null;
    const before = record[nodeId];
    return { ...record, [nodeId]: validDay(before) ? laterDayKey(before, day) : day };
}
