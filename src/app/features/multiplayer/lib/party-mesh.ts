/**
 * The party's mesh, as each client can see it (#5850 split, report
 * 2026-12-04: three players, one saw all three, another saw two).
 *
 * Party presence is a full Trystero mesh: every member holds its own link to
 * every other member (`peer-link-upkeep.ts`). When one PAIR never connects
 * (B-C) while A-B and A-C do, A sees everyone and B and C each see two, and
 * before this nothing on B's screen said a third member existed at all.
 *
 * So every client tells the members it IS linked to which members it is
 * linked to (`meshLinks`, every `partyMeshAnnounceMs` and on a change), with
 * the name and species presence gave it. B, hearing from A that A is linked
 * to C, while B itself has no link to C, has found a gap: C is a party
 * member B cannot reach. That is all the channel carries. It is NOT a relay
 * of C's presence into B's game: a bridged member is never in `peers()`, so
 * no floor host election, round wait, mirror or ghost counts on a teammate
 * this client cannot send to. It is shown (the Reports & Connection screen
 * lists it as not connected to this device) and logged, and the pair is
 * retried.
 *
 * "Linked" means Trystero lists a connection AND presence came through it
 * inside `partyPresenceStaleMs`, on both ends of every report.
 *
 * What a retry can do depends on what this client holds for the member:
 *
 * - A connection Trystero still lists (`getPeers`) but no presence through
 *   it (a half-open link: Trystero calls the peer live and ignores its
 *   signaling, so it would never re-pair by itself). The side that leads
 *   Trystero's offers (the lower id) restarts ICE over the link's own
 *   control channel first (`restartIceNow`); after that, or on the other
 *   side, the connection is closed, so Trystero forgets it and pairs the
 *   two afresh on the next announcement.
 * - No connection at all: nothing on this side to restart. Trystero answers
 *   every announcement with a fresh offer once the last one expired, so the
 *   pairing is already being retried; the step is logged as a `wait` so a
 *   report shows how long the gap lasted, and how many relays the two ends
 *   shared (a pair that shares no relay never hears each other announce).
 *
 * The ladder is bounded (`partyMeshRetryLimit` steps, `partyMeshRetryAfterMs`
 * apart); after it the gap stays shown and logged once as given up.
 *
 * Privacy: peer ids are the room's own pseudonyms; names and species are what
 * presence already shows every member.
 */

/** One member a client is linked to, as it tells its other links. */
export interface MeshMember {
    id: string;
    /** The team name presence gave the sender (`presenceName` again on receive). */
    name: string;
    species: string;
    /**
     * The member's open signaling relays as it last told the sender (a bit
     * per `PARTY_SIGNALING_RELAYS` index; 0 = not heard yet), so a client
     * without a link to it can tell whether the two of them share a relay.
     */
    r: number;
}

/** The `meshLinks` payload. */
export interface MeshLinksPayload {
    [key: string]: number | MeshMember[];
    v: 1;
    /** Every member the sender has a live link to (connection AND presence). */
    m: MeshMember[];
    /** The sender's open signaling relays, as a bit per `PARTY_SIGNALING_RELAYS` index. */
    r: number;
}

/** What a client heard from one linked member. */
export interface MeshReport {
    at: number;
    members: readonly MeshMember[];
    relays: number;
}

/** A party member some teammate is linked to and this client is not. */
export interface MeshGap {
    peerId: string;
    name: string;
    species: string;
    /** The linked members who report it, sorted. */
    via: string[];
    /** The member's open relays as its bridges heard them (`MeshMember.r`, OR-ed). */
    relays: number;
}

/** Code-unit order: the same on every machine. */
const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Members someone this client is linked to reports, that this client has no
 * live link to. Reports older than `ttlMs` (a sender that went quiet) and
 * reports from a sender no longer linked are ignored, so a member who left
 * the party stops being a gap once the reports about it stop.
 */
export function findMeshGaps(
    selfId: string,
    linked: ReadonlySet<string>,
    reports: ReadonlyMap<string, MeshReport>,
    now: number,
    ttlMs: number,
): MeshGap[] {
    const gaps = new Map<string, MeshGap>();
    for (const [sender, report] of [...reports].sort(([a], [b]) => byId(a, b))) {
        if (!linked.has(sender) || now - report.at >= ttlMs) continue;
        for (const member of report.members) {
            if (member.id === selfId || member.id === sender || linked.has(member.id)) continue;
            const gap = gaps.get(member.id);
            if (gap) {
                if (!gap.via.includes(sender)) gap.via.push(sender);
                gap.relays |= member.r;
                continue;
            }
            gaps.set(member.id, {
                peerId: member.id, name: member.name, species: member.species, via: [sender], relays: member.r,
            });
        }
    }
    return [...gaps.values()].sort((a, b) => byId(a.peerId, b.peerId));
}

