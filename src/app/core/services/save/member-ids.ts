import type { PmdRunState } from '../database/database.service';

/** The members with each roster id as `idOf` has it now; the same array when none moved. */
export function withMemberIds<T extends { rosterId: string }>(party: readonly T[], idOf: (id: string) => string): T[] {
    if (party.every(member => idOf(member.rosterId) === member.rosterId)) return party as T[];
    return party.map(member => ({ ...member, rosterId: idOf(member.rosterId) }));
}

/**
 * A saved run whose members go by their present roster ids. Not a new save of
 * the run: its `updatedAt` names it (`suspendedRunKey`), so that stays.
 */
export function withRunMemberIds<T extends Pick<PmdRunState, 'party' | 'pitParty'>>(row: T, idOf: (id: string) => string): T {
    const party = row.party && withMemberIds(row.party, idOf);
    const pitParty = row.pitParty && withMemberIds(row.pitParty, idOf);
    if (party === row.party && pitParty === row.pitParty) return row;
    return { ...row, ...(party ? { party } : {}), ...(pitParty ? { pitParty } : {}) };
}
