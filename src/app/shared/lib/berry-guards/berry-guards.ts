import { BALANCE } from '../../config/balance.config';
import type { StatusType } from '../../types/status';

/**
 * The guards the cure berries leave (owner, 2026-12-23,
 * docs/design/07-status-effects-and-moves.md §6): eating a Pecha, Cheri,
 * Chesto, Rawst, Aspear or Lum Berry cures as it always did, and then these
 * conditions cannot land on the eater for `BALANCE.berryGuardTurns` turns or
 * until the floor ends, whichever comes first.
 *
 * Each guard is a status of its own (`STATUS_META`), so its badge, its turns
 * on the Status panel, the word every party member reads and the line when it
 * wears off are the ones every other timed effect has. The one table of what
 * each keeps off: `statusRefused` and the Info text read it.
 *
 * Sleep takes Yawn (the drowsiness that ends in one) and Nightmare with it.
 * Napping is left out: only the holder's own Rest lays it.
 */
export const BERRY_GUARDS = {
    poisonGuard: ['poison', 'badPoison'],
    paralysisGuard: ['paralysis'],
    sleepGuard: ['sleep', 'yawn', 'nightmare'],
    burnGuard: ['burn'],
    freezeGuard: ['freeze'],
    lumGuard: ['sleep', 'yawn', 'nightmare', 'poison', 'badPoison', 'burn', 'paralysis', 'freeze', 'confusion'],
} as const satisfies Partial<Record<StatusType, readonly StatusType[]>>;

/** A status a cure berry leaves on its eater. */
export type BerryGuard = keyof typeof BERRY_GUARDS;

/** Turns left on each guard a body holds, as a parked run keeps them. */
export type BerryGuardTurns = Partial<Record<BerryGuard, number>>;

export function isBerryGuard(type: string): type is BerryGuard {
    return Object.hasOwn(BERRY_GUARDS, type);
}

/** Does a guard this body holds keep `type` off it? */
export function berryGuardBlocks(statuses: readonly { type: StatusType }[], type: StatusType): boolean {
    return statuses.some(held => isBerryGuard(held.type) && (BERRY_GUARDS[held.type] as readonly StatusType[]).includes(type));
}

/** The guards a body holds, as a parked member's row keeps them; no field at all with none up. */
export function parkedBerryGuards(
    statuses: readonly { type: StatusType; turnsLeft: number }[] | undefined,
): { guards?: BerryGuardTurns } {
    const held: BerryGuardTurns = {};
    for (const { type, turnsLeft } of statuses ?? []) {
        if (isBerryGuard(type) && turnsLeft > 0) held[type] = turnsLeft;
    }
    return Object.keys(held).length > 0 ? { guards: held } : {};
}

/**
 * Saved guards, read field by field: a name this build has no guard for, or
 * a count no guard can have, is left out. Undefined with nothing to keep.
 */
export function readBerryGuards(value: unknown): BerryGuardTurns | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    const read: BerryGuardTurns = {};
    for (const [type, turns] of Object.entries(value)) {
        if (!isBerryGuard(type) || !Number.isInteger(turns)) continue;
        if (turns >= 1 && turns <= BALANCE.berryGuardTurns) read[type] = turns;
    }
    return Object.keys(read).length > 0 ? read : undefined;
}