/**
 * Which of `relays` have an open socket in `sockets` (Trystero's relay map,
 * keyed by URL), a bit per index. Only the position leaves here.
 */
export function relayMask(sockets: Readonly<Record<string, { readyState: number }>>, relays: readonly string[]): number {
    let mask = 0;
    relays.forEach((url, index) => {
        if (index < 16 && sockets[url]?.readyState === 1) mask |= 1 << index;
    });
    return mask;
}

/** Set bits in a relay mask. */
export function relayCount(mask: number): number {
    let count = 0;
    for (let bits = mask >>> 0; bits; bits &= bits - 1) count += 1;
    return count;
}

/** One step the session takes for a gap. */
export type MeshGapStep =
    | { kind: 'open'; peerId: string }
    /** Restart ICE on the half-open connection (the side that leads offers). */
    | { kind: 'restart-ice'; peerId: string; attempt: number }
    /** Close the half-open connection so Trystero pairs the two afresh. */
    | { kind: 'reset-link'; peerId: string; attempt: number }
    /** No connection to act on: Trystero's own announcements are re-offering. */
    | { kind: 'wait'; peerId: string; attempt: number }
    | { kind: 'gave-up'; peerId: string; openMs: number }
    | { kind: 'healed'; peerId: string; openMs: number; attempts: number };

export interface MeshGapTrackerOptions {
    retryAfterMs: number;
    retryLimit: number;
}

interface TrackedGap {
    openedAt: number;
    lastStepAt: number;
    attempts: number;
    restarted: boolean;
    gaveUp: boolean;
}

/**
 * The retry ladder over time, one `update` per tick. Pure: the session hands
 * it the gaps and two reads, and carries out the steps it returns.
 */
export class MeshGapTracker {
    private readonly tracked = new Map<string, TrackedGap>();

    constructor(private readonly options: MeshGapTrackerOptions) {}

    /**
     * @param listed whether Trystero still lists a connection for the member
     * @param leads whether this side leads the pair's offers (`selfId < peerId`)
     */
    update(
        now: number,
        gaps: readonly MeshGap[],
        listed: (peerId: string) => boolean,
        leads: (peerId: string) => boolean,
    ): MeshGapStep[] {
        const steps: MeshGapStep[] = [];
        const open = new Set(gaps.map(gap => gap.peerId));
        for (const [peerId, entry] of this.tracked) {
            if (open.has(peerId)) continue;
            this.tracked.delete(peerId);
            steps.push({ kind: 'healed', peerId, openMs: now - entry.openedAt, attempts: entry.attempts });
        }
        for (const { peerId } of gaps) {
            const entry = this.tracked.get(peerId);
            if (!entry) {
                this.tracked.set(peerId, { openedAt: now, lastStepAt: now, attempts: 0, restarted: false, gaveUp: false });
                steps.push({ kind: 'open', peerId });
                continue;
            }
            if (entry.gaveUp || now - entry.lastStepAt < this.options.retryAfterMs) continue;
            if (entry.attempts >= this.options.retryLimit) {
                entry.gaveUp = true;
                steps.push({ kind: 'gave-up', peerId, openMs: now - entry.openedAt });
                continue;
            }
            entry.attempts += 1;
            entry.lastStepAt = now;
            const attempt = entry.attempts;
            if (!listed(peerId)) steps.push({ kind: 'wait', peerId, attempt });
            else if (leads(peerId) && !entry.restarted) {
                entry.restarted = true;
                steps.push({ kind: 'restart-ice', peerId, attempt });
            } else steps.push({ kind: 'reset-link', peerId, attempt });
        }
        return steps;
    }

    /** How many retry steps a gap has had (0 for none, or no gap). */
    attempts(peerId: string): number {
        return this.tracked.get(peerId)?.attempts ?? 0;
    }

    /** Whether the ladder has run out for this gap. */
    gaveUp(peerId: string): boolean {
        return this.tracked.get(peerId)?.gaveUp ?? false;
    }

    clear(): void {
        this.tracked.clear();
    }
}
