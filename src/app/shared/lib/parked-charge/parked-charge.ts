import { DIRECTION_OFFSETS } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';
import { isRecord } from '../util/is-record';

/**
 * A two-turn move in the middle of its charge, as a parked run keeps it: the
 * move and the way it was aimed. The resumed run releases it that way (owner
 * 2026-12-30, doc 83 §3.8).
 */
export interface ParkedCharge {
    move: string;
    aim: Direction8;
}

/** The charge a body holds, as its member's row keeps it; no field at all with none. */
export function parkedCharge(
    stats: { charging?: { moveName: string; direction: Direction8 } },
): { charge?: ParkedCharge } {
    const { charging } = stats;
    return charging ? { charge: { move: charging.moveName, aim: charging.direction } } : {};
}

/**
 * A saved charge as the row holds it, or undefined for anything else. Whether
 * the move still charges is the restore's to ask (`restoreCharge`): this is on
 * the save's start-up path, which loads no move data.
 */
export function readParkedCharge(value: unknown): ParkedCharge | undefined {
    if (!isRecord(value)) return undefined;
    const { move, aim } = value;
    if (typeof move !== 'string' || !move || typeof aim !== 'string' || !Object.hasOwn(DIRECTION_OFFSETS, aim)) return undefined;
    return { move, aim: aim as Direction8 };
}
