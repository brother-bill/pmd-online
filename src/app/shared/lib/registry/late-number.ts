import { ACQUISITION_LIMITS, COAT_NUMBER_MAX, gameDayKey, nextGameDayRollover } from '@singularity/pmd-contracts';
import { isRecord } from '../util/is-record';
import { runNumberKeyOf, type NoRunNumber } from './run-number';

/**
 * A run number that came while the run was under way (doc 28 §3.1.4): the
 * server's, for the floors from `fromFloor` on. The floors before it keep the
 * coats, and the names of what was taken on them, of the salt the run had.
 */
export interface LateNumber {
    readonly numberKey: string;
    /** The server's coat number. */
    readonly coatSalt: number;
    readonly fromFloor: number;
}

/** The deepest first floor a late number can have. */
export const LATE_NUMBER_FLOOR_MAX = ACQUISITION_LIMITS.maxPitFloor;

/** A late number read from outside: a party member's message, a parked row. Undefined for anything else. */
export function lateNumberOf(value: unknown): LateNumber | undefined {
    if (!isRecord(value)) return undefined;
    const numberKey = runNumberKeyOf(value['numberKey']);
    const { coatSalt, fromFloor } = value;
    if (numberKey === undefined || !wholeIn(coatSalt, 1, COAT_NUMBER_MAX) || !wholeIn(fromFloor, 2, LATE_NUMBER_FLOOR_MAX)) return undefined;
    return { numberKey, coatSalt, fromFloor };
}

/** The coat salt a run's `floor` rolls on, off a parked row or a run that keeps both. */
export function coatSaltOn(run: { coatSalt?: number; lateNumber?: LateNumber }, floor: number): number | undefined {
    return run.lateNumber && floor >= run.lateNumber.fromFloor ? run.lateNumber.coatSalt : run.coatSalt;
}

/**
 * The first game day a run without a number may ask for one on its way, by why
 * it has none at `now`. Undefined: it never asks. A day whose numbers are used
 * up is over at the next one; anybody else may ask on the next floor.
 */
export function numberAskDay(why: NoRunNumber, now: Date): string | undefined {
    if (why === 'signed-out' || why === 'refused') return undefined;
    return gameDayKey(why === 'day-cap' ? nextGameDayRollover(now) : now);
}

/** `numberAskDay` read from outside. */
export function numberAskDayOf(value: unknown): string | undefined {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

function wholeIn(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}
