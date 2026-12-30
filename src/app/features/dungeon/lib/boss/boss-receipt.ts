import {
    ACQUISITION_CATALOG,
    REGISTRATION_CONFIG,
    acquisitionBossOnFloorIn,
    acquisitionPitBossIn,
    type PitRunOrder,
} from '@singularity/pmd-contracts';
import { pitFloorDef } from '../../../../shared/config/pit-config';
import type { ReceiptAsk } from '../../../../shared/lib/registry/waiting-receipts';
import type { RunGrantAsk } from '../run-grant-entry';

/** A boss that joins, or a Pit trial's prize, where it was won. */
export interface JoiningBoss {
    readonly species: string;
    readonly shiny: boolean;
    /** The floor it was fought on. */
    readonly floor: number;
    /** Its place in its group (`BossGroupMember.slot`); 0 for a boss on its own. */
    readonly slot: number;
}

/** Can the shiny of the Pit trial on `floor` be registered: every 100th floor, with no last one (doc 103 §4). */
export function isPitReceiptFloor(floor: number): boolean {
    return floor > 0 && floor % REGISTRATION_CONFIG.pitFloorInterval === 0;
}

/** The next such floor below `floor`. */
export function nextPitReceiptFloor(floor: number): number {
    return (Math.floor(floor / REGISTRATION_CONFIG.pitFloorInterval) + 1) * REGISTRATION_CONFIG.pitFloorInterval;
}

/** The next shiny below `floor` that can be registered on a Pit run of `order`: who guards it, and where. */
export function nextPitReceiptPrize(floor: number, order: PitRunOrder): { readonly species: string; readonly floor: number } {
    const at = nextPitReceiptFloor(floor);
    return { species: pitFloorDef(at, order).boss.species, floor: at };
}

/**
 * What a boss's receipt is asked with on `run` (doc 28 §3.1.16), or null
 * where the Guild Register files none: a dungeon's own boss on an expedition,
 * also at the end of a story descent, and the prize of a Pit trial on
 * `isPitReceiptFloor`, whose boss is the run's own order's (doc 106).
 *
 * A shiny is filed under the run's number, or not at all. The floor goes
 * with the ask: a story descent's boss stands higher up than the dungeon's
 * own, and the floor is part of what its coat was rolled from.
 */
export function bossReceiptAsk(
    run: Pick<RunGrantAsk, 'dungeonId' | 'entryKind' | 'numberKey' | 'pitDay' | 'pitRule'>,
    { species, shiny, floor, slot }: JoiningBoss,
): ReceiptAsk | null {
    // The gender is the kept one's (`KeptRecruitsStore.keep`)
    if (run.entryKind === 'pit') {
        if (!shiny || !run.numberKey || !isPitReceiptFloor(floor)) return null;
        return acquisitionPitBossIn(ACQUISITION_CATALOG, floor, run)?.species === species ? { kind: 'pit', floor, gender: null } : null;
    }
    if (run.entryKind !== undefined) return null;
    const boss = acquisitionBossOnFloorIn(ACQUISITION_CATALOG, run.dungeonId, floor);
    if (boss?.species !== species || slot >= boss.count) return null;
    if (shiny ? !run.numberKey : boss.count > 1) return null;
    return { kind: 'boss', slot, shiny, floor, gender: null };
}

/**
 * The same for a mini boss of the Pit (doc 103 §2.3), in either coat and by
 * the name it joins under. Filed under the run's number, or not at all.
 */
export function pitMiniReceiptAsk(
    run: Pick<RunGrantAsk, 'entryKind' | 'numberKey'>,
    { species, shiny, floor }: Omit<JoiningBoss, 'slot'>,
): ReceiptAsk | null {
    if (run.entryKind !== 'pit' || !run.numberKey) return null;
    return { kind: 'pit-mini', floor, species, shiny, gender: null };
}
