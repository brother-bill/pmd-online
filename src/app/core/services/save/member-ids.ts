type IdOf = (id: string) => string;

/** What of a `PmdRunState` names roster members. Its own shape, for the database service imports this file. */
interface NamesMembers {
    party?: { rosterId: string }[];
    pitParty?: { rosterId: string }[];
    sentHome?: string[];
    tutorialSkipSettlement?: { members: { id: string }[] };
}

/** The members with each roster id as `idOf` has it now; the same array when none moved. */
export function withMemberIds<T extends { rosterId: string }>(party: readonly T[], idOf: IdOf): T[] {
    if (party.every(member => idOf(member.rosterId) === member.rosterId)) return party as T[];
    return party.map(member => ({ ...member, rosterId: idOf(member.rosterId) }));
}

/** A tutorial skip whose members go by their present roster ids; the same one when none moved. */
export function withSkipMemberIds<T extends { members: { id: string }[] }>(skip: T, idOf: IdOf): T {
    if (skip.members.every(member => idOf(member.id) === member.id)) return skip;
    return { ...skip, members: skip.members.map(member => ({ ...member, id: idOf(member.id) })) };
}

/**
 * A saved run (or the tutorial skip still to be settled, which is a row there
 * too) whose members go by their present roster ids. Not a new save of the
 * run: its `updatedAt` names it (`suspendedRunKey`), so that stays.
 */
export function withRunMemberIds<T extends NamesMembers>(row: T, idOf: IdOf): T {
    const party = row.party && withMemberIds(row.party, idOf);
    const pitParty = row.pitParty && withMemberIds(row.pitParty, idOf);
    const skip = row.tutorialSkipSettlement && withSkipMemberIds(row.tutorialSkipSettlement, idOf);
    const sentHome = row.sentHome?.some(id => idOf(id) !== id) ? row.sentHome.map(idOf) : row.sentHome;
    if (party === row.party && pitParty === row.pitParty && skip === row.tutorialSkipSettlement && sentHome === row.sentHome) return row;
    return {
        ...row,
        ...(party ? { party } : {}),
        ...(pitParty ? { pitParty } : {}),
        ...(sentHome ? { sentHome } : {}),
        ...(skip ? { tutorialSkipSettlement: skip } : {}),
    };
}
