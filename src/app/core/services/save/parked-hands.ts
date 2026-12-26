import type { PmdPitPartyMember, PmdRosterEntry, PmdRunState } from '../database/database.service';
import { bagWayHome } from './suspended-runs';

/**
 * Who says what a parked Pit run's members hold.
 *
 * A Pit body is a copy, but its held item is real and the roster member's
 * slot is the same hand: a give or a take in the run writes the roster at
 * once, and so does Chansey in town. The parked row names the item too, next
 * to the bag it was parked with. So one of the two has to be right:
 *
 * - **While the run is on** the row is (`handLive`, on every save of it). A
 *   reload goes back to the parked bag, and what was given, taken, swapped or
 *   found since is undone with it. The roster is behind the bag, or ahead of
 *   it, until its slots are put back as they were parked
 *   (`SaveService.settleParkedHands`), which happens on the way into town,
 *   before anything there can touch a held item.
 * - **Once they are back** the roster is, and the row's word is dropped: what
 *   town gives, takes or swaps is what the copy resumes with (`handsAtResume`).
 *
 * A row from before the mark reads as the second. Its roster may have been
 * changed in town since, and putting the slot back would lose that item.
 *
 * A member no longer on the roster has no slot. What its copy was given in
 * the run is in the row alone, so that mark stays.
 *
 * A run that comes to stand beside a roster it was not played with (another
 * device's, or one kept over a cloud restore) says nothing about that
 * roster's hands: `withSettledHands` for every member there.
 */
type PitParty = readonly PmdPitPartyMember[];
type Hand = Pick<PmdRosterEntry, 'id' | 'heldItem'>;

/** The members as a save of a run in play writes them: this row is right about their hands. */
export function withLiveHands(party: PitParty): PmdPitPartyMember[] {
    return party.map(member => ({ ...member, handLive: true }));
}

/** The members whose hand this row is still right about; none once its bag is on its way home, for that run is over. */
export function liveHands(row: PmdRunState, storyFlags: Readonly<Record<string, boolean>>): PmdPitPartyMember[] {
    const live = (row.pitParty ?? []).filter(member => member.handLive);
    return live.length > 0 && bagWayHome(storyFlags, row) === null ? live : [];
}

/** The members with the hands of `rosterIds` left to the roster. */
export function withSettledHands(party: PitParty, rosterIds: ReadonlySet<string>): PmdPitPartyMember[] {
    return party.map(member => {
        if (!member.handLive || !rosterIds.has(member.rosterId)) return member;
        const { handLive: _live, ...settled } = member;
        return settled;
    });
}

/** The parked members with what each holds as the run resumes, which is then the run's to say again. */
export function handsAtResume(party: PitParty, roster: readonly Hand[]): PmdPitPartyMember[] {
    return withLiveHands(party.map(member => (member.handLive
        ? member
        : { ...member, heldItem: roster.find(entry => entry.id === member.rosterId)?.heldItem ?? null })));
}

/**
 * The same settling for a save coming in, whose runs and roster belong
 * together: it can have been sent up in the middle of a floor. On the way in
 * and never on the way up, for a server that keeps the roster as rows
 * (doc 96) reads those and not the save's own copy of it.
 */
export function settledSave<T extends Hand & { heldItemSticky?: boolean }>(
    runs: readonly PmdRunState[],
    roster: readonly T[],
    storyFlags: Readonly<Record<string, boolean>>,
): { runs: PmdRunState[]; roster: T[] } {
    const hands = new Map(runs.flatMap(run => liveHands(run, storyFlags)).map(member => [member.rosterId, member.heldItem ?? null]));
    const settled = new Set(roster.filter(entry => hands.has(entry.id)).map(entry => entry.id));
    if (settled.size === 0) return { runs: [...runs], roster: [...roster] };
    return {
        runs: runs.map(run => (liveHands(run, storyFlags).length > 0 ? { ...run, pitParty: withSettledHands(run.pitParty ?? [], settled) } : run)),
        roster: roster.map(entry => (settled.has(entry.id) ? withHand(entry, hands.get(entry.id) ?? null) : entry)),
    };
}

/** The entry holding `heldItem`; as it is when it already does, a stuck item's mark included. */
export function withHand<T extends { heldItem?: string | null; heldItemSticky?: boolean }>(entry: T, heldItem: string | null): T {
    return (entry.heldItem ?? null) === heldItem ? entry : { ...entry, heldItem, heldItemSticky: false };
}
