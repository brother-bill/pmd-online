type IdOf = (id: string) => string;

/** A member's vitals, with the ids of others they name (`save/collapse-hands.ts`). */
interface VitalsRow {
    rosterId: string;
    fallen?: string[];
    taken?: { fusedWith?: string };
}

/** What of a `PmdRunState` names roster members. Its own shape, for the database service imports this file. */
interface NamesMembers {
    party?: VitalsRow[];
    pitParty?: { rosterId: string }[];
    sentHome?: string[];
    tutorialSkipSettlement?: { members: { id: string }[] };
}

/** The members with each roster id as `idOf` has it now; the same array when none moved. */
export function withMemberIds<T extends { rosterId: string }>(party: readonly T[], idOf: IdOf): T[] {
    if (party.every(member => idOf(member.rosterId) === member.rosterId)) return party as T[];
    return party.map(member => ({ ...member, rosterId: idOf(member.rosterId) }));
}

/** The same for vitals, which can name the partners that fainted and a fusion's partner too. */
function withVitalsIds<T extends VitalsRow>(party: readonly T[], idOf: IdOf): T[] {
    const moved = (id: string | undefined) => id !== undefined && idOf(id) !== id;
    return withMemberIds(party, idOf).some(({ fallen, taken }) => fallen?.some(moved) || moved(taken?.fusedWith))
        ? withMemberIds(party, idOf).map(member => ({
            ...member,
            ...(member.fallen ? { fallen: member.fallen.map(idOf) } : {}),
            ...(member.taken?.fusedWith ? { taken: { ...member.taken, fusedWith: idOf(member.taken.fusedWith) } } : {}),
        }))
        : withMemberIds(party, idOf);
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
    const party = row.party && withVitalsIds(row.party, idOf);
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
