import type { StatusType } from '../../../types/status';
import { mapDexStatus } from './dex-status';
import {
    resolveEffectChance,
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Status (doc 83 §3.11): a status move's own status or volatile (Thunder
 * Wave, Will-O-Wisp, Confuse Ray, Leech Seed), and a damaging move's
 * secondary status (Thunderbolt's paralysis, Scald's burn). Cringe is
 * `flinch.ts`'s and immobilize `trapping.ts`'s; every other status the
 * dungeon lays is here.
 */

/** Statuses another rule file owns. */
const OWNED_ELSEWHERE: ReadonlySet<StatusType> = new Set<StatusType>(['cringe', 'immobilized']);

/** Whether `status` is this file's to roll. */
export function isStatusChanceStatus(status: StatusType | null): status is StatusType {
    return status !== null && !OWNED_ELSEWHERE.has(status);
}

/** The dex's top-level major status, as combat reads it for a status move. */
export function resolveStatus(input: MoveRuleInput): Resolved<string | null> {
    return resolveLayers({ dex: input.dex?.status ?? null });
}

/**
 * The dex's top-level volatile: a status move's (Confuse Ray), or the trap a
 * damaging move lays on every landed hit (Wrap's `partiallytrapped`).
 */
export function resolveVolatileStatus(input: MoveRuleInput): Resolved<string | null> {
    const volatile = input.dex?.volatileStatus;
    return resolveLayers({ dex: volatile ? String(volatile) : null });
}

/**
 * The dungeon's chance for a dex secondary laying `status`, 0 to 1, before
 * Serene Grace: the override row's `pmdEffectChance`, then the dex. No EoS
 * table and no cap yet (doc 83 §4.1's status cap is a later ticket).
 */
export function statusEffectChance(input: MoveRuleInput, status: StatusType, dexPercent: number): Resolved<number> {
    return resolveEffectChance(input, status, dexPercent, undefined, undefined);
}

export const statusChanceRule: MoveCategoryRule = {
    category: 'status-chance',
    matches: (_input, fields) =>
        isStatusChanceStatus(fields.status ? mapDexStatus(fields.status) : null) ||
        isStatusChanceStatus(fields.volatileStatus ? mapDexStatus(fields.volatileStatus) : null) ||
        fields.effects.some(effect => isStatusChanceStatus(effect.lays)),
};
