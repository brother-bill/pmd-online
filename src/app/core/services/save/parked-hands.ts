import type { PmdPitPartyMember, PmdRosterEntry, PmdRunPartyMember, PmdRunState } from '../database/database.service';
import { bagWayHome } from './suspended-runs';

/**
 * Who says what a parked run's members hold.
 *
 * A held item is real, and a run's body and the roster member's slot are the
 * same hand: a give or a take in the run writes the roster at once, and so
 * does Chansey in town. The parked row names the item too, next to the bag it
 * was parked with: on its vitals (`party`), or in the Pit on its copies
 * (`pitParty`). So one of the two has to be right:
 *
 * - **While the run is on** the row is (`handLive`, on every save of it). A
 *   reload goes back to the parked bag, and what was given, taken, swapped or
 *   found since is undone with it. The roster is behind the bag, or ahead of
 *   it, until its slots are put back as they were parked
 *   (`SaveService.settleParkedHands`), which happens on the way into town,
 *   before anything there can touch a held item.
 * - **Once they are back** the roster is, and the row's word is dropped: what
 *   town gives, takes or swaps is what the member resumes with. An ordinary
 *   run's bodies are built from the roster; the Pit's copies ask it
 *   (`handsAtResume`).
 *
 * A row from before the mark reads as the second. Its roster may have been
 * changed in town since, and putting the slot back would lose that item.
 *
 * A Pit copy whose member had left the roster by the time the run resumed has
 * no slot. Its hand starts empty, what it is given in the run is its own
 * (`handOwn`), never a slot's, and the row alone says so until the run ends.
 * Then it goes to storage, as a released member's item does (`ownHandItems`,
 * `SaveService.bringBagHome`). One that fainted has left the snapshot, so its
 * item is on the leader's row (`fallenHands`).
 *
 * A run that comes to stand beside a roster it was not played with (another
 * device's, or one kept over a cloud restore) says nothing about that
 * roster's hands: `withSettledHands`.
 */
type PitParty = readonly PmdPitPartyMember[];
type Hand = Pick<PmdRosterEntry, 'id' | 'heldItem'>;
type Hands = Pick<PmdRunState, 'party' | 'pitParty'>;

/** The members as a save of a run in play writes them: this row is right about their hands. */
export function withLiveHands<T extends { handLive?: boolean }>(party: readonly T[]): T[] {
    return party.map(member => ({ ...member, handLive: true }));
}

/** An ordinary run's vitals with what each member holds, as a save of the run in play writes them. */
export function vitalsWithHands(
    party: readonly PmdRunPartyMember[],
    holders: readonly { rosterId: string; heldItem?: string | null }[],
): PmdRunPartyMember[] {
    return party.map(member => {
        const holder = holders.find(({ rosterId }) => rosterId === member.rosterId);
        return holder ? { ...member, heldItem: holder.heldItem ?? null, handLive: true } : member;
    });
}

/** The vitals with no word on any hand: an entry save, written before a body holds anything. */
export function vitalsWithoutHands(party: readonly PmdRunPartyMember[]): PmdRunPartyMember[] {
    return party.map(({ heldItem: _held, handLive: _live, ...vitals }) => vitals);
}

/** Does this row, or a resume built from it, still have a hand of the roster's to say? */
export function hasLiveHands({ party = [], pitParty = [] }: Hands): boolean {
    return party.some(member => member.handLive) || pitParty.some(member => member.handLive && !member.handOwn);
}

/** The roster's hands this row is still right about; none once its bag is on its way home, for that run is over. */
export function liveHands(row: PmdRunState, storyFlags: Readonly<Record<string, boolean>>): { rosterId: string; heldItem: string | null }[] {
    if (!hasLiveHands(row) || bagWayHome(storyFlags, row) !== null) return [];
    return [...(row.party ?? []), ...(row.pitParty ?? []).filter(copy => !copy.handOwn)]
        .filter(member => member.handLive)
        .map(({ rosterId, heldItem }) => ({ rosterId, heldItem: heldItem ?? null }));
}

