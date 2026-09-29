import type { WorldRoomKey, WorldRosterEntry } from '@singularity/pmd-contracts';
import { getDungeonById } from '../../../config/dungeon-registry';
import { partyTagMark, type PartyTagMark } from '../../../config/party-tag.config';

/** Where a roster row says someone is (doc 50 §13 `roster`, §7a.5). */
export type WorldRosterWhere =
    | { kind: 'room'; room: WorldRoomKey }
    /** `dungeonName` is null for an id this build's registry does not know. */
    | { kind: 'away'; dungeonName: string | null }
    /** In no room and not away: on their plot. */
    | { kind: 'home' };

export interface WorldRosterRow {
    /** The world peer id: the key an Invite targets. */
    id: string;
    /** The pseudonym (§9). A roster never carries a team name. */
    alias: string;
    where: WorldRosterWhere;
    tag: PartyTagMark | null;
    isSelf: boolean;
    /** A member of OUR party, known through their `wid`, never through `pt` (§7a.3). */
    yourParty: boolean;
    muted: boolean;
    /**
     * Whether this row offers Mute & hide: strangers only. Ourselves never,
     * and a party-mate never — hiding never applies to your own party
     * (§10.3), and there you hear them by their team name, which the
     * party's own mute already covers.
     */
    canMute: boolean;
    /**
     * Whether this row offers Invite (doc 50 §7a.2): not ourselves, not our
     * own party, and not a muted pseudonym — a mute is an invite block both
     * ways (§10.3). An away row keeps it; they answer "is busy".
     */
    canInvite: boolean;
}

export interface WorldRosterInput {
    roster: readonly WorldRosterEntry[];
    /** `worldSelfId()`. */
    selfId: string | null;
    /** Every party member's `wid` (their world peer id). */
    partyWorldIds: ReadonlySet<string>;
    isMuted: (alias: string) => boolean;
}

/**
 * The roster as rows: ourselves first, then our party, then everyone else by
 * pseudonym, so the list does not reshuffle as the relay's deltas land.
 */
export function buildWorldRosterRows(input: WorldRosterInput): WorldRosterRow[] {
    const rows = input.roster.map((entry): WorldRosterRow => {
        const isSelf = entry.id === input.selfId;
        const yourParty = !isSelf && input.partyWorldIds.has(entry.id);
        const muted = !isSelf && input.isMuted(entry.alias);
        return {
            id: entry.id,
            alias: entry.alias,
            where: whereOf(entry),
            tag: partyTagMark(entry.pt),
            isSelf,
            yourParty,
            muted,
            canMute: !isSelf && !yourParty,
            canInvite: !isSelf && !yourParty && !muted,
        };
    });
    const rank = (row: WorldRosterRow): number => (row.isSelf ? 0 : row.yourParty ? 1 : 2);
    return rows.sort((a, b) => rank(a) - rank(b) || a.alias.localeCompare(b.alias) || a.id.localeCompare(b.id));
}

function whereOf(entry: WorldRosterEntry): WorldRosterWhere {
    if (entry.room !== null) return { kind: 'room', room: entry.room };
    if (entry.away !== undefined) {
        return { kind: 'away', dungeonName: getDungeonById(entry.away)?.displayName ?? null };
    }
    return { kind: 'home' };
}