/** The row with every hand left to the roster, but a copy's own. */
export function withSettledHands<T extends Hands>(row: T): T {
    if (!hasLiveHands(row)) return row;
    return {
        ...row,
        ...(row.party ? { party: vitalsWithoutHands(row.party) } : {}),
        ...(row.pitParty ? {
            pitParty: row.pitParty.map(copy => {
                if (copy.handOwn) return copy;
                const { handLive: _live, ...settled } = copy;
                return settled;
            }),
        } : {}),
    };
}

/** The parked copies with what each holds as the run resumes, which is then the run's to say again. */
export function handsAtResume(party: PitParty, roster: readonly Hand[]): PmdPitPartyMember[] {
    return withLiveHands(party.map(member => {
        if (member.handLive || member.handOwn) return member;
        const slot = roster.find(entry => entry.id === member.rosterId);
        return slot ? { ...member, heldItem: slot.heldItem ?? null } : { ...member, heldItem: null, handOwn: true };
    }));
}

/** Is this copy's hand its own, and no roster member's slot? */
export function hasOwnHand(party: PitParty | null | undefined, rosterId: string): boolean {
    return party?.some(member => member.rosterId === rosterId && member.handOwn) === true;
}

/** The copies once `rosterId`'s own hand holds `heldItem`. */
export function withOwnHand(party: PitParty, rosterId: string, heldItem: string | null): PmdPitPartyMember[] {
    return party.map(member => (member.rosterId === rosterId && member.handOwn ? { ...member, heldItem } : member));
}

/**
 * The team as it stands (`team`, leader first), with the own hands of the
 * copies it `resumed` with: the mark on each still standing, and on the
 * leader's row what the others held as they left.
 */
export function withOwnHands(team: PitParty, resumed: PitParty | null | undefined): PmdPitPartyMember[] {
    const standing = new Set(team.map(member => member.rosterId));
    const own = (resumed ?? []).filter(member => member.handOwn);
    const fallen = [
        ...(resumed?.[0]?.fallenHands ?? []),
        ...own.flatMap(({ rosterId, heldItem }) => (heldItem && !standing.has(rosterId) ? [heldItem] : [])),
    ];
    return team.map((member, place) => ({
        ...member,
        ...(own.some(({ rosterId }) => rosterId === member.rosterId) ? { handOwn: true } : {}),
        ...(place === 0 && fallen.length > 0 ? { fallenHands: fallen } : {}),
    }));
}

/** The items no roster slot has: they go to storage when the run ends. */
export function ownHandItems({ pitParty = [] }: Pick<Hands, 'pitParty'>): string[] {
    return pitParty.flatMap(({ handOwn, heldItem, fallenHands = [] }) => [...(handOwn && heldItem ? [heldItem] : []), ...fallenHands]);
}

/** The copies with `home` of their own hands' items taken out of them: how many of each item storage has. */
export function withoutOwnHands(party: PitParty, home: ReadonlyMap<string, number>): PmdPitPartyMember[] {
    const left = new Map(home);
    const taken = (itemId: string): boolean => {
        const count = left.get(itemId) ?? 0;
        if (count > 0) left.set(itemId, count - 1);
        return count > 0;
    };
    return party.map(member => ({
        ...member,
        ...(member.handOwn && member.heldItem && taken(member.heldItem) ? { heldItem: null } : {}),
        ...(member.fallenHands ? { fallenHands: member.fallenHands.filter(itemId => !taken(itemId)) } : {}),
    }));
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
    const hands = new Map(runs.flatMap(run => liveHands(run, storyFlags)).map(({ rosterId, heldItem }) => [rosterId, heldItem]));
    return {
        runs: runs.map(run => (liveHands(run, storyFlags).length > 0 ? withSettledHands(run) : run)),
        roster: roster.map(entry => (hands.has(entry.id) ? withHand(entry, hands.get(entry.id) ?? null) : entry)),
    };
}

/** The entry holding `heldItem`; as it is when it already does, a stuck item's mark included. */
export function withHand<T extends { heldItem?: string | null; heldItemSticky?: boolean }>(entry: T, heldItem: string | null): T {
    return (entry.heldItem ?? null) === heldItem ? entry : { ...entry, heldItem, heldItemSticky: false };
}
